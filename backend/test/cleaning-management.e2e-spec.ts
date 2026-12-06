import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { cleaningPath } from '../src/modules/cleaning-management/cleaning-contracts.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('Cleaning management HTTP guards and schemas', () => {
  const subject = randomUUID();
  const hospital = randomUUID();
  const membershipId = randomUUID();
  const profileId = randomUUID();
  const requestId = randomUUID();
  const encounterId = randomUUID();
  const taskId = randomUUID();
  const departmentId = randomUUID();
  const key = randomUUID();
  const grant = new Set<string>();
  const domain = vi.fn<(sql: string, ...args: unknown[]) => unknown[]>();
  let grantChecked: (code: string) => boolean;
  let auth: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...args: unknown[]
  ) {
    const sql = 'text' in statement ? statement.text : statement.join(' ');
    if (sql.includes('own_profile_status'))
      return [{ id: profileId, displayName: 'Synthetic', status: 'ACTIVE' }];
    if (sql.includes('own_active_hospital_memberships'))
      return args[0] === hospital
        ? [{ hospitalId: hospital, membershipId }]
        : [];
    if ('text' in statement && sql.includes('has_hospital_permission'))
      return (statement.values.slice(1) as string[]).map((code) => ({
        code,
        granted: grantChecked(code),
      }));
    return domain(sql, ...('text' in statement ? statement.values : args));
  }

  function call(
    method: 'get' | 'post',
    path: string,
    selectedHospital = hospital,
  ) {
    return request(app.app.getHttpServer())
      [method](cleaningPath + path)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Request-Id', requestId)
      .set('X-Hospital-Id', selectedHospital)
      .expect('X-Request-Id', requestId)
      .expect('Cache-Control', 'no-store');
  }

  beforeAll(async () => {
    auth = await startSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...auth.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/cleaning_http_test',
        }),
      })
      .overrideProvider(DatabaseService)
      .useValue({
        runtimeTransactionAs: (
          _identity: unknown,
          work: (tx: { $queryRaw: typeof query }) => unknown,
        ) => work({ $queryRaw: query }),
      })
      .compile();
    app = await startApiTestApp(testing);
  });
  beforeEach(() => {
    domain.mockReset();
    grant.clear();
    grantChecked = (code) => grant.has(code);
  });
  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await auth?.close();
    }
  });

  it('registers the 35 Cleaning operations with exact protection and native idempotency headers', () => {
    const document = buildOpenApiDocument(app.app);
    const routes = app.routes.filter(({ path }) =>
      path.startsWith(cleaningPath + '/'),
    );
    const supervisorContext = cleaningPath + '/supervisors/me/departments';
    expect(routes.filter(({ path }) => path !== supervisorContext)).toHaveLength(35);
    expect(routes.filter(({ path }) => path === supervisorContext)).toHaveLength(1);
    expect(app.routes).toHaveLength(313);
    for (const { path, method, boundary, requirements } of routes) {
      const operation =
        document.paths[path.replace(/:([A-Za-z]\w*)/g, '{$1}')][
          method.toLowerCase()
        ];
      expect(boundary).toBe('permission-protected');
      expect(operation['x-authorization'].requirements).toEqual(requirements);
      expect(operation.parameters).toContainEqual({
        $ref: '#/components/parameters/HospitalSelection',
      });
      expect(
        operation.parameters.some(
          (parameter) =>
            '$ref' in parameter && parameter.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
    }
  });

  it('requires auth and denies a foreign selected hospital before reaching Cleaning', async () => {
    await request(app.app.getHttpServer())
      .get(cleaningPath + '/workers/me')
      .expect(401);
    grant.add('cleaning.task.read.assigned');
    await call('get', '/workers/me', randomUUID()).expect(403);
    expect(domain).not.toHaveBeenCalled();
  });

  it('rejects injected patient or room IDs and binds only the authorized encounter', async () => {
    grant.add('cleaning.request.create.self');
    const requestKey = randomUUID();
    await call('post', '/requests/self')
      .set('Idempotency-Key', key)
      .send({ encounterId, roomId: randomUUID() })
      .expect(400);
    await call('post', '/requests/self').send({ encounterId }).expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValueOnce([{ id: requestKey }]);
    const response = await call('post', '/requests/self')
      .set('Idempotency-Key', key)
      .send({ encounterId })
      .expect(200);
    expect(response.body.data).toEqual({ requestId: requestKey });
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('create_encounter_request'),
      hospital,
      encounterId,
      key,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: cleaningPath + '/requests/self',
      status: response.status,
      headers: response.headers,
      body: response.body,
    });
  });

  it('checks the selected perspective after the union guard and refuses unavailable actions', async () => {
    grant.add('cleaning.task.read.assigned');
    const path = '/departments/' + departmentId + '/tasks';
    await call('get', path + '?perspective=supervisor').expect(403);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValueOnce([]);
    await call(
      'get',
      path + '?perspective=worker&status=ACCEPTED&limit=2',
    ).expect(200);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('read_management_tasks'),
      hospital,
      'worker',
      departmentId,
      null,
      'ACCEPTED',
      null,
      null,
      3,
    );
  });

  it('revalidates the current permission from the transaction after the HTTP guard', async () => {
    let reads = 0;
    grantChecked = (code) => code === 'cleaning.task.execute' && ++reads === 1;
    await call('post', '/tasks/' + taskId + '/start')
      .set('Idempotency-Key', key)
      .send({ version: 1 })
      .expect(403);
    expect(reads).toBe(2);
    expect(domain).not.toHaveBeenCalled();
  });

  it('sends a fixed inspection operation and returns the expected-version error when stale', async () => {
    grant.add('cleaning.task.verify');
    const path = '/tasks/' + taskId + '/inspection';
    await call('post', path)
      .set('Idempotency-Key', key)
      .send({ decision: 'REJECT', version: 1 })
      .expect(400);
    domain.mockImplementationOnce(() => {
      throw { code: '40001', message: 'Cleaning version conflict.' };
    });
    const result = await call('post', path)
      .set('Idempotency-Key', key)
      .send({ decision: 'REJECT', reason: 'CHECKLIST_FAILED', version: 1 })
      .expect(409);
    expect(result.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('verify_completion'),
      hospital,
      taskId,
      false,
      'CHECKLIST_FAILED',
      1,
      key,
    );
  });
});
