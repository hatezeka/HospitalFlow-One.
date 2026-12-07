import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { ambulancePath } from '../src/modules/ambulance-management/ambulance-contracts.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('P11.01 HTTP authorization and controlled contracts', () => {
  const subject = randomUUID();
  const hospital = randomUUID();
  const membershipId = randomUUID();
  const profileId = randomUUID();
  const correlation = randomUUID();
  const missionId = randomUUID();
  const shiftId = randomUUID();
  const key = randomUUID();
  const permissions = new Set<string>();
  const domain = vi.fn<(sql: string, ...args: unknown[]) => unknown[]>();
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
        granted: permissions.has(code),
      }));
    return domain(sql, ...('text' in statement ? statement.values : args));
  }

  beforeAll(async () => {
    auth = await startSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...auth.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/ambulance_http_test',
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

  function call(method: 'get' | 'post', path: string, selection = hospital) {
    return request(app.app.getHttpServer())
      [method](ambulancePath + path)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Request-Id', correlation)
      .set('X-Hospital-Id', selection)
      .expect('Cache-Control', 'no-store')
      .expect('X-Request-Id', correlation);
  }

  it('registers exactly 35 protected operations with accurate OpenAPI permissions and retry headers', () => {
    const document = buildOpenApiDocument(app.app);
    const routes = app.routes.filter(({ path, controller }) =>
      path.startsWith(ambulancePath + '/') && /^Ambulance(?:Commands|Reads)Controller$/.test(controller),
    );
    expect(routes).toHaveLength(35);
    expect(app.routes).toHaveLength(542);
    for (const { path, method, boundary, requirements } of routes) {
      const template = path.replace(/:([A-Za-z]\w*)/g, '{$1}');
      const operation = document.paths[template][method.toLowerCase()];
      expect(boundary).toBe('permission-protected');
      expect(operation['x-authorization'].requirements).toEqual(requirements);
      expect(operation.parameters).toContainEqual({
        $ref: '#/components/parameters/HospitalSelection',
      });
      expect(
        operation.parameters.some(
          (param) => '$ref' in param && param.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
    }
  });

  it('checks authentication, hospital membership and effective permission before issuing Ambulance SQL', async () => {
    await request(app.app.getHttpServer())
      .get(ambulancePath + '/vehicles')
      .expect(401);
    permissions.add('ambulance.fleet.read');
    await call('get', '/vehicles', randomUUID()).expect(403);
    permissions.clear();
    await call('get', '/vehicles').expect(403);
    expect(domain).not.toHaveBeenCalled();
  });

  it('rejects dispatch case substitution and readiness overrides before the native mutation', async () => {
    permissions.add('ambulance.mission.assign');
    permissions.add('ambulance.availability.manage');
    await call('post', '/missions')
      .set('Idempotency-Key', key)
      .send({ shiftId, reference: 'SAFE', caseId: randomUUID() })
      .expect(400);
    await call('post', '/missions')
      .send({ shiftId, reference: 'SAFE' })
      .expect(400);
    await call('post', '/vehicles/' + randomUUID() + '/operational-restriction')
      .set('Idempotency-Key', key)
      .send({ state: 'AVAILABLE', version: 0 })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
  });

  it('binds only the authorized mission ID, expected version and native retry key for departure', async () => {
    permissions.add('ambulance.mission.execute');
    domain.mockReturnValue([{ id: missionId }]);
    const result = await call('post', '/missions/' + missionId + '/depart')
      .set('Idempotency-Key', key)
      .send({ version: 1 })
      .expect(200);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        "'EN_ROUTE_TO_SCENE'::hospitalflow_ambulance.mission_status",
      ),
      hospital,
      missionId,
      1,
      key,
    );
    expect(result.body).toEqual({
      data: { id: missionId },
      meta: { requestId: correlation },
    });
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: ambulancePath + '/missions/{missionId}/depart',
      status: result.status,
      body: result.body,
      headers: result.headers,
    });
  });

  it('never executes arbitrary transitions or P11.02 operations', async () => {
    permissions.add('ambulance.mission.execute');
    await call('post', '/missions/' + missionId + '/depart')
      .set('Idempotency-Key', key)
      .send({ version: 1, status: 'PICKED_UP' })
      .expect(400);
    for (const path of ['location', 'pickup', 'complete']) {
      await call('post', '/missions/' + missionId + '/' + path)
        .set('Idempotency-Key', key)
        .send({ version: 1 })
        .expect(403);
    }
    for (const path of ['status', 'arrive', 'handover']) {
      await call('post', '/missions/' + missionId + '/' + path)
        .set('Idempotency-Key', key)
        .send({ version: 1 })
        .expect(404);
    }
    expect(domain).not.toHaveBeenCalled();
  });
});
