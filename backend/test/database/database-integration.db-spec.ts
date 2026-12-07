import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { escapeIdentifier, type Client } from 'pg';
import { integrationCatalog } from './integration-catalog.js';
import {
  communicationMigration,
  integrationMigration,
  identityLifecycleMigration,
  ownHospitalMembershipMigration,
  patientSelfAccessMigration,
  workflowAuthorizedReadsMigration,
  patientSelfServiceMigration,
  patientInformationMigration,
  doctorContractsMigration,
  appointmentManagementMigration,
  cleaningManagementMigration,
  ambulanceManagementMigration,
  ambulanceTransportMigration,
  nursingContractsMigration,
  sharedContextContractsMigration,
  equipmentManagementContractsMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Fixture = Awaited<ReturnType<typeof startPostgres>>;
type Person = {
  subject: string;
  profile: string;
  member: string;
  staff: string;
};
type Scope = {
  h: string;
  department: string;
  room: string;
  admin: Person;
  cleaner: Person;
};
type Handoff = {
  event_id: string;
  event_type: string;
  schema_version: number;
  created_at: Date;
};
const uuid = randomUUID;
const shortCode = () => 'S' + uuid().slice(0, 7).toUpperCase();
const denied = { code: '42501' };

async function as<T>(
  client: Client,
  subject: string,
  work: () => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query(
      "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
      [subject],
    );
    const value = await work();
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

describe('P02.12 database integration on isolated PostgreSQL 18', () => {
  let fixture: Fixture;
  let owner: Client;
  let runtime: Client;
  let worker: Client;
  let sync: Client;
  let home: Scope;
  let foreign: Scope;
  let historical: Awaited<ReturnType<typeof assignment>>;
  let previous: Awaited<ReturnType<typeof history>>;
  let historicalRows: Awaited<ReturnType<typeof evidence>>;
  let setupMs: number;
  let upgradeMs: number;

  async function scalar<T>(
    connection: Client,
    sql: string,
    params: unknown[] = [],
  ): Promise<T> {
    const {
      rows: [row],
    } = await connection.query<{ value: T }>(sql, params);
    return row.value;
  }
  function current<T = string>(
    who: Person,
    expression: string,
    params: unknown[] = [],
  ) {
    return as(runtime, who.subject, () =>
      scalar<T>(runtime, 'SELECT ' + expression + ' AS value', params),
    );
  }
  const key = (sql: string, params: unknown[] = []) =>
    scalar<string>(owner, sql, params);

  async function hospital(code: string) {
    await owner.query(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic integration hospital','UTC') ON CONFLICT(code) DO NOTHING",
      [code],
    );
    return key(
      "SELECT id AS value FROM hospitalflow.hospitals WHERE code=$1 AND name='Synthetic integration hospital' AND timezone='UTC'",
      [code],
    );
  }

  function seedSubject(code: string) {
    const s = createHash('sha256')
      .update('HospitalFlow One P02.12 synthetic fixture ' + code)
      .digest('hex');
    return (
      s.slice(0, 8) +
      '-' +
      s.slice(8, 12) +
      '-5' +
      s.slice(13, 16) +
      '-8' +
      s.slice(17, 20) +
      '-' +
      s.slice(20, 32)
    );
  }
  async function actor(h: string, name: string, role: string): Promise<Person> {
    const subject = seedSubject(name);
    const profile = await scalar<string>(
      sync,
      "SELECT hospitalflow_iam.provision_verified_profile($1,'Synthetic integration member') AS value",
      [subject],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') ON CONFLICT (hospital_id,profile_id) DO NOTHING",
      [h, profile],
    );
    const member = await key(
      'SELECT id AS value FROM hospitalflow_iam.hospital_memberships WHERE hospital_id=$1 AND profile_id=$2',
      [h, profile],
    );
    const matched = await owner.query(
      "SELECT id FROM hospitalflow_iam.roles WHERE code=$1 AND scope='HOSPITAL'",
      [role],
    );
    expect(matched.rowCount).toBe(1);
    await owner.query(
      `INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id)
      SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL' ON CONFLICT DO NOTHING`,
      [member, role],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [h, member, 'S' + subject.slice(0, 8).toUpperCase()],
    );
    const staff = await key(
      'SELECT id AS value FROM hospitalflow_care.staff WHERE hospital_id=$1 AND membership_id=$2',
      [h, member],
    );
    return { subject, profile, member, staff };
  }
  async function bootstrap(code: string): Promise<Scope> {
    const h = await hospital(code);
    await owner.query(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'INT','Synthetic department') ON CONFLICT DO NOTHING",
      [h],
    );
    const department = await key(
      "SELECT id AS value FROM hospitalflow_org.departments WHERE hospital_id=$1 AND code='INT'",
      [h],
    );
    await owner.query(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,'INT','Synthetic building') ON CONFLICT DO NOTHING",
      [h],
    );
    const building = await key(
      "SELECT id AS value FROM hospitalflow_org.buildings WHERE hospital_id=$1 AND code='INT'",
      [h],
    );
    await owner.query(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,1,'Synthetic floor') ON CONFLICT DO NOTHING",
      [h, building],
    );
    const floor = await key(
      'SELECT id AS value FROM hospitalflow_org.floors WHERE hospital_id=$1 AND building_id=$2 AND floor_number=1',
      [h, building],
    );
    await owner.query(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,'INT','OTHER') ON CONFLICT DO NOTHING",
      [h, floor],
    );
    const room = await key(
      "SELECT id AS value FROM hospitalflow_org.rooms WHERE hospital_id=$1 AND floor_id=$2 AND code='INT'",
      [h, floor],
    );
    return {
      h,
      department,
      room,
      admin: await actor(h, code + '-ADMIN', 'HOSPITAL_ADMIN'),
      cleaner: await actor(h, code + '-CLEANER', 'CLEANER'),
    };
  }

  async function assignment(s: Scope = home) {
    const request = await current(
      s.admin,
      "hospitalflow_workflow.create_request($1,'CLEANING',NULL,NULL,NULL,NULL,$2,$3)",
      [s.h, s.room, uuid()],
    );
    const task = await current(
      s.admin,
      "hospitalflow_workflow.create_task($1,$2,'SYNTHETIC',NULL,true,false,0,$3)",
      [s.h, request, uuid()],
    );
    const offer = await current(
      s.admin,
      'hospitalflow_workflow.assign_task($1,$2,$3,false,0,$4)',
      [s.h, task, s.cleaner.staff, uuid()],
    );
    const event = await key(
      "SELECT id AS value FROM hospitalflow_workflow.workflow_events WHERE hospital_id=$1 AND resource_id=$2 AND event_type='task_assignments.created'",
      [s.h, offer],
    );
    return { request, task, offer, event };
  }
  const history = async (c = owner) =>
    (
      await c.query<{ migration_name: string; checksum: string }>(`
    SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)
    ).rows;
  function evidence(c = owner) {
    return scalar<Record<string, unknown>>(
      c,
      `SELECT jsonb_build_object(
      'request',(SELECT to_jsonb(w) FROM hospitalflow_workflow.service_requests w WHERE id=$1),
      'assignment',(SELECT to_jsonb(x) FROM hospitalflow_workflow.task_assignments x WHERE id=$2),
      'audit',(SELECT to_jsonb(e) FROM hospitalflow_workflow.workflow_events e WHERE id=$3),
      'outbox',(SELECT to_jsonb(o) FROM hospitalflow_workflow.outbox o WHERE event_id=$3)
    ) AS value`,
      [historical.request, historical.offer, historical.event],
    );
  }
  function handoffs(h: string, max = 100, client = worker) {
    return client.query<Handoff>(
      'SELECT * FROM hospitalflow_communication.pending_event_handoffs($1,$2)',
      [h, max],
    );
  }
  function materialize(h: string, event: string, client = worker) {
    return client.query<{
      event_id: string;
      outcome: string;
      recipient_count: number;
    }>('SELECT * FROM hospitalflow_communication.materialize_event($1,$2)', [
      h,
      event,
    ]);
  }
  async function configureWorker(s: Scope, enabled = true, expected = 0) {
    return current(
      s.admin,
      'hospitalflow_communication.configure_worker($1,$2,$3,$4)',
      [s.h, enabled, expected, uuid()],
    );
  }
  async function publish(s: Scope, eventName: string, external = false) {
    const contract = await key(
      'SELECT id AS value FROM hospitalflow_communication.event_contracts WHERE event_type=$1',
      [eventName],
    );
    const template = await current(
      s.admin,
      "hospitalflow_communication.configure_template($1,$2,'UPDATE_AVAILABLE','SQ',0,$3)",
      [s.h, shortCode(), uuid()],
    );
    const policy = await current(
      s.admin,
      'hospitalflow_communication.configure_policy($1,$2,$3)',
      [s.h, contract, uuid()],
    );
    await current(
      s.admin,
      `hospitalflow_communication.publish_policy($1,$2,$3,true,'NORMAL',false,NULL,false,
      CASE WHEN $5 THEN ARRAY['IN_APP','PUSH'] ELSE ARRAY['IN_APP'] END::hospitalflow_communication.notice_channel[],3,10,0,$4)`,
      [s.h, policy, template, uuid(), external],
    );
    return { contract, template, policy };
  }

  beforeAll(async () => {
    const started = performance.now();
    fixture = await startPostgres('hospitalflow_p0212_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    worker = await fixture.connect(roles.notificationWorker);
    sync = await fixture.connect(roles.sync);
    const stage = await fixture.stageMigrations('communication');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage]);
    home = await bootstrap('P0212-HOME');
    foreign = await bootstrap('P0212-FOREIGN');
    historical = await assignment();
    previous = await history();
    historicalRows = await evidence();
    const upgrade = performance.now();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    upgradeMs = Math.round(performance.now() - upgrade);
    setupMs = Math.round(performance.now() - started);
  });

  afterAll(async () => {
    await fixture?.stop();
  });

  it('repeats synthetic bootstrap and migrates the exact populated seventeen-migration baseline', async () => {
    expect(await bootstrap('P0212-HOME')).toEqual(home);
    expect(await bootstrap('P0212-FOREIGN')).toEqual(foreign);
    expect(previous).toHaveLength(17);
    expect(previous[16]).toEqual({
      migration_name: communicationMigration,
      checksum:
        'c0738df7a6edb2d56e6bf9362aff0b97dfc4069dda8022140a4b757a333e710e',
    });
    const deployed = await history();
    expect(deployed.slice(0, 17)).toEqual(previous);
    expect(deployed).toHaveLength(43);
    expect(deployed[17].migration_name).toBe(integrationMigration);
    expect(deployed[18].migration_name).toBe(identityLifecycleMigration);
    expect(deployed[19].migration_name).toBe(ownHospitalMembershipMigration);
    expect(deployed[20].migration_name).toBe(patientSelfAccessMigration);
    expect(deployed[21].migration_name).toBe(workflowAuthorizedReadsMigration);
    expect(deployed[22].migration_name).toBe(patientSelfServiceMigration);
    expect(deployed[23].migration_name).toBe(patientInformationMigration);
    expect(deployed[24].migration_name).toBe(nursingContractsMigration);
    expect(deployed[25].migration_name).toBe(doctorContractsMigration);
    expect(deployed[26].migration_name).toBe(appointmentManagementMigration);
    expect(deployed[27].migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28].migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29].migration_name).toBe(ambulanceTransportMigration);
    expect(deployed[35].migration_name).toBe(sharedContextContractsMigration);
    expect(deployed[36].migration_name).toBe(equipmentManagementContractsMigration);
    for (const entry of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + entry.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        entry.checksum,
      );
    }
    expect(Object.values(historicalRows).every((v) => v !== null)).toBe(true);
    expect(await evidence()).toEqual(historicalRows);
    const repeated = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(repeated.stdout).toContain('No pending migrations');
    expect(await history()).toEqual(deployed);
    expect(await evidence()).toEqual(historicalRows);
    console.info(
      `P02.12 fixture setup: ${setupMs} ms; incremental deploy: ${upgradeMs} ms`,
    );
  });

  it.each(['REPEATABLE READ', 'SERIALIZABLE'])(
    'rejects a patient registry write after membership revocation in %s',
    async (isolation) => {
      const subject = await actor(home.h, uuid(), 'RECEPTIONIST');
      expect(
        await current(
          subject,
          "hospitalflow_iam.has_hospital_permission($1,'patient.record.create')",
          [home.h],
        ),
      ).toBe(true);
      await runtime.query('BEGIN ISOLATION LEVEL ' + isolation);
      try {
        await runtime.query(
          "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
          [subject.subject],
        );
        await runtime.query('SELECT pg_current_snapshot()');
        await owner.query(
          "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
          [subject.member],
        );
        await expect(
          runtime.query(
            "SELECT hospitalflow_care.register_patient($1,'SYNTHETIC-REVOKED')",
            [home.h],
          ),
        ).rejects.toMatchObject({
          code: expect.stringMatching(/^(42501|40001)$/),
        });
      } finally {
        await runtime.query('ROLLBACK');
      }
      expect(
        await scalar(
          owner,
          "SELECT count(*)::int AS value FROM hospitalflow_care.patients WHERE hospital_id=$1 AND record_code='SYNTHETIC-REVOKED'",
          [home.h],
        ),
      ).toBe(0);
    },
  );

  it('preserves regular read-only IAM evaluation and clears the actor on a reused connection after commit and rollback', async () => {
    const subject = await actor(home.h, uuid(), 'RECEPTIONIST');
    expect(
      await scalar(runtime, 'SELECT hospitalflow_iam.auth_subject() AS value'),
    ).toBeNull();
    await runtime.query('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [subject.subject],
      );
      expect(
        await scalar(
          runtime,
          "SELECT hospitalflow_iam.has_hospital_permission($1,'patient.record.create') AS value",
          [home.h],
        ),
      ).toBe(true);
      await runtime.query('COMMIT');
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
    expect(
      await scalar(runtime, 'SELECT hospitalflow_iam.auth_subject() AS value'),
    ).toBeNull();
    await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [subject.subject],
      );
      expect(
        await scalar(
          runtime,
          "SELECT hospitalflow_iam.has_hospital_permission($1,'patient.record.create') AS value",
          [home.h],
        ),
      ).toBe(false);
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id','invalid-subject',true)",
      );
      expect(
        await scalar(
          runtime,
          'SELECT hospitalflow_iam.auth_subject() AS value',
        ),
      ).toBeNull();
    } finally {
      await runtime.query('ROLLBACK');
    }
    expect(
      await scalar(runtime, 'SELECT hospitalflow_iam.auth_subject() AS value'),
    ).toBeNull();
    await expect(
      runtime.query(
        "SELECT hospitalflow_care.register_patient($1,'ISOLATION')",
        [home.h],
      ),
    ).rejects.toMatchObject(denied);
  });

  it('reapplies provisioning without adding privileges or hospital grants and permits explicit revocation', async () => {
    await Promise.all([
      fixture.provisionNotificationWorker(),
      fixture.provisionNotificationWorker(),
    ]);
    const role = await owner.query(
      `SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication,rolinherit
      FROM pg_roles WHERE rolname=$1`,
      [roles.notificationWorker],
    );
    expect(role.rows).toEqual([
      {
        rolcanlogin: true,
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        rolinherit: false,
      },
    ]);
    const configured = await bootstrap('P0212-WORKER');
    await assignment(configured);
    await expect(handoffs(configured.h)).rejects.toMatchObject(denied);
    await expect(
      current(
        home.admin,
        'hospitalflow_communication.configure_worker($1,true,0,$2)',
        [foreign.h, uuid()],
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      current(
        home.cleaner,
        'hospitalflow_communication.configure_worker($1,true,0,$2)',
        [home.h, uuid()],
      ),
    ).rejects.toMatchObject(denied);
    await configureWorker(configured);
    expect((await handoffs(configured.h, 1)).rows).toHaveLength(1);
    await expect(handoffs(foreign.h)).rejects.toMatchObject(denied);
    await configureWorker(configured, false, 1);
    await expect(handoffs(configured.h)).rejects.toMatchObject(denied);
    await expect(
      materialize(configured.h, historical.event),
    ).rejects.toMatchObject(denied);
    await configureWorker(configured, true, 2);
    await expect(handoffs(configured.h, 101)).rejects.toMatchObject({
      code: '23514',
    });
    await expect(handoffs(configured.h, 10, runtime)).rejects.toMatchObject(
      denied,
    );
  });

  it('hands off versioned authoritative events atomically with rollback and concurrent idempotent materialization', async () => {
    await configureWorker(home);
    await publish(home, 'task_assignments.created');
    await configureWorker(foreign);
    const foreignWork = await assignment(foreign);
    const old = (await handoffs(home.h)).rows;
    expect(old).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event_id: historical.event,
          event_type: 'task_assignments.created',
          schema_version: 1,
        }),
      ]),
    );
    expect(old.some((e) => e.event_id === foreignWork.event)).toBe(false);
    expect(Object.keys(old[0]).sort()).toEqual([
      'created_at',
      'event_id',
      'event_type',
      'schema_version',
    ]);
    await expect(materialize(home.h, foreignWork.event)).rejects.toMatchObject(
      denied,
    );
    await expect(
      materialize(foreign.h, historical.event),
    ).rejects.toMatchObject(denied);
    await worker.query('BEGIN');
    try {
      expect((await materialize(home.h, historical.event)).rows).toMatchObject([
        { outcome: 'MATERIALIZED', recipient_count: 1 },
      ]);
    } finally {
      await worker.query('ROLLBACK');
    }
    expect((await handoffs(home.h)).rows).toEqual(old);
    const secondWorker = await fixture.connect(roles.notificationWorker);
    const [a, b] = await Promise.all([
      materialize(home.h, historical.event),
      materialize(home.h, historical.event, secondWorker),
    ]);
    expect(a.rows).toEqual(b.rows);
    expect(a.rows).toMatchObject([
      { outcome: 'MATERIALIZED', recipient_count: 1 },
    ]);
    expect(
      (await handoffs(home.h)).rows.some(
        (e) => e.event_id === historical.event,
      ),
    ).toBe(false);
    expect(await evidence()).toEqual(historicalRows);
    const unknown = old.find((e) => e.event_type === 'tasks.created');
    if (!unknown)
      throw new Error('Expected a native unsupported outbox event.');
    expect((await materialize(home.h, unknown.event_id)).rows).toMatchObject([
      { outcome: 'UNSUPPORTED', recipient_count: 0 },
    ]);
    expect(
      (await handoffs(home.h)).rows.some(
        (e) => e.event_id === unknown.event_id,
      ),
    ).toBe(false);
    const removed = await assignment();
    const replacement = await actor(home.h, uuid(), 'CLEANER');
    await current(
      home.admin,
      'hospitalflow_workflow.assign_task($1,$2,$3,true,1,$4)',
      [home.h, removed.task, replacement.staff, uuid()],
    );
    expect((await materialize(home.h, removed.event)).rows).toMatchObject([
      { outcome: 'NO_RECIPIENT', recipient_count: 0 },
    ]);
    await expect(
      worker.query('SELECT payload FROM hospitalflow_workflow.outbox'),
    ).rejects.toMatchObject(denied);
    await expect(
      worker.query('SELECT id FROM hospitalflow_care.patients'),
    ).rejects.toMatchObject(denied);
    await expect(
      runtime.query(
        'UPDATE hospitalflow_workflow.outbox SET published_at=NOW()',
      ),
    ).rejects.toMatchObject(denied);
  });

  it('verifies cross-domain RLS, keys, ACLs, SECURITY DEFINER paths and the exact backend operation inventory', async () => {
    const actual = await integrationCatalog(owner);
    console.info('P02.12 catalog counts ' + JSON.stringify(actual.counts));
    console.info(
      'P02.12 catalog constraints ' +
        JSON.stringify({
          fk: actual.foreignKeys.length,
          constraints: actual.constraints.length,
          indexes: actual.indexes.length,
          policies: actual.policies.length,
          schemas: actual.schemas.length,
        }),
    );
    expect(actual.counts).toMatchObject({
      tables: 249,
      roles: 23,
      permissions: 340,
      mappings: 778,
      runtime: 557,
      sync: 5,
      worker: 13,
    });
    expect(actual.violations).toEqual({
      unprotectedTables: [],
      publicSchemas: [],
      publicData: [],
      publicRoutines: [],
      workerData: [],
      unsafeDefiners: [],
      unvalidatedConstraints: [],
    });
    expect(
      actual.relations.filter(
        (r) =>
          r.owner === roles.runtime || r.owner === roles.notificationWorker,
      ),
    ).toEqual([]);
    const workerEntries = actual.routines.filter((r) => r.worker);
    expect(
      workerEntries.every(
        (r) =>
          r.schema === 'hospitalflow_communication' && !r.runtime && r.definer,
      ),
    ).toBe(true);
    expect(workerEntries.map((r) => r.name)).toEqual([
      'begin_submission',
      'claim_jobs',
      'confirm_provider_receipt',
      'due_escalations',
      'escalate_due',
      'materialize_event',
      'pending_endpoint_verifications',
      'pending_event_handoffs',
      'record_outcome',
      'reject_invalid_endpoint',
      'renew_lease',
      'verify_endpoint',
      'worker_queue_metrics',
    ]);
    const publicObjects = await owner.query(
      "SELECT to_regnamespace('auth') AS auth,to_regclass('public.kerkesat_pastrimit') AS legacy",
    );
    expect(publicObjects.rows).toEqual([{ auth: null, legacy: null }]);
    const manifestPath = '../docs/architecture/database-operation-manifest.json';
    const manifest = {
      format: actual.format,
      counts: actual.counts,
      schemas: actual.schemas,
      roles: actual.roles,
      permissions: actual.permissions,
      relations: actual.relations.map(({ columns, ...relation }) => ({
        ...relation,
        columnCount: columns.length,
      })),
      foreignKeys: actual.foreignKeys,
      policies: actual.policies,
      routines: actual.routines,
    };
    if (process.env.HOSPITALFLOW_WRITE_DB_MANIFEST === '1') {
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    } else {
      expect(JSON.parse(await readFile(manifestPath, 'utf8'))).toEqual(manifest);
    }
  });

  async function verifyRestoredCatalog(restoredOwner: Client) {
    const { constraints: expectedConstraints, ...expected } =
      await integrationCatalog(owner);
    const { constraints: restoredConstraints, ...restored } =
      await integrationCatalog(restoredOwner);
    // Column flags compare every NOT NULL. pg_dump may express an implicit NOT NULL through the primary key.
    expect(restored).toEqual(expected);
    const semanticConstraints = (entries: typeof expectedConstraints) =>
      entries.filter((c) => c.constraint_type !== 'n');
    const expectedList = semanticConstraints(expectedConstraints);
    const restoredList = semanticConstraints(restoredConstraints);
    const keys = (rows: typeof expectedList) =>
      rows.map(({ definition: _definition, ...key }) => key);
    expect(keys(restoredList)).toEqual(keys(expectedList));
    const redetermined = expectedList.flatMap((check, index) => {
      const restoredCheck = restoredList[index];
      return restoredCheck.definition === check.definition
        ? []
        : [{ check, restoredCheck }];
    });
    if (!redetermined.length) return 0;
    expect(
      redetermined.every(({ check }) => check.constraint_type === 'c'),
    ).toBe(true);

    // Reparse any changed CHECK text on the restored PostgreSQL version in a rolled-back scratch schema.
    await restoredOwner.query('BEGIN');
    try {
      await restoredOwner.query('CREATE SCHEMA hospitalflow_restore_assert');
      for (const [i, { check, restoredCheck }] of redetermined.entries()) {
        const authoritative =
          escapeIdentifier(check.schema) +
          '.' +
          escapeIdentifier(check.table_name);
        const expectedName = 'expected_' + String(i);
        const restoredName = 'restored_' + String(i);
        for (const [name, definition] of [
          [expectedName, check.definition],
          [restoredName, restoredCheck.definition],
        ]) {
          await restoredOwner.query(
            `CREATE TABLE hospitalflow_restore_assert.${name} (LIKE ${authoritative})`,
          );
          await restoredOwner.query(
            `ALTER TABLE hospitalflow_restore_assert.${name} ADD CONSTRAINT equivalent_check ${definition}`,
          );
        }
        const definitions = await restoredOwner.query<{ definition: string }>(
          `
          SELECT pg_get_constraintdef(c.oid,true) AS definition
          FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
          WHERE t.relnamespace='hospitalflow_restore_assert'::regnamespace AND t.relname=ANY($1::text[])
            AND c.conname='equivalent_check' ORDER BY t.relname`,
          [[expectedName, restoredName]],
        );
        expect(definitions.rows).toHaveLength(2);
        expect(definitions.rows[0]).toEqual(definitions.rows[1]);
      }
    } finally {
      await restoredOwner.query('ROLLBACK');
    }
    return redetermined.length;
  }

  it('backs up and restores in a separate PostgreSQL cluster with preserved schema, ACLs, migration history and business state', async () => {
    const destination = await startPostgres('hospitalflow_p0212_restore_test');
    try {
      expect(destination.port).not.toBe(fixture.port);
      const restoredOwner = await destination.connect(roles.migration);
      await destination.provisionNotificationWorker();

      const registrar = await actor(home.h, uuid(), 'RECEPTIONIST');
      const patient = await current(
        registrar,
        'hospitalflow_care.register_patient($1,$2)',
        [home.h, shortCode()],
      );
      expect(
        await scalar(
          sync,
          'SELECT hospitalflow_care.verify_patient($1,$2) AS value',
          [home.h, patient],
        ),
      ).toBe(true);
      const patientSql =
        'SELECT to_jsonb(p) AS value FROM hospitalflow_care.patients p WHERE id=$1';
      const patientBefore = await scalar(owner, patientSql, [patient]);
      const blockedSubject = uuid();
      const decision = [uuid(), blockedSubject];
      const blockSql =
        "SELECT outcome,profile_id FROM hospitalflow_iam.apply_profile_sync_event('hospitalflow.identity.admin',$1::uuid,$2::uuid,'disable',NULL,1,NULL)";
      expect((await sync.query(blockSql, decision)).rows).toEqual([
        { outcome: 'PROFILE_DISABLED', profile_id: null },
      ]);
      const receiptSql =
        'SELECT to_jsonb(e) AS value FROM hospitalflow_iam.identity_sync_events e WHERE e.source_event_id=$1';
      const originalDecision = await scalar(owner, receiptSql, [decision[0]]);
      const archive = await fixture.archiveDatabase(owner);
      const duration = await destination.restoreDatabase(
        restoredOwner,
        archive.path,
      );
      expect(archive.bytes).toBeGreaterThan(0);
      expect(await history(restoredOwner)).toEqual(await history());
      expect(await evidence(restoredOwner)).toEqual(historicalRows);
      expect(await scalar(restoredOwner, patientSql, [patient])).toEqual(
        patientBefore,
      );
      const normalizedChecks = await verifyRestoredCatalog(restoredOwner);
      const business = `SELECT (SELECT outcome::text FROM hospitalflow_communication.event_resolutions WHERE event_id=$1) AS value`;
      expect(await scalar(restoredOwner, business, [historical.event])).toBe(
        'MATERIALIZED',
      );
      const restoredRuntime = await destination.connect(roles.runtime);
      const restoredSync = await destination.connect(roles.sync);
      expect(await scalar(restoredOwner, receiptSql, [decision[0]])).toEqual(
        originalDecision,
      );
      expect((await restoredSync.query(blockSql, decision)).rows).toEqual([
        { outcome: 'PROFILE_DISABLED', profile_id: null },
      ]);
      expect(await scalar(restoredOwner, receiptSql, [decision[0]])).toEqual(
        originalDecision,
      );
      expect(
        (
          await restoredSync.query(
            "SELECT hospitalflow_iam.provision_verified_profile($1::uuid,'Restore must retain the block') AS profile",
            [blockedSubject],
          )
        ).rows,
      ).toEqual([{ profile: null }]);
      expect(
        (
          await as(restoredRuntime, blockedSubject, () =>
            restoredRuntime.query(
              'SELECT * FROM hospitalflow_iam.own_profile_status()',
            ),
          )
        ).rows,
      ).toEqual([{ status: 'DISABLED', profile_id: null, display_name: null }]);
      const restoredWorker = await destination.connect(
        roles.notificationWorker,
      );
      const projection = await as(restoredRuntime, home.cleaner.subject, () =>
        restoredRuntime.query(
          `
        SELECT hospitalflow_communication.list_inbox($1,NULL,NULL,false,NULL,NULL,10) AS notice`,
          [home.h],
        ),
      );
      expect(projection.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            notice: expect.objectContaining({ resourceId: historical.offer }),
          }),
        ]),
      );
      expect((await handoffs(home.h, 1, restoredWorker)).rows).toHaveLength(1);
      await expect(
        restoredWorker.query('SELECT id FROM hospitalflow_care.patients'),
      ).rejects.toMatchObject(denied);
      await expect(handoffs(home.h, 10, restoredRuntime)).rejects.toMatchObject(
        denied,
      );
      const diff = await runPrisma(destination, restoredOwner, [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ]);
      expect(diff.stdout).toMatch(/No difference detected|Empty migration/i);
      console.info(
        'P02.12 isolated backup and restore ' +
          JSON.stringify({
            pgDumpExit: 0,
            pgRestoreExit: 0,
            backupMs: archive.milliseconds,
            restoreMs: duration,
            bytes: archive.bytes,
            normalizedChecks,
          }),
      );
    } finally {
      await destination.stop();
    }
  }, 120_000);

  it('records repeatable query-plan measurements on a mixed two-hospital synthetic workload', async () => {
    const site = await bootstrap('P0212-PERF');
    const outside = await bootstrap('P0212-PERF-OTHER');
    await configureWorker(site);
    await publish(site, 'task_assignments.created', true);
    const endpoint = await current(
      site.cleaner,
      "hospitalflow_communication.register_endpoint($1,'PUSH',$2,$3)",
      [site.h, uuid(), uuid()],
    );
    await worker.query(
      'SELECT hospitalflow_communication.verify_endpoint($1,$2,$3,$4)',
      [site.h, endpoint, site.cleaner.member, uuid()],
    );
    await current(
      site.cleaner,
      "hospitalflow_communication.configure_preference($1,'WORKFLOW','PUSH',true,0,$2)",
      [site.h, uuid()],
    );
    for (const s of [site, outside]) {
      await owner.query(
        `WITH requests AS (
        INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,room_id)
        SELECT $1,c.id,$2,$3 FROM hospitalflow_workflow.request_categories c,generate_series(1,160)
        WHERE c.code='CLEANING' RETURNING id
      ), tasks AS (
        INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,required,requires_verification)
        SELECT $1,r.id,'LOAD',true,false FROM requests r RETURNING id
      )
      INSERT INTO hospitalflow_workflow.task_assignments(hospital_id,task_id,staff_id) SELECT $1,t.id,$4 FROM tasks t`,
        [s.h, s.admin.member, s.room, s.cleaner.staff],
      );
    }
    const queued = await owner.query<{ event_id: string }>(
      `
      SELECT event_id FROM hospitalflow_workflow.outbox WHERE hospital_id=$1 AND event_type='task_assignments.created'
      ORDER BY created_at,event_id LIMIT 24`,
      [site.h],
    );
    expect(queued.rowCount).toBe(24);
    for (const event of queued.rows) await materialize(site.h, event.event_id);
    expect(
      await scalar(
        owner,
        "SELECT count(*)::int AS value FROM hospitalflow_communication.delivery_jobs WHERE hospital_id=$1 AND status='QUEUED'",
        [site.h],
      ),
    ).toBe(24);
    await owner.query('ANALYZE hospitalflow_workflow.outbox');
    await owner.query('ANALYZE hospitalflow_workflow.service_requests');
    await owner.query('ANALYZE hospitalflow_communication.delivery_jobs');
    type Plan = {
      'Node Type': string;
      'Index Name'?: string;
      'Actual Rows': number;
      Plans?: Plan[];
    };
    type Report = {
      Plan: Plan;
      'Planning Time': number;
      'Execution Time': number;
    };
    function indexes(p: Plan): string[] {
      return [
        ...(p['Index Name'] ? [p['Index Name']] : []),
        ...(p.Plans ?? []).flatMap(indexes),
      ];
    }
    const measurements: {
      name: string;
      principal: string;
      ms: number;
      plan: string;
      indexes: string[];
      rows: number;
    }[] = [];
    async function measure(
      name: string,
      c: Client,
      principal: string,
      sql: string,
      params: unknown[],
    ) {
      const {
        rows: [r],
      } = await c.query<{ 'QUERY PLAN': Report[] }>(
        'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql,
        params,
      );
      const report = r['QUERY PLAN'][0];
      measurements.push({
        name,
        principal,
        ms: report['Execution Time'],
        plan: report.Plan['Node Type'],
        indexes: indexes(report.Plan),
        rows: report.Plan['Actual Rows'],
      });
    }
    await as(runtime, site.admin.subject, async () => {
      await measure(
        'iam_permission',
        runtime,
        'runtime',
        "SELECT hospitalflow_iam.has_hospital_permission($1,'workflow.request.create')",
        [site.h],
      );
      await measure(
        'workflow_open_requests',
        runtime,
        'runtime',
        `SELECT id FROM hospitalflow_workflow.service_requests
        WHERE hospital_id=$1 AND status='OPEN' ORDER BY created_at,id LIMIT 25`,
        [site.h],
      );
    });
    await as(runtime, site.cleaner.subject, async () => {
      await measure(
        'notification_inbox',
        runtime,
        'runtime',
        'SELECT * FROM hospitalflow_communication.list_inbox($1,NULL,NULL,false,NULL,NULL,25)',
        [site.h],
      );
    });
    await measure(
      'pending_handoffs',
      worker,
      'worker',
      'SELECT * FROM hospitalflow_communication.pending_event_handoffs($1,25)',
      [site.h],
    );
    await measure(
      'handoff_query_plan',
      owner,
      'migration owner plan only',
      `SELECT o.event_id FROM hospitalflow_workflow.outbox o
      WHERE o.hospital_id=$1 AND NOT EXISTS (SELECT 1 FROM hospitalflow_communication.event_resolutions r WHERE r.hospital_id=$1 AND r.event_id=o.event_id)
      ORDER BY o.created_at,o.event_id LIMIT 25`,
      [site.h],
    );
    await worker.query('BEGIN');
    try {
      await measure(
        'claim_ten_jobs',
        worker,
        'worker',
        'SELECT * FROM hospitalflow_communication.claim_jobs($1,$2,10,30)',
        [site.h, uuid()],
      );
    } finally {
      await worker.query('ROLLBACK');
    }
    expect(
      await scalar(
        owner,
        "SELECT count(*)::int AS value FROM hospitalflow_communication.delivery_jobs WHERE hospital_id=$1 AND status='QUEUED'",
        [site.h],
      ),
    ).toBe(24);
    expect(measurements).toHaveLength(6);
    console.info(
      'P02.12 performance ' +
        JSON.stringify({
          requestsPerHospital: 160,
          hospitals: 2,
          jobs: 24,
          measurements,
        }),
    );
  });
});
