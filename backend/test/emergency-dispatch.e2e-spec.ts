import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { dispatchPath } from '../src/modules/emergency-dispatch/dispatch-contracts.js';
import { startApiTestApp } from './support/api-http.js';
import { dispatchOperations } from './support/emergency-dispatch-operations.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('P12 Emergency Dispatch HTTP contracts', () => {
  const subject = randomUUID();
  const profile = randomUUID();
  const hospital = randomUUID();
  const membershipId = randomUUID();
  const resource = randomUUID();
  const permissions = new Set<string>();
  const domain =
    vi.fn<(statement: string, ...values: unknown[]) => unknown[]>();
  let app: Awaited<ReturnType<typeof startApiTestApp>>;
  let auth: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...args: unknown[]
  ) {
    const sql = 'text' in statement ? statement.text : statement.join(' ');
    if (sql.includes('own_profile_status'))
      return [{ id: profile, displayName: 'Synthetic', status: 'ACTIVE' }];
    if (sql.includes('own_active_hospital_memberships'))
      return args[0] === hospital
        ? [{ hospitalId: hospital, membershipId }]
        : [];
    const values = 'text' in statement ? statement.values : args;
    if (sql.includes('has_hospital_permission'))
      return (values.slice(1) as string[]).map((code) => ({
        code,
        granted: permissions.has(code),
      }));
    return domain(sql, ...values);
  }

  beforeAll(async () => {
    auth = await startSyntheticAuthProvider();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...auth.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/dispatch_contract_test',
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
    app = await startApiTestApp(module);
  });

  beforeEach(() => {
    permissions.clear();
    domain.mockReset();
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await auth?.close();
    }
  });

  function call(method: 'get' | 'post', suffix: string, selected = hospital) {
    const correlation = randomUUID();
    return request(app.app.getHttpServer())
      [method](dispatchPath + suffix)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', selected)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store');
  }

  it('registers 25 protected operations with exact documented retry headers', () => {
    const document = buildOpenApiDocument(app.app);
    const routes = app.routes.filter(({ controller }) =>
      controller.startsWith('EmergencyDispatch'),
    );
    expect(routes).toHaveLength(25);
    const registered = routes.map(
      ({ path, method, boundary, requirements }) => {
        const normalized = path.replace(/:([A-Za-z]\w*)/g, '{$1}');
        const operation = document.paths[normalized][method.toLowerCase()];
        expect(boundary).toBe('permission-protected');
        expect(operation['x-authorization'].requirements).toEqual(requirements);
        expect(
          operation.parameters.some(
            (param) =>
              '$ref' in param && param.$ref.endsWith('/IdempotencyKey'),
          ),
        ).toBe(method !== 'GET');
        return method + ' ' + normalized;
      },
    );
    expect(registered.sort()).toEqual([...dispatchOperations].sort());
  });

  it('requires trusted context and current permissions before reading dispatch data', async () => {
    await request(app.app.getHttpServer())
      .get(dispatchPath + '/cases')
      .expect(401);
    await call('get', '/cases', randomUUID()).expect(403);
    await call('get', '/cases').expect(403);
    expect(domain).not.toHaveBeenCalled();
  });

  it('rejects identity spoofing and missing retry keys before issuing parameterized intake', async () => {
    permissions.add('emergency.case.create');
    const key = randomUUID();
    const body = { reference: 'SYNTHETIC-01' };
    await call('post', '/cases').send(body).expect(400);
    await call('post', '/cases')
      .set('Idempotency-Key', key)
      .send({ ...body, patientId: randomUUID() })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValue([{ id: resource }]);
    const res = await call('post', '/cases')
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201)
      .expect('Location', dispatchPath + '/cases/' + resource);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_emergency.register_case('),
      hospital,
      body.reference,
      'NORMAL',
      key,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: dispatchPath + '/cases',
      status: res.status,
      body: res.body,
      headers: res.headers,
    });
  });
});
