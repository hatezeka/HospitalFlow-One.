import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import type { VerifiedIdentity } from '../src/modules/auth/supabase-token-verifier.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { contextualTestingModule } from './support/contextual-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('Contextual authorization inputs and safe responses over HTTP', () => {
  const subject = randomUUID();
  const hospitalId = randomUUID();
  const profileId = randomUUID();
  const membershipId = randomUUID();
  const requestId = randomUUID();
  const taskId = randomUUID();
  const patientId = randomUUID();
  const protectedQuery =
    vi.fn<(sql: string, ...values: unknown[]) => unknown>();
  const permission = vi.fn<(code: string) => boolean>();
  let app: INestApplication<App>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...values: unknown[]
  ) {
    const text = 'text' in statement ? statement.text : statement.join(' ');
    if (text.includes('own_profile_status')) {
      return [
        { id: profileId, displayName: 'Synthetic context', status: 'ACTIVE' },
      ];
    }
    if (text.includes('own_active_hospital_memberships')) {
      return values[0] === hospitalId ? [{ hospitalId, membershipId }] : [];
    }
    if ('values' in statement && text.includes('has_hospital_permission')) {
      const [, ...codes] = statement.values as [string, ...string[]];
      return codes.map((code) => ({ code, granted: permission(code) }));
    }
    return protectedQuery(text, ...values);
  }

  const runtimeTransactionAs = vi.fn(
    async (
      _identity: VerifiedIdentity,
      work: (tx: { $queryRaw: typeof query }) => Promise<unknown>,
    ) => work({ $queryRaw: query }),
  );

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const testing = await contextualTestingModule()
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL:
            'postgresql://127.0.0.1/hospitalflow_p0305_http_test',
        }),
      })
      .overrideProvider(DatabaseService)
      .useValue({ runtimeTransactionAs, isReady: () => Promise.resolve(true) })
      .compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(() => {
    protectedQuery.mockReset();
    permission.mockReset().mockReturnValue(true);
    runtimeTransactionAs.mockClear();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await provider?.close();
    }
  });

  const get = (suffix: string, site = hospitalId) =>
    request(app.getHttpServer())
      .get('/hospitals/context-probe/' + suffix)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', site);

  it('validates authentication, hospital context and identifiers before resource SQL', async () => {
    const path = 'patients/' + patientId;
    await request(app.getHttpServer())
      .get('/hospitals/context-probe/' + path)
      .expect(401);
    await get(path, randomUUID()).expect(403);
    await get(path + '?hospitalId=' + randomUUID()).expect(400);
    await get('patients/invalid').expect(400);
    expect(protectedQuery).not.toHaveBeenCalled();
  });

  it('denies the request before querying the resource when the operation permission is absent', async () => {
    permission.mockReturnValue(false);
    const response = await get('patients/' + patientId).expect(403);
    expect(response.body).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(protectedQuery).not.toHaveBeenCalled();
  });

  it('binds the authorized runtime query to the verified hospital and the normalized resource key', async () => {
    protectedQuery.mockReturnValueOnce([{ patientId }]);
    await get('patients/' + patientId.toUpperCase()).expect(200, { patientId });
    expect(protectedQuery).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        'FROM hospitalflow_care.own_verified_patient_context(',
      ),
      hospitalId,
      patientId,
    );
  });

  it('gives filtered rows and contextual SQL denials the same response without database details', async () => {
    protectedQuery.mockReturnValueOnce([]);
    const filtered = await get('patients/' + patientId).expect(404);
    protectedQuery.mockImplementationOnce(() => {
      throw Object.assign(new Error('synthetic internal relationship'), {
        code: 'P2010',
        meta: { driverAdapterError: { cause: { originalCode: '42501' } } },
      });
    });
    await get('patients/' + patientId).expect(404, filtered.body);
    expect(filtered.body).toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(filtered.text).not.toContain('synthetic internal relationship');
  });

  it('preserves a sanitized infrastructure error instead of converting it to an authorization denial', async () => {
    protectedQuery.mockImplementationOnce(() => {
      throw Object.assign(new Error('synthetic connection detail'), {
        code: '08006',
      });
    });
    const response = await get('patients/' + patientId).expect(503);
    expect(response.body).toMatchObject({
      code: 'HOSPITAL_CONTEXT_UNAVAILABLE',
    });
    expect(response.text).not.toContain('synthetic connection detail');
  });

  it('keeps the mutation selected by trusted code and validates version and retry key before SQL', async () => {
    const path =
      '/hospitals/context-probe/requests/' +
      requestId +
      '/tasks/' +
      taskId +
      '/start';
    const start = () =>
      request(app.getHttpServer())
        .post(path)
        .auth(provider.token(subject), { type: 'bearer' })
        .set('X-Hospital-Id', hospitalId);
    const retryKey = randomUUID();
    await start().send({ version: '2', retryKey }).expect(400);
    await start()
      .send({ version: 2, retryKey: ['invalid', retryKey] })
      .expect(400);
    expect(protectedQuery).not.toHaveBeenCalled();
    protectedQuery.mockReturnValueOnce([{ taskId }]);
    await start()
      .send({ version: 2, retryKey, action: 'COMPLETE', subject: randomUUID() })
      .expect(200, { taskId });
    expect(protectedQuery).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("'START'::text"),
      2,
      retryKey,
      hospitalId,
      taskId,
      requestId,
    );
  });

  it('keeps self-access fixed when the caller supplies a professional mode and an alternate subject', async () => {
    protectedQuery.mockReturnValueOnce([]);
    const response = await get(
      'patients/' + patientId + '?mode=professional&subject=' + randomUUID(),
    ).expect(404);
    expect(response.body).toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect(protectedQuery).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        'FROM hospitalflow_care.own_verified_patient_context(',
      ),
      hospitalId,
      patientId,
    );
  });

  it('preserves a safe conflict response when self-access hits a serialization failure', async () => {
    protectedQuery.mockImplementationOnce(() => {
      throw Object.assign(new Error('synthetic serialization detail'), {
        code: 'P2010',
        meta: { driverAdapterError: { cause: { originalCode: '40001' } } },
      });
    });
    const response = await get('patients/' + patientId).expect(409);
    expect(response.body).toMatchObject({
      code: 'HOSPITAL_TRANSACTION_CONFLICT',
    });
    expect(response.text).not.toContain('synthetic serialization detail');
  });

  it('maps a database deadlock to a safe non-cacheable transaction conflict', async () => {
    protectedQuery.mockImplementationOnce(() => {
      throw Object.assign(new Error('synthetic deadlock diagnostic'), {
        code: '40P01',
      });
    });
    const response = await get('patients/' + patientId)
      .expect('Cache-Control', 'no-store')
      .expect(409);
    expect(response.body).toMatchObject({
      code: 'HOSPITAL_TRANSACTION_CONFLICT',
    });
    expect(response.text).not.toContain('synthetic deadlock diagnostic');
  });
});
