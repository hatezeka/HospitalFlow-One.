import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('Application profile HTTP boundary', () => {
  let app: INestApplication<App>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  const subject = randomUUID();
  const otherSubject = randomUUID();
  const profileId = randomUUID();
  const otherProfileId = randomUUID();
  const runtimeTransactionAs = vi.fn();
  const isReady = vi.fn();

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const settings = validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL: 'postgresql://127.0.0.1/hospitalflow_profile_test',
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .overrideProvider(DatabaseService)
      .useValue({ runtimeTransactionAs, isReady })
      .compile();
    app = module.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(() => {
    runtimeTransactionAs.mockReset();
    isReady.mockReset();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await provider?.close();
    }
  });

  function ownProfile(identity = subject) {
    return request(app.getHttpServer())
      .get('/identity/profile')
      .set('Authorization', 'Bearer ' + provider.token(identity));
  }

  it('returns the own profile without accepting a subject, role or hospital override', async () => {
    runtimeTransactionAs.mockResolvedValue([
      {
        id: profileId,
        authUserId: subject,
        displayName: 'Own synthetic profile',
        status: 'ACTIVE',
      },
    ]);
    await ownProfile()
      .query({
        userId: otherSubject,
        profileId: otherProfileId,
        role: 'SUPER_ADMIN',
      })
      .set('X-User-Id', otherSubject)
      .set('X-Role', 'hospitalflow_identity_sync')
      .set('X-Hospital-Id', randomUUID())
      .expect('Cache-Control', 'no-store')
      .expect(200, {
        profile: {
          id: profileId,
          displayName: 'Own synthetic profile',
          status: 'ACTIVE',
        },
      });
    expect(runtimeTransactionAs).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: subject, provider: 'supabase' }),
      expect.any(Function),
    );
  });

  it('denies own profile access when no active row is visible and preserves auth/me', async () => {
    runtimeTransactionAs.mockResolvedValue([
      { id: null, displayName: null, status: 'MISSING' },
    ]);
    const response = await ownProfile().expect(403);
    expect(response.body.code).toBe('APPLICATION_PROFILE_MISSING');
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer ' + provider.token(subject))
      .expect(200, { user: { id: subject, email: 'synthetic@example.test' } });
    expect(runtimeTransactionAs).toHaveBeenCalledTimes(1);
  });

  it('does not reuse a previously resolved active profile on another request', async () => {
    runtimeTransactionAs
      .mockResolvedValueOnce([
        {
          id: profileId,
          authUserId: subject,
          displayName: 'Synthetic',
          status: 'ACTIVE',
        },
      ])
      .mockResolvedValueOnce([
        { id: null, displayName: null, status: 'DISABLED' },
      ]);
    const token = provider.token(subject);
    const currentProfile = () =>
      request(app.getHttpServer())
        .get('/identity/profile')
        .set('Authorization', 'Bearer ' + token);
    await currentProfile().expect(200);
    expect((await currentProfile().expect(403)).body.code).toBe(
      'APPLICATION_PROFILE_DISABLED',
    );
    expect(runtimeTransactionAs).toHaveBeenCalledTimes(2);
  });

  it('keeps parallel verified identities separate', async () => {
    runtimeTransactionAs.mockImplementation(({ id }: { id: string }) =>
      Promise.resolve([
        {
          id: id === subject ? profileId : otherProfileId,
          authUserId: id,
          displayName: 'Synthetic',
          status: 'ACTIVE',
        },
      ]),
    );
    const [a, b] = await Promise.all([
      ownProfile(subject).expect(200),
      ownProfile(otherSubject).expect(200),
    ]);
    expect(a.body.profile.id).toBe(profileId);
    expect(b.body.profile.id).toBe(otherProfileId);
  });

  it('rejects missing and invalid authentication before reading a profile', async () => {
    const [header, body] = provider.token(subject).split('.');
    const invalid = [header, body, randomBytes(32).toString('base64url')].join(
      '.',
    );
    await request(app.getHttpServer()).get('/identity/profile').expect(401);
    await request(app.getHttpServer())
      .get('/identity/profile')
      .set('Authorization', 'Bearer ' + invalid)
      .expect(401);
    expect(runtimeTransactionAs).not.toHaveBeenCalled();
  });

  it('has no HTTP route for administrative synchronization or arbitrary profile lookup', async () => {
    const authorization = 'Bearer ' + provider.token(subject);
    await request(app.getHttpServer())
      .post('/identity/sync')
      .set('Authorization', authorization)
      .send({ subject: otherSubject, action: 'provision', role: 'SUPER_ADMIN' })
      .expect(404);
    await request(app.getHttpServer())
      .get('/identity/profile/' + otherProfileId)
      .set('Authorization', authorization)
      .expect(404);
    expect(runtimeTransactionAs).not.toHaveBeenCalled();
  });

  it('returns a bounded safe profile error without changing public liveness or readiness semantics', async () => {
    runtimeTransactionAs.mockRejectedValue(
      new Error('private synthetic database diagnostic'),
    );
    isReady.mockResolvedValue(true).mockResolvedValueOnce(false);
    const response = await ownProfile().expect(503);
    expect(response.body).toEqual({
      statusCode: 503,
      code: 'PROFILE_INFRASTRUCTURE_UNAVAILABLE',
      message: 'Profili nuk mund të verifikohet për momentin.',
    });
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).get('/health/ready').expect(503);
    await request(app.getHttpServer()).get('/health/ready').expect(200);
  });
});
