import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import {
  encountersPath,
  patientsPath,
} from '../src/modules/patient-management/patient-contracts.js';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('Production Patient Management HTTP contracts', () => {
  const subject = randomUUID();
  const hospitalId = randomUUID();
  const membershipId = randomUUID();
  const profileId = randomUUID();
  const patientId = randomUUID();
  const encounterId = randomUUID();
  const requestId = randomUUID();
  const granted = new Set<string>();
  const domainQuery = vi.fn<(sql: string, ...params: unknown[]) => unknown[]>();
  let app: Awaited<ReturnType<typeof startApiTestApp>>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const sql = 'text' in statement ? statement.text : statement.join(' ');
    if (sql.includes('own_profile_status'))
      return [
        {
          id: profileId,
          displayName: 'Synthetic Patient HTTP profile',
          status: 'ACTIVE',
        },
      ];
    if (sql.includes('own_active_hospital_memberships'))
      return [{ hospitalId, membershipId }];
    if ('text' in statement && sql.includes('has_hospital_permission')) {
      const codes = statement.values.slice(1) as string[];
      return codes.map((code) => ({ code, granted: granted.has(code) }));
    }
    return domainQuery(sql, ...params);
  }

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/patient_http_test',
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
    domainQuery.mockReset();
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await provider?.close();
    }
  });

  const http = () => request(app.app.getHttpServer());
  const signed = (method: 'get' | 'post' | 'patch', path: string) =>
    http()
      [method](path)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .set('X-Request-Id', requestId)
      .expect('Cache-Control', 'no-store')
      .expect('X-Request-Id', requestId);

  it('documents every Patient and Encounter operation with actual ALL guards and a single native idempotency contract', () => {
    const actual = app.routes.filter(
      ({ path }) =>
        path === patientsPath ||
        path.startsWith(patientsPath + '/') ||
        path.startsWith(encountersPath + '/'),
    );
    expect(actual).toHaveLength(27);
    expect(app.routes).toHaveLength(313);
    const document = buildOpenApiDocument(app.app);
    for (const { path, method, requirements, boundary } of actual) {
      const template = path.replace(/:([A-Za-z]\w*)/g, '{$1}');
      const operation = document.paths[template][method.toLowerCase()];
      expect(boundary).toBe('permission-protected');
      expect(requirements).toHaveLength(1);
      expect(requirements[0].mode).toBe('ALL');
      expect(operation['x-authorization'].requirements).toEqual(requirements);
      expect(operation.security).toEqual([{ BearerAuth: [] }]);
      const headers = operation.parameters.filter(
        (parameter) => '$ref' in parameter,
      );
      expect(headers).toContainEqual({
        $ref: '#/components/parameters/HospitalSelection',
      });
      const nativeIdempotency =
        method === 'POST' && path === patientsPath + '/me/requests';
      expect(
        headers.some(
          (parameter) =>
            parameter.$ref === '#/components/parameters/IdempotencyKey',
        ),
      ).toBe(nativeIdempotency);
    }
  });

  it('documents strict contact PATCH fields and the history response without changing the active list contract', () => {
    const document = buildOpenApiDocument(app.app);
    const base = patientsPath + '/me';
    const patch = document.paths[base + '/contact'].patch;
    const contactPermission = ['identity.membership.read.self', 'patient.contact.manage.self'];
    for (const op of [document.paths[base + '/contact'].get, patch]) {
      expect(op['x-authorization'].requirements).toEqual([{ mode: 'ALL', codes: contactPermission }]);
    }
    expect(patch.requestBody?.content['application/json'].schema).toMatchObject({
      additionalProperties: false,
      required: ['expectedVersion'],
      anyOf: [{ required: ['telephone'] }, { required: ['email'] }],
    });
    expect(patch.responses['409']).toBeDefined();
    const history = document.paths[base + '/encounters/history'].get;
    expect(history['x-authorization'].requirements).toEqual([{
      mode: 'ALL',
      codes: ['identity.membership.read.self', 'encounter.history.read.self'],
    }]);
    for (const path of [base + '/encounters', base + '/encounters/history']) {
      const status = document.paths[path].get.parameters.find(
        (parameter) => 'name' in parameter && parameter.name === 'status',
      );
      expect(status).toMatchObject({
        schema: { enum: path.endsWith('/history')
          ? ['REGISTERED', 'ACTIVE', 'COMPLETED', 'CANCELLED']
          : ['REGISTERED', 'ACTIVE'] },
      });
    }
  });

  it('requires each dedicated contact and history permission before any domain access', async () => {
    granted.add('identity.membership.read.self');
    const base = patientsPath + '/me';
    await signed('get', base + '/contact').expect(403);
    await signed('patch', base + '/contact')
      .send({ expectedVersion: 0, email: null })
      .expect(403);
    await signed('get', base + '/encounters/history').expect(403);
    expect(domainQuery).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid international telephone', { telephone: '004923456789' }],
    ['invalid email', { email: 'synthetic..user@example.test' }],
    ['unsupported property', { contact: null }],
    ['legal identity change', { legalName: 'Synthetic' }],
    ['patient substitution', { patientId }],
    ['account-link substitution', { profileId }],
    ['Supabase identity change', { authEmail: 'synthetic@example.test' }],
    ['missing editable properties', {}],
  ])('rejects %s at the own-contact DTO boundary', async (_label, fields) => {
    granted.add('identity.membership.read.self');
    granted.add('patient.contact.manage.self');
    const path = patientsPath + '/me/contact';
    const response = await signed('patch', path)
      .send({ expectedVersion: 0, ...fields })
      .expect(400);
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'patch', path, status: response.status, headers: response.headers, body: response.body,
    });
    expect(domainQuery).not.toHaveBeenCalled();
  });

  it('authenticates before patient lookup and requires trusted hospital selection', async () => {
    await http()
      .get(patientsPath + '/me')
      .expect(401);
    await http()
      .get(patientsPath + '/me')
      .auth(provider.token(subject), { type: 'bearer' })
      .expect(400);
    expect(domainQuery).not.toHaveBeenCalled();
  });

  it('checks both permissions for staff patient search and both permissions for patient assistance', async () => {
    granted.add('patient.record.read.assigned');
    await signed('get', patientsPath).expect(403);
    granted.add('identity.membership.read.self');
    await signed('post', patientsPath + '/me/requests')
      .send({ encounterId })
      .expect(403);
    expect(domainQuery).not.toHaveBeenCalled();
  });

  it.each([
    [
      'invalid codes',
      'patient.record.create',
      patientsPath,
      { recordCode: 'bad 1' },
    ],
    [
      'link injection',
      'patient.record.create',
      patientsPath,
      { recordCode: 'VALID', profileId },
    ],
    [
      'unsupported encounter types',
      'encounter.create',
      patientsPath + '/' + patientId + '/encounters',
      { encounterCode: 'ENC', type: 'OTHER' },
    ],
    [
      'lifecycle injection',
      'encounter.lifecycle.manage',
      encountersPath + '/' + encounterId + '/activate',
      { status: 'CANCELLED' },
    ],
    [
      'missing expected location',
      'encounter.location.manage',
      encountersPath + '/' + encounterId + '/transfer',
      { bedId: randomUUID() },
    ],
    [
      'unrelated team attributes',
      'care.team.assignment.manage',
      encountersPath + '/' + encounterId + '/care-team',
      { staffId: profileId, kind: 'NURSE', role: 'DOCTOR' },
    ],
  ] as const)(
    'rejects %s before executing a Care command',
    async (_label, permission, path, input) => {
      granted.add(permission);
      const response = await signed('post', path).send(input).expect(400);
      expect(response.body).toMatchObject({
        error: { code: 'REQUEST_VALIDATION_FAILED' },
      });
      expect(domainQuery).not.toHaveBeenCalled();
    },
  );

  it('rejects a missing or invalid idempotency key and rejects client supplied patient and category', async () => {
    granted.add('identity.membership.read.self');
    granted.add('workflow.request.create');
    const path = patientsPath + '/me/requests';
    const missing = await signed('post', path)
      .send({ encounterId })
      .expect(400);
    expect(missing.body).toMatchObject({
      error: { code: 'IDEMPOTENCY_KEY_REQUIRED' },
    });
    const invalid = await signed('post', path)
      .set('Idempotency-Key', 'bad')
      .send({ encounterId })
      .expect(400);
    expect(invalid.body).toMatchObject({
      error: { code: 'IDEMPOTENCY_KEY_INVALID' },
    });
    await signed('post', path)
      .set('Idempotency-Key', randomUUID())
      .send({
        encounterId,
        category: 'CLEANING',
        patientId,
      })
      .expect(400);
    expect(domainQuery).not.toHaveBeenCalled();
  });

  it('uses the static self route and refuses unsupported patient mutation and self clinical routes', async () => {
    granted.add('identity.membership.read.self');
    domainQuery.mockReturnValueOnce([
      { patientId, recordCode: 'PAT-1', identityStatus: 'VERIFIED' },
    ]);
    const response = await signed('get', patientsPath + '/me').expect(200);
    expect(domainQuery).toHaveBeenCalledOnce();
    expect(domainQuery.mock.calls[0][0]).toContain(
      'own_verified_patient_context',
    );
    const validate = createResponseValidator(buildOpenApiDocument(app.app));
    validate({
      method: 'GET',
      path: patientsPath + '/me',
      status: response.status,
      headers: response.headers,
      body: response.body,
    });
    expect(
      app.routes.some(
        ({ path }) =>
          path === patientsPath + '/me/encounters/:encounterId/notes',
      ),
    ).toBe(false);
    await signed(
      'get',
      patientsPath + '/me/encounters/' + encounterId + '/notes',
    ).expect(404);
    await http()
      .patch(patientsPath + '/' + patientId)
      .expect(404);
  });

  it('rejects terminal self filters, foreign identity inputs and invalid assistance descriptions before SQL', async () => {
    const ownEncounters = patientsPath + '/me/encounters';
    await signed('get', ownEncounters).expect(403);
    granted.add('identity.membership.read.self');
    await signed('get', ownEncounters)
      .query({ status: 'COMPLETED' })
      .expect(400);
    await signed('get', ownEncounters).query({ patientId }).expect(400);
    const progress = patientsPath + '/me/requests/' + requestId + '/progress';
    await signed('get', progress).expect(403);
    granted.add('workflow.request.create');
    for (const description of ['   ', 'X'.repeat(501)]) {
      const invalid = await signed('post', patientsPath + '/me/requests')
        .set('Idempotency-Key', randomUUID())
        .send({ encounterId, description })
        .expect(400);
      expect(invalid.body.error.code).toBe('REQUEST_VALIDATION_FAILED');
      expect(invalid.text).not.toContain('X'.repeat(501));
    }
    expect(domainQuery).not.toHaveBeenCalled();
  });

  it('rejects an unknown filter or an invalid bound before the patient search query', async () => {
    granted.add('patient.record.read.assigned');
    granted.add('encounter.read.assigned');
    await signed('get', patientsPath).query({ name: 'Synthetic' }).expect(400);
    await signed('get', patientsPath).query({ limit: '101' }).expect(400);
    expect(domainQuery).not.toHaveBeenCalled();
  });
});
