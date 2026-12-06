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
import { emergencyHandoverOperations } from './support/emergency-handover-operations.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('P13.02 Emergency receiving handover HTTP contracts', () => {
  const subject = randomUUID();
  const profile = randomUUID();
  const hospital = randomUUID();
  const membershipId = randomUUID();
  const resultId = randomUUID();
  const incomingId = randomUUID();
  const base = '/cases/' + incomingId + '/handover';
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
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          TEST_DATABASE_URL:
            'postgresql://127.0.0.1/emergency_handover_contract_test',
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

  function call(method: 'get' | 'post', path: string, selected = hospital) {
    const correlation = randomUUID();
    return request(app.app.getHttpServer())
      [method](emergencyTeamPath + path)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', selected)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store');
  }

  it('registers seven documented scoped operations and the native two-permission acceptance boundary', () => {
    const doc = buildOpenApiDocument(app.app);
    const routes = app.routes.filter(
      ({ controller }) => controller === 'EmergencyHandoverController',
    );
    expect(routes).toHaveLength(7);
    const actual = routes.map(({ method, path, requirements, boundary }) => {
      const template = path.replace(/:(\w+)/g, '{$1}');
      const operation = doc.paths[template][method.toLowerCase()];
      expect(boundary).toBe('permission-protected');
      expect(operation['x-authorization'].requirements).toEqual(requirements);
      expect(
        operation.parameters.some(
          (p) => '$ref' in p && p.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
      if (template.endsWith('/acceptance'))
        expect(requirements).toEqual([
          {
            mode: 'ALL',
            codes: [
              'emergency.handover.accept',
              'emergency.responsibility.transfer',
            ],
          },
        ]);
      return method + ' ' + template;
    });
    expect(actual.sort()).toEqual([...emergencyHandoverOperations].sort());
  });

  it('rejects anonymous, foreign-hospital and partially authorized clinical acceptance before SQL', async () => {
    await request(app.app.getHttpServer())
      .get(emergencyTeamPath + '/handovers')
      .expect(401);
    await call('get', '/handovers', randomUUID()).expect(403);
    permissions.add('emergency.handover.accept');
    await call('post', base + '/acceptance')
      .set('Idempotency-Key', randomUUID())
      .send({ version: 0, handoverVersion: 1 })
      .expect(403);
    expect(domain).not.toHaveBeenCalled();
  });

  it('validates native review reasons and binds only the trusted context and permitted payload', async () => {
    permissions.add('emergency.handover.review');
    const key = randomUUID();
    const body = {
      version: 2,
      handoverVersion: 1,
      action: 'CLARIFICATION_REQUIRED',
      reason: 'EVIDENCE_INCONSISTENT',
    };
    await call('post', base + '/reviews')
      .send(body)
      .expect(400);
    await call('post', base + '/reviews')
      .set('Idempotency-Key', key)
      .send({ ...body, reason: null })
      .expect(400);
    await call('post', base + '/reviews')
      .set('Idempotency-Key', key)
      .send({ ...body, reviewerStaffId: randomUUID() })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValue([{ id: resultId }]);
    const response = await call('post', base + '/reviews')
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_emergency.review_handover('),
      hospital,
      incomingId,
      body.action,
      body.reason,
      body.handoverVersion,
      body.version,
      key,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: emergencyTeamPath + '/cases/{incomingId}/handover/reviews',
      status: response.status,
      headers: response.headers,
      body: response.body,
    });
  });

  it('binds both versions to a single native transfer call and rejects patient resolution supplied by the client', async () => {
    permissions.add('emergency.handover.accept');
    permissions.add('emergency.responsibility.transfer');
    const key = randomUUID();
    const body = { version: 6, handoverVersion: 2 };
    await call('post', base + '/acceptance')
      .set('Idempotency-Key', key)
      .send({ ...body, patientId: resultId })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValue([{ id: resultId }]);
    const response = await call('post', base + '/acceptance')
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);
    expect(response.body).toMatchObject({ data: { id: resultId } });
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_emergency.accept_handover('),
      hospital,
      incomingId,
      body.handoverVersion,
      body.version,
      key,
    );
  });

  it('bounds review lookahead and rejects the same cursor on a different handover collection', async () => {
    permissions.add('emergency.handover.review');
    const recordedAt = '2026-12-06T12:00:00.000Z';
    const row = (reviewId: string) => ({
      data: {
        reviewId,
        handoverVersion: 1,
        incomingVersion: 2,
        reviewerStaffId: resultId,
        action: 'REVIEWED',
        reason: null,
        recordedAt,
      },
      sort_at: recordedAt,
      sort_id: reviewId,
    });
    domain.mockReturnValueOnce([row(resultId), row(randomUUID())]);
    const result = await call('get', base + '/reviews')
      .query({ limit: '1' })
      .expect(200);
    const { meta } = result.body as {
      meta: { pagination: { nextCursor: string } };
    };
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        'hospitalflow_emergency.list_receiving_handover_reviews(',
      ),
      hospital,
      incomingId,
      null,
      null,
      2,
    );
    await call('get', base + '/revisions')
      .query({ cursor: meta.pagination.nextCursor })
      .expect(400);
    expect(domain).toHaveBeenCalledTimes(1);
  });
});
