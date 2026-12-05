import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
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
import type { Client, QueryResult } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import {
  ROUTE_AUTHORIZATION_CONTRACTS,
  defineRouteAuthorization,
  routeAuthorizationContracts,
} from '../../src/modules/authorization/route-authorization.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import type { Prisma } from '../../src/generated/prisma/client.js';
import { requireVerifiedIdentity } from '../../src/modules/auth/supabase-auth.guard.js';
import type { VerifiedIdentity } from '../../src/modules/auth/supabase-token-verifier.js';
import {
  DatabaseService,
  RuntimePrincipalUnavailable,
} from '../../src/modules/database/database.service.js';
import { HospitalContextModule } from '../../src/modules/hospital-context/hospital-context.module.js';
import {
  HospitalContextService,
  useHospitalTransaction,
  type HospitalTransaction,
} from '../../src/modules/hospital-context/hospital-context.service.js';
import { startSyntheticAuthProvider } from '../support/synthetic-auth-provider.js';
import { integrationCatalog } from './integration-catalog.js';
import {
  identityLifecycleMigration,
  ownHospitalMembershipMigration,
  patientSelfAccessMigration,
  workflowAuthorizedReadsMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

interface Connection {
  pid: number;
  subject: string | null;
  principal: string;
  login: string;
  isolation: string;
  timeout: string;
}

async function connection(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<Connection[]>`
    SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS subject, current_user AS principal,
      session_user AS login, current_setting('transaction_isolation') AS isolation,
      current_setting('statement_timeout') AS timeout
  `;
  return row;
}

function latch() {
  let open!: () => void;
  const ready = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { ready, open };
}

const ownMembership =
  'SELECT hospital_id AS "hospitalId", membership_id AS "membershipId" FROM hospitalflow_iam.own_active_hospital_memberships($1::uuid)';

const probe = vi.fn();
let beforeOperation: (req: Request) => Promise<void>;
let operation: (scope: HospitalTransaction) => Promise<unknown>;

@Controller('hospitals')
class TransactionProbeController {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  @Get('transaction-probe')
  async run(@Req() req: Request) {
    probe();
    await beforeOperation(req);
    return this.contexts.execute(req, operation);
  }
}

describe('hospital context on the restricted PostgreSQL 18 runtime', () => {
  const timeout = 3200;
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let owner: Client;
  let admin: Client;
  let sync: Client;
  let runtime: Client;
  let app: INestApplication<App>;
  let database: DatabaseService;
  let settings: ReturnType<typeof validateConfig>;

  async function createHospital() {
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic hospital','UTC') RETURNING id",
      ['HC-' + randomUUID().slice(0, 12).toUpperCase()],
    );
    return rows[0].id;
  }

  async function createPerson() {
    const subject = randomUUID();
    const { rows } = await sync.query<{ id: string }>(
      "SELECT hospitalflow_iam.provision_verified_profile($1::uuid,'Synthetic profile') AS id",
      [subject],
    );
    return { subject, profileId: rows[0].id };
  }

  async function addMember(
    profileId: string,
    hospitalId: string,
    role: 'RECEPTIONIST' | 'CLEANER' | null,
    status: 'ACTIVE' | 'PENDING' = 'ACTIVE',
  ) {
    const { rows } = await owner.query<{ id: string }>(
      'INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,$3) RETURNING id',
      [hospitalId, profileId, status],
    );
    const membershipId = rows[0].id;
    if (role) {
      await owner.query(
        'INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id,role_scope) SELECT $1,id,scope FROM hospitalflow_iam.roles WHERE code=$2',
        [membershipId, role],
      );
    }
    return { hospitalId, membershipId };
  }

  async function scenario(
    role: 'RECEPTIONIST' | 'CLEANER' | null = 'RECEPTIONIST',
    status: 'ACTIVE' | 'PENDING' = 'ACTIVE',
  ) {
    const person = await createPerson();
    const membership = await addMember(
      person.profileId,
      await createHospital(),
      role,
      status,
    );
    return { ...person, ...membership };
  }

  async function withRuntimeSubject<T>(
    subject: string,
    work: () => Promise<T>,
  ) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [subject],
      );
      return await work();
    } finally {
      await runtime.query('ROLLBACK');
    }
  }

  async function migrationHistory() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }

  async function preservedData() {
    const [row] = (
      await owner.query(`
      SELECT
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM hospitalflow_iam.application_profiles p) AS profiles,
        (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM hospitalflow_iam.hospital_memberships m) AS memberships,
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.membership_id,r.role_id) FROM hospitalflow_iam.membership_roles r) AS roles,
        (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM hospitalflow_iam.authorization_events a) AS authorization,
        (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.auth_user_id) FROM hospitalflow_iam.identity_subject_lifecycle s) AS lifecycle,
        (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM hospitalflow_iam.identity_sync_events e) AS sync_events,
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM hospitalflow_care.patients p) AS patients,
        (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM hospitalflow_care.encounters e) AS encounters,
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM hospitalflow_workflow.service_requests r) AS requests
    `)
    ).rows;
    return row;
  }

  async function seedPreservedRecords(
    actor: Awaited<ReturnType<typeof scenario>>,
  ) {
    const {
      rows: [patient],
    } = await owner.query<{ id: string }>(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,'HC-HISTORICAL') RETURNING id",
      [actor.hospitalId],
    );
    const {
      rows: [staff],
    } = await owner.query<{ id: string }>(
      "INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,'HC-HISTORICAL') RETURNING id",
      [actor.hospitalId, actor.membershipId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,'HC-HISTORICAL','OUTPATIENT')",
      [actor.hospitalId, patient.id, staff.id],
    );
    const {
      rows: [department],
    } = await owner.query<{ id: string }>(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'HC-OPS','Synthetic operations') RETURNING id",
      [actor.hospitalId],
    );
    const request = await owner.query(
      `INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,source_department_id)
        SELECT $1,id,$2,$3 FROM hospitalflow_workflow.request_categories WHERE code='EQUIPMENT_MAINTENANCE'`,
      [actor.hospitalId, actor.membershipId, department.id],
    );
    expect(request.rowCount).toBe(1);
  }

  async function observeMigration19(
    actor: Awaited<ReturnType<typeof scenario>>,
  ) {
    const fixtureState = await owner.query(
      `SELECT m.status AS membership, h.status AS hospital, p.status AS profile,
           (SELECT count(*)::int FROM hospitalflow_iam.membership_roles r WHERE r.membership_id=m.id) AS assignments
        FROM hospitalflow_iam.hospital_memberships m JOIN hospitalflow.hospitals h ON h.id=m.hospital_id
        JOIN hospitalflow_iam.application_profiles p ON p.id=m.profile_id WHERE m.id=$1`,
      [actor.membershipId],
    );
    const legacyQuery = `SELECT hospital_id, id FROM hospitalflow_iam.hospital_memberships
      WHERE profile_id=$1::uuid AND status='ACTIVE' AND ($2::uuid IS NULL OR hospital_id=$2::uuid)`;
    return withRuntimeSubject(actor.subject, async () => {
      const {
        rows: [permissions],
      } = await runtime.query(
        `SELECT current_user AS principal,
          hospitalflow_iam.has_hospital_permission($1,'identity.membership.read') AS any_member,
          hospitalflow_iam.has_hospital_permission($1,'identity.membership.read.self') AS own_member`,
        [actor.hospitalId],
      );
      const { rows: discovered } = await runtime.query(legacyQuery, [
        actor.profileId,
        null,
      ]);
      const { rows: selected } = await runtime.query(legacyQuery, [
        actor.profileId,
        actor.hospitalId,
      ]);
      return {
        fixtureState: fixtureState.rows,
        permissions,
        discovered,
        selected,
      };
    });
  }

  async function upgradeMembershipContext(
    actor: Awaited<ReturnType<typeof scenario>>,
  ) {
    const baseline = await observeMigration19(actor);
    const originalCatalog = await integrationCatalog(owner);
    const originalHistory = await migrationHistory();
    const originalData = await preservedData();
    const ownMembership = await fixture.stageMigrations('own-hospital-membership');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', ownMembership]);
    const upgradedData = await preservedData();
    const upgradedHistory = await migrationHistory();
    const repeated = await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', ownMembership]);
    return {
      baseline,
      originalCatalog,
      originalHistory,
      originalData,
      upgradedData,
      upgradedHistory,
      repeatedHistory: await migrationHistory(),
      repeated: repeated.stdout,
    };
  }

  let alice: Awaited<ReturnType<typeof scenario>>;
  let bob: Awaited<ReturnType<typeof scenario>>;
  let roleless: Awaited<ReturnType<typeof scenario>>;
  let upgrade: Awaited<ReturnType<typeof upgradeMembershipContext>>;
  let other: Awaited<ReturnType<typeof addMember>>;

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0303_test');
    owner = await fixture.connect(roles.migration);
    const baseline = await fixture.stageMigrations('identity-lifecycle');
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      baseline,
    ]);
    admin = await fixture.connect('hf_test_admin');
    sync = await fixture.connect(roles.sync);
    runtime = await fixture.connect(roles.runtime);
    alice = await scenario();
    bob = await scenario();
    roleless = await scenario(null);
    other = await addMember(
      alice.profileId,
      await createHospital(),
      'RECEPTIONIST',
    );
    const historicalActor = await createPerson();
    const historicalMembership = await addMember(
      historicalActor.profileId,
      roleless.hospitalId,
      'RECEPTIONIST',
    );
    await seedPreservedRecords({ ...historicalActor, ...historicalMembership });
    upgrade = await upgradeMembershipContext(roleless);
    // Keep the exact historical IAM, Care and Workflow catalog comparison.
    const baseline22 = await fixture.stageMigrations('workflow-authorized-reads');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', baseline22]);
    provider = await startSyntheticAuthProvider();
    settings = validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
      DATABASE_POOL_MAX: '1',
      DATABASE_TRANSACTION_TIMEOUT_MS: String(timeout),
    });
    const testing = await Test.createTestingModule({
      imports: [AppModule, HospitalContextModule],
      controllers: [TransactionProbeController],
    })
      .overrideProvider(ROUTE_AUTHORIZATION_CONTRACTS)
      .useValue([
        ...routeAuthorizationContracts,
        defineRouteAuthorization(
          TransactionProbeController,
          'run',
          'hospital-context',
        ),
      ])
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    database = app.get(DatabaseService);
  });

  beforeEach(() => {
    probe.mockClear();
    beforeOperation = () => Promise.resolve();
    operation = (scope) =>
      useHospitalTransaction(
        scope,
        scope.context.hospitalId,
        async (tx, hospitalId) => {
          const current = await connection(tx);
          return {
            ...current,
            hospitalId,
            membershipId: scope.context.membershipId,
          };
        },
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

  function get(path: string, credential: string, hospitalId?: string) {
    const response = request(app.getHttpServer())
      .get(path)
      .auth(credential, { type: 'bearer' });
    return hospitalId ? response.set('X-Hospital-Id', hospitalId) : response;
  }

  const view = ({
    hospitalId,
    membershipId,
  }: {
    hospitalId: string;
    membershipId: string;
  }) => ({ hospitalId, membershipId });
  const browser = (actor: { subject: string; hospitalId: string }) =>
    get(
      '/hospitals/transaction-probe',
      provider.token(actor.subject),
      actor.hospitalId,
    );
  const current = (actor: { subject: string; hospitalId: string }) =>
    get('/hospitals/context', provider.token(actor.subject), actor.hospitalId);

  async function cleanConnection(pid: number) {
    const state = await database.transaction(connection);
    expect(state).toMatchObject({
      pid,
      subject: null,
      principal: roles.runtime,
      login: roles.runtime,
      timeout: '0',
    });
    await expect(
      database.transaction(async (tx) => {
        const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
        SELECT hospitalflow_iam.has_hospital_permission(${alice.hospitalId}::uuid,'identity.membership.read.self') AS allowed
      `;
        return row.allowed;
      }),
    ).resolves.toBe(false);
    await expect(
      database.transaction(
        (tx) => tx.$queryRaw`
      SELECT * FROM hospitalflow_iam.own_active_hospital_memberships(NULL::uuid)
    `,
      ),
    ).resolves.toEqual([]);
  }

  async function waitsForLock(pid: number) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const {
        rows: [waiting],
      } = await admin.query<{ active_wait: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted) AS active_wait',
        [pid],
      );
      if (waiting.active_wait) return true;
      await delay(20);
    }
    return false;
  }

  it('discovers only own eligible memberships and supports explicit switching on the actual app', async () => {
    const credential = provider.token(alice.subject);
    const expected = [view(alice), other].sort((a, b) =>
      a.hospitalId.localeCompare(b.hospitalId),
    );
    await get('/identity/hospitals', credential).expect(200, {
      hospitals: expected,
    });
    await get('/identity/hospitals', provider.token(bob.subject)).expect(200, {
      hospitals: [view(bob)],
    });
    for (const membership of [alice, other, alice]) {
      await get('/hospitals/context', credential, membership.hospitalId).expect(
        200,
        { context: view(membership) },
      );
    }
    const error = await get(
      '/hospitals/transaction-probe',
      credential,
      bob.hospitalId,
    ).expect(403);
    expect(error.body.code).toBe('HOSPITAL_ACCESS_DENIED');
    expect(probe).not.toHaveBeenCalled();
  });

  it('reproduces the migration-19 roleless denial and preserves populated data and history through migration 20', async () => {
    expect(upgrade.baseline).toEqual({
      fixtureState: [
        {
          hospital: 'ACTIVE',
          profile: 'ACTIVE',
          membership: 'ACTIVE',
          assignments: 0,
        },
      ],
      permissions: {
        principal: roles.runtime,
        any_member: false,
        own_member: false,
      },
      discovered: [],
      selected: [],
    });
    expect(upgrade.originalHistory).toHaveLength(19);
    expect(upgrade.originalHistory.at(-1)?.migration_name).toBe(
      identityLifecycleMigration,
    );
    expect(upgrade.upgradedHistory.slice(0, 19)).toEqual(
      upgrade.originalHistory,
    );
    expect(upgrade.upgradedHistory).toHaveLength(20);
    expect(upgrade.upgradedHistory.at(-1)?.migration_name).toBe(
      ownHospitalMembershipMigration,
    );
    for (const item of upgrade.upgradedHistory) {
      const source = await readFile(
        'prisma/migrations/' + item.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(source).digest('hex')).toBe(
        item.checksum,
      );
    }
    expect(
      Object.values(upgrade.originalData as Record<string, unknown>).every(
        (rows) => Array.isArray(rows) && rows.length > 0,
      ),
    ).toBe(true);
    expect(upgrade.upgradedData).toEqual(upgrade.originalData);
    expect(upgrade.repeated).toContain('No pending migrations');
    expect(upgrade.repeatedHistory).toEqual(upgrade.upgradedHistory);
  });

  it('discovers and selects only the roleless subject’s own active membership', async () => {
    const credential = provider.token(roleless.subject);
    await get('/identity/profile', credential).expect(200, {
      profile: {
        id: roleless.profileId,
        displayName: 'Synthetic profile',
        status: 'ACTIVE',
      },
    });
    await get('/identity/hospitals', credential).expect(200, {
      hospitals: [view(roleless)],
    });
    await get('/hospitals/context', credential, roleless.hospitalId).expect(
      200,
      { context: view(roleless) },
    );
    await get('/hospitals/context', credential, alice.hospitalId).expect(403);
    await get(
      '/hospitals/context',
      provider.token(bob.subject),
      roleless.hospitalId,
    ).expect(403);
    await withRuntimeSubject(roleless.subject, async () => {
      await expect(runtime.query(ownMembership, [null])).resolves.toMatchObject(
        { rows: [view(roleless)] },
      );
      await expect(
        runtime.query(
          'SELECT id FROM hospitalflow_iam.hospital_memberships WHERE hospital_id=$1',
          [roleless.hospitalId],
        ),
      ).resolves.toMatchObject({ rows: [] });
    });
    await expect(
      runtime.query('SELECT id FROM hospitalflow.hospitals WHERE id=$1', [
        roleless.hospitalId,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('ignores supplied subject, profile and membership identifiers for own discovery and selection', async () => {
    const credential = provider.token(roleless.subject, {
      app_metadata: {
        subject: bob.subject,
        profileId: bob.profileId,
        membershipId: bob.membershipId,
      },
    });
    const alternate = new URLSearchParams({
      subject: bob.subject,
      profileId: bob.profileId,
      membershipId: bob.membershipId,
    });
    await get('/identity/hospitals?' + alternate.toString(), credential).expect(
      200,
      { hospitals: [view(roleless)] },
    );
    await get(
      '/hospitals/context?' + alternate.toString(),
      credential,
      roleless.hospitalId,
    ).expect(200, { context: view(roleless) });
    await get(
      '/hospitals/context?' + alternate.toString(),
      credential,
      bob.hospitalId,
    ).expect(403);
  });

  it('requires an actual membership for a profile without roles', async () => {
    const { subject } = await createPerson();
    const credential = provider.token(subject);
    await get('/identity/hospitals', credential).expect(200, { hospitals: [] });
    await get('/hospitals/context', credential, roleless.hospitalId).expect(
      403,
    );
  });

  it('leaves patient, clinical, IAM, organization, workflow, audit and technical operations denied for a roleless context', async () => {
    await current(roleless).expect(200, { context: view(roleless) });
    await withRuntimeSubject(roleless.subject, async () => {
      for (const relation of [
        'hospitalflow_care.patients',
        'hospitalflow_care.encounters',
        'hospitalflow_org.departments',
      ]) {
        await expect(
          runtime.query(
            'SELECT id FROM ' + relation + ' WHERE hospital_id=$1',
            [roleless.hospitalId],
          ),
        ).resolves.toMatchObject({ rows: [] });
      }
    });
    const denied = [
      [
        "SELECT hospitalflow_care.register_patient($1,'HC-DENIED')",
        [roleless.hospitalId],
      ],
      [
        "SELECT hospitalflow_iam.set_membership_role($1,'HOSPITAL_ADMIN',true)",
        [roleless.membershipId],
      ],
      [
        'UPDATE hospitalflow_iam.role_permissions SET permission_id=permission_id WHERE false',
        [],
      ],
      [
        "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'HC-DENIED','Synthetic denied department')",
        [roleless.hospitalId],
      ],
      [
        "SELECT hospitalflow_workflow.create_request($1,'PATIENT_ASSISTANCE',NULL,NULL,NULL,NULL,NULL,$2)",
        [roleless.hospitalId, randomUUID()],
      ],
      [
        "SELECT * FROM hospitalflow_communication.read_audit($1,'SECURITY',NULL,NULL,NULL,1)",
        [roleless.hospitalId],
      ],
      [
        "SELECT hospitalflow_iam.provision_verified_profile($1,'Synthetic denied provision')",
        [randomUUID()],
      ],
      [
        'SELECT hospitalflow_communication.claim_jobs($1,$2,1,30)',
        [roleless.hospitalId, randomUUID()],
      ],
    ] as const;
    for (const [sql, parameters] of denied) {
      await withRuntimeSubject(roleless.subject, async () => {
        await expect(runtime.query(sql, [...parameters])).rejects.toMatchObject(
          { code: '42501' },
        );
      });
    }
    operation = (scope) =>
      useHospitalTransaction(scope, roleless.hospitalId, (tx, hospitalId) =>
        register(tx, hospitalId, 'HC-DENIED'),
      );
    const response = await browser(roleless).expect(403);
    expect(response.body.code).toBe('HOSPITAL_ACCESS_DENIED');
    expect(probe).toHaveBeenCalledOnce();
    const { rows } = await owner.query(
      'SELECT count(*)::int AS count FROM hospitalflow_iam.membership_roles WHERE membership_id=$1',
      [roleless.membershipId],
    );
    expect(rows).toEqual([{ count: 0 }]);
  });

  it('revokes a previously returned roleless membership before context establishment', async () => {
    const actor = await scenario(null);
    const credential = provider.token(actor.subject);
    await get('/identity/hospitals', credential).expect(200, {
      hospitals: [view(actor)],
    });
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [actor.membershipId],
    );
    const response = await get(
      '/hospitals/context',
      credential,
      actor.hospitalId,
    ).expect(403);
    expect(response.body.code).toBe('HOSPITAL_ACCESS_DENIED');
    await get('/identity/hospitals', credential).expect(200, { hospitals: [] });
  });

  it('denies a pending membership even with a role assignment', async () => {
    const actor = await scenario('RECEPTIONIST', 'PENDING');
    await get('/identity/hospitals', provider.token(actor.subject)).expect(
      200,
      { hospitals: [] },
    );
    await browser(actor).expect(403);
    expect(probe).not.toHaveBeenCalled();
  });

  it.each(['suspension', 'revocation', 'hospital', 'profile', 'role'] as const)(
    'enforces committed %s on a token and membership list that previously worked',
    async (change) => {
      const actor = await scenario();
      const credential = provider.token(actor.subject);
      const discover = () => get('/identity/hospitals', credential);
      const select = () =>
        get('/hospitals/context', credential, actor.hospitalId);
      await discover().expect(200, { hospitals: [view(actor)] });
      await select().expect(200, { context: view(actor) });
      const memberStatus = change === 'suspension' ? 'SUSPENDED' : 'REVOKED';
      switch (change) {
        case 'suspension':
        case 'revocation':
          await owner.query(
            'UPDATE hospitalflow_iam.hospital_memberships SET status=$2 WHERE id=$1',
            [actor.membershipId, memberStatus],
          );
          break;
        case 'hospital':
          await owner.query(
            "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
            [actor.hospitalId],
          );
          break;
        case 'profile':
          await sync.query(
            'SELECT hospitalflow_iam.disable_verified_profile($1::uuid)',
            [actor.subject],
          );
          break;
        case 'role':
          await owner.query(
            'UPDATE hospitalflow_iam.membership_roles SET revoked_at=statement_timestamp() WHERE membership_id=$1',
            [actor.membershipId],
          );
          break;
      }
      if (change === 'role') {
        await discover().expect(200, { hospitals: [view(actor)] });
        await select().expect(200, { context: view(actor) });
        operation = (scope) =>
          useHospitalTransaction(scope, actor.hospitalId, (tx, hospitalId) =>
            register(tx, hospitalId, 'HC-REVOKED-ROLE'),
          );
        const blocked = await get(
          '/hospitals/transaction-probe',
          credential,
          actor.hospitalId,
        ).expect(403);
        expect(blocked.body.code).toBe('HOSPITAL_ACCESS_DENIED');
        return;
      }
      const expected =
        change === 'profile'
          ? 'APPLICATION_PROFILE_DISABLED'
          : 'HOSPITAL_ACCESS_DENIED';
      expect((await select().expect(403)).body.code).toBe(expected);
      if (change === 'profile') {
        await discover().expect(403);
        await get('/identity/profile', credential).expect(403);
        await get('/auth/me', credential).expect(200);
      } else {
        await discover().expect(200, { hospitals: [] });
      }
    },
  );

  it('ignores an alternate subject and technical roles in signed synthetic metadata', async () => {
    const token = provider.token(alice.subject, {
      role: roles.sync,
      app_metadata: {
        subject: bob.subject,
        hospitalId: bob.hospitalId,
        role: roles.notificationWorker,
      },
    });
    const result = await get(
      '/hospitals/transaction-probe?subject=' + bob.subject,
      token,
      alice.hospitalId,
    ).expect(200);
    expect(result.body).toMatchObject({
      subject: alice.subject,
      hospitalId: alice.hospitalId,
      principal: roles.runtime,
      login: roles.runtime,
    });
    await get(
      '/hospitals/transaction-probe?subject=' + bob.subject,
      token,
      bob.hospitalId,
    ).expect(403);
    expect(probe).toHaveBeenCalledOnce();
  });

  it('binds the subject and forwards the same Prisma transaction to nested operations', async () => {
    let captured!: HospitalTransaction;
    operation = async (scope) => {
      captured = scope;
      return useHospitalTransaction(
        scope,
        alice.hospitalId,
        async (outer, bound) => {
          const first = await connection(outer);
          return useHospitalTransaction(
            scope,
            bound,
            async (inner, hospitalId) => {
              expect(inner).toBe(outer);
              expect(await connection(inner)).toEqual(first);
              return {
                ...first,
                hospitalId,
                membershipId: scope.context.membershipId,
              };
            },
          );
        },
      );
    };
    const { body } = await browser(alice).expect(200);
    expect(body).toMatchObject({
      subject: alice.subject,
      principal: roles.runtime,
      login: roles.runtime,
      isolation: 'repeatable read',
      ...view(alice),
    });
    await cleanConnection(body.pid as number);
    expect(() =>
      useHospitalTransaction(captured, alice.hospitalId, vi.fn()),
    ).toThrow();
  });

  it('rejects a nested operation selecting another hospital even if the subject has access there', async () => {
    const callback = vi.fn();
    operation = (scope) =>
      useHospitalTransaction(scope, other.hospitalId, callback);
    expect((await browser(alice).expect(409)).body.code).toBe(
      'HOSPITAL_CONTEXT_MISMATCH',
    );
    expect(callback).not.toHaveBeenCalled();
  });

  it('reuses one physical connection safely across subjects, hospitals, and concurrent requests', async () => {
    const first = await browser(alice).expect(200);
    const pid = first.body.pid as number;
    await cleanConnection(pid);
    const alternate = { ...alice, ...other };
    const results = await Promise.all([
      browser(bob).expect(200),
      browser(alternate).expect(200),
      browser(alice).expect(200),
    ]);
    for (const [index, actor] of [bob, alternate, alice].entries()) {
      expect(results[index].body).toMatchObject({
        subject: actor.subject,
        pid,
        ...view(actor),
      });
    }
    await cleanConnection(pid);
  });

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

  async function effects(hospitalId: string, code: string, patientId: string) {
    const result = await owner.query(
      `SELECT
        (SELECT COUNT(*)::int FROM hospitalflow_care.patients WHERE hospital_id=$1 AND record_code=$2) AS patients,
        (SELECT actor_auth_user_id FROM hospitalflow_care.care_events
         WHERE hospital_id=$1 AND entity='patients' AND entity_id=$3 AND action='INSERT') AS audit`,
      [hospitalId, code, patientId],
    );
    return result.rows[0];
  }

  it.each(['commit', 'rollback'] as const)(
    '%s preserves atomic patient and audit effects and cleans the pooled identity',
    async (outcome) => {
      const nextOperation = operation;
      const code = 'HC-' + randomUUID().slice(0, 12).toUpperCase();
      let patientId!: string;
      let pid!: number;
      operation = (scope) =>
        useHospitalTransaction(scope, alice.hospitalId, async (tx, bound) => {
          pid = (await connection(tx)).pid;
          patientId = await register(tx, bound, code);
          if (outcome === 'rollback')
            throw new Error('private synthetic rollback detail');
          return { id: patientId };
        });
      const result = await browser(alice).expect(
        outcome === 'commit' ? 200 : 500,
      );
      if (outcome === 'rollback') {
        expect(result.body.code).toBe('HOSPITAL_TRANSACTION_FAILED');
        expect(result.text).not.toContain('private synthetic');
      }
      expect(await effects(alice.hospitalId, code, patientId)).toEqual(
        outcome === 'commit'
          ? { patients: 1, audit: alice.subject }
          : { patients: 0, audit: null },
      );
      await cleanConnection(pid);
      operation = nextOperation;
      const next = await browser(bob).expect(200);
      expect(next.body).toMatchObject({
        pid,
        subject: bob.subject,
        ...view(bob),
      });
      await cleanConnection(pid);
    },
  );

  it('does not replace the operation-specific authorization with membership', async () => {
    const actor = await scenario('CLEANER');
    await current(actor).expect(200, { context: view(actor) });
    const code = 'HC-DENIED-' + randomUUID().slice(0, 12).toUpperCase();
    let pid!: number;
    operation = (scope) =>
      useHospitalTransaction(scope, actor.hospitalId, async (tx, bound) => {
        pid = (await connection(tx)).pid;
        return register(tx, bound, code);
      });
    const result = await browser(actor).expect(403);
    expect(result.body.code).toBe('HOSPITAL_ACCESS_DENIED');
    expect(await effects(actor.hospitalId, code, randomUUID())).toEqual({
      patients: 0,
      audit: null,
    });
    await cleanConnection(pid);
  });

  it('clears the same physical connection after a transaction timeout with uncommitted work', async () => {
    const code = 'HC-TIMEOUT-' + randomUUID().slice(0, 12).toUpperCase();
    let pid!: number;
    let patientId!: string;
    operation = (scope) =>
      useHospitalTransaction(
        scope,
        alice.hospitalId,
        async (tx, hospitalId) => {
          pid = (await connection(tx)).pid;
          patientId = await register(tx, hospitalId, code);
          await delay(timeout + 200);
          return connection(tx);
        },
      );
    const result = await browser(alice).expect(503);
    expect(result.body.code).toBe('HOSPITAL_CONTEXT_UNAVAILABLE');
    expect(await effects(alice.hospitalId, code, patientId)).toEqual({
      patients: 0,
      audit: null,
    });
    await cleanConnection(pid);
    await current(bob).expect(200, { context: view(bob) });
  });

  it('bounds lock or statement execution and safely handles a cancelled statement', async () => {
    let pid!: number;
    operation = (scope) =>
      useHospitalTransaction(scope, alice.hospitalId, async (tx) => {
        pid = (await connection(tx)).pid;
        return tx.$queryRaw`SELECT 1 AS done FROM pg_catalog.pg_sleep(5)`;
      });
    const result = await browser(alice).expect(503);
    expect(result.body.code).toBe('HOSPITAL_CONTEXT_UNAVAILABLE');
    await cleanConnection(pid);
  });

  it('bounds acquisition of the single busy connection and denies before the second operation', async () => {
    const entered = latch();
    const proceed = latch();
    const normalOperation = operation;
    operation = async (scope) => {
      entered.open();
      await proceed.ready;
      return normalOperation(scope);
    };
    const first = browser(alice).then((result) => result);
    try {
      expect(
        await Promise.race([
          entered.ready.then(() => 'connection in use'),
          first.then((result) => result.status),
        ]),
      ).toBe('connection in use');
      const waiting = await browser(bob).expect(503);
      expect(waiting.body.code).toBe('HOSPITAL_CONTEXT_UNAVAILABLE');
      expect(probe).toHaveBeenCalledOnce();
    } finally {
      proceed.open();
    }
    const { body, status } = await first;
    expect(status).toBe(200);
    await cleanConnection(body.pid as number);
    operation = normalOperation;
    const next = await browser(bob).expect(200);
    expect(next.body).toMatchObject({
      pid: body.pid,
      subject: bob.subject,
      ...view(bob),
    });
  });

  it('returns an infrastructure error on loss of the fixture connection and reconnects without stale context', async () => {
    let terminated!: number;
    operation = (scope) =>
      useHospitalTransaction(scope, alice.hospitalId, async (tx) => {
        terminated = (await connection(tx)).pid;
        const termination = await admin.query(
          'SELECT pg_terminate_backend($1,1000) AS closed',
          [terminated],
        );
        expect(termination.rows).toEqual([{ closed: true }]);
        return connection(tx);
      });
    const result = await browser(alice).expect(503);
    expect(result.body.code).toBe('HOSPITAL_CONTEXT_UNAVAILABLE');
    const next = await database.transaction(connection);
    expect(next).toMatchObject({ subject: null, principal: roles.runtime });
    expect(next.pid).not.toBe(terminated);
    await current(bob).expect(200, { context: view(bob) });
  });

  it('rejects a committed revocation between the HTTP guard and transaction execution', async () => {
    const actor = await scenario(null);
    const entered = latch();
    const proceed = latch();
    beforeOperation = async () => {
      entered.open();
      await proceed.ready;
    };
    const work = vi.fn();
    operation = work;
    const response = browser(actor).then((result) => result);
    try {
      expect(
        await Promise.race([
          entered.ready.then(() => 'guard passed'),
          response.then((r) => r.status),
        ]),
      ).toBe('guard passed');
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
        [actor.membershipId],
      );
    } finally {
      proceed.open();
    }
    expect((await response).body.code).toBe('HOSPITAL_ACCESS_DENIED');
    expect(work).not.toHaveBeenCalled();
  });

  it('rechecks eligibility after waiting for a concurrent READ COMMITTED suspension', async () => {
    const actor = await scenario(null);
    const {
      rows: [{ pid }],
    } = await runtime.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    let selection: Promise<QueryResult> | undefined;
    try {
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
        [actor.membershipId],
      );
      selection = withRuntimeSubject(actor.subject, () =>
        runtime.query(ownMembership, [actor.hospitalId]),
      );
      expect(await waitsForLock(pid)).toBe(true);
      await owner.query('COMMIT');
    } finally {
      await owner.query('ROLLBACK');
      if (selection) await selection;
    }
    await expect(selection).resolves.toMatchObject({ rows: [] });
    await current(actor).expect(403);
  });

  it('declines eligible results in a read-only fixed snapshot', async () => {
    await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [roleless.subject],
      );
      await expect(runtime.query(ownMembership, [null])).resolves.toMatchObject(
        { rows: [] },
      );
      await expect(
        runtime.query(ownMembership, [roleless.hospitalId]),
      ).resolves.toMatchObject({ rows: [] });
    } finally {
      await runtime.query('ROLLBACK');
    }
    await current(roleless).expect(200, { context: view(roleless) });
  });

  it('holds the live authorization row locks through an operation before a concurrent revocation commits', async () => {
    const actor = await scenario();
    const entered = latch();
    const proceed = latch();
    operation = (scope) =>
      useHospitalTransaction(
        scope,
        actor.hospitalId,
        async (tx, hospitalId) => {
          entered.open();
          await proceed.ready;
          return {
            id: await register(
              tx,
              hospitalId,
              'HC-ORDER-' + randomUUID().slice(0, 12).toUpperCase(),
            ),
          };
        },
      );
    const response = browser(actor).then((result) => result);
    const {
      rows: [{ pid }],
    } = await owner.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    let change: Promise<unknown> | undefined;
    try {
      expect(
        await Promise.race([
          entered.ready.then(() => 'transaction checked'),
          response.then((r) => r.status),
        ]),
      ).toBe('transaction checked');
      change = owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
        [actor.membershipId],
      );
      expect(await waitsForLock(pid)).toBe(true);
    } finally {
      proceed.open();
      await change;
    }
    expect((await response).status).toBe(200);
    await current(actor).expect(403);
  });

  it.each(['REPEATABLE READ', 'SERIALIZABLE'] as const)(
    'rejects stale authorization under %s with PostgreSQL SQLSTATE 40001',
    async (isolation) => {
      const actor = await scenario();
      await runtime.query('BEGIN ISOLATION LEVEL ' + isolation);
      try {
        await runtime.query(
          "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
          [actor.subject],
        );
        await runtime.query('SELECT pg_current_snapshot()');
        await owner.query(
          "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
          [actor.membershipId],
        );
        await runtime.query('SAVEPOINT permission_check');
        await expect(
          runtime.query(
            "SELECT hospitalflow_iam.has_hospital_permission($1::uuid,'identity.membership.read.self')",
            [actor.hospitalId],
          ),
        ).rejects.toMatchObject({ code: '40001' });
        await runtime.query('ROLLBACK TO SAVEPOINT permission_check');
        await expect(
          runtime.query(ownMembership, [actor.hospitalId]),
        ).rejects.toMatchObject({ code: '40001' });
      } finally {
        await runtime.query('ROLLBACK');
      }
      await current(actor).expect(403);
    },
  );

  it('rejects non-runtime connections before the request callback can run', async () => {
    let identity!: VerifiedIdentity;
    beforeOperation = (req) => {
      identity = requireVerifiedIdentity(req);
      return Promise.resolve();
    };
    await browser(alice).expect(200);
    const callback = vi.fn();
    for (const role of [
      roles.migration,
      roles.sync,
      roles.notificationWorker,
    ]) {
      const wrongDatabase = new DatabaseService({
        settings: { ...settings, databaseUrl: fixture.urlFor(role) },
      });
      try {
        await expect(
          wrongDatabase.runtimeTransactionAs(identity, callback),
        ).rejects.toBeInstanceOf(RuntimePrincipalUnavailable);
      } finally {
        await wrongDatabase.onApplicationShutdown();
      }
    }
    expect(callback).not.toHaveBeenCalled();
  });

  it('limits the new self-membership routine to runtime execution and migration ownership', async () => {
    const { rows } = await owner.query(`
      SELECT n.nspname AS schema, p.proname, p.prosecdef AS definer, p.proconfig AS settings,
        pg_get_userbyid(p.proowner) AS owner,
        pg_get_function_identity_arguments(p.oid) AS arguments,
        pg_get_function_result(p.oid) AS result,
        ARRAY(SELECT pg_get_userbyid(a.grantee)::text
              FROM pg_catalog.aclexplode(p.proacl) a WHERE a.privilege_type='EXECUTE'
              ORDER BY pg_get_userbyid(a.grantee)) AS execute_roles
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE p.oid='hospitalflow_iam.own_active_hospital_memberships(uuid)'::regprocedure
    `);
    expect(rows).toEqual([
      {
        schema: 'hospitalflow_iam',
        proname: 'own_active_hospital_memberships',
        definer: true,
        settings: ['search_path=pg_catalog, pg_temp'],
        owner: roles.migration,
        arguments: 'target_hospital uuid',
        result: 'TABLE(hospital_id uuid, membership_id uuid)',
        execute_roles: [roles.migration, roles.runtime],
      },
    ]);
    for (const role of [
      roles.outsider,
      roles.anon,
      roles.authenticated,
      roles.sync,
      roles.notificationWorker,
    ]) {
      const account = await fixture.connect(role);
      await expect(account.query(ownMembership, [null])).rejects.toMatchObject({
        code: '42501',
      });
    }
    await expect(runtime.query(ownMembership, [null])).resolves.toMatchObject({
      rows: [],
    });
  });

  it('preserves principal grants, domain inventory and effective RLS from the installed catalog', async () => {
    const catalog = await integrationCatalog(owner);
    expect(catalog.counts).toMatchObject({
      tables: 245,
      roles: 23,
      permissions: 338,
      mappings: 776,
      runtime: 411,
      sync: 5,
      worker: 9,
      rlsTables: 245,
    });
    expect([
      catalog.schemas.length,
      catalog.foreignKeys.length,
      catalog.indexes.length,
      catalog.policies.length,
    ]).toEqual([17, 632, 845, 261]);
    expect(Object.values(catalog.violations).flat()).toEqual([]);
    expect({
      ...catalog,
      counts: { ...catalog.counts, runtime: catalog.counts.runtime - 5 },
      routines: catalog.routines.filter(
        ({ schema, name }) =>
          !(schema === 'hospitalflow_iam' && name === 'own_active_hospital_memberships') &&
          !(schema === 'hospitalflow_care' && name === 'own_verified_patient_context') &&
          !(schema === 'hospitalflow_workflow' &&
            ['read_verifications', 'read_dependencies', 'read_escalations'].includes(name)),
      ),
    }).toEqual(upgrade.originalCatalog);
    const principals = await owner.query(
      `SELECT rolname, rolcanlogin, rolinherit,
        NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication) AS restricted,
        NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE r.oid IN (m.member,m.roleid)) AS isolated,
        has_database_privilege(r.oid,current_database(),'CREATE') AS database_create
      FROM pg_roles r WHERE rolname=ANY($1::text[]) ORDER BY rolname`,
      [[roles.runtime, roles.sync, roles.notificationWorker, roles.migration]],
    );
    expect(principals.rows).toEqual(
      [
        roles.migration,
        roles.sync,
        roles.notificationWorker,
        roles.runtime,
      ].map((role) => ({
        rolname: role,
        rolcanlogin: true,
        rolinherit: role !== roles.notificationWorker,
        restricted: true,
        isolated: true,
        database_create: role === roles.migration,
      })),
    );
    const applied = await migrationHistory();
    expect(applied).toHaveLength(22);
    expect(applied[20]?.migration_name).toBe(patientSelfAccessMigration);
    expect(applied[21]?.migration_name).toBe(workflowAuthorizedReadsMigration);
  });

  it('denies direct writes, technical entry points and privileged role changes for the actual runtime login', async () => {
    const actions = [
      [
        "SELECT hospitalflow_iam.provision_verified_profile($1::uuid, 'Synthetic denied')",
        [bob.subject],
      ],
      [
        'SELECT hospitalflow_communication.claim_jobs($1::uuid, $2::uuid, 1, 1)',
        [bob.hospitalId, randomUUID()],
      ],
      [
        "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
        [bob.membershipId],
      ],
      ['SET ROLE hf_test_migration', []],
      ['SET ROLE hospitalflow_identity_sync', []],
      ['SET ROLE hospitalflow_notification_worker', []],
    ] as const;
    for (const [sql, parameters] of actions) {
      await expect(runtime.query(sql, [...parameters])).rejects.toMatchObject({
        code: '42501',
      });
    }
    await expect(
      runtime.query(
        "SELECT hospitalflow_iam.auth_subject() AS subject, pg_catalog.row_security_active('hospitalflow_iam.hospital_memberships'::regclass) AS rls",
      ),
    ).resolves.toMatchObject({ rows: [{ subject: null, rls: true }] });
  });

  it('keeps liveness available but readiness rejects a reachable database with the wrong principal', async () => {
    const misconfigured = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL: fixture.urlFor(roles.migration),
        }),
      })
      .compile();
    const misconfiguredApp = misconfigured.createNestApplication<INestApplication<App>>({
      logger: false,
    });
    try {
      await misconfiguredApp.listen(0, '127.0.0.1');
      await request(misconfiguredApp.getHttpServer()).get('/health').expect(200);
      await request(app.getHttpServer()).get('/health/ready').expect(200);
      await request(misconfiguredApp.getHttpServer()).get('/health/ready').expect(503, {
        status: 'unavailable',
        database: 'unavailable',
      });
    } finally {
      await misconfiguredApp.close();
    }
  });
});
