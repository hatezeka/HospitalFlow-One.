import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { doctorPath } from '../src/modules/doctor-management/doctor-contracts.js';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('Doctor Management production HTTP contracts', () => {
  const subject = randomUUID();
  const hospital = randomUUID();
  const membershipId = randomUUID();
  const profileId = randomUUID();
  const reviewId = randomUUID();
  const responseId = randomUUID();
  const key = randomUUID();
  const correlation = randomUUID();
  const granted = new Set<string>();
  const domain =
    vi.fn<(statement: string, ...params: unknown[]) => unknown[]>();
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const text = 'text' in statement ? statement.text : statement.join(' ');
    if (text.includes('own_profile_status'))
      return [{ id: profileId, displayName: 'Synthetic', status: 'ACTIVE' }];
    if (text.includes('own_active_hospital_memberships')) {
      return params[0] === hospital
        ? [{ hospitalId: hospital, membershipId }]
        : [];
    }
    if ('text' in statement && text.includes('has_hospital_permission')) {
      return (statement.values.slice(1) as string[]).map((code) => ({
        code,
        granted: granted.has(code),
      }));
    }
    return domain(text, ...('text' in statement ? statement.values : params));
  }

  function allow(...codes: string[]) {
    for (const code of ['encounter.read.assigned', ...codes]) granted.add(code);
  }

  function signed(method: 'get' | 'post', path: string, hospitalId = hospital) {
    return request(app.app.getHttpServer())
      [method](doctorPath + path)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store');
  }

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/doctor_http_test',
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
    domain.mockReset();
    granted.clear();
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await provider?.close();
    }
  });

  it('exposes fifteen protected routes and advertises current permissions and native idempotency', () => {
    const routes = app.routes.filter(({ path }) =>
      path.startsWith(doctorPath + '/'),
    );
    const document = buildOpenApiDocument(app.app);
    expect(routes).toHaveLength(15);
    expect(app.routes).toHaveLength(313);
    for (const { path, method, boundary, requirements } of routes) {
      const template = path.replace(/:([A-Za-z]\w*)/g, '{$1}');
      const spec = document.paths[template][method.toLowerCase()];
      expect(boundary).toBe('permission-protected');
      expect(spec.security).toEqual([{ BearerAuth: [] }]);
      expect(spec['x-authorization'].requirements).toEqual(requirements);
      expect(spec.parameters).toContainEqual({
        $ref: '#/components/parameters/HospitalSelection',
      });
      expect(
        spec.parameters.some(
          (p) => '$ref' in p && p.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
    }
  });

  it('rejects anonymous, foreign and role-ineligible reads before returning a profile', async () => {
    await request(app.app.getHttpServer())
      .get(doctorPath + '/me')
      .expect(401);
    allow();
    await signed('get', '/me', randomUUID()).expect(403);
    expect(domain).not.toHaveBeenCalled();
    domain.mockImplementationOnce(() => {
      throw { code: '42501', message: 'Doctor operation denied.' };
    });
    await signed('get', '/me').expect(404);
    const authorized = {
      staffId: randomUUID(),
      staffCode: 'QA-DOCTOR',
      role: 'DOCTOR',
    };
    domain.mockReturnValueOnce([authorized]);
    expect((await signed('get', '/me').expect(200)).body.data).toEqual(
      authorized,
    );
  });

  it('uses the trusted hospital for review actions and rejects caller-supplied assignment identities', async () => {
    const path = '/reviews/' + reviewId + '/accept';
    allow('doctor.review.accept');
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ version: 0 })
      .expect(403);
    allow('workflow.task.accept');
    await signed('post', path).send({ version: 0 }).expect(400);
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ version: 0, assignmentId: randomUUID() })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    const assignmentId = randomUUID();
    domain.mockReturnValueOnce([{ id: assignmentId }]);
    expect(
      (
        await signed('post', path)
          .set('Idempotency-Key', key)
          .send({ version: 0 })
          .expect(200)
      ).body.data,
    ).toEqual({ assignmentId });
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('act_on_doctor_review'),
      hospital,
      reviewId,
      'ACCEPT',
      0,
      key,
    );
  });

  it('submits the first response through the restricted production binding and validates the OpenAPI response', async () => {
    allow('doctor.review.execute', 'doctor.response.create');
    const path = '/reviews/' + reviewId + '/responses';
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ version: 3, outcome: 'ADDITIONAL_INFORMATION_REQUIRED' })
      .expect(400);
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ version: 3, outcome: 'REVIEW_COMPLETED', authorId: subject })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValueOnce([{ id: responseId }]);
    const body = { version: 3, outcome: 'REVIEW_COMPLETED' };
    const result = await signed('post', path)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);
    expect(result.body.data).toEqual({ responseId });
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('submit_doctor_response'),
      hospital,
      reviewId,
      null,
      'REVIEW_COMPLETED',
      3,
      key,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: doctorPath + '/reviews/{reviewId}/responses',
      status: result.status,
      headers: result.headers,
      body: result.body,
    });
  });

  it('requires amendment authority and maps stale effective response conflicts', async () => {
    allow('doctor.review.execute', 'doctor.response.create');
    const path = '/reviews/' + reviewId + '/responses/' + responseId + '/amend';
    const body = { version: 4, outcome: 'NURSING_FOLLOW_UP_REQUIRED' };
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(403);
    allow('doctor.response.amend');
    domain.mockImplementationOnce(() => {
      throw { code: '40001', message: 'Workflow version conflict.' };
    });
    const result = await signed('post', path)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(409);
    expect(result.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('submit_doctor_response'),
      hospital,
      reviewId,
      responseId,
      'NURSING_FOLLOW_UP_REQUIRED',
      4,
      key,
    );
  });

  it('binds clarification authority to the first or amended response mode', async () => {
    allow(
      'doctor.review.execute',
      'doctor.clarification.request',
      'doctor.response.create',
    );
    const path = '/reviews/' + reviewId + '/clarifications';
    await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ version: 8, effectiveResponseId: responseId })
      .expect(403);
    expect(domain).not.toHaveBeenCalled();
    allow('doctor.response.amend');
    const id = randomUUID();
    domain.mockReturnValueOnce([{ id }]);
    const result = await signed('post', path)
      .set('Idempotency-Key', key)
      .send({ version: 8, effectiveResponseId: responseId })
      .expect(200);
    expect(result.body.data).toEqual({ responseId: id });
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('submit_doctor_response'),
      hospital,
      reviewId,
      responseId,
      'ADDITIONAL_INFORMATION_REQUIRED',
      8,
      key,
    );
  });
});
