import { randomUUID } from 'node:crypto';
import {
  Controller,
  Get,
  Inject,
  Post,
  Req,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import {
  ROUTE_AUTHORIZATION_CONTRACTS,
  defineRouteAuthorization,
  routeAuthorizationContracts,
} from '../src/modules/authorization/route-authorization.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { VerifiedIdentity } from '../src/modules/auth/supabase-token-verifier.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { HospitalContextModule } from '../src/modules/hospital-context/hospital-context.module.js';
import { HospitalContextService } from '../src/modules/hospital-context/hospital-context.service.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

const probe = vi.fn();

@Controller('hospitals')
class HospitalProbeController {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  @Get('test-probe')
  current(@Req() req: Request) {
    probe();
    return this.contexts.current(req);
  }

  @Post('test-probe')
  posted(@Req() req: Request) {
    return this.current(req);
  }
}

describe('hospital context HTTP boundary', () => {
  const alice = randomUUID();
  const bob = randomUUID();
  const noMembership = randomUUID();
  const disabled = randomUUID();
  const noProfile = randomUUID();
  const aliceProfile = randomUUID();
  const bobProfile = randomUUID();
  const hospitalA = randomUUID();
  const hospitalB = randomUUID();
  const hospitalC = randomUUID();
  const inactiveHospital = randomUUID();
  const suspendedHospital = randomUUID();
  const revokedHospital = randomUUID();
  const aliceA = { hospitalId: hospitalA, membershipId: randomUUID() };
  const aliceB = { hospitalId: hospitalB, membershipId: randomUUID() };
  const bobC = { hospitalId: hospitalC, membershipId: randomUUID() };
  const runtimeTransactionAs = vi.fn();
  let app: INestApplication<App>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;

  const active = (id: string) => ({
    id,
    displayName: 'Synthetic',
    status: 'ACTIVE',
  });
  const profiles = new Map<
    string,
    { id: string | null; displayName: string | null; status: string }
  >([
    [alice, active(aliceProfile)],
    [bob, active(bobProfile)],
    [noMembership, active(randomUUID())],
    [disabled, { id: null, displayName: null, status: 'DISABLED' }],
  ]);
  const visible = new Map<
    string,
    Array<{ hospitalId: string; membershipId: string }>
  >([
    [
      aliceProfile,
      [aliceA, aliceB].sort((a, b) => a.hospitalId.localeCompare(b.hospitalId)),
    ],
    [bobProfile, [bobC]],
  ]);

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const settings = validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL:
        'postgresql://127.0.0.1/hospitalflow_context_http_test',
    });
    const testing = await Test.createTestingModule({
      imports: [AppModule, HospitalContextModule],
      controllers: [HospitalProbeController],
    })
      .overrideProvider(ROUTE_AUTHORIZATION_CONTRACTS)
      .useValue([
        ...routeAuthorizationContracts,
        defineRouteAuthorization(
          HospitalProbeController,
          'current',
          'hospital-context',
        ),
        defineRouteAuthorization(
          HospitalProbeController,
          'posted',
          'hospital-context',
        ),
      ])
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .overrideProvider(DatabaseService)
      .useValue({ runtimeTransactionAs, isReady: () => Promise.resolve(true) })
      .compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(() => {
    probe.mockClear();
    runtimeTransactionAs
      .mockReset()
      .mockImplementation(
        (
          { id }: VerifiedIdentity,
          work: (tx: { $queryRaw: typeof query }) => Promise<unknown>,
        ) => {
          function query(
            sql: TemplateStringsArray,
            hospitalId?: string | null,
          ) {
            const joined = sql.join(' ');
            if (joined.includes('own_profile_status')) {
              return Promise.resolve([
                profiles.get(id) ?? {
                  id: null,
                  displayName: null,
                  status: 'MISSING',
                },
              ]);
            }
            if (
              joined.includes(
                'hospitalflow_iam.own_active_hospital_memberships',
              )
            ) {
              return Promise.resolve(
                (visible.get(profiles.get(id)?.id ?? '') ?? []).filter(
                  (view) =>
                    hospitalId == null || view.hospitalId === hospitalId,
                ),
              );
            }
            throw new Error('Unexpected fixture query');
          }
          return work({ $queryRaw: query });
        },
      );
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await provider?.close();
    }
  });

  function get(path: string, subject: string = alice, hospital?: string) {
    const response = request(app.getHttpServer())
      .get(path)
      .auth(provider.token(subject), { type: 'bearer' });
    return hospital ? response.set('X-Hospital-Id', hospital) : response;
  }

  it('discovers only own eligible memberships and verifies an explicitly selected context', async () => {
    await get('/identity/hospitals')
      .expect('Cache-Control', 'no-store')
      .expect(200, { hospitals: visible.get(aliceProfile) });
    await get('/hospitals/context', alice, hospitalA.toUpperCase())
      .expect('Cache-Control', 'no-store')
      .expect(200, { context: aliceA });
    expect(runtimeTransactionAs).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: alice, provider: 'supabase' }),
      expect.any(Function),
      'RepeatableRead',
    );
  });

  it('switches explicitly between multiple authorized hospitals with the same token', async () => {
    const credential = provider.token(alice);
    for (const expected of [aliceA, aliceB, aliceA]) {
      await request(app.getHttpServer())
        .get('/hospitals/context')
        .auth(credential, { type: 'bearer' })
        .set('X-Hospital-Id', expected.hospitalId)
        .expect(200, { context: expected });
    }
  });

  it.each([
    [noProfile, 'APPLICATION_PROFILE_MISSING'],
    [disabled, 'APPLICATION_PROFILE_DISABLED'],
    [noMembership, 'HOSPITAL_ACCESS_DENIED'],
  ])(
    'denies selection without an eligible profile and membership (%#)',
    async (id, code) => {
      const response = await get('/hospitals/test-probe', id, hospitalA).expect(
        403,
      );
      expect(response.body.code).toBe(code);
      expect(probe).not.toHaveBeenCalled();
    },
  );

  it('returns a minimal empty list for an active profile with no eligible membership', async () => {
    await get('/identity/hospitals', noMembership).expect(200, {
      hospitals: [],
    });
  });

  it.each([
    hospitalC,
    inactiveHospital,
    suspendedHospital,
    revokedHospital,
    randomUUID(),
  ])(
    'gives the same denial for ineligible or unknown hospital contexts (%#)',
    async (hospital) => {
      const response = await get(
        '/hospitals/test-probe',
        alice,
        hospital,
      ).expect(403);
      expect(response.body).toEqual({
        statusCode: 403,
        code: 'HOSPITAL_ACCESS_DENIED',
        message: expect.any(String),
      });
      expect(probe).not.toHaveBeenCalled();
    },
  );

  it('ignores client subject, membership and role claims and keeps the runtime account server-selected', async () => {
    const credential = provider.token(alice, {
      role: 'hospitalflow_identity_sync',
      app_metadata: { role: 'PLATFORM_ADMIN', hospitalId: hospitalC },
    });
    const response = await request(app.getHttpServer())
      .post('/hospitals/test-probe')
      .auth(credential, { type: 'bearer' })
      .set('X-Hospital-Id', hospitalC)
      .send({
        subject: bob,
        role: 'hospitalflow_notification_worker',
        membershipId: bobC.membershipId,
      })
      .expect(403);
    expect(response.body.code).toBe('HOSPITAL_ACCESS_DENIED');
    expect(runtimeTransactionAs).toHaveBeenCalledWith(
      expect.objectContaining({ id: alice }),
      expect.any(Function),
    );
    expect(probe).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'HOSPITAL_CONTEXT_REQUIRED'],
    ['invalid', 'HOSPITAL_CONTEXT_INVALID'],
    [hospitalA + ',' + hospitalB, 'HOSPITAL_CONTEXT_AMBIGUOUS'],
  ])(
    'rejects invalid selectors before the storage operation (%#)',
    async (hospital, code) => {
      const response = await get(
        '/hospitals/test-probe',
        alice,
        hospital,
      ).expect(400);
      expect(response.body.code).toBe(code);
      expect(runtimeTransactionAs).not.toHaveBeenCalled();
      expect(probe).not.toHaveBeenCalled();
    },
  );

  it('rejects duplicate physical headers and conflicting body or query selectors', async () => {
    const credential = provider.token(alice);
    const server = request(app.getHttpServer());
    const duplicate = await server
      .get('/hospitals/test-probe')
      .auth(credential, { type: 'bearer' })
      .set({ 'X-Hospital-Id': [hospitalA, hospitalA] })
      .expect(400);
    expect(duplicate.body.code).toBe('HOSPITAL_CONTEXT_AMBIGUOUS');
    const query = await get(
      '/hospitals/test-probe?hospital_id=' + hospitalB,
      alice,
      hospitalA,
    ).expect(400);
    expect(query.body.code).toBe('HOSPITAL_CONTEXT_AMBIGUOUS');
    const body = await server
      .post('/hospitals/test-probe')
      .auth(credential, { type: 'bearer' })
      .set('X-Hospital-Id', hospitalA)
      .send({ hospitalId: hospitalB })
      .expect(400);
    expect(body.body.code).toBe('HOSPITAL_CONTEXT_AMBIGUOUS');
    expect(runtimeTransactionAs).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
  });

  it('keeps the public and authentication-only route contracts', async () => {
    const server = request(app.getHttpServer());
    await server.get('/').expect(200);
    await server.get('/health').expect(200);
    await server.get('/health/ready').expect(200);
    await get('/auth/me').expect(200, {
      user: { id: alice, email: 'synthetic@example.test' },
    });
    await get('/identity/profile').expect(200, {
      profile: active(aliceProfile),
    });
    await server.get('/identity/hospitals').expect(401);
    await server.get('/hospitals/test-probe').expect(401);
    expect(probe).not.toHaveBeenCalled();
  });

  it('denies unavailable storage without invoking the protected operation or exposing diagnostics', async () => {
    runtimeTransactionAs.mockRejectedValue(
      new Error('private synthetic SQL and connection diagnostic'),
    );
    const response = await get(
      '/hospitals/test-probe',
      alice,
      hospitalA,
    ).expect(503);
    expect(response.body).toMatchObject({
      statusCode: 503,
      code: 'HOSPITAL_CONTEXT_UNAVAILABLE',
    });
    expect(response.text).not.toContain('private synthetic');
    expect(probe).not.toHaveBeenCalled();
  });

  it('keeps parallel subjects and selected hospitals isolated', async () => {
    await Promise.all([
      get('/hospitals/context', alice, hospitalB).expect(200, {
        context: aliceB,
      }),
      get('/hospitals/context', bob, hospitalC).expect(200, { context: bobC }),
      get('/hospitals/context', bob, hospitalB).expect(403),
      get('/identity/hospitals', bob).expect(200, { hospitals: [bobC] }),
    ]);
  });
});
