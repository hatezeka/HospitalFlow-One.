import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Controller,
  Get,
  Inject,
  Req,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import type { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import type { Prisma } from '../../src/generated/prisma/client.js';
import { requireVerifiedIdentity } from '../../src/modules/auth/supabase-auth.guard.js';
import type { VerifiedIdentity } from '../../src/modules/auth/supabase-token-verifier.js';
import { AuthorizationModule } from '../../src/modules/authorization/authorization.module.js';
import { AuthorizationService } from '../../src/modules/authorization/authorization.service.js';
import {
  permissionCodes,
  type PermissionCode,
} from '../../src/modules/authorization/permission-codes.generated.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../../src/modules/authorization/permission-requirements.js';
import {
  DatabaseService,
  RuntimeTransactionReadOnly,
} from '../../src/modules/database/database.service.js';
import { HospitalContextModule } from '../../src/modules/hospital-context/hospital-context.module.js';
import {
  HospitalContextService,
  useHospitalTransaction,
  type HospitalTransaction,
} from '../../src/modules/hospital-context/hospital-context.service.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import { integrationCatalog } from './integration-catalog.js';
import { roles, runPrisma, startPostgres } from './postgres-fixture.js';

const patient = 'patient.record.create';
const workflow = 'workflow.request.create';
const hospitalGate = 'organization.hospital.read';

interface Membership {
  subject: string;
  hospitalId: string;
  membershipId: string;
}

function gate() {
  let release!: () => void;
  const reached = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { reached, release };
}

const handler = vi.fn();
let beforeOperation: (req: Request) => Promise<void>;
let operation: (scope: HospitalTransaction) => Promise<unknown>;

@Controller('hospitals/rbac-probe')
@RequireAllPermissions(hospitalGate)
class RbacProbeController {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  @Get('patient')
  @RequireAllPermissions(patient)
  patient(@Req() req: Request) {
    return this.run(req);
  }

  @Get('workflow')
  @RequireAllPermissions(workflow)
  workflow(@Req() req: Request) {
    return this.run(req);
  }

  @Get('all')
  @RequireAllPermissions(patient, workflow)
  all(@Req() req: Request) {
    return this.run(req);
  }

  @Get('any')
  @RequireAnyPermission(patient, workflow)
  any(@Req() req: Request) {
    return this.run(req);
  }

  @Get('patient-context')
  @RequireAllPermissions('patient.record.read.assigned')
  care(@Req() req: Request) {
    return this.run(req);
  }

  @Get('assignment-context')
  @RequireAllPermissions('workflow.task.read.assigned')
  assignment(@Req() req: Request) {
    return this.run(req);
  }

  private async run(req: Request) {
    handler();
    await beforeOperation(req);
    return this.contexts.execute(req, operation);
  }
}

interface Connection {
  pid: number;
  subject: string | null;
  principal: string;
  isolation: string;
}

async function connection(tx: Prisma.TransactionClient): Promise<Connection> {
  const [row] = await tx.$queryRaw<Connection[]>`
    SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS subject,
      current_user AS principal, current_setting('transaction_isolation') AS isolation
  `;
  return row;
}

describe('RBAC on isolated PostgreSQL 18 with the restricted runtime', () => {
  const timeout = 3600;
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let provider: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let owner: Client;
  let admin: Client;
  let runtime: Client;
  let sync: Client;
  let app: INestApplication<App>;
  let database: DatabaseService;
  let authorization: AuthorizationService;
  let settings: ReturnType<typeof validateConfig>;
  let a: string;
  let b: string;
  let c: string;
  let d: string;
  let receptionist: Membership;
  let cleaner: Membership;
  let roleless: Membership;
  let dual: Membership;

  async function id(sql: string, params: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, params)).rows[0].id;
  }

  function createHospital() {
    return id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic RBAC hospital','UTC') RETURNING id",
      ['RBAC-' + randomUUID().slice(0, 12).toUpperCase()],
    );
  }

  async function createSubject() {
    const subject = randomUUID();
    const result = await sync.query<{ id: string }>(
      "SELECT hospitalflow_iam.provision_verified_profile($1,'Synthetic RBAC profile') AS id",
      [subject],
    );
    return { subject, profileId: result.rows[0].id };
  }

  async function assign(
    actor: Awaited<ReturnType<typeof createSubject>>,
    hospitalId: string,
    roleCodes: string[],
  ): Promise<Membership> {
    const membershipId = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [hospitalId, actor.profileId],
    );
    if (roleCodes.length) {
      const result = await owner.query(
        'INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=ANY($2::text[])',
        [membershipId, roleCodes],
      );
      expect(result.rowCount).toBe(roleCodes.length);
    }
    return { subject: actor.subject, hospitalId, membershipId };
  }

  async function member(hospitalId: string, ...roleCodes: string[]) {
    return assign(await createSubject(), hospitalId, roleCodes);
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0304_test');
    owner = await fixture.connect(roles.migration);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    admin = await fixture.connect('hf_test_admin');
    runtime = await fixture.connect(roles.runtime);
    sync = await fixture.connect(roles.sync);
    a = await createHospital();
    b = await createHospital();
    c = await createHospital();
    d = await createHospital();
    const actor = await createSubject();
    receptionist = await assign(actor, a, ['RECEPTIONIST']);
    cleaner = await assign(actor, b, ['CLEANER']);
    roleless = await assign(actor, c, []);
    dual = await member(a, 'RECEPTIONIST', 'CLEANER');
    provider = await startTlsSyntheticAuthProvider();
    settings = validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
      DATABASE_POOL_MAX: '1',
      DATABASE_TRANSACTION_TIMEOUT_MS: String(timeout),
    });
    const testing = await Test.createTestingModule({
      imports: [AppModule, HospitalContextModule, AuthorizationModule],
      controllers: [RbacProbeController],
    })
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    database = app.get(DatabaseService);
    authorization = app.get(AuthorizationService);
  });

  beforeEach(() => {
    handler.mockClear();
    beforeOperation = () => Promise.resolve();
    operation = (scope) =>
      useHospitalTransaction(
        scope,
        scope.context.hospitalId,
        async (tx, hospitalId) => ({ ...(await connection(tx)), hospitalId }),
      );
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      try {
        await provider?.close();
      } finally {
        await fixture?.stop();
      }
    }
  });

  function get(path: string, credential: string, target: string) {
    return request(app.getHttpServer())
      .get(path)
      .auth(credential, { type: 'bearer' })
      .set('X-Hospital-Id', target);
  }

  function probe(
    path: string,
    actor: Membership,
    credential = provider.token(actor.subject),
  ) {
    return get('/hospitals/rbac-probe/' + path, credential, actor.hospitalId);
  }

  async function capabilities(
    actor: Membership,
    credential = provider.token(actor.subject),
  ) {
    const response = await get(
      '/hospitals/permissions',
      credential,
      actor.hospitalId,
    ).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    return response.body.permissions as PermissionCode[];
  }

  async function revoke(actor: Membership, roleCode = 'RECEPTIONIST') {
    const written = await owner.query(
      `UPDATE hospitalflow_iam.membership_roles a SET revoked_at=statement_timestamp() FROM hospitalflow_iam.roles r
        WHERE a.membership_id=$1 AND a.role_id=r.id AND r.code=$2 AND a.revoked_at IS NULL`,
      [actor.membershipId, roleCode],
    );
    expect(written.rowCount).toBe(1);
  }

  async function removeMapping(roleCode: string, code: PermissionCode) {
    const { rows } = await owner.query<{
      role_id: string;
      permission_id: string;
    }>(
      `DELETE FROM hospitalflow_iam.role_permissions rp USING hospitalflow_iam.roles r, hospitalflow_iam.permissions p
        WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code=$1 AND p.code=$2
        RETURNING rp.role_id,rp.permission_id`,
      [roleCode, code],
    );
    expect(rows).toHaveLength(1);
    return rows[0];
  }

  function restoreMapping(mapping: Awaited<ReturnType<typeof removeMapping>>) {
    return owner.query(
      'INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id) VALUES($1,$2)',
      [mapping.role_id, mapping.permission_id],
    );
  }

  async function register(
    tx: Prisma.TransactionClient,
    hospitalId: string,
    code: string,
  ) {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT hospitalflow_care.register_patient(${hospitalId}::uuid, ${code}) AS id
    `;
    return row.id;
  }

  it('verifies HTTPS identities, active roleless eligibility, and ordinary hospital permission isolation', async () => {
    expect(provider.config.SUPABASE_URL).toMatch(/^https:\/\/127\.0\.0\.1:/);
    const credential = provider.token(receptionist.subject);
    await probe('patient', receptionist, credential).expect(200);
    await probe('workflow', receptionist, credential).expect(403);
    await probe('workflow', cleaner, credential).expect(200);
    await probe('patient', cleaner, credential).expect(403);
    await get('/hospitals/context', credential, c).expect(200);
    expect(await capabilities(roleless, credential)).toEqual([]);
    await probe('patient', roleless, credential).expect(403);
    await get('/hospitals/permissions', credential, d).expect(403);
    await probe('patient', receptionist).expect(200);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('joins effective permissions from multiple active roles and deduplicates shared grants', async () => {
    await probe('all', dual).expect(200);
    await probe('all', receptionist).expect(403);
    await probe('any', receptionist).expect(200);
    await probe('any', cleaner).expect(200);
    await probe('any', roleless).expect(403);
    const actual = await capabilities(dual);
    const expected = (
      await owner.query<{ code: string }>(
        `SELECT DISTINCT p.code FROM hospitalflow_iam.membership_roles a
        JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=a.role_id
        JOIN hospitalflow_iam.permissions p ON p.id=rp.permission_id
        WHERE a.membership_id=$1 AND a.revoked_at IS NULL`,
        [dual.membershipId],
      )
    ).rows.map((row) => row.code);
    expect(actual).toEqual(expected.sort());
    expect(actual.filter((code) => code === hospitalGate)).toHaveLength(1);
  });

  it('rejects unknown codes even when ANY includes a granted permission', async () => {
    operation = (scope) =>
      authorization.check(scope, [
        {
          mode: 'ANY',
          codes: [patient, 'unknown.permission' as PermissionCode],
        },
      ]);
    const response = await probe('patient', receptionist).expect(500);
    expect(response.body.code).toBe('AUTHORIZATION_CONFIGURATION_INVALID');
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [receptionist.subject],
      );
      const denied = await runtime.query(
        "SELECT hospitalflow_iam.has_hospital_permission($1,'unknown.permission') AS allowed",
        [a],
      );
      expect(denied.rows).toEqual([{ allowed: false }]);
    } finally {
      await runtime.query('ROLLBACK');
    }
  });

  it('ignores platform and technical claims on the verified subject and preserves member-only context', async () => {
    const token = provider.token(roleless.subject, {
      role: 'SUPER_ADMIN',
      permissions: [patient, workflow, hospitalGate],
      app_metadata: {
        roles: ['AUDITOR', roles.sync, roles.notificationWorker],
        permissions: [patient],
      },
    });
    expect(await capabilities(roleless, token)).toEqual([]);
    await probe('any', roleless, token).expect(403);
    expect(handler).not.toHaveBeenCalled();
    const platform = await owner.query(`
      SELECT r.code, r.scope, count(rp.permission_id)::int AS mappings
      FROM hospitalflow_iam.roles r LEFT JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=r.id
      WHERE r.code IN ('SUPER_ADMIN','AUDITOR') GROUP BY r.code,r.scope ORDER BY r.code
    `);
    expect(platform.rows).toEqual([
      { code: 'AUDITOR', scope: 'PLATFORM', mappings: 0 },
      { code: 'SUPER_ADMIN', scope: 'PLATFORM', mappings: 0 },
    ]);
  });

  it('preserves the authoritative role catalog, RLS, and the runtime/sync/worker executable boundaries', async () => {
    const catalog = await integrationCatalog(owner);
    expect([...permissionCodes]).toEqual(catalog.permissions.slice().sort());
    expect(catalog.counts).toMatchObject({
      tables: 249,
      rlsTables: 249,
      roles: 23,
      permissions: 340,
      mappings: 778,
      runtime: 557,
      sync: 5,
      worker: 13,
    });
    expect([
      catalog.policies.length,
      catalog.schemas.length,
      catalog.foreignKeys.length,
      catalog.indexes.length,
    ]).toEqual([265, 17, 639, 856]);
    expect(Object.values(catalog.violations).flat()).toEqual([]);
    const attributes = await owner.query(
      `SELECT rolname, rolcanlogin,
      rolbypassrls OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication AS elevated,
      EXISTS (SELECT 1 from pg_auth_members m WHERE r.oid IN (m.member, m.roleid)) AS shares_role
      FROM pg_roles r WHERE rolname = ANY($1::text[]) ORDER BY rolname`,
      [[roles.runtime, roles.sync, roles.notificationWorker, roles.migration]],
    );
    expect(attributes.rows).toEqual(
      [
        roles.migration,
        roles.sync,
        roles.notificationWorker,
        roles.runtime,
      ].map((rolname) => ({
        rolname,
        rolcanlogin: true,
        elevated: false,
        shares_role: false,
      })),
    );
    const forbidden = [
      [
        'SELECT hospitalflow_iam.disable_verified_profile($1::uuid)',
        [roleless.subject],
      ],
      [
        'SELECT hospitalflow_communication.claim_jobs($1::uuid,$2::uuid,1,15)',
        [c, randomUUID()],
      ],
      [
        'UPDATE hospitalflow_iam.role_permissions SET permission_id=permission_id WHERE false',
        [],
      ],
      [
        'UPDATE hospitalflow_iam.membership_roles SET revoked_at=NULL WHERE false',
        [],
      ],
      ['SET ROLE hospitalflow_identity_sync', []],
      ['SET ROLE hospitalflow_notification_worker', []],
    ] as const;
    for (const [sql, parameters] of forbidden) {
      await expect(runtime.query(sql, [...parameters])).rejects.toMatchObject({
        code: '42501',
      });
    }
  });

  it.each([
    [
      'HOSPITAL_ADMIN',
      ['patient.record.read.assigned', 'encounter.lifecycle.manage'],
    ],
    [
      'DEPARTMENT_ADMIN',
      ['patient.record.read.assigned', 'encounter.lifecycle.manage'],
    ],
    ['CLEANER', ['patient.record.read.assigned']],
    ['TRANSPORT_STAFF', ['patient.record.read.assigned']],
    ['MAINTENANCE_STAFF', ['patient.record.read.assigned']],
    [
      'LABORATORY_STAFF',
      ['radiology.report.release', 'pharmacy.stock.release'],
    ],
    ['PHARMACIST', ['radiology.report.release']],
    ['NUTRITION_STAFF', ['nutrition.diet.authorize']],
    [
      'AMBULANCE_DRIVER',
      ['ambulance.clinical.read', 'encounter.lifecycle.manage'],
    ],
  ] as const)(
    'preserves the explicit separation of %s permissions',
    async (role, denied) => {
      const actor = await member(a, role);
      const effective = await capabilities(actor);
      expect(effective).toContain(hospitalGate);
      for (const permission of denied)
        expect(effective).not.toContain(permission);
      expect(effective.some((permission) => /prescri/i.test(permission))).toBe(
        false,
      );
    },
  );

  it('keeps unrelated patient and work assignment invisible despite the correct operation permissions', async () => {
    const physician = await member(a, 'DOCTOR');
    const staff = await member(a, 'CLEANER');
    const patientId = await id(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,'RBAC-PRIVATE') RETURNING id",
      [a],
    );
    const room = await createRoom(a);
    const requestId = await id(
      `INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,room_id)
      SELECT $1,id,$2,$3 FROM hospitalflow_workflow.request_categories WHERE code='CLEANING' RETURNING id`,
      [a, staff.membershipId, room],
    );
    const task = await id(
      "INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code) VALUES($1,$2,'RBAC_TEST') RETURNING id",
      [a, requestId],
    );

    operation = (scope) =>
      useHospitalTransaction(scope, a, async (tx, hospitalId) => ({
        patients:
          await tx.$queryRaw`SELECT id FROM hospitalflow_care.patients WHERE hospital_id=${hospitalId}::uuid AND id=${patientId}::uuid`,
      }));
    await probe('patient-context', physician).expect(200, { patients: [] });
    operation = (scope) =>
      useHospitalTransaction(scope, a, async (tx, hospitalId) => {
        const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
        SELECT hospitalflow_workflow.read_task(${hospitalId}::uuid,${task}::uuid) AS allowed
      `;
        return row;
      });
    await probe('assignment-context', staff).expect(200, { allowed: false });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  async function createRoom(hospitalId: string) {
    const suffix = randomUUID().slice(0, 8).toUpperCase();
    const building = await id(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic') RETURNING id",
      [hospitalId, 'B-' + suffix],
    );
    const floor = await id(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic') RETURNING id",
      [hospitalId, building],
    );
    return id(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'OTHER') RETURNING id",
      [hospitalId, floor, 'R-' + suffix],
    );
  }

  it('denies idempotent replay after a role is revoked, even with the same token and previous projection', async () => {
    const actor = await member(b, 'CLEANER');
    const room = await createRoom(b);
    const key = randomUUID();
    const token = provider.token(actor.subject);
    const work = vi.fn((scope: HospitalTransaction) =>
      useHospitalTransaction(scope, b, async (tx, hospitalId) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT hospitalflow_workflow.create_request(${hospitalId}::uuid,'CLEANING',NULL,NULL,NULL,NULL,${room}::uuid,${key}::uuid) AS id
      `;
        return row;
      }),
    );
    operation = work;
    expect(await capabilities(actor, token)).toContain(workflow);
    const created = await probe('workflow', actor, token).expect(200);
    await probe('workflow', actor, token).expect(200, { id: created.body.id });
    await revoke(actor, 'CLEANER');
    await get('/hospitals/context', token, actor.hospitalId).expect(200);
    await probe('workflow', actor, token).expect(403);
    expect(work).toHaveBeenCalledTimes(2);
    expect(await capabilities(actor, token)).toEqual([]);
  });

  it.each(['role', 'mapping'] as const)(
    'blocks a %s revocation committed between the guard and the operation',
    async (change) => {
      const actor = await member(a, 'RECEPTIONIST', 'CLEANER');
      const passedGuard = gate();
      const proceed = gate();
      const work = vi.fn();
      beforeOperation = async () => {
        passedGuard.release();
        await proceed.reached;
      };
      operation = work;
      const credential = provider.token(actor.subject);
      const pending = probe('all', actor, credential).then((result) => result);
      let mapping: Awaited<ReturnType<typeof removeMapping>> | undefined;
      try {
        expect(
          await Promise.race([
            passedGuard.reached.then(() => 'guard'),
            pending.then((reply) => reply.status),
          ]),
        ).toBe('guard');
        if (change === 'role') await revoke(actor);
        else mapping = await removeMapping('RECEPTIONIST', patient);
        proceed.release();
        const result = await pending;
        expect(result.status).toBe(403);
        expect(result.body.code).toBe('PERMISSION_DENIED');
        expect(work).not.toHaveBeenCalled();
      } finally {
        proceed.release();
        await pending;
        if (mapping) await restoreMapping(mapping);
      }
    },
  );

  async function waitsForLock(pid: number) {
    for (let attempt = 0; attempt < 45; attempt++) {
      const result = await admin.query<{ waiting: boolean }>(
        'SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) AS waiting',
        [pid],
      );
      if (result.rows[0].waiting) return true;
      await delay(20);
    }
    return false;
  }

  it('retains the authorization lock for the second permission until the actual transaction commits', async () => {
    const actor = await member(a, 'RECEPTIONIST', 'CLEANER');
    const authorized = gate();
    const proceed = gate();
    operation = (scope) =>
      useHospitalTransaction(scope, a, async (tx, hospitalId) => {
        authorized.release();
        await proceed.reached;
        return { id: await register(tx, hospitalId, 'RBAC-LINEARIZED') };
      });
    const pending = probe('all', actor).then((result) => result);
    const {
      rows: [{ pid }],
    } = await owner.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    let revocation: ReturnType<typeof removeMapping> | undefined;
    try {
      expect(
        await Promise.race([
          authorized.reached.then(() => 'authorized'),
          pending.then((reply) => reply.status),
        ]),
      ).toBe('authorized');
      revocation = removeMapping('CLEANER', workflow);
      expect(await waitsForLock(pid)).toBe(true);
      proceed.release();
      expect((await pending).status).toBe(200);
      await revocation;
      await probe('all', actor).expect(403);
    } finally {
      proceed.release();
      await pending;
      if (revocation) await restoreMapping(await revocation);
    }
  });

  it.each(['REPEATABLE READ', 'SERIALIZABLE'] as const)(
    'rejects stale multi-permission evaluation under %s',
    async (isolation) => {
      const actor = await member(a, 'RECEPTIONIST', 'CLEANER');
      await runtime.query('BEGIN ISOLATION LEVEL ' + isolation);
      try {
        await runtime.query(
          "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
          [actor.subject],
        );
        await runtime.query('SELECT pg_current_snapshot()');
        await revoke(actor);
        await expect(
          runtime.query(
            `
        SELECT hospitalflow_iam.has_hospital_permission($1,code) FROM unnest($2::text[]) x(code)
      `,
            [a, [workflow, patient]],
          ),
        ).rejects.toMatchObject({ code: '40001' });
      } finally {
        await runtime.query('ROLLBACK');
      }
      await probe('all', actor).expect(403);
    },
  );

  it.each(['suspension', 'revocation', 'profile', 'hospital'] as const)(
    'enforces committed %s on an earlier token and projection',
    async (change) => {
      const site = await createHospital();
      const actor = await member(site, 'RECEPTIONIST');
      const credential = provider.token(actor.subject);
      expect(await capabilities(actor, credential)).toContain(patient);
      await probe('patient', actor, credential).expect(200);
      switch (change) {
        case 'suspension':
        case 'revocation':
          await owner.query(
            'UPDATE hospitalflow_iam.hospital_memberships SET status=$2 WHERE id=$1',
            [
              actor.membershipId,
              change === 'suspension' ? 'SUSPENDED' : 'REVOKED',
            ],
          );
          break;
        case 'profile':
          await sync.query(
            'SELECT hospitalflow_iam.disable_verified_profile($1::uuid)',
            [actor.subject],
          );
          break;
        case 'hospital':
          await owner.query(
            "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
            [site],
          );
          break;
      }
      await probe('patient', actor, credential).expect(403);
      expect(handler).toHaveBeenCalledOnce();
    },
  );

  it('distinguishes a read-only misconfiguration from missing permissions on the actual runtime', async () => {
    let identity!: VerifiedIdentity;
    beforeOperation = (req) => {
      identity = requireVerifiedIdentity(req);
      return Promise.resolve();
    };
    await probe('patient', receptionist).expect(200);
    const readOnly = new URL(settings.databaseUrl);
    readOnly.searchParams.set('options', '-c default_transaction_read_only=on');
    const connection = new DatabaseService({
      settings: { ...settings, databaseUrl: readOnly.href },
    });
    const work = vi.fn();
    try {
      await expect(
        connection.runtimeTransactionAs(identity, work, 'RepeatableRead'),
      ).rejects.toBeInstanceOf(RuntimeTransactionReadOnly);
      expect(work).not.toHaveBeenCalled();
    } finally {
      await connection.onApplicationShutdown();
    }
  });

  it('isolates simultaneous site selections on the same physical pooled connection', async () => {
    const [left, right, other] = await Promise.all([
      probe('patient', receptionist).expect(200),
      probe('workflow', cleaner).expect(200),
      probe('all', dual).expect(200),
    ]);
    const pid = left.body.pid as number;
    expect(left.body).toMatchObject({
      subject: receptionist.subject,
      hospitalId: a,
      principal: roles.runtime,
    });
    expect(right.body).toMatchObject({
      pid,
      subject: cleaner.subject,
      hospitalId: b,
    });
    expect(other.body).toMatchObject({
      pid,
      subject: dual.subject,
      hospitalId: a,
    });
    expect(await database.transaction(connection)).toMatchObject({
      pid,
      subject: null,
    });
  });

  it.each(['commit', 'rollback', 'timeout'] as const)(
    'keeps data and audit atomic with clean pooled identity after %s',
    async (result) => {
      const code = 'RBAC-' + randomUUID().slice(0, 12).toUpperCase();
      let pid!: number;
      let patientId!: string;
      operation = (scope) =>
        useHospitalTransaction(scope, a, async (tx, hospitalId) => {
          const active = await connection(tx);
          expect(active).toMatchObject({
            subject: receptionist.subject,
            principal: roles.runtime,
            isolation: 'repeatable read',
          });
          pid = active.pid;
          patientId = await register(tx, hospitalId, code);
          if (result === 'rollback')
            throw new Error('synthetic private rollback');
          if (result === 'timeout') {
            await delay(timeout + 200);
            await connection(tx);
          }
          return { patientId };
        });
      const status =
        result === 'commit' ? 200 : result === 'rollback' ? 500 : 503;
      await probe('patient', receptionist).expect(status);
      expect(
        (
          await owner.query(
            `
      SELECT EXISTS(SELECT 1 FROM hospitalflow_care.patients WHERE id=$1) AS data,
        EXISTS(SELECT 1 FROM hospitalflow_care.care_events WHERE entity_id=$1 AND actor_auth_user_id=$2) AS audit
    `,
            [patientId, receptionist.subject],
          )
        ).rows,
      ).toEqual([{ data: result === 'commit', audit: result === 'commit' }]);
      expect(await database.transaction(connection)).toMatchObject({
        pid,
        subject: null,
      });
    },
  );
});
