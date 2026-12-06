import { Body, Controller, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { HospitalApiController } from '../src/http/api-routes.js';
import type { VerifiedIdentity } from '../src/modules/auth/supabase-token-verifier.js';
import { RequireAllPermissions } from '../src/modules/authorization/permission-requirements.js';
import { startTaskPermissions } from '../src/modules/contextual-access/workflow-context.service.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import {
  apiProbePath,
  apiTestingModule,
  startApiTestApp,
} from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

@HospitalApiController('workflow')
class MissingRequestContract {
  @Post('missing-contract')
  @RequireAllPermissions(...startTaskPermissions)
  receive(@Body() body: unknown) {
    return body;
  }
}

@Controller({ path: 'hospitals', version: '2' })
class WrongBusinessVersion {
  @Post('wrong-version')
  @RequireAllPermissions(...startTaskPermissions)
  receive() {
    return {};
  }
}

describe('P04.01 API contracts through the actual HTTP bootstrap', () => {
  const subject = randomUUID();
  const hospitalId = randomUUID();
  const membershipId = randomUUID();
  const profileId = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const targetId = randomUUID();
  const retryKey = randomUUID();
  const profile = {
    id: profileId,
    displayName: 'Synthetic profile',
    status: 'ACTIVE',
  };
  const hospital = { hospitalId, membershipId };
  const values = {
    targetId,
    label: 'Synthetic controls',
    quantity: '999999999999999999.123456',
    day: '2026-10-25',
    zone: 'Europe/Berlin',
    window: {
      startsAt: '2026-10-25T02:30:00+02:00',
      endsAt: '2026-10-25T02:30:00+01:00',
    },
    details: { items: [{ id: taskId, enabled: true }] },
  };
  const operation = vi.fn<(sql: string, ...values: unknown[]) => unknown>();
  const mayUsePermissions = vi.fn<(code: string) => boolean>();
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let http: Awaited<ReturnType<typeof startApiTestApp>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const text = 'text' in statement ? statement.text : statement.join(' ');
    if (text.includes('own_profile_status')) return [profile];
    if (text.includes('own_active_hospital_memberships')) {
      return params[0] === null || params[0] === hospitalId ? [hospital] : [];
    }
    if ('values' in statement && text.includes('has_hospital_permission')) {
      const [, ...codes] = statement.values as [string, ...string[]];
      return codes.map((code) => ({ code, granted: mayUsePermissions(code) }));
    }
    return operation(text, ...params);
  }

  const runtimeTransactionAs = vi.fn(
    async (
      _identity: VerifiedIdentity,
      work: (tx: { $queryRaw: typeof query }) => Promise<unknown>,
    ) => work({ $queryRaw: query }),
  );

  const config = () => ({
    settings: validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL: 'postgresql://127.0.0.1/hospitalflow_p0401_http_test',
      HTTP_BODY_LIMIT_BYTES: '4096',
    }),
  });
  const server = () => request(http.app.getHttpServer());
  const start = (requestKey: string = requestId, taskKey: string = taskId) =>
    server()
      .post(
        apiProbePath +
          '/requests/' +
          requestKey +
          '/tasks/' +
          taskKey +
          '/start',
      )
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId);
  const sample = (query = '') =>
    server()
      .post(apiProbePath + '/values' + query)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId);

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const testing = await apiTestingModule()
      .overrideProvider(AppConfig)
      .useValue(config())
      .overrideProvider(DatabaseService)
      .useValue({ runtimeTransactionAs, isReady: () => Promise.resolve(true) })
      .compile();
    http = await startApiTestApp(testing);
  });

  beforeEach(() => {
    mayUsePermissions
      .mockReset()
      .mockImplementation((code) =>
        startTaskPermissions.some((permission) => permission === code),
      );
    operation
      .mockReset()
      .mockReturnValue([
        { taskId, internalField: 'synthetic-response-detail' },
      ]);
    runtimeTransactionAs.mockClear();
  });

  afterAll(async () => {
    try {
      await http?.app.close();
    } finally {
      await provider?.close();
    }
  });

  it('mounts one URI version under the hospital namespace and inventories the real paths', async () => {
    expect(
      http.routes.filter((route) => route.path.startsWith(apiProbePath + '/')),
    ).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: apiProbePath + '/requests/:requestId/tasks/:taskId/start',
        boundary: 'permission-protected',
        requirements: [{ mode: 'ALL', codes: startTaskPermissions }],
      }),
      expect.objectContaining({
        method: 'POST',
        path: apiProbePath + '/values',
        boundary: 'permission-protected',
      }),
    ]);
    for (const prefix of [
      '/hospitals',
      '/api/hospitals',
      '/api/v2/hospitals',
      '/api/api/v1/hospitals',
      '/v1/hospitals',
    ]) {
      await server()
        .post(prefix + '/workflow/contract-probe/values')
        .send(values)
        .expect(404);
    }
  });

  it('preserves each of the eight production endpoint URLs and response shapes', async () => {
    const get = (path: string) =>
      server()
        .get(path)
        .auth(provider.token(subject), { type: 'bearer' })
        .set('X-Hospital-Id', hospitalId);
    await server().get('/').expect(200).expect('Hello World!');
    await server()
      .get('/health')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toEqual({
          status: 'ok',
          service: 'hospitalflow-one-api',
          timestamp: expect.any(String),
        });
        expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
      });
    await server()
      .get('/health/ready')
      .expect(200, { status: 'ready', database: 'available' });
    await get('/auth/me')
      .expect('Cache-Control', 'no-store')
      .expect(200, { user: { id: subject, email: 'synthetic@example.test' } });
    await get('/identity/profile').expect(200, { profile });
    await get('/identity/hospitals').expect(200, { hospitals: [hospital] });
    await get('/hospitals/context').expect(200, { context: hospital });
    await get('/hospitals/permissions')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual({
          permissions: expect.arrayContaining([...startTaskPermissions]),
        }),
      );
    await server().get('/api/v1/health').expect(404);
    await server().get('/api/auth/me').expect(404);
  });

  it('does not mount versioned test routes when the production controller graph is used', async () => {
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue(config())
      .compile();
    const production = await startApiTestApp(testing);
    try {
      expect(
        production.routes.filter(
          (route) => route.boundary !== 'permission-protected',
        ),
      ).toHaveLength(9);
      for (const suffix of [
        '/values',
        '/requests/' + requestId + '/tasks/' + taskId + '/start',
      ]) {
        await request(production.app.getHttpServer())
          .post(apiProbePath + suffix)
          .send(values)
          .expect(404);
      }
    } finally {
      await production.app.close();
    }
  });

  it.each([MissingRequestContract, WrongBusinessVersion])(
    'rejects an inconsistent versioned route at startup (%s)',
    async (controller) => {
      const testing = await Test.createTestingModule({
        imports: [AppModule],
        controllers: [controller],
      })
        .overrideProvider(AppConfig)
        .useValue(config())
        .compile();
      await expect(startApiTestApp(testing)).rejects.toMatchObject({
        response: { code: 'AUTHORIZATION_CONFIGURATION_INVALID' },
      });
    },
  );

  it('passes only typed arguments and verified identity through the workflow adapter', async () => {
    await start(requestId.toUpperCase(), taskId.toUpperCase())
      .set('X-Role', 'synthetic-ignored')
      .send({ version: 2, retryKey: retryKey.toUpperCase() })
      .expect('Cache-Control', 'no-store')
      .expect(200, { taskId });
    expect(operation).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("'START'::text"),
      2,
      retryKey,
      hospitalId,
      taskId,
      requestId,
    );
    expect(
      runtimeTransactionAs.mock.calls.map(([identity]) => identity.id),
    ).toEqual([subject, subject, subject]);
  });

  it('applies authentication, X-Hospital-Id and RBAC before DTO pipes', async () => {
    const invalid = { version: '2' };
    await start()
      .unset('Authorization')
      .send(invalid)
      .expect('Cache-Control', 'no-store')
      .expect(401);
    await start()
      .set('X-Hospital-Id', 'bad')
      .send(invalid)
      .expect(400)
      .expect(({ body }) =>
        expect(body.error.code).toBe('HOSPITAL_CONTEXT_INVALID'),
      );
    await start()
      .set('X-Hospital-Id', hospitalId + ',' + hospitalId)
      .send(invalid)
      .expect(400);
    await start().set('X-Hospital-Id', randomUUID()).send(invalid).expect(403);
    mayUsePermissions.mockReturnValue(false);
    await start()
      .send(invalid)
      .expect('Cache-Control', 'no-store')
      .expect(403)
      .expect(({ body }) => expect(body.error.code).toBe('PERMISSION_DENIED'));
    expect(operation).not.toHaveBeenCalled();
  });

  it.each([
    'subject',
    'profileId',
    'membershipId',
    'effectiveHospitalMembership',
    'role',
    'permissions',
    'principal',
    'auditActor',
    'verifiedBy',
    'createdAt',
    'status',
    'clinicalAuthority',
    'ownerId',
    'action',
  ])(
    'rejects the unapproved write field %s without running the operation',
    async (key) => {
      const value = 'synthetic-untrusted-field';
      await start()
        .send({ version: 2, retryKey, [key]: value })
        .expect(400)
        .expect(({ body, text }) => {
          expect(body.error).toMatchObject({
            code: 'REQUEST_VALIDATION_FAILED',
          });
          expect(text).not.toContain(value);
        });
      expect(operation).not.toHaveBeenCalled();
    },
  );

  it('keeps the guard authoritative over hospital selection independently of DTO shape', async () => {
    await start()
      .send({ version: 2, retryKey, hospitalId })
      .expect(400)
      .expect(({ body }) =>
        expect(body.error.code).toBe('HOSPITAL_CONTEXT_AMBIGUOUS'),
      );
    await start()
      .query({ hospital_id: hospitalId })
      .send({ version: 2, retryKey })
      .expect(400);
    await start().query({ subject }).send({ version: 2, retryKey }).expect(400);
    expect(operation).not.toHaveBeenCalled();
  });

  it('rejects missing, null, mistyped or invalid Workflow fields and both route IDs', async () => {
    const invalidBodies = [
      {},
      { version: 2 },
      { version: null, retryKey },
      { version: '2', retryKey },
      { version: -1, retryKey },
      { version: 2_147_483_648, retryKey },
      { version: 2, retryKey: '' },
      { version: 2, retryKey: ['duplicate', retryKey] },
    ];
    for (const body of invalidBodies) await start().send(body).expect(400);
    await start().expect(400);
    await start('bad').send({ version: 2, retryKey }).expect(400);
    await start(requestId, 'bad').send({ version: 2, retryKey }).expect(400);
    await start(requestId, '%ZZ')
      .send({ version: 2, retryKey })
      .expect(400)
      .expect(({ body, text }) => {
        expect(body.error.code).toBe('REQUEST_PATH_INVALID');
        expect(text).not.toContain('%ZZ');
      });
    expect(operation).not.toHaveBeenCalled();
  });

  it('validates nested data, rejects ambiguous times and projects UTC, calendar date and precise decimal text', async () => {
    const accepted = { ...values, details: { ...values.details, note: null } };
    await sample(
      '?after=' +
        targetId.toUpperCase() +
        '&includeDetails=false&limit=10&state=ACCEPTED',
    )
      .send(accepted)
      .expect(200, {
        targetId,
        startsAt: '2026-10-25T00:30:00.000Z',
        endsAt: '2026-10-25T01:30:00.000Z',
        day: values.day,
        zone: values.zone,
        quantity: values.quantity,
        details: { note: null },
        filters: {
          after: targetId,
          includeDetails: false,
          limit: 10,
          state: 'ACCEPTED',
        },
      });
    await sample()
      .send(values)
      .expect(200)
      .expect(({ body }) => {
        expect(body.details).toEqual({});
        expect(body.filters).toEqual({});
        expect(body).not.toHaveProperty('internalField');
      });
    for (const window of [
      { ...values.window, startsAt: '2026-10-25T02:30:00' },
      { ...values.window, startsAt: '2026-02-30T02:30:00Z' },
      { startsAt: values.window.endsAt, endsAt: values.window.startsAt },
    ]) {
      await sample()
        .send({ ...values, window })
        .expect(400);
    }
  });

  it('rejects excessive fields, bounded array violations and unexpected nested properties', async () => {
    const item = values.details.items[0];
    const invalid = [
      { targetId: '00000000-0000-0000-0000-000000000000' },
      { label: 'x'.repeat(33) },
      { label: '' },
      { label: null },
      { label: '   ' },
      { quantity: 1.23 },
      { quantity: '1.0000001' },
      { day: '2026-02-29' },
      { zone: '+01:00' },
      { details: null },
      { details: { items: {} } },
      { details: { items: [] } },
      { details: { items: [item, item, item, item] } },
      { details: { items: [{ ...item, enabled: 'false' }] } },
      { details: { items: [{ ...item, id: 'bad' }] } },
      { details: { items: [{ ...item, role: 'untrusted' }] } },
      { details: { items: [item], note: '' } },
    ];
    for (const change of invalid)
      await sample()
        .send({ ...values, ...change })
        .expect(400);
  });

  it.each([
    'limit=1e1',
    'limit=01',
    'limit=101',
    'limit=NaN',
    'limit=1&limit=2',
    'includeDetails=1',
    'includeDetails=FALSE',
    'includeDetails=true&includeDetails=true',
    'after=invalid',
    'state=OTHER',
    'state=ACCEPTED&state=IN_PROGRESS',
    'limit%5B%5D=2',
    'unapproved=sensitive',
  ])(
    'rejects invalid, unexpected or repeated query input %s',
    async (query) => {
      await sample('?' + query)
        .send(values)
        .expect(400)
        .expect(({ body }) =>
          expect(body.error.code).toBe('REQUEST_VALIDATION_FAILED'),
        );
    },
  );

  it('uses the configured request byte limit without hiding duplicate query values', async () => {
    const payload = JSON.stringify({ version: 2, retryKey });
    await start()
      .type('json')
      .send(payload.padEnd(4096, ' '))
      .expect(200, { taskId });
    await start().type('json').send(payload.padEnd(4097, ' ')).expect(413);
    await sample('?limit=5' + '&'.repeat(1001) + 'limit=6')
      .send(values)
      .expect(400);
    expect(operation).toHaveBeenCalledOnce();
  });

  it('rejects dangerous own keys and deeply nested structures before object transformation', async () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const body = JSON.stringify(values).replace(
        '"items":',
        '"' + key + '":{"flag":"submitted"}, "items":',
      );
      await sample()
        .type('json')
        .send(body)
        .expect(400)
        .expect(({ body }) =>
          expect(body.error.code).toBe('REQUEST_VALIDATION_FAILED'),
        );
    }
    await sample('?__proto__=submitted').send(values).expect(400);
    const deeplyNested = '['.repeat(40) + '0' + ']'.repeat(40);
    await sample().type('json').send(deeplyNested).expect(400);
    expect(operation).not.toHaveBeenCalled();
  });

  it('sanitizes malformed and primitive JSON and enforces the configured bytes and media type limits', async () => {
    const correlationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    for (const payload of [
      '{"private":"synthetic-sensitive-data"',
      'null',
      '"synthetic-sensitive-data"',
      '3',
    ]) {
      await start()
        .type('json')
        .send(payload)
        .set('X-Request-Id', correlationId)
        .expect(400)
        .expect('X-Request-Id', correlationId)
        .expect('Cache-Control', 'no-store')
        .expect(({ body, text }) => {
          expect(body.error.code).toBe('REQUEST_BODY_INVALID');
          expect(text).not.toContain(payload);
        });
    }
    await start()
      .type('json')
      .send('[]')
      .expect(400)
      .expect(({ body }) =>
        expect(body.error.code).toBe('REQUEST_VALIDATION_FAILED'),
      );
    await start()
      .send({ version: 2, retryKey, description: 'z'.repeat(4096) })
      .expect(413)
      .expect(({ body }) =>
        expect(body.error.code).toBe('REQUEST_BODY_TOO_LARGE'),
      );
    await start()
      .type('text')
      .send('synthetic-sensitive-data')
      .expect(415)
      .expect(({ body, text }) => {
        expect(body.error.code).toBe('REQUEST_CONTENT_UNSUPPORTED');
        expect(text).not.toContain('synthetic-sensitive-data');
      });
    await start().type('form').send({ version: 2, retryKey }).expect(415);
    await start()
      .type('json')
      .set('Content-Encoding', 'gzip')
      .send(gzipSync(JSON.stringify({ version: 2, retryKey })))
      .expect(415);
    expect(operation).not.toHaveBeenCalled();
  });
});
