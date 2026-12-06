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
import { transportOperations } from './support/ambulance-transport-operations.js';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('P11.02 HTTP transport contracts', () => {
  const subject = randomUUID();
  const hospital = randomUUID();
  const membershipId = randomUUID();
  const profile = randomUUID();
  const correlation = randomUUID();
  const mission = randomUUID();
  const key = randomUUID();
  const permissions = new Set<string>();
  const domain = vi.fn<(statement: string, ...args: unknown[]) => unknown[]>();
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
    if ('text' in statement && sql.includes('has_hospital_permission'))
      return (statement.values.slice(1) as string[]).map((code) => ({
        code,
        granted: permissions.has(code),
      }));
    return domain(sql, ...('text' in statement ? statement.values : args));
  }

  beforeAll(async () => {
    auth = await startSyntheticAuthProvider();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...auth.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/transport_http_test',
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
    return request(app.app.getHttpServer())
      [method](ambulancePath + '/missions/' + mission + suffix)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', selected)
      .set('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect('X-Request-Id', correlation);
  }

  it('registers 31 precise protected operations and documents all versioned mutation retry headers', () => {
    const document = buildOpenApiDocument(app.app);
    expect(app.routes).toHaveLength(313);
    const routes = app.routes.filter(({ controller }) =>
      controller.startsWith('AmbulanceTransport'),
    );
    expect(routes).toHaveLength(31);
    const registered = [];
    for (const { path, method, requirements, boundary } of routes) {
      const pattern = path.replace(/:([A-Za-z]\w*)/g, '{$1}');
      registered.push(method + ' ' + pattern);
      const metadata = document.paths[pattern][method.toLowerCase()];
      expect(metadata['x-authorization'].requirements).toEqual(requirements);
      expect(boundary).toBe('permission-protected');
      expect(
        metadata.parameters.some(
          (parameter) =>
            '$ref' in parameter && parameter.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
    }
    expect(registered.sort()).toEqual([...transportOperations].sort());
  });

  it('authorizes hospital selection, location and clinical scope before any new SQL', async () => {
    await request(app.app.getHttpServer())
      .get(ambulancePath + '/missions/' + mission + '/location')
      .expect(401);
    permissions.add('ambulance.location.read');
    await call('get', '/location', randomUUID()).expect(403);
    await call('get', '/patient-encounter').expect(403);
    permissions.clear();
    await call('get', '/location').expect(403);
    expect(domain).not.toHaveBeenCalled();
  });

  it('rejects spoofed receipt, identity or transition fields and binds a normalized observation', async () => {
    permissions.add('ambulance.location.publish');
    const body = {
      latitude: 0,
      longitude: 0,
      accuracyMeters: 100,
      measuredAt: '2026-12-06T15:00:00.123+01:00',
    };
    await call('post', '/location')
      .set('Idempotency-Key', key)
      .send({ ...body, receivedAt: body.measuredAt })
      .expect(400);
    await call('post', '/location').send(body).expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValue([{ id: mission }]);
    const response = await call('post', '/location')
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_ambulance.publish_position('),
      hospital,
      mission,
      0,
      0,
      100,
      '2026-12-06T14:00:00.123Z',
      key,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: ambulancePath + '/missions/{missionId}/location',
      status: response.status,
      body: response.body,
      headers: response.headers,
    });
  });

  it('keeps individual clinical duties and receiving-authority actions distinct', async () => {
    permissions.add('ambulance.assessment.record');
    permissions.add('ambulance.handover.submit');
    const evidence = {
      version: 0,
      supersedesId: null,
      retracted: false,
      occurredAt: '2026-12-06T14:00:00.123Z',
    };
    await call('post', '/prehospital-evidence/interventions')
      .set('Idempotency-Key', key)
      .send(evidence)
      .expect(403);
    await call('post', '/prehospital-evidence/assessments')
      .set('Idempotency-Key', key)
      .send({ ...evidence, authorStaffId: randomUUID() })
      .expect(400);
    await call('post', '/handover/clarifications')
      .set('Idempotency-Key', key)
      .send({
        handoverVersion: 1,
        incomingVersion: 1,
        answer: 'EVIDENCE_REVIEWED',
        incomingId: randomUUID(),
      })
      .expect(400);
    await call('post', '/handover/accept')
      .set('Idempotency-Key', key)
      .send({ version: 1 })
      .expect(404);
    expect(domain).not.toHaveBeenCalled();
  });

  it('requires a finite trajectory window and keeps cursor parameters out of the SQL structure', async () => {
    permissions.add('ambulance.location.read');
    await call('get', '/trajectory')
      .query({
        from: '2026-12-06T00:00:00.000Z',
        to: '2026-12-08T00:00:00.000Z',
      })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValue([]);
    const from = '2026-12-06T13:00:00.000Z';
    const to = '2026-12-06T15:00:00.000Z';
    await call('get', '/trajectory')
      .query({ from, to, limit: '3' })
      .expect(200);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        'hospitalflow_ambulance.read_transport_trajectory(',
      ),
      hospital,
      mission,
      from,
      to,
      null,
      null,
      4,
    );
  });
});
