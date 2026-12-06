import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { emergencyTeamPath } from '../src/modules/emergency-team/team-contracts.js';
import { startApiTestApp } from './support/api-http.js';
import { emergencyTeamOperations } from './support/emergency-team-operations.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('P13.01 Emergency Team HTTP contracts', () => {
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
      return [
        { id: profile, displayName: 'Synthetic actor', status: 'ACTIVE' },
      ];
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
          TEST_DATABASE_URL:
            'postgresql://127.0.0.1/emergency_team_contract_test',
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
      [method](emergencyTeamPath + suffix)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', selected)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store');
  }

  it('registers exactly 32 permission-protected operations and documents mutation replay headers', () => {
    const document = buildOpenApiDocument(app.app);
    const routes = app.routes.filter(({ controller }) =>
      controller.startsWith('EmergencyTeam'),
    );
    const inventory = routes.map(({ path, method, boundary, requirements }) => {
      const normalized = path.replace(/:(\w+)/g, '{$1}');
      const operation = document.paths[normalized][method.toLowerCase()];
      expect(boundary).toBe('permission-protected');
      expect(operation['x-authorization'].requirements).toEqual(requirements);
      expect(
        operation.parameters.some(
          (p) => '$ref' in p && p.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
      return method + ' ' + normalized;
    });
    expect(routes).toHaveLength(32);
    expect(inventory.sort()).toEqual([...emergencyTeamOperations].sort());
  });

  it('rejects anonymous, foreign-hospital and unprivileged requests before accessing Emergency data', async () => {
    await request(app.app.getHttpServer())
      .get(emergencyTeamPath + '/cases')
      .expect(401);
    await call('get', '/cases', randomUUID()).expect(403);
    await call('get', '/cases').expect(403);
    expect(domain).not.toHaveBeenCalled();
  });

  it('requires versioned reservations, rejects spoofed fields and binds the current hospital', async () => {
    permissions.add('emergency.room.reserve');
    const incomingId = randomUUID();
    const roomId = randomUUID();
    const key = randomUUID();
    const path = '/cases/' + incomingId + '/room-reservations';
    const body = { roomId, version: 0 };
    await call('post', path).send(body).expect(400);
    await call('post', path)
      .set('Idempotency-Key', key)
      .send({ ...body, actorId: randomUUID() })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValue([{ id: resource }]);
    const response = await call('post', path)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_emergency.reserve_receiving_room('),
      hospital,
      incomingId,
      roomId,
      false,
      0,
      key,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: emergencyTeamPath + '/cases/{incomingId}/room-reservations',
      status: response.status,
      body: response.body,
      headers: response.headers,
    });
  });

  it('uses bounded lookahead and rejects moving a signed queue cursor to a resource view', async () => {
    permissions.add('emergency.incoming.read');
    permissions.add('emergency.team.assign');
    const createdAt = '2026-12-06T12:00:00.000Z';
    const row = (incomingId: string) => ({
      data: {
        incomingId,
        hospitalId: hospital,
        departmentId: resource,
        status: 'OFFERED',
        createdAt,
        acknowledgedAt: null,
        version: 0,
      },
      sort_at: createdAt,
      sort_id: incomingId,
    });
    const first = row(randomUUID());
    domain.mockReturnValueOnce([first, row(randomUUID())]);
    const response = await call('get', '/cases')
      .query({ limit: '1' })
      .expect(200);
    const { data, meta } = response.body as {
      data: object[];
      meta: { pagination: { nextCursor: string } };
    };
    expect(data).toEqual([first.data]);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_emergency.list_receiving_cases('),
      hospital,
      null,
      null,
      2,
    );
    await call('get', '/cases/' + first.data.incomingId + '/resources')
      .query({ kind: 'ROOM', cursor: meta.pagination.nextCursor })
      .expect(400);
    expect(domain).toHaveBeenCalledTimes(1);
  });
});
