import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { internalTransportPath } from '../src/modules/internal-transport/internal-transport-contracts.js';
import { startApiTestApp } from './support/api-http.js';
import {
  internalTransportOperations,
  transportDestinationOperations,
} from './support/internal-transport-operations.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('P14.01 Internal Patient Transport HTTP contracts', () => {
  const subject = randomUUID();
  const profileId = randomUUID();
  const hospitalId = randomUUID();
  const membershipId = randomUUID();
  const requestId = randomUUID();
  const resultId = randomUUID();
  const granted = new Set<string>();
  const domain = vi.fn<(sql: string, ...values: unknown[]) => unknown[]>();
  let app: Awaited<ReturnType<typeof startApiTestApp>>;
  let auth: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...args: unknown[]
  ) {
    const text = 'text' in statement ? statement.text : statement.join(' ');
    if (text.includes('own_profile_status'))
      return [
        { id: profileId, displayName: 'Synthetic actor', status: 'ACTIVE' },
      ];
    if (text.includes('own_active_hospital_memberships'))
      return args[0] === hospitalId ? [{ hospitalId, membershipId }] : [];
    const values = 'text' in statement ? statement.values : args;
    if (text.includes('has_hospital_permission'))
      return values
        .slice(1)
        .map((code) => ({ code, granted: granted.has(String(code)) }));
    return domain(text, ...values);
  }

  beforeAll(async () => {
    auth = await startSyntheticAuthProvider();
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          TEST_DATABASE_URL:
            'postgresql://127.0.0.1/internal_transport_contract_test',
          ...auth.config,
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
    app = await startApiTestApp(mod);
  });

  beforeEach(() => {
    granted.clear();
    domain.mockReset();
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await auth?.close();
    }
  });

  function call(method: 'get' | 'post', route: string) {
    return request(app.app.getHttpServer())
      [method](internalTransportPath + route)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .expect('Cache-Control', 'no-store');
  }

  it('registers exactly the 27 protected operations with the expected permissions and command headers', () => {
    const doc = buildOpenApiDocument(app.app);
    const routes = app.routes.filter((route) =>
      route.path.startsWith(internalTransportPath + '/'),
    );
    const reservationRoutes = routes.filter((route) =>
      route.path.endsWith('/destination/reservation'),
    );
    expect(
      routes.filter((route) => !reservationRoutes.includes(route)),
    ).toHaveLength(27);
    expect(reservationRoutes).toHaveLength(2);
    expect(app.routes).toHaveLength(542);
    for (const [method, route, id, mode, codes] of [
      ...internalTransportOperations,
      ...transportDestinationOperations,
    ]) {
      const path = internalTransportPath + route;
      const actual = routes.find(
        (r) =>
          r.method === method && r.path.replace(/:(\w+)/g, '{$1}') === path,
      );
      const operation = doc.paths[path][method === 'GET' ? 'get' : 'post'];
      expect(actual).toMatchObject({
        boundary: 'permission-protected',
        requirements: [{ mode, codes }],
      });
      expect(operation).toMatchObject({
        operationId: id,
        'x-authorization': { requirements: [{ mode, codes }] },
      });
      expect(
        operation.parameters.some(
          (p) => '$ref' in p && p.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
    }
  });

  it('denies an unauthorized call and invalid input before accessing Transport SQL', async () => {
    await call('get', '/requests').expect(403);
    granted.add('transport.request.read');
    await call('get', '/requests?patientId=' + randomUUID()).expect(400);
    await call('get', '/requests?limit=1&limit=2').expect(400);
    granted.add('transport.task.execute');
    await call('post', '/requests/' + requestId + '/start')
      .send({ version: 0 })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
  });

  it('keeps both alternative permissions on the escalation binding with an actor-scoped retry key', async () => {
    granted.add('transport.escalation.report');
    domain.mockReturnValue([{ id: resultId }]);
    const idempotency = randomUUID();
    const response = await call(
      'post',
      '/requests/' + requestId + '/escalations',
    )
      .set('Idempotency-Key', idempotency)
      .send({ reason: 'BLOCKED', version: 12 })
      .expect(200);
    expect(response.body.data).toEqual({ id: resultId });
    expect(domain).toHaveBeenCalledOnce();
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('hospitalflow_transport.escalate('),
      hospitalId,
      requestId,
      'BLOCKED',
      12,
      idempotency,
    );
  });
});
