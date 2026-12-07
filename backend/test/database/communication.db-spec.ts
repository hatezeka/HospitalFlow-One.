import { setTimeout as delay } from 'node:timers/promises';
import { Test } from '@nestjs/testing';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig } from '../../src/config/app-config.js';
import type { OpenApiDocument } from '../../src/http/openapi-document.js';
import { SyntheticNotificationProvider, syntheticEndpointConfiguration } from '../../src/notification-worker/synthetic-provider.js';
import { startApiTestApp } from '../support/api-http.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { runNotificationCycle } from '../support/notification-worker-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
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
  let fixtureStopped = false;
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
      if (!fixtureStopped) await fixture?.stop();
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
    expect(deployed).toHaveLength(43);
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
      runtime: 32,
      worker: 13,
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
  describe('P15 production Communication, notification worker and realtime', () => {
    const prefix = '/api/v1/hospitals/communication';
    const dbUrl = () => fixture.urlFor(roles.notificationWorker);
    const covered = new Set<string>();
    let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
    let runtime: Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
    let testing: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
    let origin: string;
    let document: OpenApiDocument;
    let verify: ReturnType<typeof createResponseValidator>;

    beforeAll(async () => {
      auth = await startTlsSyntheticAuthProvider();
      const database = fixture.urlFor(roles.runtime);
      const artifact = process.env.HOSPITALFLOW_P15_RUNTIME_ARTIFACT;
      if (artifact) {
        runtime = await startCompiledApiRuntime('p15', artifact, database, auth.config, auth.certificate);
        origin = runtime.origin;
      } else {
        const app = await Test.createTestingModule({ imports: [AppModule] })
          .overrideProvider(AppConfig).useValue({
            settings: validateConfig({ NODE_ENV: 'test', TEST_DATABASE_URL: database, ...auth.config }),
          }).compile();
        testing = await startApiTestApp(app);
        await testing.app.listen(0, '127.0.0.1');
        origin = await testing.app.getUrl();
      }
      document = JSON.parse(await readFile('../docs/architecture/openapi.json', 'utf8')) as OpenApiDocument;
      verify = createResponseValidator(document);
    });

    afterAll(async () => {
      try {
        await testing?.app.close();
        await runtime?.stop();
      } finally {
        await auth?.close();
      }
    });

    async function http<T = Record<string, unknown>>(
      method: 'GET' | 'POST', template: string, s: Scope, member: Actor,
      options: { ids?: string[]; body?: object; key?: string; status?: number; query?: string } = {},
    ) {
      let index = 0;
      const path = prefix + template.replace(/\{[^}]+\}/g, () => {
        const id = options.ids?.[index++];
        if (!id) throw new Error('Missing fixture path identifier.');
        return id;
      });
      const headers: Record<string, string> = {
        Authorization: 'Bearer ' + auth.token(member.id, { exp: Math.floor(Date.now() / 1000) + 120 }),
        'X-Hospital-Id': s.h,
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      };
      const response = await fetch(origin + path + (options.query ?? ''), {
        method, headers, ...(method === 'POST' && options.body && { body: JSON.stringify(options.body) }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = await response.json() as { data: T; meta: { pagination?: { nextCursor: string } }; error?: { code: string } };
      expect(response.status, method + ' ' + template + ' ' + JSON.stringify(body)).toBe(options.status ?? 200);
      verify({ method, path: prefix + template, status: response.status, headers: Object.fromEntries(response.headers), body });
      if (response.ok) covered.add(method + ' ' + prefix + template);
      return body;
    }

    const notificationPath = '/notifications/inbox/{recipientId}';
    const streamPath = prefix + '/notifications/realtime';
    const enrollment = (s: Scope, endpointReference: string, scenario: string) => ({
      hospitalId: s.h, membershipId: s.cleaner.member, endpointReference, scenario,
    });

    async function produced(s: Scope, event: string) {
      const notice = await first<{ recipient: string; jobs: number; outcome: string }>(
        `SELECT r.id AS recipient, count(j.id)::int AS jobs, x.outcome::text AS outcome
          FROM ${schema}.event_resolutions x
          LEFT JOIN ${schema}.notifications n ON n.event_id=x.event_id
          LEFT JOIN ${schema}.recipients r ON r.notification_id=n.id AND r.membership_id=$3
          LEFT JOIN ${schema}.delivery_jobs j ON j.recipient_id=r.id
          WHERE x.hospital_id=$1 AND x.event_id=$2 GROUP BY r.id,x.outcome`,
        [s.h, event, s.cleaner.member],
      );
      return notice;
    }

    async function lastJob(h: string) {
      return first<{ id: string; status: string; attempt: number; version: number }>(
        'SELECT id,status::text,attempt_count AS attempt,version FROM ' + schema + '.delivery_jobs WHERE hospital_id=$1',
        [h],
      );
    }

    it('P15 A, B, E and H exercise personal HTTP state, archive, trace and idempotent publication', async () => {
      const s = await scope();
      const otherHospital = await scope();
      await publish(s, 'task_assignments.created', { mandatory: true, ack: 60 });
      const w = await work(s);
      const other = await work(s);
      const runs = await Promise.all([
        runNotificationCycle(dbUrl(), [s.h]), runNotificationCycle(dbUrl(), [s.h]),
      ]);
      expect(runs.every((run) => run.exit === 0)).toBe(true);
      const notice = await produced(s, w.event);
      expect(notice).toEqual({ recipient: expect.any(String), jobs: 0, outcome: 'MATERIALIZED' });
      await expect(produced(s, other.event)).resolves.toMatchObject({ outcome: 'MATERIALIZED' });
      const firstPage = await http<Notice[]>('GET', '/notifications/inbox', s, s.cleaner, { query: '?limit=1&category=WORKFLOW' });
      const cursor = firstPage.meta.pagination?.nextCursor;
      expect(cursor).toEqual(expect.any(String));
      const continuation = '?limit=1&category=WORKFLOW&cursor=' + encodeURIComponent(requireCursor(cursor));
      const nextPage = await http<Notice[]>('GET', '/notifications/inbox', s, s.cleaner, { query: continuation });
      expect(new Set([...firstPage.data, ...nextPage.data].map((row) => row.recipientId))).toEqual(
        new Set([notice.recipient, (await produced(s, other.event)).recipient]),
      );
      await http('GET', '/notifications/inbox', s, s.peer, { query: continuation, status: 400 });
      await http('GET', '/notifications/inbox', s, s.cleaner, { query: '?limit=100', status: 400 });

      const ids = [notice.recipient];
      expect((await http('GET', '/notifications/unread', s, s.cleaner)).data).toEqual({ count: 2 });
      expect((await http('GET', '/notifications/categories', s, s.cleaner)).data).toEqual({
        items: ['WORKFLOW', 'CLINICAL', 'EMERGENCY', 'OPERATIONS'],
        preferenceChannels: ['IN_APP', 'PUSH', 'EMAIL', 'SMS', 'REALTIME'],
        registrationChannels: ['PUSH'],
      });
      expect((await http('GET', notificationPath, s, s.cleaner, { ids })).data).toMatchObject({
        recipientId: notice.recipient, readAt: null, acknowledgedAt: null,
        resourceId: w.assignment, title: expect.any(String),
      });
      await http('GET', notificationPath, s, s.peer, { ids, status: 404 });
      await http('GET', notificationPath, otherHospital, otherHospital.cleaner, { ids, status: 404 });
      await http('POST', notificationPath + '/archive', s, s.cleaner, { ids, status: 409 });
      const mark = () => http('POST', notificationPath + '/read', s, s.cleaner, { ids, body: {} });
      const marked = await mark();
      expect(marked.data).toMatchObject({ readAt: expect.any(String), acknowledgedAt: null });
      expect((await mark()).data).toEqual(marked.data);
      expect((await http('GET', '/notifications/unread', s, s.cleaner)).data).toEqual({ count: 1 });
      const ack = (await http('POST', notificationPath + '/acknowledge', s, s.cleaner, { ids, body: {} })).data;
      expect(ack).toMatchObject({ readAt: marked.data.readAt, acknowledgedAt: expect.any(String) });
      await expect(first(
        'SELECT t.status::text AS task, r.status::text AS request, a.status::text AS assignment FROM hospitalflow_workflow.tasks t JOIN hospitalflow_workflow.service_requests r ON r.id=t.request_id JOIN hospitalflow_workflow.task_assignments a ON a.task_id=t.id WHERE t.id=$1 AND a.id=$2',
        [w.task, w.assignment],
      )).resolves.toEqual({ task: 'ASSIGNED', request: 'OPEN', assignment: 'OFFERED' });
      const trace = (await http('GET', notificationPath + '/trace', s, s.cleaner, { ids })).data;
      expect(trace).toMatchObject({ eventId: w.event, outboxEventId: w.event, taskId: w.task, resolution: 'MATERIALIZED' });
      expect(trace).not.toHaveProperty('matchingOwnOperations');
      expect((await http('POST', notificationPath + '/archive', s, s.cleaner, { ids, body: {} })).data).toHaveProperty('archivedAt');
      expect((await http('GET', '/notifications/inbox', s, s.cleaner)).data).not.toContainEqual(expect.objectContaining({ recipientId: notice.recipient }));
      expect((await http('GET', '/notifications/history', s, s.cleaner)).data).toContainEqual(
        expect.objectContaining({ recipientId: notice.recipient, archivedAt: expect.any(String) }),
      );
      expect((await first('SELECT count(*)::int n FROM ' + schema + '.notifications WHERE event_id=$1', [w.event])).n).toBe(1);
    });

    it('P15 D, G and S preserve the actual routing catalog and make failed source work invisible to the worker', async () => {
      const s = await scope();
      await publish(s, 'task_assignments.created');
      const registered = await rows<{ event_type: string; recipient_strategy: string }>(
        s.admin, 'read_event_contracts', s.h, 100,
      );
      expect(registered.filter((entry) => entry.recipient_strategy === 'AUDIT_ONLY').map((entry) => entry.event_type)).toEqual([
        'emergency.communication.available',
        'emergency.incoming.offered',
        'pharmacy.inventory.batch_restricted',
      ]);
      expect(registered.filter((entry) => entry.recipient_strategy !== 'AUDIT_ONLY').map((entry) => entry.event_type)).toEqual([
        'coordination.nursing.assigned',
        'coordination.response.amended',
        'coordination.response.submitted',
        'coordination.review.created',
        'emergency.communication.recorded',
        'laboratory.result.important_notice',
        'laboratory.result.released',
        'nutrition.request.context_changed',
        'radiology.report.important_notice',
        'radiology.report.released',
        'service_requests.created',
        'task_assignments.created',
      ]);
      const idempotency = uuid();
      const abort = new Error('Synthetic commit failure');
      let requestId = '';
      await expect(db.transactionAs(s.admin, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>`
          SELECT hospitalflow_workflow.create_request(
            ${s.h}::uuid,'CLEANING',NULL,NULL,NULL,NULL,${s.room}::uuid,${idempotency}::uuid
          ) AS id
        `;
        requestId = row.id;
        throw abort;
      })).rejects.toBe(abort);
      expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect((await runNotificationCycle(dbUrl(), [s.h])).health).toMatchObject({
        state: 'ready', handoffs: 0, claims: 0,
      });
      expect(await first(
        `SELECT
          (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS events,
          (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
          (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS retries,
          (SELECT count(*)::int FROM hospitalflow_communication.notifications WHERE source_hospital_id=$3) AS notices`,
        [requestId, idempotency, s.h],
      )).toEqual({ events: 0, outbox: 0, retries: 0, notices: 0 });
      await expect(work(s)).resolves.toHaveProperty('event');
      expect((await runNotificationCycle(dbUrl(), [s.h])).health.handoffs).toBeGreaterThan(0);
    });

    it('P15 C verifies ownership in the worker and exposes only a personal endpoint projection', async () => {
      const s = await scope();
      const path = '/notifications/preferences';
      expect((await http('GET', path, s, s.cleaner)).data).toEqual({ items: [], defaultEnabledChannels: ['IN_APP'] });
      const body = { category: 'WORKFLOW', channel: 'PUSH', enabled: true, expectedVersion: 0 };
      const key = uuid();
      const first = await http('POST', path, s, s.cleaner, { key, body });
      expect((await http('POST', path, s, s.cleaner, { key, body })).data).toEqual(first.data);
      await http('POST', path, s, s.cleaner, { key: uuid(), body, status: 409 });
      await http('POST', path, s, s.cleaner, { key, body: { ...body, enabled: false }, status: 409 });
      expect((await http('GET', path, s, s.cleaner)).data.items).toEqual([
        { category: 'WORKFLOW', channel: 'PUSH', revision: 1, enabled: true },
      ]);

      const endpointPath = '/notifications/endpoints';
      const ref = uuid();
      const regKey = uuid();
      const register = () => http<{ endpointId: string }>('POST', endpointPath, s, s.cleaner, {
        key: regKey, body: { channel: 'PUSH', endpointReference: ref },
      });
      await http('POST', endpointPath, s, s.cleaner, {
        key: uuid(), body: { channel: 'PUSH', endpointReference: ref, verified: true }, status: 400,
      });
      const registration = await register();
      expect((await register()).data).toEqual(registration.data);
      const id = registration.data.endpointId;
      const detail = endpointPath + '/{endpointId}';
      const read = () => http('GET', detail, s, s.cleaner, { ids: [id] });
      expect((await read()).data).toMatchObject({ status: 'PENDING', verifiedAt: null, revokedAt: null });
      const mismatch = { ...enrollment(s, ref, 'ACCEPT'), membershipId: s.peer.member };
      expect((await runNotificationCycle(dbUrl(), [s.h], [mismatch])).health.verified).toBe(0);
      expect((await read()).data.status).toBe('PENDING');
      const success = await runNotificationCycle(dbUrl(), [s.h], [enrollment(s, ref, 'ACCEPT')]);
      expect(success).toMatchObject({ exit: 0, health: { state: 'ready', verified: 1 } });
      expect(success.output).not.toContain(ref);
      const summary = (await read()).data;
      expect(summary).toMatchObject({ status: 'VERIFIED', verifiedAt: expect.any(String) });
      expect(summary).not.toHaveProperty('endpointReference');
      expect(summary).not.toHaveProperty('verificationReference');
      expect((await http('GET', endpointPath, s, s.cleaner)).data).toEqual([summary]);
      await http('GET', detail, s, s.peer, { ids: [id], status: 404 });

      await publish(s, 'task_assignments.created', { external: true });
      const w = await work(s);
      await materialize(s.h, w.event);
      expect((await produced(s, w.event)).jobs).toBe(1);
      await http('POST', detail + '/revoke', s, s.cleaner, { ids: [id], key: uuid(), body: {} });
      expect((await read()).data.status).toBe('REVOKED');
      expect((await runNotificationCycle(dbUrl(), [s.h], [enrollment(s, ref, 'ACCEPT')])).health.claims).toBe(0);
      await expect(lastJob(s.h)).resolves.toMatchObject({ status: 'BLOCKED', attempt: 0 });
    });

    it('P15 I, J, K, L and N run separate worker processes across concurrency, leases and durable outcomes', async () => {
      const delayed = await queued();
      const retry = await queued();
      const exhausted = await queued({ attempts: 1 });
      const permanent = await queued();
      const invalid = await queued();
      const duplicate = await queued();
      const address = (entry: Awaited<ReturnType<typeof queued>>, scenario: string) =>
        enrollment(entry.s, entry.address.reference, scenario);
      const held = (await lease(delayed.s.h, worker, uuid(), 1, 1))[0];
      expect(held.attempt).toBe(1);
      const sites = [delayed, retry, exhausted, permanent, invalid, duplicate].map(({ s }) => s.h);
      const providers = [
        address(delayed, 'ACCEPT'), address(retry, 'TRANSIENT_ONCE'), address(exhausted, 'TRANSIENT_ALWAYS'),
        address(permanent, 'PERMANENT'), address(invalid, 'INVALID_ENDPOINT'), address(duplicate, 'DUPLICATE'),
      ];
      await waitSecond();
      const concurrent = await Promise.all([
        runNotificationCycle(dbUrl(), sites, providers), runNotificationCycle(dbUrl(), sites, providers),
      ]);
      expect(concurrent.every((run) => run.exit === 0)).toBe(true);
      const claim = await lastJob(delayed.s.h);
      expect(claim).toMatchObject({ status: 'ACCEPTED', attempt: 2 });
      await expect(start(delayed.s.h, held)).rejects.toThrow(denied);
      await expect(outcome(delayed.s.h, held, 'ACCEPTED', uuid())).rejects.toThrow(denied);
      await expect(lastJob(exhausted.s.h)).resolves.toMatchObject({ status: 'EXHAUSTED', attempt: 1 });
      await expect(lastJob(permanent.s.h)).resolves.toMatchObject({ status: 'FAILED', attempt: 1 });
      await expect(lastJob(invalid.s.h)).resolves.toMatchObject({ status: 'FAILED', attempt: 1 });
      expect(await first('SELECT revoked_at IS NOT NULL AS revoked FROM ' + schema + '.channel_endpoints WHERE id=$1', [invalid.address.endpointId])).toEqual({ revoked: true });
      expect(await first('SELECT revoked_at IS NOT NULL AS revoked FROM ' + schema + '.channel_endpoints WHERE id=$1', [permanent.address.endpointId])).toEqual({ revoked: false });

      const duplicateJob = await lastJob(duplicate.s.h);
      expect(duplicateJob).toMatchObject({ status: 'ACCEPTED', attempt: 1 });
      expect((await first("SELECT count(*)::int AS n FROM " + schema + ".delivery_evidence WHERE job_id=$1 AND kind='STARTED'", [duplicateJob.id])).n).toBe(1);
      const adapter = new SyntheticNotificationProvider(syntheticEndpointConfiguration.parse(providers));
      const submission = {
        hospitalId: duplicate.s.h, jobId: duplicateJob.id, attempt: 1,
        endpointReference: duplicate.address.reference, copy: { title: 'Synthetic', body: 'Synthetic' },
      };
      const proof = await adapter.submit(submission, new AbortController().signal);
      expect(proof).toMatchObject({ kind: 'ACCEPTED' });
      await expect(adapter.submit(submission, new AbortController().signal)).resolves.toEqual(proof);

      const before = await lastJob(retry.s.h);
      expect(before.attempt).toBeGreaterThanOrEqual(1);
      await waitSecond();
      expect((await runNotificationCycle(dbUrl(), sites, providers)).exit).toBe(0);
      await expect(lastJob(retry.s.h)).resolves.toMatchObject({ status: 'ACCEPTED', attempt: 2 });
      await expect(lastJob(duplicate.s.h)).resolves.toEqual(duplicateJob);
    }, 45_000);

    it('P15 M preserves unresolved provider outcomes and recovers only after independent proof', async () => {
      const timeout = await queued();
      const unresolved = await queued();
      const providers = [
        enrollment(timeout.s, timeout.address.reference, 'TIMEOUT'),
        enrollment(unresolved.s, unresolved.address.reference, 'UNKNOWN'),
      ];
      const sites = [timeout.s.h, unresolved.s.h];
      expect((await runNotificationCycle(dbUrl(), sites, providers)).health).toMatchObject({
        state: 'ready', outcomes: { UNKNOWN: 2 }, uncertain: 2,
      });
      const waiting = await lastJob(timeout.s.h);
      const unknown = await lastJob(unresolved.s.h);
      expect(waiting).toMatchObject({ status: 'UNKNOWN', attempt: 1 });
      expect(unknown).toMatchObject({ status: 'UNKNOWN', attempt: 1 });
      expect((await runNotificationCycle(dbUrl(), sites, providers)).health.claims).toBe(0);
      const adapter = new SyntheticNotificationProvider(syntheticEndpointConfiguration.parse(providers));
      const evidence = (s: Scope, endpointReference: string, job: typeof waiting) => adapter.confirmNonSubmission({
        hospitalId: s.h, jobId: job.id, endpointReference, attempt: job.attempt,
      });
      expect(evidence(unresolved.s, unresolved.address.reference, unknown)).toBeNull();
      const proof = evidence(timeout.s, timeout.address.reference, waiting);
      expect(proof).toEqual(expect.any(String));
      await expect(call(timeout.s.cleaner, 'recover_unknown', timeout.s.h, waiting.id, proof, waiting.version, uuid())).rejects.toThrow(denied);
      await call(timeout.s.admin, 'recover_unknown', timeout.s.h, waiting.id, proof, waiting.version, uuid());
      await expect(lastJob(timeout.s.h)).resolves.toMatchObject({ status: 'RETRY_WAIT', attempt: 1 });
      expect(await first("SELECT count(*)::int AS n FROM " + schema + ".delivery_evidence WHERE job_id=$1 AND kind='RECOVERED' AND evidence_reference=$2", [waiting.id, proof])).toEqual({ n: 1 });
      await waitSecond();
      const recovery = [enrollment(timeout.s, timeout.address.reference, 'ACCEPT'), providers[1]];
      expect((await runNotificationCycle(dbUrl(), sites, recovery)).exit).toBe(0);
      await expect(lastJob(timeout.s.h)).resolves.toMatchObject({ status: 'ACCEPTED', attempt: 2 });
      await expect(lastJob(unresolved.s.h)).resolves.toEqual(unknown);
    });

    it('P15 CN-13 to CN-19 expose existing authorized thread, receipt and operational audit contracts', async () => {
      const s = await scope();
      const p = await person(s);
      const requestId = await patientRequest(s, p);
      const thread = (await http<{ threadId: string }>('POST', '/threads', s, p.doctor, { body: { requestId }, key: uuid() })).data.threadId;
      const template = '/threads/{threadId}';
      expect((await http('GET', template, s, p.doctor, { ids: [thread] })).data).toMatchObject({ requestId, version: 0 });
      await http('GET', template, s, p.nurse, { ids: [thread], status: 404 });
      const participant = (await http<{ participantId: string }>('POST', template + '/participants', s, p.doctor, {
        ids: [thread], body: { membershipId: p.nurse.member, expectedVersion: 0 }, key: uuid(),
      })).data.participantId;
      const text = 'Synthetic coordination';
      const sendKey = uuid();
      const send = () => http<{ messageId: string }>('POST', template + '/messages', s, p.doctor, { ids: [thread], body: { text }, key: sendKey });
      const message = (await send()).data.messageId;
      expect((await send()).data.messageId).toBe(message);
      expect((await http('GET', template + '/messages', s, p.nurse, { ids: [thread] })).data).toMatchObject([
        { messageId: message, body: text, receivedAt: null },
      ]);
      const receipt = template + '/messages/{messageId}/receipt';
      await http('POST', receipt, s, p.doctor, { ids: [thread, message], body: {}, status: 404 });
      const receive = () => http('POST', receipt, s, p.nurse, { ids: [thread, message], body: {} });
      const received = await receive();
      expect((await receive()).data).toEqual(received.data);
      await http('POST', template + '/participants/{participantId}/remove', s, p.doctor, {
        ids: [thread, participant], body: { expectedVersion: 1 }, key: uuid(),
      });
      await http('GET', template + '/messages', s, p.nurse, { ids: [thread], status: 404 });

      const operationalRequest = (await work(s)).r;
      const delegate = await actor(s.h, 'HOSPITAL_ADMIN');
      const audit = '/audit/requests/{requestId}';
      await http('GET', audit, s, delegate, { ids: [operationalRequest], status: 404 });
      await call(s.admin, 'configure_audit_grant', s.h, delegate.member, 'OPERATIONAL', true, uuid());
      const { data } = await http<{ items: Record<string, unknown>[] }>('GET', audit, s, delegate, { ids: [operationalRequest] });
      expect(data.items).toContainEqual(expect.objectContaining({ eventType: 'service_requests.created' }));
      expect(data.items.every((entry) => !Object.hasOwn(entry, 'actorAuthUserId'))).toBe(true);
      await http('GET', audit, s, delegate, { ids: [requestId], status: 404 });
    });

    function requireCursor(value: string | undefined): string {
      if (!value) throw new Error('Expected a genuine cursor.');
      return value;
    }

    async function openStream(s: Scope, member: Actor, token?: string, resume?: string) {
      const controller = new AbortController();
      const response = await fetch(origin + streamPath, {
        headers: {
          Authorization: 'Bearer ' + (token ?? auth.token(member.id)),
          'X-Hospital-Id': s.h,
          ...(resume ? { 'Last-Event-ID': resume } : {}),
        },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
      });
      if (!response.ok) {
        await response.text();
        return { response, close: () => controller.abort(), frame: async () => null };
      }
      expect(response.headers.get('content-type')).toMatch(/^text\/event-stream/);
      expect(response.headers.get('cache-control')).toBe('no-store, no-transform');
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Expected an SSE response reader.');
      const decoder = new TextDecoder();
      let remaining = '';
      covered.add('GET ' + streamPath);
      return {
        response,
        close: () => controller.abort(),
        async frame() {
          while (!remaining.includes('\n\n')) {
            const { done, value } = await reader.read();
            if (done) return null;
            remaining += decoder.decode(value, { stream: true });
          }
          const boundary = remaining.indexOf('\n\n');
          const frame = remaining.slice(0, boundary);
          remaining = remaining.slice(boundary + 2);
          return frame;
        },
      };
    }

    function signalId(frame: string | null) {
      expect(frame).toMatch(/^id: [\w.-]+\nevent: inbox\.invalidate\ndata: \{"resource":"notification\.inbox"\}$/);
      return requireCursor(frame?.split('\n')[0].slice(4));
    }

    it('P15 O and P stream minimal invalidations in observed order and resume without repeating an unchanged snapshot', async () => {
      const s = await scope();
      await publish(s, 'task_assignments.created', { mandatory: true, ack: 60 });
      const start = await openStream(s, s.cleaner);
      let resumed: Awaited<ReturnType<typeof openStream>> | undefined;
      try {
        expect(await start.frame()).toBe('retry: 3000');
        const initial = signalId(await start.frame());
        const w = await work(s);
        expect((await runNotificationCycle(dbUrl(), [s.h])).exit).toBe(0);
        const changed = signalId(await start.frame());
        expect(changed).not.toBe(initial);
        start.close();
        const parts = changed.split('.');
        const tampered = parts[0] + '.' + (parts[1][0] === 'A' ? 'B' : 'A') + parts[1].slice(1);
        expect((await openStream(s, s.cleaner, undefined, tampered)).response.status).toBe(400);
        expect((await openStream(s, s.peer, undefined, changed)).response.status).toBe(400);
        resumed = await openStream(s, s.cleaner, undefined, changed);
        expect(await resumed.frame()).toBe('retry: 3000');
        const resumedChange = resumed.frame();
        expect(await Promise.race([resumedChange, delay(2_300, 'quiet')])).toBe('quiet');
        const ids = [(await produced(s, w.event)).recipient];
        await http('POST', notificationPath + '/read', s, s.cleaner, { ids, body: {} });
        const read = signalId(await resumedChange);
        await http('POST', notificationPath + '/acknowledge', s, s.cleaner, { ids, body: {} });
        expect(signalId(await resumed.frame())).not.toBe(read);
      } finally {
        start.close();
        resumed?.close();
      }
    });

    it('P15 F and Q close revoked sessions and memberships and bound streams across hospitals', async () => {
      const home = await scope();
      const other = await scope();
      await owner.query(
        "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE')",
        [other.h, home.cleaner.profile],
      );
      await owner.query(
        "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT m.id,r.id FROM hospitalflow_iam.hospital_memberships m CROSS JOIN hospitalflow_iam.roles r WHERE m.hospital_id=$1 AND m.profile_id=$2 AND r.code='CLEANER'",
        [other.h, home.cleaner.profile],
      );
      const anonymous = await fetch(origin + streamPath, { headers: { 'X-Hospital-Id': home.h } });
      expect(anonymous.status).toBe(401);
      await anonymous.text();
      const token = auth.token(home.cleaner.id, { iat: Math.floor(Date.now() / 1000) - 5 });
      const first = await openStream(home, home.cleaner, token);
      const second = await openStream(home, home.cleaner);
      let switched: Awaited<ReturnType<typeof openStream>> | undefined;
      try {
        expect(await first.frame()).toBe('retry: 3000');
        const cursor = signalId(await first.frame());
        expect(await second.frame()).toBe('retry: 3000');
        signalId(await second.frame());
        const limited = await openStream(other, home.cleaner);
        expect(limited.response.status).toBe(429);
        expect(limited.response.headers.get('retry-after')).toBe('3');
        expect((await http('GET', '/notifications/realtime/metrics', home, home.admin)).data).toEqual({ activeConnections: 2 });
        auth.revoke(token);
        expect(await first.frame()).toBeNull();
        expect((await openStream(home, home.cleaner, token)).response.status).toBe(401);
        expect((await openStream(other, home.cleaner, undefined, cursor)).response.status).toBe(400);
        switched = await openStream(other, home.cleaner);
        expect(await switched.frame()).toBe('retry: 3000');
        signalId(await switched.frame());
        await owner.query("UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1", [home.cleaner.member]);
        expect(await second.frame()).toBeNull();
        await http('GET', '/notifications/inbox', home, home.cleaner, { status: 403 });
        expect((await http('GET', '/notifications/realtime/metrics', other, other.admin)).data).toEqual({ activeConnections: 1 });
      } finally {
        first.close();
        second.close();
        switched?.close();
      }
    });

    it('P15 Q closes a stream at token expiry while the first authorized projection is blocked', async () => {
      const s = await scope();
      await publish(s, 'task_assignments.created');
      const w = await work(s);
      await materialize(s.h, w.event);
      const observer = await fixture.connect(roles.migration);
      await owner.query('BEGIN');
      const fetchDeadline = AbortSignal.timeout(9_000);
      try {
        await owner.query('SELECT id FROM hospitalflow_workflow.task_assignments WHERE id=$1 FOR UPDATE', [w.assignment]);
        const pid = (await first<{ pid: number }>('SELECT pg_backend_pid() AS pid')).pid;
        const token = auth.token(s.cleaner.id, { exp: Math.floor(Date.now() / 1000) + 4 });
        const handshake = fetch(origin + streamPath, {
          headers: { Authorization: 'Bearer ' + token, 'X-Hospital-Id': s.h },
          signal: fetchDeadline,
        }).then(async (response) => {
          await response.text();
          return { status: response.status, closed: false };
        }, () => ({ status: null, closed: !fetchDeadline.aborted }));
        let blocked = false;
        for (let attempt = 0; attempt < 30 && !blocked; attempt++) {
          const { rows: [state] } = await observer.query<{ waiting: boolean }>(
            'SELECT EXISTS (SELECT 1 FROM pg_locks p WHERE NOT p.granted AND $1=ANY(pg_blocking_pids(p.pid))) AS waiting',
            [pid],
          );
          blocked = state.waiting;
          if (!blocked) await delay(50);
        }
        expect(blocked).toBe(true);
        expect(await Promise.race([handshake, delay(5_000, 'open')])).toEqual({ status: null, closed: true });
      } finally {
        await owner.query('ROLLBACK');
        await observer.end();
      }
    });

    it('P15 E records coverage of each production Communication route and degrades after PostgreSQL stops', async () => {
      const routes = Object.entries(document.paths)
        .filter(([path]) => path.startsWith(prefix + '/'))
        .flatMap(([path, methods]) => Object.keys(methods).map((method) => method.toUpperCase() + ' ' + path));
      expect(routes).toHaveLength(25);
      expect(covered).toEqual(new Set(routes));
      const s = await scope();
      expect((await fetch(origin + '/health')).status).toBe(200);
      expect((await fetch(origin + '/health/ready')).status).toBe(200);
      expect((await runNotificationCycle(dbUrl(), [s.h])).exit).toBe(0);
      await fixture.stop();
      fixtureStopped = true;
      expect((await fetch(origin + '/health')).status).toBe(200);
      expect((await fetch(origin + '/health/ready')).status).toBe(503);
      expect(await runNotificationCycle(dbUrl(), [s.h])).toMatchObject({
        exit: 1, health: { state: 'degraded', errors: 1, claims: 0 },
      });
    });
  });
});
