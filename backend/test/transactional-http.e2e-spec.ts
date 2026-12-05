import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import request from 'supertest';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { ApplicationHttpError } from '../src/http/application-errors.js';
import type { VerifiedIdentity } from '../src/modules/auth/supabase-token-verifier.js';
import { WorkflowContextService } from '../src/modules/contextual-access/workflow-context.service.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { apiTestingModule, startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';
import {
  workflowTransactionPath,
  WorkflowTransactionProbeController,
} from './support/transaction-http.js';

describe('Idempotency-Key on protected mutations', () => {
  const subject = randomUUID();
  const site = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const headerId = randomUUID();
  const key = randomUUID();
  const route =
    workflowTransactionPath +
    '/requests/' +
    requestId +
    '/tasks/' +
    taskId +
    '/start';
  const profile = {
    id: randomUUID(),
    status: 'ACTIVE',
    displayName: 'Synthetic profile',
  };
  const membership = { hospitalId: site, membershipId: randomUUID() };
  const startTask = vi.fn();
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let http: Awaited<ReturnType<typeof startApiTestApp>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const sql = 'text' in statement ? statement.text : statement.join(' ');
    if (sql.includes('own_profile_status')) return [profile];
    if (sql.includes('own_active_hospital_memberships'))
      return params[0] === site ? [membership] : [];
    if ('values' in statement && sql.includes('has_hospital_permission')) {
      const [, ...codes] = statement.values as [string, ...string[]];
      return codes.map((code) => ({ code, granted: true }));
    }
    throw new Error('Unexpected synthetic query.');
  }

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const testing = await apiTestingModule(WorkflowTransactionProbeController)
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL:
            'postgresql://127.0.0.1/hospitalflow_p0403_http_test',
        }),
      })
      .overrideProvider(DatabaseService)
      .useValue({
        runtimeTransactionAs: (
          _identity: VerifiedIdentity,
          work: (tx: { $queryRaw: typeof query }) => Promise<unknown>,
        ) => work({ $queryRaw: query }),
      })
      .overrideProvider(WorkflowContextService)
      .useValue({ startTask })
      .compile();
    http = await startApiTestApp(testing);
  });

  beforeEach(() => {
    startTask.mockReset().mockResolvedValue({ taskId });
  });

  afterAll(async () => {
    try {
      await http?.app.close();
    } finally {
      await provider?.close();
    }
  });

  const post = () =>
    request(http.app.getHttpServer())
      .post(route)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', site)
      .set('X-Request-Id', headerId)
      .expect('Cache-Control', 'no-store');

  it('normalizes a single UUID and keeps request correlation separate', async () => {
    await post()
      .set('Idempotency-Key', key.toUpperCase())
      .send({ version: 3 })
      .expect('X-Request-Id', headerId)
      .expect(200, { data: { taskId }, meta: { requestId: headerId } });
    expect(startTask).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      requestId,
      taskId,
      version: 3,
      retryKey: key,
    });
  });

  it('requires the mutation header even when request correlation is present', async () => {
    await post()
      .send({ version: 3 })
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
        expect(body.meta.requestId).toBe(headerId);
      });
    expect(startTask).not.toHaveBeenCalled();
  });

  it.each([
    '00000000-0000-0000-0000-000000000000',
    'synthetic-invalid-key',
    'x'.repeat(255),
    key + ', ' + key,
  ])(
    'rejects invalid or ambiguous idempotency values (%#)',
    async (invalid) => {
      await post()
        .set('Idempotency-Key', invalid)
        .send({ version: 3 })
        .expect(400)
        .expect(({ body, text }) => {
          expect(body.error.code).toBe('IDEMPOTENCY_KEY_INVALID');
          expect(text).not.toContain(invalid);
        });
      expect(startTask).not.toHaveBeenCalled();
    },
  );

  it('rejects repeated raw headers even when the values agree', async () => {
    const url = new URL(route, await http.app.getUrl());
    const result = await new Promise<{ status?: number; body: string }>(
      (resolve, reject) => {
        const client = httpRequest(
          url,
          {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + provider.token(subject),
              'Content-Type': 'application/json',
              'X-Hospital-Id': site,
              'Idempotency-Key': [key, key],
            },
          },
          (response) => {
            response.setEncoding('utf8');
            let body = '';
            response.on('data', (chunk: string) => {
              body += chunk;
            });
            response.once('end', () =>
              resolve({ status: response.statusCode, body }),
            );
          },
        );
        client.once('error', reject);
        client.end('{"version":3}');
      },
    );
    expect(result.status).toBe(400);
    expect(JSON.parse(result.body).error.code).toBe('IDEMPOTENCY_KEY_INVALID');
    expect(startTask).not.toHaveBeenCalled();
  });

  it('rejects an alternate key location and version coercion', async () => {
    for (const body of [
      { version: 3, retryKey: key },
      { version: '3' },
      { version: -1 },
    ]) {
      await post()
        .set('Idempotency-Key', key)
        .send(body)
        .expect(400)
        .expect(({ body }) =>
          expect(body.error.code).toBe('REQUEST_VALIDATION_FAILED'),
        );
    }
    expect(startTask).not.toHaveBeenCalled();
  });

  it.each([
    ['EXPECTED_VERSION_CONFLICT', 409],
    ['IDEMPOTENCY_CONFLICT', 409],
    ['TRANSACTION_OUTCOME_UNKNOWN', 503],
    ['HOSPITAL_CONTEXT_UNAVAILABLE', 503],
  ] as const)(
    'preserves the structured response for %s',
    async (code, status) => {
      startTask.mockRejectedValueOnce(new ApplicationHttpError(code));
      await post()
        .set('Idempotency-Key', key)
        .send({ version: 3 })
        .expect(status)
        .expect(({ body, text }) => {
          expect(body.error).toEqual({ code, message: expect.any(String) });
          expect(body.meta.requestId).toBe(headerId);
          expect(text).not.toContain(key);
        });
    },
  );
});
