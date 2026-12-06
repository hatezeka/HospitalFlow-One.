import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { nursingPath } from '../src/modules/nursing/nursing-contracts.js';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('Nursing production HTTP contracts', () => {
  const subject = randomUUID();
  const hospitalId = randomUUID();
  const membershipId = randomUUID();
  const profileId = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const key = randomUUID();
  const granted = new Set<string>();
  const domain =
    vi.fn<(statement: string, ...params: unknown[]) => unknown[]>();
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const sql = 'text' in statement ? statement.text : statement.join(' ');
    if (sql.includes('own_profile_status'))
      return [
        {
          id: profileId,
          displayName: 'Synthetic',
          status: 'ACTIVE',
        },
      ];
    if (sql.includes('own_active_hospital_memberships'))
      return [{ hospitalId, membershipId }];
    if ('text' in statement && sql.includes('has_hospital_permission')) {
      return (statement.values.slice(1) as string[]).map((code) => ({
        code,
        granted: granted.has(code),
      }));
    }
    return domain(sql, ...('text' in statement ? statement.values : params));
  }

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/nursing_http_test',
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
    granted.clear();
    domain.mockReset();
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await provider?.close();
    }
  });

  function signed(method: 'get' | 'post', path: string) {
    return request(app.app.getHttpServer())
      [method](path)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .set('X-Request-Id', requestId)
      .expect('X-Request-Id', requestId)
      .expect('Cache-Control', 'no-store');
  }

  it('documents the eleven Nursing routes with explicit ALL requirements and native command idempotency', () => {
    const document = buildOpenApiDocument(app.app);
    const routes = app.routes.filter(({ path }) =>
      path.startsWith(nursingPath + '/'),
    );
    expect(routes).toHaveLength(11);
    expect(app.routes).toHaveLength(218);
    for (const { path, method, boundary, requirements } of routes) {
      const template = path.replace(/:([A-Za-z]\w*)/g, '{$1}');
      const operation = document.paths[template][method.toLowerCase()];
      expect(boundary).toBe('permission-protected');
      expect(operation['x-authorization'].requirements).toEqual(requirements);
      expect(requirements).toEqual([
        {
          mode: 'ALL',
          codes: expect.arrayContaining(['encounter.read.assigned']),
        },
      ]);
      expect(operation.security).toEqual([{ BearerAuth: [] }]);
      expect(operation.parameters).toContainEqual({
        $ref: '#/components/parameters/HospitalSelection',
      });
      expect(
        operation.parameters.some(
          (item) => '$ref' in item && item.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
    }
  });

  it('requires every professional assignment permission before reading the private description', async () => {
    const path = nursingPath + '/requests/' + requestId + '/assistance';
    granted.add('encounter.read.assigned');
    granted.add('workflow.request.read.assigned');
    granted.add('workflow.task.read.assigned');
    await signed('get', path).expect(403);
    expect(domain).not.toHaveBeenCalled();
    granted.add('workflow.task.execute');
    const data = {
      requestId,
      encounterId: randomUUID(),
      description: 'Synthetic',
    };
    domain.mockReturnValueOnce([data]);
    const response = await signed('get', path).expect(200);
    expect(response.body.data).toEqual(data);
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('read_assigned_patient_assistance'),
      hospitalId,
      requestId,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'get',
      path: nursingPath + '/requests/{requestId}/assistance',
      status: response.status,
      headers: response.headers,
      body: response.body,
    });
  });

  it('rejects invalid inputs and reaches the fixed doctor-review binding with the trusted tenant', async () => {
    const path = nursingPath + '/tasks/' + taskId + '/doctor-review';
    granted.add('encounter.read.assigned');
    granted.add('nursing.review.escalate');
    const body = {
      doctorStaffId: randomUUID(),
      destinationDepartmentId: randomUUID(),
      version: 2,
      reason: 'ASSISTANCE',
    };
    await signed('post', path).send(body).expect(400);
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ ...body, actorId: randomUUID() })
      .expect(400);
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ ...body, version: '2' })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    const id = randomUUID();
    domain.mockReturnValueOnce([{ id }]);
    const response = await signed('post', path)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201)
      .expect('Location', nursingPath + '/reviews/' + id);
    expect(response.body.data).toEqual({ reviewId: id });
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('hospitalflow_coordination.escalate_to_doctor'),
      hospitalId,
      taskId,
      body.doctorStaffId,
      body.destinationDepartmentId,
      body.reason,
      2,
      key,
    );
  });
});
