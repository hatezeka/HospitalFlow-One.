import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';
import request from 'supertest';
import { CursorCodec } from '../../src/http/cursor-codec.js';
import { withApiHttp } from '../support/api-http.js';
import { documentedJsonResponse } from '../support/openapi-http.js';
import { withContextualHttp } from '../support/contextual-http.js';
import { InboxApiProbeController, inboxProbePath } from '../support/inbox-http.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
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
  nutritionMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const schema = 'hospitalflow_communication';
const uuid = randomUUID;
const code = () => 'S' + uuid().slice(0, 7).toUpperCase();
const denied = /42501|permission denied|operation denied/i;
const invalid = /23514|required|invalid|no due|transition|obligation/i;
const conflict = /40001|version conflict/i;
const types = {
  read_event_contracts: 'uuid,integer',
  configure_worker: 'uuid,boolean,integer,uuid',
  configure_template: `uuid,text,${schema}.template_copy,${schema}.template_locale,integer,uuid`,
  configure_policy: 'uuid,uuid,uuid',
  publish_policy: `uuid,uuid,uuid,boolean,${schema}.notice_priority,boolean,integer,boolean,${schema}.notice_channel[],integer,integer,integer,uuid`,
  read_policy: 'uuid,uuid,integer',
  configure_preference: `uuid,${schema}.notice_category,${schema}.notice_channel,boolean,integer,uuid`,
  read_preferences: 'uuid',
  register_endpoint: `uuid,${schema}.notice_channel,uuid,uuid`,
  revoke_endpoint: 'uuid,uuid,uuid',
  recover_unknown: 'uuid,uuid,uuid,integer,uuid',
  list_inbox: `uuid,${schema}.notice_category,${schema}.notice_priority,boolean,timestamptz,uuid,integer`,
  unread_count: 'uuid',
  read_notification: 'uuid,uuid',
  mark_read: 'uuid,uuid',
  acknowledge: 'uuid,uuid',
  archive_notice: 'uuid,uuid',
  create_thread: 'uuid,uuid,uuid',
  read_thread: 'uuid,uuid',
  add_participant: 'uuid,uuid,uuid,integer,uuid',
  remove_participant: 'uuid,uuid,uuid,integer,uuid',
  send_message: 'uuid,uuid,text,uuid',
  list_messages: 'uuid,uuid,timestamptz,uuid,integer',
  confirm_message_receipt: 'uuid,uuid,uuid',
  configure_audit_grant: `uuid,uuid,${schema}.audit_scope,boolean,uuid`,
  read_audit: `uuid,${schema}.audit_scope,uuid,timestamptz,uuid,integer`,
  read_trace: 'uuid,uuid',
  trace_inbox: 'uuid,uuid',
  configure_retention: `uuid,${schema}.retention_scope,integer,boolean,integer,uuid`,
  apply_inbox_retention: 'uuid,integer,uuid',
} as const;
type Actor = {
  id: string;
  email: null;
  member: string;
  profile: string;
  staff: string;
};
type Scope = {
  h: string;
  department: string;
  room: string;
  admin: Actor;
  cleaner: Actor;
  peer: Actor;
};
type Notice = {
  recipientId: string;
  createdAt: string;
  readAt?: string;
  acknowledgmentDueAt?: string;
};
type Lease = {
  job_id: string;
  fence: string;
  attempt: number;
  expires_at: string;
  channel: string;
};
type Outcome = { event_id: string; outcome: string; recipient_count: number };
type Options = {
  mandatory?: boolean;
  ack?: number;
  escalate?: boolean;
  attempts?: number;
  external?: boolean;
  priority?: string;
};

function operation(
  namespace: string,
  name: string,
  signature: string,
  args: unknown[],
) {
  const params = signature.split(',');
  if (params.length !== args.length)
    throw new Error('Incorrect fixture operation arguments.');
  const bindings = Prisma.join(
    args.map((value, i) =>
      params[i].endsWith('[]') && Array.isArray(value)
        ? Prisma.sql`ARRAY[${Prisma.join(value)}]::${Prisma.raw(params[i])}`
        : Prisma.sql`${value}::${Prisma.raw(params[i])}`,
    ),
  );
  return Prisma.sql`${Prisma.raw(namespace + '.' + name)}(${bindings})`;
}

describe('Communication, notifications and audit on PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let worker: Client;
  let otherWorker: Client;
  let db: DatabaseService;
  let baseline: Scope;
  let baselineEvent: string;
  let previousHistory: Awaited<ReturnType<typeof history>>;
  let previousRecords: Awaited<ReturnType<typeof snapshot>>;
  let setupMs: number;
  const started = performance.now();

  async function first<T extends Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) {
    return (await owner.query<T>(sql, params)).rows[0];
  }
  async function key(sql: string, params: unknown[] = []) {
    return (await first<{ id: string }>(sql, params)).id;
  }
  function expression(op: keyof typeof types, args: unknown[]) {
    return operation(schema, op, types[op], args);
  }
  function value<T = string>(who: Actor, fn: Prisma.Sql) {
    return db.transactionAs(who, async (tx) => {
      const [row] = await tx.$queryRaw<{ result: T }[]>(
        Prisma.sql`SELECT ${fn} AS result`,
      );
      return row.result;
    });
  }
  function call<T = string>(
    who: Actor,
    op: keyof typeof types,
    ...args: unknown[]
  ) {
    return value<T>(who, expression(op, args));
  }
  function rows<T>(who: Actor, op: keyof typeof types, ...args: unknown[]) {
    return db.transactionAs(who, (tx) =>
      tx.$queryRaw<T[]>(Prisma.sql`SELECT * FROM ${expression(op, args)}`),
    );
  }
  function appValues<T>(
    who: Actor,
    op: keyof typeof types,
    ...args: unknown[]
  ) {
    return db.transactionAs(who, async (tx) =>
      (
        await tx.$queryRaw<{ result: T }[]>(
          Prisma.sql`SELECT ${expression(op, args)} AS result`,
        )
      ).map((row) => row.result),
    );
  }
  function domain(
    who: Actor,
    ns: string,
    op: string,
    signature: string,
    ...args: unknown[]
  ) {
    return value(who, operation('hospitalflow_' + ns, op, signature, args));
  }
  async function actor(h: string, role: string): Promise<Actor> {
    const id = uuid();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic participant') RETURNING id",
      [id],
    );
    const member = await key(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL'",
      [member, role],
    );
    const staff = await key(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [h, member, code()],
    );
    return { id, email: null, member, profile, staff };
  }
  async function scope(enableWorker = true): Promise<Scope> {
    const h = await key(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic hospital','UTC') RETURNING id",
      [code()],
    );
    const department = await key(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'OPS','Synthetic operations') RETURNING id",
      [h],
    );
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,'B','Synthetic building') RETURNING id",
      [h],
    );
    const floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [h, building],
    );
    const room = await key(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,'R','OTHER') RETURNING id",
      [h, floor],
    );
    const admin = await actor(h, 'HOSPITAL_ADMIN');
    const cleaner = await actor(h, 'CLEANER');
    const peer = await actor(h, 'CLEANER');
    if (enableWorker) await call(admin, 'configure_worker', h, true, 0, uuid());
    return { h, department, room, admin, cleaner, peer };
  }
  async function work(s: Scope) {
    const r = await domain(
      s.admin,
      'workflow',
      'create_request',
      'uuid,text,uuid,uuid,uuid,uuid,uuid,uuid',
      s.h,
      'CLEANING',
      null,
      null,
      null,
      null,
      s.room,
      uuid(),
    );
    const task = await domain(
      s.admin,
      'workflow',
      'create_task',
      'uuid,uuid,text,uuid,boolean,boolean,integer,uuid',
      s.h,
      r,
      'CLEAN_SYNTHETIC',
      null,
      true,
      false,
      0,
      uuid(),
    );
    const assignment = await domain(
      s.admin,
      'workflow',
      'assign_task',
      'uuid,uuid,uuid,boolean,integer,uuid',
      s.h,
      task,
      s.cleaner.staff,
      false,
      0,
      uuid(),
    );
    return {
      r,
      task,
      assignment,
      event: await nativeEvent(s.h, assignment, 'task_assignments.created'),
    };
  }
  async function nativeEvent(h: string, resource: string, eventName: string) {
    return (
      await first<{ id: string }>(
        'SELECT e.id FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id WHERE e.hospital_id=$1 AND e.resource_id=$2 AND e.event_type=$3 ORDER BY e.created_at DESC,e.id DESC LIMIT 1',
        [h, resource, eventName],
      )
    ).id;
  }
  async function publish(s: Scope, eventName: string, options: Options = {}) {
    const contract = await key(
      `SELECT id FROM ${schema}.event_contracts WHERE event_type=$1 AND schema_version=1`,
      [eventName],
    );
    const template = await call(
      s.admin,
      'configure_template',
      s.h,
      code(),
      'ACTION_REQUIRED',
      'SQ',
      0,
      uuid(),
    );
    const policy = await call(
      s.admin,
      'configure_policy',
      s.h,
      contract,
      uuid(),
    );
    const routes = options.external ? ['IN_APP', 'PUSH'] : ['IN_APP'];
    const args = [
      s.h,
      policy,
      template,
      true,
      options.priority ?? 'NORMAL',
      options.mandatory ?? false,
      options.ack ?? null,
      options.escalate ?? false,
      routes,
      options.attempts ?? 3,
      1,
    ] as const;
    const revision = await call(s.admin, 'publish_policy', ...args, 0, uuid());
    return { contract, template, policy, revision, args };
  }
  async function endpoint(s: Scope, member = s.cleaner, category = 'WORKFLOW') {
    const reference = uuid();
    const endpointId = await call(
      member,
      'register_endpoint',
      s.h,
      'PUSH',
      reference,
      uuid(),
    );
    await worker.query(`SELECT ${schema}.verify_endpoint($1,$2,$3,$4)`, [
      s.h,
      endpointId,
      member.member,
      uuid(),
    ]);
    await call(
      member,
      'configure_preference',
      s.h,
      category,
      'PUSH',
      true,
      0,
      uuid(),
    );
    return { endpointId, reference };
  }
  async function materialize(h: string, event: string, client = worker) {
    const result = await client.query<Outcome>(
      `SELECT * FROM ${schema}.materialize_event($1,$2)`,
      [h, event],
    );
    return result.rows[0];
  }
  function inbox(
    s: Scope,
    who = s.cleaner,
    max = 50,
    time: string | null = null,
    before: string | null = null,
    archived = false,
  ) {
    return appValues<Notice>(
      who,
      'list_inbox',
      s.h,
      null,
      null,
      archived,
      time,
      before,
      max,
    );
  }
  async function lease(
    h: string,
    client = worker,
    batch = uuid(),
    max = 10,
    seconds = 30,
  ) {
    return (
      await client.query<Lease>(
        `SELECT * FROM ${schema}.claim_jobs($1,$2,$3,$4)`,
        [h, batch, max, seconds],
      )
    ).rows;
  }
  function start(h: string, job: Lease, client = worker) {
    return client.query<{
      endpoint_reference: string;
      payload: Record<string, string>;
    }>(`SELECT * FROM ${schema}.begin_submission($1,$2,$3)`, [
      h,
      job.job_id,
      job.fence,
    ]);
  }
  async function outcome(
    h: string,
    job: Lease,
    kind: string,
    proof: string | null = null,
    client = worker,
  ) {
    return (
      await client.query<{ id: string }>(
        `SELECT ${schema}.record_outcome($1,$2,$3,$4,$5) AS id`,
        [h, job.job_id, job.fence, kind, proof],
      )
    ).rows[0].id;
  }
  async function status(job: Lease) {
    return first<{ status: string; version: number; attempt_count: number }>(
      `SELECT status,version,attempt_count FROM ${schema}.delivery_jobs WHERE id=$1`,
      [job.job_id],
    );
  }
  async function queued(options: Options = {}) {
    const s = await scope();
    await publish(s, 'task_assignments.created', {
      ...options,
      external: true,
    });
    const address = await endpoint(s);
    const w = await work(s);
    expect(await materialize(s.h, w.event)).toMatchObject({
      outcome: 'MATERIALIZED',
      recipient_count: 1,
    });
    return { s, w, address };
  }
  const waitSecond = () => owner.query('SELECT pg_sleep(1.05)');

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations ORDER BY migration_name',
      )
    ).rows;
  }
  function snapshot() {
    return first(
      `SELECT
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM hospitalflow_workflow.workflow_events x WHERE hospital_id=$1) AS audit,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY event_id) FROM hospitalflow_workflow.outbox x WHERE hospital_id=$1) AS outbox,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM hospitalflow_nutrition.food_sensitivities x WHERE hospital_id=$1) AS sensitivities,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM hospitalflow_nutrition.sensitivity_evidence x WHERE hospital_id=$1) AS sensitivity_evidence,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM hospitalflow_nutrition.menu_offers x WHERE hospital_id=$1) AS capacity,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM hospitalflow_pharmacy.batches x WHERE hospital_id=$1) AS batches,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY batch_id,location_id) FROM hospitalflow_pharmacy.stock_balances x WHERE hospital_id=$1) AS stock,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM hospitalflow_pharmacy.stock_transactions x WHERE hospital_id=$1) AS stock_history,
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM hospitalflow_equipment.reservations x WHERE hospital_id=$1) AS reservations`,
      [baseline.h],
    );
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0211_test');
    owner = await fixture.connect(roles.migration);
    worker = await fixture.connect(roles.notificationWorker);
    otherWorker = await fixture.connect(roles.notificationWorker);
    db = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    const config = await fixture.stageMigrations('nutrition');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    baseline = await scope(false);
    baselineEvent = (await work(baseline)).event;
    await seedPriorRecords();
    previousHistory = await history();
    previousRecords = await snapshot();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    setupMs = performance.now() - started;
  });

  afterAll(async () => {
    try {
      await db?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  async function person(s: Scope) {
    const doctor = await actor(s.h, 'DOCTOR');
    const nurse = await actor(s.h, 'NURSE');
    const patientActor = await actor(s.h, 'PATIENT');
    const patient = await key(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',clock_timestamp()) RETURNING id",
      [s.h, code()],
    );
    const link = await key(
      'INSERT INTO hospitalflow_care.patient_account_links(hospital_id,patient_id,profile_id) VALUES($1,$2,$3) RETURNING id',
      [s.h, patient, patientActor.profile],
    );
    const encounter = await key(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [s.h, patient, doctor.staff, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounter],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN'),($1,$2,$4,'NURSE')",
      [s.h, encounter, doctor.staff, nurse.staff],
    );
    return { patient, encounter, doctor, nurse, patientActor, link };
  }

  async function patientRequest(
    s: Scope,
    p: Awaited<ReturnType<typeof person>>,
  ) {
    return domain(
      p.patientActor,
      'workflow',
      'create_request',
      'uuid,text,uuid,uuid,uuid,uuid,uuid,uuid',
      s.h,
      'PATIENT_ASSISTANCE',
      p.patient,
      p.encounter,
      null,
      null,
      null,
      uuid(),
    );
  }

  async function seedPriorRecords() {
    const { h, department, admin } = baseline;
    const p = await person(baseline);
    const sensitivity = await key(
      "INSERT INTO hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,kind) VALUES($1,$2,'ALLERGY') RETURNING id",
      [h, p.patient],
    );
    await owner.query(
      `INSERT INTO hospitalflow_nutrition.sensitivity_evidence(hospital_id,patient_id,encounter_id,sensitivity_id,revision,status,source,recorded_by_membership_id)
      VALUES($1,$2,$3,$4,1,'REPORTED','PATIENT',$5)`,
      [h, p.patient, p.encounter, sensitivity, p.patientActor.member],
    );
    const meal = await key(
      "INSERT INTO hospitalflow_nutrition.meals(hospital_id,code,active,configured_by_staff_id) VALUES($1,'FIXTURE',true,$2) RETURNING id",
      [h, admin.staff],
    );
    const mealRevision = await key(
      `INSERT INTO hospitalflow_nutrition.meal_revisions(hospital_id,meal_id,revision,display_name,category_code,texture_code,
        composition_complete,declarations_complete,source_reference,published_by_staff_id)
      VALUES($1,$2,1,'Synthetic','FIXTURE','FIXTURE',false,false,'FIXTURE',$3) RETURNING id`,
      [h, meal, admin.staff],
    );
    const service = await key(
      `INSERT INTO hospitalflow_nutrition.service_periods(hospital_id,department_id,service_date,period_code,hospital_timezone,starts_at,ends_at,active,configured_by_staff_id)
      VALUES($1,$2,(NOW() AT TIME ZONE 'UTC')::date+1,'FIXTURE','UTC',
        ((NOW() AT TIME ZONE 'UTC')::date+1+TIME '08:00') AT TIME ZONE 'UTC',
        ((NOW() AT TIME ZONE 'UTC')::date+1+TIME '09:00') AT TIME ZONE 'UTC',true,$3) RETURNING id`,
      [h, department, admin.staff],
    );
    await domain(
      admin,
      'nutrition',
      'configure_offer',
      'uuid,uuid,uuid,integer,boolean,integer,uuid',
      h,
      service,
      mealRevision,
      7,
      true,
      0,
      uuid(),
    );
    const specialization = await key(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,'RX','Synthetic') RETURNING id",
      [h],
    );
    const unit = await key(
      "INSERT INTO hospitalflow_pharmacy.inventory_units(hospital_id,code,label,decimal_places,configured_by_staff_id) VALUES($1,'UNIT','Synthetic',0,$2) RETURNING id",
      [h, admin.staff],
    );
    const product = await key(
      "INSERT INTO hospitalflow_pharmacy.products(hospital_id,base_unit_id,code,active,created_by_staff_id) VALUES($1,$2,'FIXTURE',true,$3) RETURNING id",
      [h, unit, admin.staff],
    );
    const revision = await key(
      `INSERT INTO hospitalflow_pharmacy.product_revisions(hospital_id,product_id,base_unit_id,revision,display_name,form_code,strength_label,source_code,specialization_id,published_by_staff_id)
      VALUES($1,$2,$3,1,'Synthetic','FIXTURE','Synthetic','LOCAL',$4,$5) RETURNING id`,
      [h, product, unit, specialization, admin.staff],
    );
    const batch = await key(
      `INSERT INTO hospitalflow_pharmacy.batches(hospital_id,product_id,product_revision_id,base_unit_id,steward_department_id,lot_code,expires_on,registered_by_staff_id)
      VALUES($1,$2,$3,$4,$5,'FIXTURE',CURRENT_DATE+120,$6) RETURNING id`,
      [h, product, revision, unit, department, admin.staff],
    );
    const location = await key(
      "INSERT INTO hospitalflow_pharmacy.stock_locations(hospital_id,department_id,code,label,kind,active,configured_by_staff_id) VALUES($1,$2,'FIXTURE','Synthetic','ORDINARY',true,$3) RETURNING id",
      [h, department, admin.staff],
    );
    const pharmacist = await actor(h, 'PHARMACIST');
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
      [h, pharmacist.staff, department],
    );
    await domain(
      pharmacist,
      'pharmacy',
      'receive_stock',
      'uuid,uuid,uuid,uuid,text,text,uuid',
      h,
      batch,
      location,
      unit,
      '5',
      'FIXTURE-RECEIPT',
      uuid(),
    );
    const category = await key(
      "INSERT INTO hospitalflow_equipment.categories(hospital_id,code,name) VALUES($1,'WHEELCHAIR','Synthetic') RETURNING id",
      [h],
    );
    const equipment = await key(
      "INSERT INTO hospitalflow_equipment.assets(hospital_id,category_id,asset_code,display_name) VALUES($1,$2,'FIXTURE','Synthetic') RETURNING id",
      [h, category],
    );
    await owner.query(
      "INSERT INTO hospitalflow_equipment.reservations(hospital_id,asset_id,purpose,reserved_by_staff_id) VALUES($1,$2,'OPERATIONS',$3)",
      [h, equipment, admin.staff],
    );
  }

  it('upgrades the sixteen-migration baseline, preserves populated audit, outbox, stock, allergies, capacity and reservations, and repeats deploy', async () => {
    expect(previousHistory).toHaveLength(16);
    expect(previousHistory[15]).toEqual({
      migration_name: nutritionMigration,
      checksum:
        '597ac5b7271e6c98b305c6cc556880ab227e9243f850984d034940e72ff26f64',
    });
    const deployed = await history();
    expect(deployed).toHaveLength(42);
    expect(deployed.slice(0, 16)).toEqual(previousHistory);
    expect(deployed[16].migration_name).toBe(communicationMigration);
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
    for (const entry of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + entry.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        entry.checksum,
      );
    }
    for (const oldRows of Object.values(previousRecords))
      expect(oldRows).not.toEqual(null);
    expect(await snapshot()).toEqual(previousRecords);
    const repeat = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(repeat.stdout).toContain('No pending migrations');
    expect(await snapshot()).toEqual(previousRecords);
    expect(await history()).toEqual(deployed);
    console.info('P02.11 fixture setup: ' + Math.round(setupMs) + ' ms');
  });

  it('preserves the authoritative event and deduplicates concurrent publication of a historical assignment', async () => {
    const s = baseline;
    await call(s.admin, 'configure_worker', s.h, true, 0, uuid());
    const before = await first<{ count: number }>(
      'SELECT count(*)::int AS count FROM hospitalflow_workflow.outbox WHERE hospital_id=$1',
      [s.h],
    );
    await publish(s, 'task_assignments.created');
    const result = {
      event_id: baselineEvent,
      outcome: 'MATERIALIZED',
      recipient_count: 1,
    };
    expect(
      await Promise.all([
        materialize(s.h, baselineEvent),
        materialize(s.h, baselineEvent, otherWorker),
      ]),
    ).toEqual([result, result]);
    expect(
      await first(
        'SELECT count(*)::int AS count FROM hospitalflow_workflow.outbox WHERE hospital_id=$1',
        [s.h],
      ),
    ).toEqual(before);
    expect(
      await first(
        `SELECT count(*)::int AS count FROM ${schema}.notifications WHERE event_id=$1`,
        [baselineEvent],
      ),
    ).toEqual({ count: 1 });
    expect(
      await first(
        `SELECT count(*)::int AS count FROM ${schema}.recipients r JOIN ${schema}.notifications n ON n.id=r.notification_id WHERE n.event_id=$1 AND r.membership_id=$2`,
        [baselineEvent, s.cleaner.member],
      ),
    ).toEqual({ count: 1 });
    expect(await inbox(s, s.peer)).toEqual([]);
  });

  it('keeps unknown, known-without-policy and invalid-context events distinct, with no delivery', async () => {
    const s = await scope();
    const w = await work(s);
    const unknown = await nativeEvent(s.h, w.task, 'tasks.created');
    expect(await materialize(s.h, unknown)).toMatchObject({
      outcome: 'UNSUPPORTED',
      recipient_count: 0,
    });
    expect(await materialize(s.h, w.event)).toMatchObject({
      outcome: 'NO_POLICY',
      recipient_count: 0,
    });
    await publish(s, 'service_requests.created');
    const wrongContext = await nativeEvent(
      s.h,
      w.r,
      'service_requests.created',
    );
    expect(await materialize(s.h, wrongContext)).toMatchObject({
      outcome: 'INVALID_CONTEXT',
      recipient_count: 0,
    });
    expect(await materialize(s.h, w.event)).toMatchObject({
      outcome: 'NO_POLICY',
    });
    expect(await inbox(s)).toEqual([]);
  });

  it('authorizes policy publication, rejects stale revisions and operational criticality, and preserves pinned history', async () => {
    const s = await scope();
    const p = await publish(s, 'task_assignments.created');
    await expect(
      call(s.cleaner, 'publish_policy', ...p.args, 1, uuid()),
    ).rejects.toThrow(denied);
    await expect(
      call(s.admin, 'publish_policy', ...p.args, 0, uuid()),
    ).rejects.toThrow(conflict);
    const critical = [...p.args];
    critical[4] = 'CRITICAL';
    await expect(
      call(s.admin, 'publish_policy', ...critical, 1, uuid()),
    ).rejects.toThrow(invalid);
    const w = await work(s);
    await materialize(s.h, w.event);
    await call(s.admin, 'publish_policy', ...p.args, 1, uuid());
    expect(await rows(s.admin, 'read_policy', s.h, p.policy, 10)).toMatchObject(
      [
        { revision: 2, current_version: true, priority: 'NORMAL' },
        { revision: 1, current_version: false, priority: 'NORMAL' },
      ],
    );
    expect(
      await first(
        `SELECT revision_id FROM ${schema}.notifications WHERE event_id=$1`,
        [w.event],
      ),
    ).toEqual({ revision_id: p.revision });
    await expect(
      owner.query(
        `UPDATE ${schema}.policy_revisions SET priority='LOW' WHERE id=$1`,
        [p.revision],
      ),
    ).rejects.toThrow(/protected/i);
    await expect(
      owner.query(
        `INSERT INTO ${schema}.policy_channels(hospital_id,revision_id,channel) VALUES($1,$2,'SMS')`,
        [s.h, p.revision],
      ),
    ).rejects.toThrow(/publishing transaction/i);
  });

  it('enforces real patient links, revocation and hospital ownership even for a known reference', async () => {
    const s = await scope();
    const foreign = await scope();
    const p = await person(s);
    const other = await person(s);
    await publish(s, 'service_requests.created');
    const request = await patientRequest(s, p);
    const event = await nativeEvent(s.h, request, 'service_requests.created');
    await expect(materialize(foreign.h, event)).rejects.toThrow(denied);
    expect(await materialize(s.h, event)).toMatchObject({
      outcome: 'MATERIALIZED',
      recipient_count: 1,
    });
    const [notice] = await inbox(s, p.patientActor);
    expect(await inbox(s, other.patientActor)).toEqual([]);
    await expect(
      call(other.patientActor, 'read_notification', s.h, notice.recipientId),
    ).rejects.toThrow(denied);
    await expect(
      call(foreign.cleaner, 'read_notification', foreign.h, notice.recipientId),
    ).rejects.toThrow(denied);
    await owner.query(
      'UPDATE hospitalflow_care.patient_account_links SET ended_at=clock_timestamp() WHERE id=$1',
      [p.link],
    );
    await expect(
      call(p.patientActor, 'read_notification', s.h, notice.recipientId),
    ).rejects.toThrow(denied);
  });

  it('paginates the private inbox with a stable cursor and records read separately from mandatory acknowledgment', async () => {
    const s = await scope();
    await publish(s, 'task_assignments.created', { mandatory: true, ack: 60 });
    for (let i = 0; i < 3; i++) await materialize(s.h, (await work(s)).event);
    const full = await inbox(s);
    const firstPage = await inbox(s, s.cleaner, 1);
    expect(firstPage).toEqual(full.slice(0, 1));
    const { recipientId, createdAt } = firstPage[0];
    expect(createdAt).toMatch(/Z$/);
    expect(await inbox(s, s.cleaner, 2, createdAt, recipientId)).toEqual(
      full.slice(1),
    );
    expect(
      await appValues(
        s.cleaner,
        'list_inbox',
        s.h,
        'WORKFLOW',
        'HIGH',
        false,
        null,
        null,
        25,
      ),
    ).toEqual([]);
    await expect(inbox(s, s.cleaner, 101)).rejects.toThrow(invalid);
    expect(await call<bigint>(s.cleaner, 'unread_count', s.h)).toBe(3n);
    await expect(call(s.peer, 'acknowledge', s.h, recipientId)).rejects.toThrow(
      denied,
    );
    const read = await call<Notice>(s.cleaner, 'mark_read', s.h, recipientId);
    expect(read.readAt).toMatch(/Z$/);
    expect(read).not.toHaveProperty('acknowledgedAt');
    expect(await call(s.cleaner, 'mark_read', s.h, recipientId)).toEqual(read);
    await expect(
      call(s.cleaner, 'archive_notice', s.h, recipientId),
    ).rejects.toThrow(/unresolved/i);
    const results = await Promise.all([
      call(s.cleaner, 'acknowledge', s.h, recipientId),
      call(s.cleaner, 'acknowledge', s.h, recipientId),
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toHaveProperty('acknowledgedAt');
    expect(await call<bigint>(s.cleaner, 'unread_count', s.h)).toBe(2n);
    await call(s.cleaner, 'archive_notice', s.h, recipientId);
    expect(await inbox(s)).toHaveLength(2);
    expect(await inbox(s, s.cleaner, 50, null, null, true)).toHaveLength(3);
  });

  it('honors optional opt-out and preserves mandatory inbox delivery without unverified external delivery', async () => {
    const s = await scope();
    const p = await publish(s, 'task_assignments.created', { external: true });
    await call(
      s.cleaner,
      'configure_preference',
      s.h,
      'WORKFLOW',
      'IN_APP',
      false,
      0,
      uuid(),
    );
    await call(
      s.cleaner,
      'configure_preference',
      s.h,
      'WORKFLOW',
      'PUSH',
      true,
      0,
      uuid(),
    );
    const ref = uuid();
    const address = await call(
      s.cleaner,
      'register_endpoint',
      s.h,
      'PUSH',
      ref,
      uuid(),
    );
    await expect(
      worker.query(`SELECT ${schema}.verify_endpoint($1,$2,$3,$4)`, [
        s.h,
        address,
        s.peer.member,
        uuid(),
      ]),
    ).rejects.toThrow(denied);
    expect(await materialize(s.h, (await work(s)).event)).toMatchObject({
      outcome: 'SUPPRESSED',
      recipient_count: 0,
    });
    await call(
      s.admin,
      'publish_policy',
      s.h,
      p.policy,
      p.template,
      true,
      'HIGH',
      true,
      60,
      false,
      ['IN_APP', 'PUSH'],
      3,
      1,
      1,
      uuid(),
    );
    const w = await work(s);
    expect(await materialize(s.h, w.event)).toMatchObject({
      outcome: 'MATERIALIZED',
      recipient_count: 1,
    });
    expect(await inbox(s)).toHaveLength(1);
    expect(await lease(s.h)).toEqual([]);
    expect(await rows(s.cleaner, 'read_preferences', s.h)).toMatchObject([
      { channel: 'IN_APP', enabled: false },
      { channel: 'PUSH', enabled: true },
    ]);
  });

  it('denies revoked assignments before materialization and revoked memberships before retrieval', async () => {
    const s = await scope();
    await publish(s, 'task_assignments.created');
    const old = await work(s);
    const before = await first<{ version: number }>(
      'SELECT version FROM hospitalflow_workflow.tasks WHERE id=$1',
      [old.task],
    );
    await domain(
      s.admin,
      'workflow',
      'assign_task',
      'uuid,uuid,uuid,boolean,integer,uuid',
      s.h,
      old.task,
      s.peer.staff,
      true,
      before.version,
      uuid(),
    );
    expect(await materialize(s.h, old.event)).toMatchObject({
      outcome: 'NO_RECIPIENT',
      recipient_count: 0,
    });
    const next = await work(s);
    await materialize(s.h, next.event);
    const [notice] = await inbox(s);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [s.cleaner.member],
    );
    await expect(
      call(s.cleaner, 'read_notification', s.h, notice.recipientId),
    ).rejects.toThrow(denied);
  });

  it('checks assigned-reader authorization against a concurrent reassignment before returning a notice', async () => {
    const s = await scope();
    await publish(s, 'task_assignments.created');
    const w = await work(s);
    await materialize(s.h, w.event);
    const [notice] = await inbox(s);
    const writer = await fixture.connect(roles.runtime);
    try {
      await writer.query('BEGIN');
      await writer.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [s.admin.id],
      );
      const task = await first<{ version: number }>(
        'SELECT version FROM hospitalflow_workflow.tasks WHERE id=$1',
        [w.task],
      );
      await writer.query(
        'SELECT hospitalflow_workflow.assign_task($1,$2,$3,true,$4,$5)',
        [s.h, w.task, s.peer.staff, task.version, uuid()],
      );
      const read = expect(
        call(s.cleaner, 'read_notification', s.h, notice.recipientId),
      ).rejects.toThrow(denied);
      await writer.query('COMMIT');
      await read;
    } finally {
      await writer.end();
    }
  });

  it('claims disjoint jobs in concurrent transactions and exposes only allowlisted submission fields', async () => {
    const { s, address } = await queued();
    await materialize(s.h, (await work(s)).event);
    const batch = uuid();
    await worker.query('BEGIN');
    let firstLease: Lease;
    let otherLease: Lease;
    try {
      [firstLease] = await lease(s.h, worker, batch, 1);
      [otherLease] = await lease(s.h, otherWorker, uuid(), 1);
      expect(firstLease.job_id).not.toBe(otherLease.job_id);
      expect(Object.keys(firstLease).sort()).toEqual([
        'attempt',
        'channel',
        'expires_at',
        'fence',
        'job_id',
      ]);
      expect(await lease(s.h, worker, batch, 1)).toEqual([firstLease]);
      await worker.query('COMMIT');
    } catch (error) {
      await worker.query('ROLLBACK');
      throw error;
    }
    await expect(lease(s.h, worker, batch, 2)).rejects.toThrow(
      /conflicting delivery claim/i,
    );
    await expect(lease(s.h, worker, uuid(), 51)).rejects.toThrow(invalid);
    expect(await lease(s.h)).toEqual([]);
    await expect(outcome(s.h, firstLease, 'ACCEPTED', uuid())).rejects.toThrow(
      /recorded first/i,
    );
    const submit = (await start(s.h, firstLease)).rows[0];
    expect(submit.endpoint_reference).toBe(address.reference);
    expect(Object.keys(submit.payload).sort()).toEqual([
      'body',
      'notificationId',
      'title',
    ]);
    expect((await start(s.h, firstLease)).rows[0]).toEqual(submit);
    await expect(
      worker.query(`SELECT ${schema}.confirm_provider_receipt($1,$2,$3,$4)`, [
        s.h,
        firstLease.job_id,
        uuid(),
        uuid(),
      ]),
    ).rejects.toThrow(/acceptance is required/i);
    const accepted = uuid();
    const delivered = uuid();
    const proof = await Promise.all([
      outcome(s.h, firstLease, 'ACCEPTED', accepted),
      outcome(s.h, firstLease, 'ACCEPTED', accepted, otherWorker),
    ]);
    expect(proof[0]).toBe(proof[1]);
    expect(await status(firstLease)).toMatchObject({
      status: 'ACCEPTED',
      attempt_count: 1,
    });
    const confirm = () =>
      worker.query(
        `SELECT ${schema}.confirm_provider_receipt($1,$2,$3,$4) AS id`,
        [s.h, firstLease.job_id, accepted, delivered],
      );
    expect((await confirm()).rows).toEqual((await confirm()).rows);
    expect(await status(firstLease)).toMatchObject({ status: 'CONFIRMED' });
    expect(
      await first(
        `SELECT array_agg(kind::text ORDER BY kind) AS stages FROM ${schema}.delivery_evidence WHERE job_id=$1`,
        [firstLease.job_id],
      ),
    ).toEqual({ stages: ['CLAIMED', 'STARTED', 'ACCEPTED', 'CONFIRMED'] });
  });

  it('reclaims an expired unsubmitted lease exactly once, rejects its old fence and renews the current lease', async () => {
    const { s } = await queued();
    const [past] = await lease(s.h, worker, uuid(), 1, 1);
    await waitSecond();
    const reclaimed = (
      await Promise.all([lease(s.h, worker), lease(s.h, otherWorker)])
    ).flat();
    expect(reclaimed).toHaveLength(1);
    const current = reclaimed[0];
    expect(current).toMatchObject({ job_id: past.job_id, attempt: 2 });
    expect(current.fence).not.toBe(past.fence);
    await expect(start(s.h, past)).rejects.toThrow(denied);
    await expect(outcome(s.h, past, 'PERMANENT_FAILURE')).rejects.toThrow(
      denied,
    );
    const renewal = await worker.query<{ until: string }>(
      `SELECT ${schema}.renew_lease($1,$2,$3,90) AS until`,
      [s.h, current.job_id, current.fence],
    );
    expect(Date.parse(renewal.rows[0].until)).toBeGreaterThan(
      Date.parse(current.expires_at),
    );
    expect(
      await first(
        `SELECT count(*)::int AS count FROM ${schema}.delivery_evidence WHERE job_id=$1 AND kind='LEASE_EXPIRED'`,
        [past.job_id],
      ),
    ).toEqual({ count: 1 });
  });

  it('schedules temporary retries, deduplicates the result and exhausts attempts without reopening the job', async () => {
    const { s } = await queued({ attempts: 2 });
    const [firstLease] = await lease(s.h);
    await start(s.h, firstLease);
    const tmp = await outcome(s.h, firstLease, 'TEMPORARY_FAILURE');
    expect(await outcome(s.h, firstLease, 'TEMPORARY_FAILURE')).toBe(tmp);
    expect(await status(firstLease)).toMatchObject({
      status: 'RETRY_WAIT',
      attempt_count: 1,
    });
    expect(await lease(s.h)).toEqual([]);
    await waitSecond();
    const [last] = await lease(s.h);
    expect(last).toMatchObject({ job_id: firstLease.job_id, attempt: 2 });
    await expect(outcome(s.h, firstLease, 'TEMPORARY_FAILURE')).rejects.toThrow(
      denied,
    );
    await start(s.h, last);
    await outcome(s.h, last, 'TEMPORARY_FAILURE');
    expect(await status(last)).toMatchObject({
      status: 'EXHAUSTED',
      attempt_count: 2,
    });
    expect(await lease(s.h)).toEqual([]);
    expect(
      await first(
        `SELECT count(*)::int AS count FROM ${schema}.delivery_evidence WHERE job_id=$1 AND kind='TEMPORARY_FAILURE'`,
        [last.job_id],
      ),
    ).toEqual({ count: 2 });
    await expect(
      owner.query(
        `UPDATE ${schema}.delivery_jobs SET status='QUEUED',last_error=NULL,version=version+1 WHERE id=$1`,
        [last.job_id],
      ),
    ).rejects.toThrow(/protected/i);
  });

  it('keeps permanent failure terminal and distinguishes unknown dispatch from a confirmed outcome', async () => {
    const { s } = await queued();
    const [permanent] = await lease(s.h);
    await start(s.h, permanent);
    await outcome(s.h, permanent, 'PERMANENT_FAILURE');
    expect(await status(permanent)).toMatchObject({ status: 'FAILED' });
    await materialize(s.h, (await work(s)).event);
    const [uncertain] = await lease(s.h, worker, uuid(), 1, 1);
    await start(s.h, uncertain);
    await waitSecond();
    expect(await lease(s.h)).toEqual([]);
    const current = await status(uncertain);
    expect(current).toMatchObject({ status: 'UNKNOWN', attempt_count: 1 });
    await expect(outcome(s.h, uncertain, 'ACCEPTED', uuid())).rejects.toThrow(
      denied,
    );
    await expect(
      call(
        s.cleaner,
        'recover_unknown',
        s.h,
        uncertain.job_id,
        uuid(),
        current.version,
        uuid(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      call(
        s.admin,
        'recover_unknown',
        s.h,
        uncertain.job_id,
        null,
        current.version,
        uuid(),
      ),
    ).rejects.toThrow(/confirmed non-submission/i);
    const proof = uuid();
    const retry = uuid();
    const recovered = await call(
      s.admin,
      'recover_unknown',
      s.h,
      uncertain.job_id,
      proof,
      current.version,
      retry,
    );
    expect(
      await call(
        s.admin,
        'recover_unknown',
        s.h,
        uncertain.job_id,
        proof,
        current.version,
        retry,
      ),
    ).toBe(recovered);
    expect(await status(uncertain)).toMatchObject({ status: 'RETRY_WAIT' });
    expect(await lease(s.h)).toEqual([]);
    await waitSecond();
    expect(await lease(s.h)).toMatchObject([
      { job_id: uncertain.job_id, attempt: 2 },
    ]);
  });

  it('rechecks endpoint ownership and opt-in after claiming, and blocks revoked jobs on maintenance', async () => {
    const { s, address } = await queued();
    const [held] = await lease(s.h, worker, uuid(), 1, 1);
    await expect(
      call(s.peer, 'revoke_endpoint', s.h, address.endpointId, uuid()),
    ).rejects.toThrow(denied);
    await call(
      s.cleaner,
      'configure_preference',
      s.h,
      'WORKFLOW',
      'PUSH',
      false,
      1,
      uuid(),
    );
    await expect(start(s.h, held)).rejects.toThrow(denied);
    await call(s.cleaner, 'revoke_endpoint', s.h, address.endpointId, uuid());
    await expect(
      worker.query(`SELECT ${schema}.verify_endpoint($1,$2,$3,$4)`, [
        s.h,
        address.endpointId,
        s.cleaner.member,
        uuid(),
      ]),
    ).rejects.toThrow(denied);
    await waitSecond();
    expect(await lease(s.h)).toEqual([]);
    expect(await status(held)).toMatchObject({ status: 'BLOCKED' });
    expect(
      await first(
        `SELECT count(*)::int AS count FROM ${schema}.delivery_evidence WHERE job_id=$1 AND kind='STARTED'`,
        [held.job_id],
      ),
    ).toEqual({ count: 0 });
  });

  it('rolls back notification, jobs and evaluation audit together while preserving an already committed business event', async () => {
    const s = await scope();
    await publish(s, 'task_assignments.created', { external: true });
    await endpoint(s);
    const w = await work(s);
    await worker.query('BEGIN');
    try {
      expect(await materialize(s.h, w.event)).toMatchObject({
        outcome: 'MATERIALIZED',
      });
      expect(await lease(s.h)).toHaveLength(1);
    } finally {
      await worker.query('ROLLBACK');
    }
    expect(
      await first(
        `SELECT
      (SELECT count(*)::int FROM ${schema}.event_resolutions WHERE event_id=$1) AS resolution,
      (SELECT count(*)::int FROM ${schema}.delivery_jobs WHERE hospital_id=$2) AS jobs,
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE event_type LIKE 'communication.request.event.%' AND resource_id=$1) AS audit,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE event_id=$1) AS source`,
        [w.event, s.h],
      ),
    ).toEqual({ resolution: 0, jobs: 0, audit: 0, source: 1 });
    expect(await materialize(s.h, w.event)).toMatchObject({
      outcome: 'MATERIALIZED',
    });
  });

  it('rolls back the source operation, its outbox and idempotency, and permits a genuine retry', async () => {
    const s = await scope();
    const retry = uuid();
    const request = operation(
      'hospitalflow_workflow',
      'create_request',
      'uuid,text,uuid,uuid,uuid,uuid,uuid,uuid',
      [s.h, 'CLEANING', null, null, null, null, s.room, retry],
    );
    let rolledBack: string | undefined;
    await expect(
      db.transactionAs(s.admin, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${request} AS id`,
        );
        rolledBack = row.id;
        throw new Error('Synthetic rollback');
      }),
    ).rejects.toThrow('Synthetic rollback');
    expect(
      await first(
        `SELECT
      (SELECT count(*)::int FROM hospitalflow_workflow.service_requests WHERE id=$1) AS business,
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS audit,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
      (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS idempotency`,
        [rolledBack, retry],
      ),
    ).toEqual({ business: 0, audit: 0, outbox: 0, idempotency: 0 });
    expect(await value(s.admin, request)).not.toBe(rolledBack);
  });

  it('creates one contextual thread and preserves private message history, identity, idempotency and receipts', async () => {
    const s = await scope();
    const p = await person(s);
    const request = await patientRequest(s, p);
    const keyValue = uuid();
    const create = () =>
      call(p.doctor, 'create_thread', s.h, request, keyValue);
    const [thread, repeat] = await Promise.all([create(), create()]);
    expect(thread).toBe(repeat);
    const unrelated = await actor(s.h, 'DOCTOR');
    await expect(
      call(unrelated, 'create_thread', s.h, request, uuid()),
    ).rejects.toThrow(denied);
    await expect(call(p.nurse, 'read_thread', s.h, thread)).rejects.toThrow(
      denied,
    );
    await expect(
      call(
        p.doctor,
        'add_participant',
        s.h,
        thread,
        unrelated.member,
        0,
        uuid(),
      ),
    ).rejects.toThrow(denied);
    const hidden = await call(
      p.doctor,
      'send_message',
      s.h,
      thread,
      'Earlier synthetic coordination',
      uuid(),
    );
    await expect(
      call(p.doctor, 'add_participant', s.h, thread, p.nurse.member, 1, uuid()),
    ).rejects.toThrow(conflict);
    const nurseParticipant = await call(
      p.doctor,
      'add_participant',
      s.h,
      thread,
      p.nurse.member,
      0,
      uuid(),
    );
    expect(
      await rows(p.nurse, 'list_messages', s.h, thread, null, null, 10),
    ).toEqual([]);
    await expect(
      call(p.nurse, 'confirm_message_receipt', s.h, thread, hidden),
    ).rejects.toThrow(denied);
    const retry = uuid();
    const message = () =>
      call(
        p.doctor,
        'send_message',
        s.h,
        thread,
        'Later synthetic coordination',
        retry,
      );
    const [id, duplicate] = await Promise.all([message(), message()]);
    expect(id).toBe(duplicate);
    await expect(
      call(
        p.doctor,
        'send_message',
        s.h,
        thread,
        'Changed synthetic note',
        retry,
      ),
    ).rejects.toThrow(/key conflicts/i);
    await expect(
      call(p.nurse, 'send_message', s.h, thread, 'x'.repeat(1001), uuid()),
    ).rejects.toThrow(invalid);
    expect(
      await rows(p.nurse, 'list_messages', s.h, thread, null, null, 10),
    ).toMatchObject([
      {
        message_id: id,
        sender_membership_id: p.doctor.member,
        received_at: null,
      },
    ]);
    const receipt = await call(
      p.nurse,
      'confirm_message_receipt',
      s.h,
      thread,
      id,
    );
    expect(
      await call(p.nurse, 'confirm_message_receipt', s.h, thread, id),
    ).toBe(receipt);
    await expect(
      call(p.doctor, 'confirm_message_receipt', s.h, thread, id),
    ).rejects.toThrow(denied);
    await expect(
      owner.query(`UPDATE ${schema}.messages SET body='Altered' WHERE id=$1`, [
        id,
      ]),
    ).rejects.toThrow(/protected/i);
    await call(
      p.doctor,
      'remove_participant',
      s.h,
      thread,
      nurseParticipant,
      1,
      uuid(),
    );
    await expect(
      rows(p.nurse, 'list_messages', s.h, thread, null, null, 10),
    ).rejects.toThrow(denied);
    await call(
      p.doctor,
      'add_participant',
      s.h,
      thread,
      p.nurse.member,
      2,
      uuid(),
    );
    expect(
      await rows(p.nurse, 'list_messages', s.h, thread, null, null, 10),
    ).toEqual([]);
  });

  it('serializes participant removal against sends and rejects sender substitution by runtime SQL', async () => {
    const s = await scope();
    const p = await person(s);
    const request = await patientRequest(s, p);
    const thread = await call(p.doctor, 'create_thread', s.h, request, uuid());
    const participant = await call(
      p.doctor,
      'add_participant',
      s.h,
      thread,
      p.nurse.member,
      0,
      uuid(),
    );
    const writer = await fixture.connect(roles.runtime);
    try {
      await writer.query('BEGIN');
      await writer.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [p.doctor.id],
      );
      await writer.query(`SELECT ${schema}.remove_participant($1,$2,$3,1,$4)`, [
        s.h,
        thread,
        participant,
        uuid(),
      ]);
      const pending = expect(
        call(
          p.nurse,
          'send_message',
          s.h,
          thread,
          'Concurrent synthetic coordination',
          uuid(),
        ),
      ).rejects.toThrow(denied);
      await writer.query('COMMIT');
      await pending;
      await expect(
        writer.query(
          `INSERT INTO ${schema}.messages(hospital_id,thread_id,sender_membership_id,sender_participant_id,body) VALUES($1,$2,$3,$4,'Spoofed')`,
          [s.h, thread, p.nurse.member, participant],
        ),
      ).rejects.toThrow(denied);
    } finally {
      await writer.end();
    }
    expect(
      await rows(p.doctor, 'list_messages', s.h, thread, null, null, 10),
    ).toEqual([]);
  });

  it('separates delegated hospital operational and IAM audit from contextual clinical history', async () => {
    const s = await scope();
    const otherHospital = await scope();
    const delegate = await actor(s.h, 'HOSPITAL_ADMIN');
    const p = await person(s);
    const outsideDoctor = await actor(s.h, 'DOCTOR');
    const request = await patientRequest(s, p);
    const thread = await call(p.doctor, 'create_thread', s.h, request, uuid());
    await call(
      p.doctor,
      'send_message',
      s.h,
      thread,
      'Synthetic protected clinical note',
      uuid(),
    );
    const audit = (
      actor: Actor,
      h: string,
      scopeValue: string,
      r: string | null = null,
    ) => rows(actor, 'read_audit', h, scopeValue, r, null, null, 20);
    await expect(audit(s.admin, s.h, 'OPERATIONAL')).rejects.toThrow(denied);
    await expect(
      call(
        s.admin,
        'configure_audit_grant',
        s.h,
        s.admin.member,
        'OPERATIONAL',
        true,
        uuid(),
      ),
    ).rejects.toThrow(denied);
    await call(
      s.admin,
      'configure_audit_grant',
      s.h,
      delegate.member,
      'OPERATIONAL',
      true,
      uuid(),
    );
    const ops = await audit(delegate, s.h, 'OPERATIONAL');
    expect(ops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'ORGANIZATION' }),
      ]),
    );
    await expect(
      audit(delegate, otherHospital.h, 'OPERATIONAL'),
    ).rejects.toThrow(denied);
    await expect(audit(delegate, s.h, 'OPERATIONAL', request)).rejects.toThrow(
      denied,
    );
    await expect(audit(delegate, s.h, 'SECURITY')).rejects.toThrow(denied);
    await call(
      s.admin,
      'configure_audit_grant',
      s.h,
      delegate.member,
      'SECURITY',
      true,
      uuid(),
    );
    expect(await audit(delegate, s.h, 'SECURITY')).toEqual(
      expect.arrayContaining([expect.objectContaining({ source: 'IAM' })]),
    );
    await expect(audit(delegate, s.h, 'CLINICAL', request)).rejects.toThrow(
      denied,
    );
    await expect(
      audit(outsideDoctor, s.h, 'CLINICAL', request),
    ).rejects.toThrow(denied);
    const clinical = await audit(p.nurse, s.h, 'CLINICAL', request);
    expect(clinical).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'CARE' }),
        expect.objectContaining({
          event_type: 'communication.request.message.sent',
        }),
      ]),
    );
    expect(JSON.stringify(clinical)).not.toContain(
      'Synthetic protected clinical note',
    );
    await call(
      s.admin,
      'configure_audit_grant',
      s.h,
      delegate.member,
      'OPERATIONAL',
      false,
      uuid(),
    );
    await expect(audit(delegate, s.h, 'OPERATIONAL')).rejects.toThrow(denied);
  });

  it('returns only real event, outbox, request, task and own operation references and audits the trace', async () => {
    const s = await scope();
    await publish(s, 'task_assignments.created', { external: true });
    await endpoint(s);
    const w = await work(s);
    await materialize(s.h, w.event);
    const [notice] = await inbox(s);
    const trace = await call(s.cleaner, 'trace_inbox', s.h, notice.recipientId);
    expect(trace).toMatchObject({
      eventId: w.event,
      outboxEventId: w.event,
      taskId: w.task,
      requestId: w.r,
      resourceId: w.assignment,
      jobs: [{ channel: 'PUSH', status: 'QUEUED' }],
      recipientId: notice.recipientId,
      resolution: 'MATERIALIZED',
    });
    expect(trace).not.toHaveProperty('correlationId');
    expect(trace).not.toHaveProperty('causationId');
    await expect(call(s.peer, 'read_trace', s.h, w.event)).rejects.toThrow(
      denied,
    );
    const delegate = await actor(s.h, 'HOSPITAL_ADMIN');
    await call(
      delegate,
      'configure_audit_grant',
      s.h,
      s.admin.member,
      'OPERATIONAL',
      true,
      uuid(),
    );
    const adminTrace = await call(s.admin, 'read_trace', s.h, w.event);
    expect(adminTrace).toMatchObject({
      eventId: w.event,
      matchingOwnOperations: [{ operation: 'assign_task' }],
    });
    expect(adminTrace).not.toHaveProperty('jobs');
    expect(
      await first(
        `SELECT count(*)::int AS count FROM hospitalflow_workflow.workflow_events WHERE hospital_id=$1 AND event_type='communication.request.trace.accessed'`,
        [s.h],
      ),
    ).toEqual({ count: 2 });
  });

  it('archives eligible inbox history under an explicit policy and retains unresolved acknowledgment', async () => {
    const s = await scope();
    const optional = await publish(s, 'task_assignments.created');
    const old = await work(s);
    const mandatory = await call(
      s.admin,
      'publish_policy',
      s.h,
      optional.policy,
      optional.template,
      true,
      'HIGH',
      true,
      90,
      false,
      ['IN_APP'],
      3,
      1,
      1,
      uuid(),
    );
    const outstanding = await work(s);
    for (const [w, revision, due] of [
      [old, optional.revision, false],
      [outstanding, mandatory, true],
    ] as const) {
      const n = await key(
        `WITH resolved AS (
        INSERT INTO ${schema}.event_resolutions(event_id,hospital_id,contract_id,revision_id,outcome,recipient_count)
        VALUES($1,$2,$3,$4,'MATERIALIZED',1) RETURNING event_id
      ) INSERT INTO ${schema}.notifications(source_hospital_id,event_id,contract_id,revision_id,request_id,resource_id,category,priority,created_at)
      SELECT $2,event_id,$3,$4,$5,$6,'WORKFLOW','NORMAL',NOW()-interval '3 days' FROM resolved RETURNING id`,
        [w.event, s.h, optional.contract, revision, w.r, w.assignment],
      );
      await owner.query(
        `INSERT INTO ${schema}.recipients(source_hospital_id,notification_id,hospital_id,membership_id,context_kind,context_id,created_at,read_at,acknowledgment_due_at)
        VALUES($1,$2,$1,$3,'WORKFLOW_ASSIGNEE',$4,NOW()-interval '3 days',NOW()-interval '2 days',CASE WHEN $5 THEN NOW()-interval '2 days' END)`,
        [s.h, n, s.cleaner.member, w.assignment, due],
      );
    }
    await expect(
      call(s.admin, 'apply_inbox_retention', s.h, 5, uuid()),
    ).rejects.toThrow(/no active inbox/i);
    await call(
      s.admin,
      'configure_retention',
      s.h,
      'INBOX',
      1,
      true,
      0,
      uuid(),
    );
    const retry = uuid();
    const first = await call(s.admin, 'apply_inbox_retention', s.h, 5, retry);
    expect(await call(s.admin, 'apply_inbox_retention', s.h, 5, retry)).toBe(
      first,
    );
    const active = await inbox(s);
    expect(active).toHaveLength(1);
    expect(active[0].acknowledgmentDueAt).toMatch(/Z$/);
    expect(await inbox(s, s.cleaner, 50, null, null, true)).toHaveLength(2);
  });

  it('verifies catalog constraints, RLS, grant isolation, protected evidence and transaction-local identity', async () => {
    const catalog = await first(`SELECT
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'hospitalflow%' AND c.relkind='r' AND c.relname<>'_prisma_migrations') AS tables,
        (SELECT count(*)::int FROM hospitalflow_iam.roles) AS roles,
        (SELECT count(*)::int FROM hospitalflow_iam.permissions) AS permissions,
        (SELECT count(*)::int FROM hospitalflow_iam.role_permissions) AS mappings`);
    expect(catalog).toEqual({
      tables: 249,
      roles: 23,
      permissions: 340,
      mappings: 778,
    });
    const flags = await first(`SELECT count(*)::int AS tables,
        count(*) FILTER (WHERE c.relrowsecurity AND NOT p.polpermissive AND pg_get_expr(p.polqual,c.oid)='false')::int AS denied,
        count(*) FILTER (WHERE has_table_privilege('hospitalflow_runtime',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR
          has_table_privilege('hospitalflow_notification_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE'))::int AS exposed
        FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid WHERE c.relnamespace='${schema}'::regnamespace`);
    expect(flags).toEqual({ tables: 21, denied: 21, exposed: 0 });
    const functions = await first(`SELECT
        count(*) FILTER (WHERE has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE'))::int AS runtime,
        count(*) FILTER (WHERE has_function_privilege('hospitalflow_notification_worker',p.oid,'EXECUTE'))::int AS worker,
        count(*) FILTER (WHERE p.prosecdef AND NOT ('search_path=pg_catalog, pg_temp'=ANY(p.proconfig)))::int AS unsafe,
        count(*) FILTER (WHERE has_function_privilege('hf_test_outsider',p.oid,'EXECUTE'))::int AS outsider
        FROM pg_proc p WHERE p.pronamespace='${schema}'::regnamespace`);
    expect(functions).toEqual({
      runtime: 30,
      worker: 9,
      unsafe: 0,
      outsider: 0,
    });
    const roleFlags = await first(
      "SELECT rolbypassrls,rolsuper,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname='hospitalflow_notification_worker'",
    );
    expect(roleFlags).toEqual({
      rolbypassrls: false,
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
    });
    const s = await scope();
    const stranger = await scope(false);
    const runtime = await fixture.connect(roles.runtime);
    try {
      await expect(lease(s.h, runtime)).rejects.toThrow(denied);
      await expect(lease(stranger.h)).rejects.toThrow(denied);
      await expect(
        worker.query(`SELECT ${schema}.read_notification($1,$2)`, [
          s.h,
          uuid(),
        ]),
      ).rejects.toThrow(denied);
      await expect(
        worker.query('SELECT id FROM hospitalflow_care.patients'),
      ).rejects.toThrow(denied);
      await expect(
        worker.query(
          'UPDATE hospitalflow_workflow.outbox SET published_at=NOW()',
        ),
      ).rejects.toThrow(denied);
      await expect(
        runtime.query(
          "UPDATE hospitalflow_workflow.workflow_events SET details='{}'::jsonb",
        ),
      ).rejects.toThrow(denied);
      await expect(
        runtime.query(`SELECT * FROM ${schema}.delivery_evidence`),
      ).rejects.toThrow(denied);
      await owner.query(
        `GRANT SELECT ON ${schema}.recipients TO hospitalflow_runtime`,
      );
      try {
        expect(
          (await runtime.query(`SELECT id FROM ${schema}.recipients`)).rows,
        ).toEqual([]);
      } finally {
        await owner.query(
          `REVOKE SELECT ON ${schema}.recipients FROM hospitalflow_runtime`,
        );
      }
      await expect(
        runtime.query(`SELECT ${schema}.unread_count($1)`, [s.h]),
      ).rejects.toThrow(denied);
      expect(await call(s.cleaner, 'unread_count', s.h)).toBe(0n);
      await expect(
        db.transaction(
          (tx) =>
            tx.$queryRaw`SELECT hospitalflow_communication.unread_count(${s.h}::uuid)`,
        ),
      ).rejects.toThrow(denied);
    } finally {
      await runtime.end();
    }
  });

  it('uses the real bounded inbox keyset through HTTP and revalidates the cursor scope on every page', async () => {
    const s = await scope();
    const foreign = await scope();
    const published = await publish(s, 'task_assignments.created');
    const timestamp = new Date(Date.now() - 86_400_000).toISOString();

    // Seed a tied ordering key with intact constraints. The worker uses clock_timestamp().
    for (let index = 0; index < 4; index++) {
      const item = await work(s);
      await owner.query(
        `WITH resolved AS (
          INSERT INTO ${schema}.event_resolutions(event_id,hospital_id,contract_id,revision_id,outcome,recipient_count)
          VALUES($1,$2,$3,$4,'MATERIALIZED',1) RETURNING event_id
        ), notice AS (
          INSERT INTO ${schema}.notifications(source_hospital_id,event_id,contract_id,revision_id,request_id,resource_id,category,priority,created_at)
          SELECT $2,event_id,$3,$4,$5,$6,'WORKFLOW','NORMAL',$7::timestamptz FROM resolved RETURNING id
        )
        INSERT INTO ${schema}.recipients(source_hospital_id,notification_id,hospital_id,membership_id,context_kind,context_id,created_at)
        SELECT $2,id,$2,$8,'WORKFLOW_ASSIGNEE',$6,$7::timestamptz FROM notice`,
        [item.event, s.h, published.contract, published.revision, item.r, item.assignment, timestamp, s.cleaner.member],
      );
    }
    const original = await inbox(s);
    const originalIds = original.map((notice) => notice.recipientId);
    expect(originalIds).toHaveLength(4);
    expect(new Set(original.map((notice) => notice.createdAt)).size).toBe(1);
    expect(originalIds).toEqual([...originalIds].sort().reverse());

    const foreignMember = await key(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [foreign.h, s.cleaner.profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code='CLEANER' AND scope='HOSPITAL'",
      [foreignMember],
    );

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const checkContract = documentedJsonResponse(app, 'GET', inboxProbePath);
      const page = (who = s.cleaner, hospitalId = s.h) =>
        request(app.getHttpServer()).get(inboxProbePath)
          .auth(provider.token(who.id), { type: 'bearer' })
          .set('X-Hospital-Id', hospitalId)
          .expect('Cache-Control', 'no-store').expect(checkContract);

      const filters = { category: 'WORKFLOW', priority: 'NORMAL' };
      const full = await page().query({ ...filters, limit: 4 }).expect(200);
      expect(full.body.data.map((entry: { recipientId: string }) => entry.recipientId)).toEqual(originalIds);
      expect(full.body.meta.pagination).toEqual({ limit: 4, hasMore: false, nextCursor: null });
      expect(full.body.data[0]).toEqual({
        recipientId: originalIds[0], category: 'WORKFLOW', priority: 'NORMAL',
        createdAt: original[0].createdAt, readAt: null, acknowledgedAt: null,
      });
      expect(full.body.meta).not.toHaveProperty('total');
      expect((await page().query({ priority: 'HIGH' }).expect(200)).body.data).toEqual([]);
      await page().query({ limit: 99 }).expect(200);
      await page().query({ limit: 100 }).expect(400);

      const initial = await page().query({ ...filters, limit: 2 }).expect(200);
      const cursor: string = initial.body.meta.pagination.nextCursor;
      expect(initial.body.meta.requestId).toBe(initial.headers['x-request-id']);
      expect(initial.body.data.map((entry: { recipientId: string }) => entry.recipientId)).toEqual(originalIds.slice(0, 2));
      expect(initial.body.meta.pagination).toEqual({ limit: 2, hasMore: true, nextCursor: expect.any(String) });
      const continuation = { ...filters, limit: 2, cursor };

      const invalidCursor = (response: { body: { error: { code: string } } }) =>
        expect(response.body.error.code).toBe('CURSOR_INVALID');
      await page(s.peer).query(continuation).expect(400).expect(invalidCursor);
      await page(s.cleaner, foreign.h).query(continuation).expect(400).expect(invalidCursor);
      await page().query({ ...continuation, includeArchived: 'true' }).expect(400).expect(invalidCursor);
      await page().query({ ...continuation, category: 'CLINICAL' }).expect(400).expect(invalidCursor);
      await page().query({ ...continuation, direction: 'asc' }).expect(400);
      const [encoded, signature] = cursor.split('.');
      const modified = encoded + '.' + (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
      await page().query({ ...continuation, cursor: modified }).expect(400).expect(invalidCursor);

      const incompatible = app.get(CursorCodec).encode(
        { timestamp: original[1].createdAt, id: originalIds[1] },
        {
          collection: 'care.patients', hospitalId: s.h, subject: s.cleaner.id,
          membershipId: s.cleaner.member, order: 'createdAt:desc,recipientId:desc',
          filters: ['WORKFLOW', 'NORMAL', false],
        },
      );
      await page().query({ ...continuation, cursor: incompatible }).expect(400).expect(invalidCursor);

      await materialize(s.h, (await work(s)).event);
      const [inserted] = await inbox(s, s.cleaner, 1);
      expect(inserted.createdAt > original[0].createdAt).toBe(true);
      await call(s.cleaner, 'mark_read', s.h, originalIds[2]);
      await call(s.cleaner, 'archive_notice', s.h, originalIds[2]);
      const final = await page().query(continuation).expect(200);
      expect(final.body.data.map((entry: { recipientId: string }) => entry.recipientId)).toEqual([originalIds[3]]);
      expect(final.body.meta.pagination).toEqual({ limit: 2, hasMore: false, nextCursor: null });

      const [pooled] = await app.get(DatabaseService).transaction((tx) =>
        tx.$queryRaw<{ subject: string | null; principal: string }[]>`
          SELECT hospitalflow_iam.auth_subject() AS subject, current_user AS principal
        `,
      );
      expect(pooled).toEqual({ subject: null, principal: roles.runtime });

      await owner.query(
        "UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1",
        [s.cleaner.member],
      );
      await page().query(continuation).expect(403).expect(({ body }) => expect(body.error.code).toBe('PERMISSION_DENIED'));
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
        [s.cleaner.member],
      );
      await page().query(continuation).expect(403).expect(({ body }) => expect(body.error.code).toBe('HOSPITAL_ACCESS_DENIED'));
    }, InboxApiProbeController);
  });

  it('filters revoked recipient relationships and distinguishes a missing database grant in the inbox API', async () => {
    const s = await scope();
    const recipient = await person(s);
    const unrelated = await person(s);
    await publish(s, 'service_requests.created');
    for (const patient of [recipient, recipient, unrelated]) {
      const requestId = await patientRequest(s, patient);
      const event = await nativeEvent(s.h, requestId, 'service_requests.created');
      await materialize(s.h, event);
    }
    const ownRows = await inbox(s, recipient.patientActor);
    expect(ownRows).toHaveLength(2);

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const page = () => request(app.getHttpServer()).get(inboxProbePath)
        .auth(provider.token(recipient.patientActor.id), { type: 'bearer' })
        .set('X-Hospital-Id', s.h);
      const initial = await page().query({ limit: 1 }).expect(200);
      expect(initial.body.meta.pagination.hasMore).toBe(true);
      expect(initial.body.data[0].recipientId).toBe(ownRows[0].recipientId);

      // A technical EXECUTE denial has the same SQLSTATE as a domain denial.
      const signature = schema + '.list_inbox(' + types.list_inbox + ')';
      await owner.query('REVOKE EXECUTE ON FUNCTION ' + signature + ' FROM hospitalflow_runtime');
      try {
        await page().expect(503).expect(({ body, text }) => {
          expect(body.error.code).toBe('HOSPITAL_CONTEXT_UNAVAILABLE');
          expect(text).not.toContain('list_inbox');
        });
      } finally {
        await owner.query('GRANT EXECUTE ON FUNCTION ' + signature + ' TO hospitalflow_runtime');
      }

      await owner.query(
        'UPDATE hospitalflow_care.patient_account_links SET ended_at=clock_timestamp() WHERE id=$1',
        [recipient.link],
      );
      const after = await page().query({ limit: 1, cursor: initial.body.meta.pagination.nextCursor }).expect(200);
      expect(after.body).toEqual({
        data: [],
        meta: { requestId: after.headers['x-request-id'], pagination: { limit: 1, hasMore: false, nextCursor: null } },
      });
    }, InboxApiProbeController);
  });

  it('uses notification ownership and current patient relationships before projecting receipt metadata over HTTP', async () => {
    const s = await scope();
    const p = await person(s);
    const other = await person(s);
    await publish(s, 'service_requests.created');
    const key = await patientRequest(s, p);
    await materialize(s.h, await nativeEvent(s.h, key, 'service_requests.created'));
    const [recipient] = await inbox(s, p.patientActor);
    const path = `notifications/${recipient.recipientId}`;

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      const response = await http.get(path, p.patientActor, s.h).expect(200);
      expect(response.body).toEqual({
        recipientId: recipient.recipientId, category: expect.any(String), priority: expect.any(String),
        readAt: null, acknowledgedAt: null,
      });
      await http.get(path, other.patientActor, s.h).expect(404);
      await owner.query(
        'UPDATE hospitalflow_care.patient_account_links SET ended_at=clock_timestamp() WHERE id=$1',
        [p.link],
      );
      await http.get(path, p.patientActor, s.h).expect(404);
    });
  });

  it('reads only current thread participation over HTTP, then denies the same reference after revocation', async () => {
    const s = await scope();
    const p = await person(s);
    const key = await patientRequest(s, p);
    const thread = await call(p.doctor, 'create_thread', s.h, key, uuid());
    const path = `threads/${thread}`;

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      await http.get(path, p.doctor, s.h).expect(200, { threadId: thread, requestId: key, version: 0 });
      await http.get(path, p.nurse, s.h).expect(404);
      const participant = await call(p.doctor, 'add_participant', s.h, thread, p.nurse.member, 0, uuid());
      await http.get(path, p.nurse, s.h).expect(200, { threadId: thread, requestId: key, version: 1 });
      await call(p.doctor, 'remove_participant', s.h, thread, participant, 1, uuid());
      await http.get(path, p.nurse, s.h).expect(404);
    });
  });

  it('projects delegated operational audit without actor subjects and denies clinical and cross-tenant request substitution', async () => {
    const s = await scope();
    const outside = await scope();
    const delegate = await actor(s.h, 'HOSPITAL_ADMIN');
    const p = await person(s);
    const key = (await work(s)).r;
    const clinical = await patientRequest(s, p);
    const foreign = (await work(outside)).r;
    const path = `audit/requests/${key}`;
    const change = (enabled: boolean) =>
      call(s.admin, 'configure_audit_grant', s.h, delegate.member, 'OPERATIONAL', enabled, uuid());

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      await http.get(path, delegate, s.h).expect(404);
      await change(true);
      const result = await http.get(path, delegate, s.h).expect(200);
      expect(result.body).toContainEqual({
        eventId: expect.any(String), source: 'WORKFLOW', eventType: 'service_requests.created',
        resourceId: key, createdAt: expect.stringMatching(/Z$/),
      });
      await http.get(`audit/requests/${clinical}`, delegate, s.h).expect(404);
      await http.get(`audit/requests/${foreign}`, delegate, s.h).expect(404);
      await http.get(path, outside.admin, outside.h).expect(404);
      await change(false);
      await http.get(path, delegate, s.h).expect(404);
    });
  });
});
