import { randomUUID } from 'node:crypto';
import {
  Controller,
  Get,
  HttpCode,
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
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { Public } from '../src/modules/auth/public-route.js';
import type { VerifiedIdentity } from '../src/modules/auth/supabase-token-verifier.js';
import type { PermissionCode } from '../src/modules/authorization/permission-codes.generated.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../src/modules/authorization/permission-requirements.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { HospitalContextModule } from '../src/modules/hospital-context/hospital-context.module.js';
import {
  HospitalContextService,
  useHospitalTransaction,
} from '../src/modules/hospital-context/hospital-context.service.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

const patient = 'patient.record.create';
const workflow = 'workflow.request.create';
const hospital = 'organization.hospital.read';
const entered = vi.fn();
let afterGuard: () => void;

@RequireAllPermissions(hospital)
@Controller('hospitals/rbac-test')
class PermissionProbe {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  @Post('all')
  @HttpCode(200)
  @RequireAllPermissions(patient, workflow)
  all(@Req() req: Request) {
    return this.execute(req);
  }

  @Get('any')
  @RequireAnyPermission(patient, workflow)
  any(@Req() req: Request) {
    return this.execute(req);
  }

  private execute(req: Request) {
    entered();
    afterGuard();
    return this.contexts.execute(req, (scope) =>
      useHospitalTransaction(
        scope,
        scope.context.hospitalId,
        async (tx, bound) => {
          const [value] = await tx.$queryRaw<
            { hospitalId: string }[]
          >`SELECT ${bound}::uuid AS "hospitalId" /* test operation */`;
          return value;
        },
      ),
    );
  }
}

@Controller('hospitals/rbac-test')
@RequireAllPermissions(hospital)
class UnclassifiedProbe {
  @Get('unclassified')
  run() {
    entered();
  }
}

@Controller('rbac-public-test')
class MisclassifiedPublicProbe {
  @Get()
  @Public()
  @RequireAllPermissions(patient)
  run() {
    entered();
  }
}

describe('permission policy over HTTP with actual Nest guards', () => {
  const subject = randomUUID();
  const second = randomUUID();
  const roleless = randomUUID();
  const disabled = randomUUID();
  const missing = randomUUID();
  const siteA = randomUUID();
  const siteB = randomUUID();
  const siteC = randomUUID();
  const member = (hospitalId: string) => ({
    hospitalId,
    membershipId: randomUUID(),
  });
  const memberships = new Map<string, Array<ReturnType<typeof member>>>([
    [subject, [member(siteA), member(siteB)]],
    [second, [member(siteA)]],
    [roleless, [member(siteC)]],
  ]);
  const profiles = new Map<string, string>(
    [...memberships.keys()].map((id) => [id, randomUUID()]),
  );
  const runtimeTransactionAs = vi.fn();
  const permissionRead = vi.fn();
  const protectedQuery = vi.fn();
  const trace: string[] = [];
  const grants = new Map<string, Set<PermissionCode>>();
  let app: INestApplication<App>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const settings = validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL: 'postgresql://127.0.0.1/hospitalflow_rbac_http_test',
    });
    const testing = await Test.createTestingModule({
      imports: [AppModule, HospitalContextModule],
      controllers: [
        PermissionProbe,
        UnclassifiedProbe,
        MisclassifiedPublicProbe,
      ],
    })
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .overrideProvider(DatabaseService)
      .useValue({ runtimeTransactionAs, isReady: () => Promise.resolve(true) })
      .compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(() => {
    grants.clear();
    grants.set(subject + siteA, new Set([hospital, patient, workflow]));
    grants.set(subject + siteB, new Set([hospital, workflow]));
    grants.set(second + siteA, new Set([hospital, patient]));
    trace.length = 0;
    entered.mockReset().mockImplementation(() => trace.push('controller'));
    protectedQuery.mockReset();
    afterGuard = () => {};
    permissionRead
      .mockReset()
      .mockImplementation(
        (id: string, selected: string, codes: PermissionCode[]) => {
          trace.push('permissions');
          const available = grants.get(id + selected);
          return codes.map((code) => ({
            code,
            granted: available?.has(code) ?? false,
          }));
        },
      );
    runtimeTransactionAs
      .mockReset()
      .mockImplementation(
        (
          { id }: VerifiedIdentity,
          work: (tx: { $queryRaw: typeof query }) => Promise<unknown>,
        ) => {
          const tx = { $queryRaw: query };
          async function query(
            statement: TemplateStringsArray | Prisma.Sql,
            ...values: unknown[]
          ) {
            const text =
              'text' in statement ? statement.text : statement.join(' ');
            if (text.includes('own_profile_status')) {
              trace.push('profile');
              const profileId = profiles.get(id);
              if (id === disabled)
                return [{ id: null, displayName: null, status: 'DISABLED' }];
              if (!profileId)
                return [{ id: null, displayName: null, status: 'MISSING' }];
              return [
                { id: profileId, displayName: 'Synthetic', status: 'ACTIVE' },
              ];
            }
            if (text.includes('own_active_hospital_memberships')) {
              trace.push('membership');
              return (memberships.get(id) ?? []).filter(
                (row) => values[0] == null || row.hospitalId === values[0],
              );
            }
            if (
              'values' in statement &&
              text.includes('has_hospital_permission')
            ) {
              const [selected, ...codes] = statement.values as [
                string,
                ...PermissionCode[],
              ];
              return permissionRead(id, selected, codes, tx);
            }
            if (text.includes('test operation')) {
              trace.push('operation');
              protectedQuery(tx);
              return [{ hospitalId: values[0] }];
            }
            throw new Error('Unexpected synthetic query');
          }
          return work(tx);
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

  function url(
    suffix: string,
    credential?: string,
    selected?: string,
    method: 'get' | 'post' = 'get',
  ) {
    const response = request(app.getHttpServer())[method](suffix);
    if (credential) response.auth(credential, { type: 'bearer' });
    if (selected) response.set('X-Hospital-Id', selected);
    return response;
  }

  function any(id: string, selected: string) {
    return url('/hospitals/rbac-test/any', provider.token(id), selected);
  }

  it('runs authentication, active profile and context before IAM and revalidates on the operation client', async () => {
    await url(
      '/hospitals/rbac-test/all',
      provider.token(subject),
      siteA,
      'post',
    ).expect(200, { hospitalId: siteA });
    expect(trace).toEqual([
      'profile',
      'membership',
      'profile',
      'membership',
      'permissions',
      'controller',
      'profile',
      'membership',
      'permissions',
      'operation',
    ]);
    const [guard, transaction] = permissionRead.mock.calls;
    expect(guard.slice(0, 3)).toEqual([
      subject,
      siteA,
      [hospital, patient, workflow],
    ]);
    expect(transaction.slice(0, 3)).toEqual(guard.slice(0, 3));
    expect(guard[3]).not.toBe(transaction[3]);
    expect(protectedQuery).toHaveBeenCalledExactlyOnceWith(transaction[3]);
    expect(runtimeTransactionAs.mock.calls.map((call) => call[2])).toEqual([
      undefined,
      'RepeatableRead',
      'RepeatableRead',
    ]);
  });

  it('combines controller ALL and method ANY and denies a missing ALL requirement', async () => {
    await any(subject, siteB).expect(200, { hospitalId: siteB });
    await url(
      '/hospitals/rbac-test/all',
      provider.token(subject),
      siteB,
      'post',
    ).expect(403);
    await any(second, siteA).expect(200, { hospitalId: siteA });
    grants.set(subject + siteB, new Set([workflow]));
    await any(subject, siteB).expect(403);
    grants.set(subject + siteA, new Set([hospital]));
    await any(subject, siteA).expect(403);
    expect(entered).toHaveBeenCalledTimes(2);
  });

  it.each([
    [disabled, siteA, 'APPLICATION_PROFILE_DISABLED'],
    [missing, siteA, 'APPLICATION_PROFILE_MISSING'],
    [subject, siteC, 'HOSPITAL_ACCESS_DENIED'],
    [roleless, siteC, 'PERMISSION_DENIED'],
  ])(
    'denies an ineligible actor or missing operation permission (%#)',
    async (actor, selected, code) => {
      const result = await any(actor, selected).expect(403);
      expect(result.body.code).toBe(code);
      expect(entered).not.toHaveBeenCalled();
    },
  );

  it('requires valid authentication and the canonical hospital header before evaluation', async () => {
    await url('/hospitals/rbac-test/any', 'invalid', siteA).expect(401);
    await url('/hospitals/rbac-test/any', provider.token(subject)).expect(400);
    expect(permissionRead).not.toHaveBeenCalled();
    expect(entered).not.toHaveBeenCalled();
  });

  it('ignores untrusted role and permission strings in signed claims, headers and body', async () => {
    const credential = provider.token(roleless, {
      role: 'SUPER_ADMIN',
      permissions: [patient, workflow, hospital],
      app_metadata: {
        role: 'hospitalflow_identity_sync',
        permissions: [patient],
      },
    });
    const response = await url(
      '/hospitals/rbac-test/all',
      credential,
      siteC,
      'post',
    )
      .set('X-Role', 'HOSPITAL_ADMIN')
      .set('X-Permission', patient)
      .send({
        permissions: [patient, workflow],
        role: 'hospitalflow_notification_worker',
      })
      .expect(403);
    expect(response.body.code).toBe('PERMISSION_DENIED');
    expect(entered).not.toHaveBeenCalled();
  });

  it('fails closed for omitted permission metadata and contradictory public metadata', async () => {
    const unclassified = await url(
      '/hospitals/rbac-test/unclassified',
      provider.token(subject),
      siteA,
    ).expect(500);
    const contradictory = await url('/rbac-public-test').expect(500);
    for (const response of [unclassified, contradictory]) {
      expect(response.body.code).toBe('AUTHORIZATION_CONFIGURATION_INVALID');
    }
    expect(permissionRead).not.toHaveBeenCalled();
    expect(entered).not.toHaveBeenCalled();
  });

  it('revalidates independently of a successful guard and a previously issued projection', async () => {
    const credential = provider.token(subject);
    const saved = await url('/hospitals/permissions', credential, siteA).expect(
      200,
    );
    expect(saved.body.permissions).toContain(patient);
    afterGuard = () => {
      grants.delete(subject + siteA);
    };
    const response = await url(
      '/hospitals/rbac-test/all',
      credential,
      siteA,
      'post',
    )
      .send(saved.body)
      .expect(403);
    expect(response.body.code).toBe('PERMISSION_DENIED');
    expect(entered).toHaveBeenCalledOnce();
    expect(protectedQuery).not.toHaveBeenCalled();
  });

  it('reports IAM unavailability without passing diagnostics to the caller or entering the operation', async () => {
    permissionRead.mockImplementation(() => {
      throw new Error('private synthetic SQL connection diagnostic');
    });
    const result = await any(subject, siteA).expect(503);
    expect(result.text).not.toContain('private synthetic');
    expect(entered).not.toHaveBeenCalled();
  });

  it('projects only effective own permissions with no-store and preserves the compatible routes', async () => {
    const subjectToken = provider.token(subject);
    await url('/').expect(200);
    await url('/health').expect(200);
    await url('/health/ready').expect(200);
    await url('/auth/me', subjectToken).expect(200);
    await url('/identity/profile', subjectToken).expect(200);
    await url('/identity/hospitals', subjectToken).expect(200);
    await url('/hospitals/context', provider.token(roleless), siteC).expect(
      200,
    );
    await url('/hospitals/permissions', subjectToken, siteB)
      .expect('Cache-Control', 'no-store')
      .expect(200, { permissions: [hospital, workflow] });
    await url('/hospitals/permissions', provider.token(roleless), siteC).expect(
      200,
      { permissions: [] },
    );
  });

  it('isolates parallel hospital and subject permissions', async () => {
    await Promise.all([
      any(subject, siteB).expect(200, { hospitalId: siteB }),
      any(second, siteA).expect(200, { hospitalId: siteA }),
      any(second, siteB).expect(403),
      any(roleless, siteC).expect(403),
    ]);
    expect(entered).toHaveBeenCalledTimes(2);
  });
});
