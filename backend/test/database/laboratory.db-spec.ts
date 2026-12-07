import { acknowledgeCompiledNotification } from '../support/compiled-notification-ack.js';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig } from '../../src/config/app-config.js';
import type { OpenApiDocument } from '../../src/http/openapi-document.js';
import { startApiTestApp } from '../support/api-http.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import { withContextualHttp } from '../support/contextual-http.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  equipmentMigration,
  laboratoryMigration,
  equipmentManagementContractsMigration,
  laboratoryManagementContractsMigration,
  laboratoryAcknowledgementMigration,
  radiologyManagementMigration,
  radiologyMigration,
  pharmacyMigration,
  nutritionMigration,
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
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const namespace = 'hospitalflow_laboratory';
const signatures = {
  configure_specimen_type: 'uuid,text,text,boolean,integer,uuid',
  configure_test: 'uuid,uuid,text,boolean,integer,uuid',
  publish_test_revision:
    'uuid,uuid,text,uuid,uuid,hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,jsonb,integer,uuid',
  create_order: 'uuid,uuid,uuid,uuid,uuid,uuid[],uuid',
  add_order_item: 'uuid,uuid,uuid,integer,uuid',
  review_order: 'uuid,uuid,integer,uuid',
  add_dependency:
    'uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid',
  assign_processing: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  register_specimen: 'uuid,uuid,uuid,uuid,uuid,text,uuid[],integer,uuid',
  replace_specimen: 'uuid,uuid,text,integer,uuid',
  transition_specimen:
    'uuid,uuid,hospitalflow_laboratory.custody_kind,text,timestamptz,hospitalflow_laboratory.specimen_rejection,integer,uuid',
  cancel_item:
    'uuid,uuid,hospitalflow_laboratory.cancellation_reason,integer,uuid',
  prepare_processing: 'uuid,uuid,uuid,uuid,integer,uuid',
  start_processing: 'uuid,uuid,integer,uuid',
  finish_processing: 'uuid,uuid,integer,uuid',
  cancel_preparation: 'uuid,uuid,integer,uuid',
  record_interruption: 'uuid,uuid,integer,uuid',
  record_result: 'uuid,uuid,jsonb,integer,uuid',
  correct_result:
    'uuid,uuid,uuid,hospitalflow_laboratory.correction_reason,jsonb,integer,uuid',
  submit_result: 'uuid,uuid,integer,uuid',
  verify_result:
    'uuid,uuid,boolean,hospitalflow_laboratory.verification_rejection,integer,uuid',
  release_result: 'uuid,uuid,boolean,integer,uuid',
  release_result_with_acknowledgement: 'uuid,uuid,boolean,boolean,integer,uuid',
  acknowledge_result: 'uuid,uuid,integer,uuid',
  close_order: 'uuid,uuid,integer,uuid',
  read_catalog: 'uuid,uuid',
  read_order: 'uuid,uuid',
  read_items: 'uuid,uuid',
  read_specimens: 'uuid,uuid,integer,integer',
  read_custody: 'uuid,uuid,integer,integer',
  read_released: 'uuid,uuid,boolean,integer,integer',
  review_versions: 'uuid,uuid,integer,integer',
  read_history: 'uuid,uuid,integer,integer',
  read_components: 'uuid,uuid',
  read_api_catalog: 'uuid,uuid,timestamptz,uuid,integer',
  read_api_orders: 'uuid,uuid,uuid,uuid,timestamptz,uuid,integer',
  read_api_specimens: 'uuid,uuid,timestamptz,uuid,integer',
  read_api_custody: 'uuid,uuid,timestamptz,uuid,integer',
  read_api_processing: 'uuid,uuid,timestamptz,uuid,integer',
  read_api_versions: 'uuid,uuid,timestamptz,uuid,integer',
  read_api_releases: 'uuid,uuid,boolean,timestamptz,uuid,integer',
  read_api_history: 'uuid,uuid,timestamptz,uuid,integer',
  cancel_api_item: 'uuid,uuid,hospitalflow_laboratory.cancellation_reason,integer,uuid',
} as const;
const pagedReads = new Set<keyof typeof signatures>([
  'read_specimens',
  'read_custody',
  'read_released',
  'review_versions',
  'read_history',
]);
const equipmentCalls = {
  configure_category:
    'uuid,hospitalflow_equipment.category_code,text,boolean,integer,uuid',
  publish_checklist: 'uuid,uuid,jsonb,integer,uuid',
  register_asset: 'uuid,uuid,text,text,text,text,text,uuid,uuid',
  reserve: 'uuid,uuid,hospitalflow_equipment.reservation_purpose,integer,uuid',
  record_inspection: 'uuid,uuid,uuid,uuid,jsonb,integer,uuid',
  release: 'uuid,uuid,uuid,integer,uuid',
  restore_service: 'uuid,uuid,uuid,integer,uuid',
  restrict_asset:
    'uuid,uuid,hospitalflow_equipment.restriction_reason,integer,uuid',
  create_maintenance:
    'uuid,uuid,uuid,hospitalflow_equipment.work_kind,uuid,integer,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  start_maintenance: 'uuid,uuid,integer,uuid',
} as const;
const transportCalls = {
  configure_mode: 'uuid,hospitalflow_transport.mode_code,boolean,integer,uuid',
  configure_equipment:
    'uuid,text,hospitalflow_transport.equipment_kind,boolean,boolean,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,uuid,uuid,hospitalflow_transport.transport_kind,hospitalflow_transport.purpose,timestamptz,uuid',
  reserve_equipment: 'uuid,uuid,uuid,integer,uuid',
  finish_transport: 'uuid,uuid,boolean,integer,uuid',
} as const;

const retry = randomUUID;
const code = () => 'S' + retry().slice(0, 8).toUpperCase();
const fixtureValues = {
  COUNT: { value: '0', unit: 'synthetic-unit' },
  CHOICE: { value: 'ALPHA' },
  QUALITY: { value: 'DEFINED' },
  REMARK: { value: 'synthetic content' },
};
const precise = '12345678901234567890.123456789012345678';
const definitions = [
  {
    code: 'COUNT',
    label: 'Synthetic numeric',
    kind: 'NUMERIC',
    required: true,
    unit: 'synthetic-unit',
  },
  {
    code: 'OPTIONAL',
    label: 'Synthetic optional',
    kind: 'NUMERIC',
    required: false,
  },
  {
    code: 'CHOICE',
    label: 'Synthetic code',
    kind: 'CODED',
    required: true,
    choices: ['ALPHA', 'BETA'],
  },
  {
    code: 'QUALITY',
    label: 'Synthetic category',
    kind: 'QUALITATIVE',
    required: false,
    choices: ['DEFINED', 'UNKNOWN'],
  },
  { code: 'REMARK', label: 'Synthetic remark', kind: 'TEXT', required: false },
];
const migrationHash = (path: string) =>
  readFile(path).then((data) =>
    createHash('sha256').update(data).digest('hex'),
  );

function pgError(originalCode: string) {
  return { meta: { driverAdapterError: { cause: { originalCode } } } };
}
const denied = pgError('42501');
const invalid = pgError('23514');
const duplicate = pgError('23505');
const stale = pgError('40001');

type Actor = {
  id: string;
  email: null;
  membership: string;
  profile: string;
  staff: string;
};
type Site = {
  hospital: string;
  clinical: string;
  lab: string;
  sourceRoom: string;
  labRoom: string;
  admin: Actor;
};
type Person = {
  patient: string;
  encounter: string;
  location: string | null;
  bed: string | null;
};
type Order = { order: string; person: Person; items: string[] };
type Work = Order & { specimen: string; item: string };
type Migration = { migration_name: string; checksum: string };
type ItemView = {
  item_id: string;
  task_status: string;
  specimen_id: string | null;
  processing_status: string | null;
  effective_release_id: string | null;
};
type ReleaseView = {
  release_id: string;
  version_id: string;
  number: number;
  effective: boolean;
  important: boolean;
  component_values: Record<string, { value: string; unit?: string }>;
  acknowledged_at: Date | null;
};
type CustodyView = {
  kind: string;
  occurred_at: Date;
  recorded_at: Date;
  rejection_reason: string | null;
};

function expression(
  schema: string,
  operation: string,
  signature: string,
  args: unknown[],
) {
  const types = signature.split(',');
  if (args.length !== types.length)
    throw new Error('Wrong test argument count.');
  return Prisma.sql`${Prisma.raw(schema + '.' + operation)}(${Prisma.join(
    args.map((arg, i) => Prisma.sql`${arg}::${Prisma.raw(types[i])}`),
  )})`;
}

describe('Laboratory coordination in PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let db: DatabaseService;
  let home: Site;
  let foreign: Site;
  let h: string;
  let doctor: Actor;
  let nurse: Actor;
  let unrelated: Actor;
  let technician: Actor;
  let verifier: Actor;
  let peer: Actor;
  let unspecialized: Actor;
  let wrongDepartment: Actor;
  let departmentAdmin: Actor;
  let outsideLab: Actor;
  let cleaner: Actor;
  let porter: Actor;
  let dispatcher: Actor;
  let maintainer: Actor;
  let specialization: string;
  let specimenType: string;
  let alternateType: string;
  let manual: string;
  let alternative: string;
  let instrumentTest: string;
  let sharedTest: string;
  let instrumentCategory: string;
  let chairCategory: string;
  let historicalAsset: string;
  let historicalBefore: Record<string, unknown>[];
  let transportMode: string;
  let staged: Migration[];
  let deployed: Migration[];
  let fixtureClosed = false;
  let legacy: Work & {
    resultVersion: string;
    releaseId: string;
    releaseVersion: number;
    releaseKey: ReturnType<typeof retry>;
    evidence: Record<string, unknown>;
  };

  function labSql(op: keyof typeof signatures, args: unknown[]) {
    const signature = signatures[op];
    if (pagedReads.has(op) && args.length === signature.split(',').length - 1)
      return expression(namespace, op, signature, [...args, 0]);
    return expression(namespace, op, signature, args);
  }
  function lab<T = Record<string, unknown>>(
    who: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return db.transactionAs(who, (tx) =>
      tx.$queryRaw<T[]>(Prisma.sql`SELECT * FROM ${labSql(op, args)}`),
    );
  }
  async function invoke(who: Actor, call: Prisma.Sql) {
    const rows = await db.transactionAs(who, (tx) =>
      tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${call} AS id`),
    );
    return rows[0].id;
  }
  function command(
    who: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return invoke(who, labSql(op, args));
  }
  function equipment(
    who: Actor,
    op: keyof typeof equipmentCalls,
    ...args: unknown[]
  ) {
    return invoke(
      who,
      expression('hospitalflow_equipment', op, equipmentCalls[op], args),
    );
  }
  function transport(
    who: Actor,
    op: keyof typeof transportCalls,
    ...args: unknown[]
  ) {
    return invoke(
      who,
      expression('hospitalflow_transport', op, transportCalls[op], args),
    );
  }
  async function key(sql: string, args: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, args)).rows[0].id;
  }
  async function actor(
    hospital: string,
    role: string,
    department?: string,
  ): Promise<Actor> {
    const id = retry();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic laboratory participant') RETURNING id",
      [id],
    );
    const membership = await key(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [hospital, profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL'",
      [membership, role],
    );
    const staff = await key(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [hospital, membership, code()],
    );
    if (department)
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [hospital, staff, department],
      );
    return { id, email: null, membership, profile, staff };
  }
  async function site(siteCode: string): Promise<Site> {
    const hospital = await key(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic hospital','Europe/Berlin') RETURNING id",
      [siteCode],
    );
    const department = () =>
      key(
        "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id",
        [hospital, code()],
      );
    const clinical = await department();
    const lab = await department();
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [hospital, code()],
    );
    const floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [hospital, building],
    );
    async function room(dept: string) {
      const id = await key(
        "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'INPATIENT') RETURNING id",
        [hospital, floor, code()],
      );
      await owner.query(
        'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
        [hospital, id, dept],
      );
      return id;
    }
    return {
      hospital,
      clinical,
      lab,
      sourceRoom: await room(clinical),
      labRoom: await room(lab),
      admin: await actor(hospital, 'HOSPITAL_ADMIN'),
    };
  }
  async function person(withBed = false): Promise<Person> {
    const patient = await key(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [h, code()],
    );
    const encounter = await key(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [h, patient, doctor.staff, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounter],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN'),($1,$2,$4,'NURSE')",
      [h, encounter, doctor.staff, nurse.staff],
    );
    if (!withBed) return { patient, encounter, location: null, bed: null };
    const bed = await key(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [h, home.sourceRoom, code()],
    );
    const location = await key(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [h, encounter, home.clinical, home.sourceRoom, bed],
    );
    return { patient, encounter, location, bed };
  }
  async function latest(order: string) {
    return (
      await owner.query<{ version: number }>(
        'SELECT version FROM hospitalflow_laboratory.orders WHERE id=$1',
        [order],
      )
    ).rows[0].version;
  }
  async function assetVersion(asset: string) {
    return (
      await owner.query<{ version: number }>(
        'SELECT version FROM hospitalflow_equipment.assets WHERE id=$1',
        [asset],
      )
    ).rows[0].version;
  }
  async function setupCategory(category: string) {
    return equipment(
      home.admin,
      'configure_category',
      h,
      category,
      'Synthetic fixture category',
      true,
      0,
      retry(),
    );
  }
  async function registeredAsset(category: string, ref = code()) {
    return equipment(
      home.admin,
      'register_asset',
      h,
      category,
      ref,
      'Synthetic instrument fixture',
      null,
      null,
      null,
      home.lab,
      retry(),
    );
  }
  async function commissionedAsset(category: string, ref = code()) {
    const revision =
      (
        await owner.query<{ id: string }>(
          'SELECT id FROM hospitalflow_equipment.inspection_revisions WHERE category_id=$1 ORDER BY revision DESC LIMIT 1',
          [category],
        )
      ).rows[0]?.id ??
      (await equipment(
        home.admin,
        'publish_checklist',
        h,
        category,
        JSON.stringify([
          {
            code: 'SYNTHETIC_CHECK',
            label: 'Synthetic inspection criterion',
            mandatory: true,
          },
        ]),
        0,
        retry(),
      ));
    const asset = await registeredAsset(category, ref);
    const hold = await equipment(
      maintainer,
      'reserve',
      h,
      asset,
      'INSPECTION',
      await assetVersion(asset),
      retry(),
    );
    const inspection = await equipment(
      maintainer,
      'record_inspection',
      h,
      asset,
      hold,
      revision,
      JSON.stringify({ SYNTHETIC_CHECK: 'PASS' }),
      await assetVersion(asset),
      retry(),
    );
    await equipment(
      maintainer,
      'release',
      h,
      asset,
      hold,
      await assetVersion(asset),
      retry(),
    );
    await equipment(
      home.admin,
      'restore_service',
      h,
      asset,
      inspection,
      await assetVersion(asset),
      retry(),
    );
    return asset;
  }
  function restrict(asset: string, version: number) {
    return equipment(
      home.admin,
      'restrict_asset',
      h,
      asset,
      'SAFETY_CONCERN',
      version,
      retry(),
    );
  }
  async function history() {
    return (
      await owner.query<Migration>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }
  async function historicalSnapshot() {
    return (
      await owner.query(
        `SELECT to_jsonb(a) AS asset,(to_jsonb(r)-ARRAY['planned_start','planned_end','confirmed_at']) AS reservation FROM hospitalflow_equipment.assets a JOIN hospitalflow_equipment.reservations r ON r.hospital_id=a.hospital_id AND r.asset_id=a.id WHERE a.id=$1 ORDER BY r.id`,
        [historicalAsset],
      )
    ).rows;
  }
  async function configureTest(
    testCode: string,
    category: string | null = null,
    capability: string | null = null,
    type = specimenType,
  ) {
    const test = await command(
      departmentAdmin,
      'configure_test',
      h,
      home.lab,
      testCode,
      true,
      0,
      retry(),
    );
    const revision = await command(
      departmentAdmin,
      'publish_test_revision',
      h,
      test,
      'Synthetic test definition',
      type,
      specialization,
      category,
      capability,
      JSON.stringify(definitions),
      0,
      retry(),
    );
    return { test, revision };
  }
  async function open(
    tests = [manual],
    selected?: Person,
    who = doctor,
    key = retry(),
  ): Promise<Order> {
    const p = selected ?? (await person());
    const order = await command(
      who,
      'create_order',
      h,
      p.patient,
      p.encounter,
      home.clinical,
      home.lab,
      tests,
      key,
    );
    const items = await Promise.all(tests.map((test) => itemFor(order, test)));
    return { order, person: p, items };
  }
  function itemFor(order: string, test: string) {
    return key(
      'SELECT id FROM hospitalflow_laboratory.order_items WHERE order_id=$1 AND test_id=$2',
      [order, test],
    );
  }
  function taskFor(item: string) {
    return key(
      'SELECT task_id id FROM hospitalflow_laboratory.order_items WHERE id=$1',
      [item],
    );
  }
  async function registered(
    o: Order,
    itemKeys = o.items,
    accession = code(),
    expected?: number,
    key = retry(),
    type = specimenType,
  ) {
    return command(
      nurse,
      'register_specimen',
      h,
      o.order,
      o.person.patient,
      o.person.encounter,
      type,
      accession,
      itemKeys,
      expected ?? (await latest(o.order)),
      key,
    );
  }
  async function rawStage(
    o: Order,
    s: string,
    stage: string,
    by: Actor,
    accession?: string,
    time: Date | null = null,
    reason: string | null = null,
    expected?: number,
  ) {
    return command(
      by,
      'transition_specimen',
      h,
      s,
      stage,
      accession ?? null,
      time,
      reason,
      expected ?? (await latest(o.order)),
      retry(),
    );
  }
  async function transit(
    o: Order,
    s: string,
    accession: string,
    accept = true,
  ) {
    await rawStage(o, s, 'COLLECTED', nurse);
    await rawStage(o, s, 'HANDED_OVER', nurse);
    await rawStage(o, s, 'IN_TRANSIT', nurse);
    await rawStage(o, s, 'RECEIVED', technician, accession);
    if (accept) await rawStage(o, s, 'ACCEPTED', technician);
  }
  async function review(o: Order) {
    return command(
      peer,
      'review_order',
      h,
      o.order,
      await latest(o.order),
      retry(),
    );
  }
  async function assign(o: Order, item: string, worker = technician) {
    const assignment = await command(
      peer,
      'assign_processing',
      h,
      item,
      worker.staff,
      false,
      await latest(o.order),
      retry(),
    );
    await command(
      worker,
      'respond_assignment',
      h,
      item,
      assignment,
      true,
      await latest(o.order),
      retry(),
    );
    return assignment;
  }
  async function work(test = manual, selected?: Person): Promise<Work> {
    const o = await open([test], selected);
    await review(o);
    const accession = code();
    const specimen = await registered(o, o.items, accession);
    await transit(o, specimen, accession);
    await assign(o, o.items[0]);
    return { ...o, specimen, item: o.items[0] };
  }
  async function prepare(
    w: Work,
    asset: string | null = null,
    expected?: number,
    key = retry(),
  ) {
    return command(
      technician,
      'prepare_processing',
      h,
      w.item,
      w.specimen,
      asset,
      expected ?? (await latest(w.order)),
      key,
    );
  }
  async function processed(test = manual, asset: string | null = null) {
    const w = await work(test);
    const run = await prepare(w, asset);
    await command(
      technician,
      'start_processing',
      h,
      run,
      await latest(w.order),
      retry(),
    );
    await command(
      technician,
      'finish_processing',
      h,
      run,
      await latest(w.order),
      retry(),
    );
    return { ...w, run };
  }
  async function writeResult(
    w: Work,
    inputs: object = fixtureValues,
    expected?: number,
    key = retry(),
  ) {
    return command(
      technician,
      'record_result',
      h,
      w.item,
      JSON.stringify(inputs),
      expected ?? (await latest(w.order)),
      key,
    );
  }
  async function submit(w: Work, v: string) {
    return command(
      technician,
      'submit_result',
      h,
      v,
      await latest(w.order),
      retry(),
    );
  }
  async function verify(
    w: Work,
    v: string,
    approve = true,
    by = verifier,
    reason = approve ? null : 'VALUE_REVIEW',
  ) {
    return command(
      by,
      'verify_result',
      h,
      v,
      approve,
      reason,
      await latest(w.order),
      retry(),
    );
  }
  async function release(
    w: Work,
    v: string,
    important = false,
    by = verifier,
    expected?: number,
    key = retry(),
  ) {
    return command(
      by,
      'release_result',
      h,
      v,
      important,
      expected ?? (await latest(w.order)),
      key,
    );
  }
  async function complete(w: Order) {
    return command(
      peer,
      'close_order',
      h,
      w.order,
      await latest(w.order),
      retry(),
    );
  }
  async function published() {
    const w = await processed();
    const version = await writeResult(w);
    await submit(w, version);
    await verify(w, version);
    const released = await release(w, version);
    return { ...w, version, released };
  }
  async function correct(
    w: Work,
    prior: string,
    value = precise,
    expected?: number,
  ) {
    return command(
      technician,
      'correct_result',
      h,
      w.item,
      prior,
      'VALUE_CORRECTION',
      JSON.stringify({
        ...fixtureValues,
        COUNT: { value, unit: 'synthetic-unit' },
      }),
      expected ?? (await latest(w.order)),
      retry(),
    );
  }
  async function acknowledge(
    w: Work,
    released: string,
    by = nurse,
    expected?: number,
  ) {
    return command(
      by,
      'acknowledge_result',
      h,
      released,
      expected ?? (await latest(w.order)),
      retry(),
    );
  }
  async function closeEncounter(p: Person) {
    await db.transactionAs(
      doctor,
      (tx) =>
        tx.$executeRaw`SELECT hospitalflow_care.transition_encounter(${h}::uuid,${p.encounter}::uuid,'COMPLETED')`,
    );
  }
  async function createTrip(p: Person) {
    return transport(
      nurse,
      'create_request',
      h,
      p.patient,
      p.encounter,
      p.location,
      home.labRoom,
      null,
      transportMode,
      'TEMPORARY',
      'EXAMINATION',
      null,
      retry(),
    );
  }
  async function tripVersion(trip: string) {
    return (
      await owner.query<{ version: number }>(
        'SELECT version FROM hospitalflow_transport.requests WHERE request_id=$1',
        [trip],
      )
    ).rows[0].version;
  }
  function releasedViews(w: Order, historical = false, by = doctor) {
    return lab<ReleaseView>(by, 'read_released', h, w.order, historical, 50);
  }
  function items(w: Order) {
    return lab<ItemView>(technician, 'read_items', h, w.order);
  }

  beforeAll(async () => {
    const began = performance.now();
    fixture = await startPostgres('hospitalflow_p021004_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('equipment');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    db = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    home = await site('LAB-A');
    foreign = await site('LAB-B');
    h = home.hospital;
    doctor = await actor(h, 'DOCTOR', home.clinical);
    nurse = await actor(h, 'NURSE', home.clinical);
    unrelated = await actor(h, 'DOCTOR', home.clinical);
    technician = await actor(h, 'LABORATORY_STAFF', home.lab);
    verifier = await actor(h, 'LABORATORY_STAFF', home.lab);
    peer = await actor(h, 'LABORATORY_STAFF', home.lab);
    unspecialized = await actor(h, 'LABORATORY_STAFF', home.lab);
    wrongDepartment = await actor(h, 'LABORATORY_STAFF', home.clinical);
    departmentAdmin = await actor(h, 'DEPARTMENT_ADMIN', home.lab);
    outsideLab = await actor(foreign.hospital, 'LABORATORY_STAFF', foreign.lab);
    cleaner = await actor(h, 'CLEANER', home.lab);
    porter = await actor(h, 'TRANSPORT_STAFF', home.clinical);
    dispatcher = await actor(h, 'TRANSPORT_COORDINATOR', home.clinical);
    maintainer = await actor(h, 'MAINTENANCE_STAFF', home.lab);
    specialization = await key(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,'SYNTHETIC_VERIFIER','Synthetic verification test scope') RETURNING id",
      [h],
    );
    for (const who of [technician, verifier, peer, wrongDepartment])
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
        [h, who.staff, specialization],
      );

    instrumentCategory = await setupCategory('LABORATORY_EQUIPMENT');
    chairCategory = await setupCategory('WHEELCHAIR');
    historicalAsset = await commissionedAsset(
      instrumentCategory,
      'SYNTHETIC-HISTORICAL',
    );
    historicalBefore = await historicalSnapshot();
    staged = await history();
    const deploymentBegan = performance.now();
    const beforePolicy = await fixture.stageMigrations('laboratory-management-contracts');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', beforePolicy]);
    specimenType = await command(
      home.admin,
      'configure_specimen_type',
      h,
      'SYNTHETIC_A',
      'Synthetic specimen A',
      true,
      0,
      retry(),
    );
    alternateType = await command(
      home.admin,
      'configure_specimen_type',
      h,
      'SYNTHETIC_B',
      'Synthetic specimen B',
      true,
      0,
      retry(),
    );
    manual = (await configureTest('SYNTHETIC_MANUAL')).test;
    alternative = (await configureTest('SYNTHETIC_ALT')).test;
    instrumentTest = (
      await configureTest(
        'SYNTHETIC_INST',
        'LABORATORY_EQUIPMENT',
        'SPECIMEN_PROCESSING',
      )
    ).test;
    sharedTest = (
      await configureTest('SYNTHETIC_SHARED', 'WHEELCHAIR', 'PATIENT_MOVEMENT')
    ).test;
    transportMode = await transport(
      home.admin,
      'configure_mode',
      h,
      'WHEELCHAIR',
      true,
      0,
      retry(),
    );

    const prior = await processed();
    const resultVersion = await writeResult(prior);
    await submit(prior, resultVersion);
    await verify(prior, resultVersion);
    const releaseVersion = await latest(prior.order);
    const releaseKey = retry();
    const releaseId = await release(
      prior,
      resultVersion,
      true,
      verifier,
      releaseVersion,
      releaseKey,
    );
    const evidence = (
      await owner.query<{ data: Record<string, unknown> }>(
        'SELECT to_jsonb(e) AS data FROM hospitalflow_laboratory.result_releases e WHERE id=$1',
        [releaseId],
      )
    ).rows[0].data;
    const previous = await history();
    expect(previous).toHaveLength(38);
    legacy = {
      ...prior,
      resultVersion,
      releaseId,
      releaseVersion,
      releaseKey,
      evidence,
    };
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    const incrementalMs = Math.round(performance.now() - deploymentBegan);
    deployed = await history();
    expect(deployed.slice(0, 38)).toEqual(previous);

    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'P02.10.04 fixture setup: %d ms (incremental deploy: %d ms)',
        Math.round(performance.now() - began),
        incrementalMs,
      );
  });

  afterAll(async () => {
    try {
      if (!fixtureClosed) await db?.onApplicationShutdown();
    } finally {
      if (!fixtureClosed) await fixture?.stop();
    }
  });

  it('deploys incrementally and repeatedly and preserves twelve checksums and canonical equipment history', async () => {
    expect(staged).toHaveLength(12);
    expect(staged.at(-1)?.migration_name).toBe(equipmentMigration);
    expect(deployed).toHaveLength(43);
    expect(deployed[36]).toEqual({
      migration_name: equipmentManagementContractsMigration,
      checksum: '323dda28e4d9c16a816f1cb5148c25c8867d4067cc8679684015800cba004e57',
    });
    expect(deployed[37].migration_name).toBe(laboratoryManagementContractsMigration);
    expect(deployed[38].migration_name).toBe(laboratoryAcknowledgementMigration);
    expect(deployed[39].migration_name).toBe(radiologyManagementMigration);
    expect(deployed.slice(0, 12)).toEqual(staged);
    expect(deployed[12]?.migration_name).toBe(laboratoryMigration);
    expect(deployed[13]?.migration_name).toBe(radiologyMigration);
    expect(deployed[14]?.migration_name).toBe(pharmacyMigration);
    expect(deployed[15]?.migration_name).toBe(nutritionMigration);
    expect(deployed[16]?.migration_name).toBe(communicationMigration);
    expect(deployed[17]?.migration_name).toBe(integrationMigration);
    expect(deployed[18]?.migration_name).toBe(identityLifecycleMigration);
    expect(deployed[19]?.migration_name).toBe(ownHospitalMembershipMigration);
    expect(deployed[20]?.migration_name).toBe(patientSelfAccessMigration);
    expect(deployed[21]?.migration_name).toBe(workflowAuthorizedReadsMigration);
    expect(deployed[22]?.migration_name).toBe(patientSelfServiceMigration);
    expect(deployed[23]?.migration_name).toBe(patientInformationMigration);
    expect(deployed[24]?.migration_name).toBe(nursingContractsMigration);
    expect(deployed[25]?.migration_name).toBe(doctorContractsMigration);
    expect(deployed[26]?.migration_name).toBe(appointmentManagementMigration);
    expect(deployed[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29]?.migration_name).toBe(ambulanceTransportMigration);
    for (const row of deployed)
      expect(
        await migrationHash(
          'prisma/migrations/' + row.migration_name + '/migration.sql',
        ),
      ).toBe(row.checksum);
    expect(historicalBefore).toHaveLength(1);
    expect(await historicalSnapshot()).toEqual(historicalBefore);
    const repeated = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(repeated.stdout).toContain('No pending migrations');
    expect(await history()).toEqual(deployed);
    expect(await historicalSnapshot()).toEqual(historicalBefore);
  });

  it('LB-01 publishes controlled data types, uses only active catalog entries and pins historical revisions', async () => {
    const localType = await command(
      home.admin,
      'configure_specimen_type',
      h,
      code(),
      'Synthetic revision label',
      true,
      0,
      retry(),
    );
    const original = await configureTest(code(), null, null, localType);
    const o = await open([original.test]);
    expect(await lab(doctor, 'read_catalog', h, home.lab)).toContainEqual(
      expect.objectContaining({
        test_id: original.test,
        test_revision_id: original.revision,
      }),
    );
    expect(await lab(nurse, 'read_components', h, original.revision)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'COUNT',
          unit: 'synthetic-unit',
          kind: 'NUMERIC',
          required: true,
        }),
        expect.objectContaining({ code: 'CHOICE', choices: ['ALPHA', 'BETA'] }),
        expect.objectContaining({ code: 'OPTIONAL', required: false }),
      ]),
    );
    await expect(
      command(doctor, 'configure_test', h, home.lab, code(), true, 0, retry()),
    ).rejects.toMatchObject(denied);
    await expect(
      command(
        departmentAdmin,
        'configure_specimen_type',
        h,
        code(),
        'Synthetic disallowed',
        true,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      command(
        departmentAdmin,
        'configure_test',
        h,
        home.clinical,
        code(),
        true,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(denied);

    const newer = await command(
      departmentAdmin,
      'publish_test_revision',
      h,
      original.test,
      'Synthetic new definition',
      localType,
      specialization,
      null,
      null,
      JSON.stringify(
        definitions.map((x) =>
          x.code === 'COUNT' ? { ...x, unit: 'revised-unit' } : x,
        ),
      ),
      1,
      retry(),
    );
    const current = await open([original.test]);
    expect(await items(o)).toMatchObject([
      { test_revision_id: original.revision },
    ]);
    expect(await items(current)).toMatchObject([{ test_revision_id: newer }]);
    expect(
      await lab(doctor, 'read_components', h, original.revision),
    ).toContainEqual(
      expect.objectContaining({ code: 'COUNT', unit: 'synthetic-unit' }),
    );
    const testCode = (
      await owner.query<{ code: string }>(
        'SELECT code FROM hospitalflow_laboratory.tests WHERE id=$1',
        [original.test],
      )
    ).rows[0].code;
    await command(
      departmentAdmin,
      'configure_test',
      h,
      home.lab,
      testCode,
      false,
      2,
      retry(),
    );
    await expect(open([original.test])).rejects.toMatchObject(invalid);
    expect(await lab(doctor, 'read_catalog', h, home.lab)).not.toContainEqual(
      expect.objectContaining({ test_id: original.test }),
    );
    expect(await items(o)).toMatchObject([
      { test_revision_id: original.revision },
    ]);
  });

  it('rejects invalid definitions, unconfigured alternatives and foreign catalog dimensions atomically', async () => {
    const test = await command(
      departmentAdmin,
      'configure_test',
      h,
      home.lab,
      code(),
      true,
      0,
      retry(),
    );
    const external = await command(
      foreign.admin,
      'configure_specimen_type',
      foreign.hospital,
      code(),
      'Synthetic foreign type',
      true,
      0,
      retry(),
    );
    const invalidInputs = [
      [external, null, null, definitions],
      [specimenType, 'LABORATORY_EQUIPMENT', 'PATIENT_MOVEMENT', definitions],
      [
        specimenType,
        null,
        null,
        [
          {
            code: 'FAKE',
            label: 'Synthetic invalid',
            kind: 'TEXT',
            unit: 'unsupported',
            required: true,
          },
        ],
      ],
      [
        specimenType,
        null,
        null,
        [
          {
            code: 'FAKE',
            label: 'Synthetic invalid',
            kind: 'CODED',
            choices: ['DUP', 'DUP'],
            required: true,
          },
        ],
      ],
      [specimenType, null, null, []],
    ] as const;
    for (const [type, cat, cap, defs] of invalidInputs)
      await expect(
        command(
          departmentAdmin,
          'publish_test_revision',
          h,
          test,
          'Synthetic sample',
          type,
          specialization,
          cat,
          cap,
          JSON.stringify(defs),
          0,
          retry(),
        ),
      ).rejects.toMatchObject(invalid);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_laboratory.test_revisions WHERE test_id=$1',
          [test],
        )
      ).rowCount,
    ).toBe(0);
    expect(await lab(doctor, 'read_catalog', h, foreign.lab)).toEqual([]);
  });

  it('LB-02 and LB-03 bind verified orders to Care and build independently verifiable tasks', async () => {
    const p = await person();
    const mismatch = await person();
    const newOrderKey = retry();
    const o = await open([manual, alternative], p, doctor, newOrderKey);
    const replay = await open([manual, alternative], p, doctor, newOrderKey);
    expect(replay.order).toBe(o.order);
    await expect(open([manual], p, doctor, newOrderKey)).rejects.toMatchObject(
      duplicate,
    );
    await expect(open([manual], p, nurse)).rejects.toMatchObject(denied);
    await expect(open([manual], p, unrelated)).rejects.toMatchObject(denied);
    await expect(open([manual, manual], p)).rejects.toMatchObject(invalid);
    await expect(open(Array<string>(33).fill(manual), p)).rejects.toMatchObject(
      invalid,
    );
    await expect(
      command(
        doctor,
        'create_order',
        h,
        p.patient,
        mismatch.encounter,
        home.clinical,
        home.lab,
        [manual],
        retry(),
      ),
    ).rejects.toMatchObject({ meta: expect.any(Object) });
    expect(await lab(technician, 'read_order', h, o.order)).toMatchObject([
      { status: 'OPEN', version: 0, total_items: 2n, resolved_items: 0n },
    ]);
    expect(await lab(nurse, 'read_specimens', h, o.order, 20)).toEqual([]);
    await expect(registered(o)).rejects.toMatchObject(invalid);
    await expect(
      command(wrongDepartment, 'review_order', h, o.order, 0, retry()),
    ).rejects.toMatchObject(denied);
    await review(o);
    expect(await items(o)).toMatchObject([
      { task_status: 'PENDING' },
      { task_status: 'PENDING' },
    ]);
    const native = await owner.query(
      'SELECT code,required,requires_verification FROM hospitalflow_workflow.tasks WHERE request_id=$1 ORDER BY code',
      [o.order],
    );
    expect(native.rows).toEqual([
      {
        code: 'LAB_SYNTHETIC_ALT',
        required: true,
        requires_verification: true,
      },
      {
        code: 'LAB_SYNTHETIC_MANUAL',
        required: true,
        requires_verification: true,
      },
    ]);
    await expect(
      command(
        doctor,
        'add_order_item',
        h,
        o.order,
        instrumentTest,
        await latest(o.order),
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
  });

  it('LB-04 to LB-07 require registration, identity, separate custody stages and local reception', async () => {
    const o = await open([manual, alternative]);
    await review(o);
    const accession = code();
    const wrong = await person();
    const version = await latest(o.order);
    await expect(
      command(
        nurse,
        'register_specimen',
        h,
        o.order,
        wrong.patient,
        o.person.encounter,
        specimenType,
        accession,
        o.items,
        version,
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    await expect(
      registered(o, o.items, accession, version, retry(), alternateType),
    ).rejects.toMatchObject(invalid);
    await expect(
      registered(o, [o.items[0], o.items[0]], accession, version),
    ).rejects.toMatchObject(invalid);
    const registration = retry();
    const specimen = await registered(
      o,
      o.items,
      accession,
      version,
      registration,
    );
    expect(await registered(o, o.items, accession, version, registration)).toBe(
      specimen,
    );
    expect(await items(o)).toMatchObject([
      { specimen_id: specimen },
      { specimen_id: specimen },
    ]);
    await expect(
      rawStage(o, specimen, 'RECEIVED', technician, accession),
    ).rejects.toMatchObject(invalid);
    await expect(
      rawStage(o, specimen, 'COLLECTED', technician),
    ).rejects.toMatchObject(denied);
    await expect(
      rawStage(
        o,
        specimen,
        'COLLECTED',
        nurse,
        undefined,
        new Date('2001-01-01T00:00:00Z'),
      ),
    ).rejects.toMatchObject(invalid);
    await expect(
      rawStage(
        o,
        specimen,
        'COLLECTED',
        nurse,
        undefined,
        new Date('2100-01-01T00:00:00Z'),
      ),
    ).rejects.toMatchObject(invalid);
    await rawStage(o, specimen, 'COLLECTED', nurse);
    await expect(
      rawStage(o, specimen, 'COLLECTED', nurse),
    ).rejects.toMatchObject(invalid);
    await rawStage(o, specimen, 'HANDED_OVER', nurse);
    await rawStage(o, specimen, 'IN_TRANSIT', nurse);
    await expect(
      rawStage(o, specimen, 'RECEIVED', technician, code()),
    ).rejects.toMatchObject(invalid);
    await expect(
      rawStage(o, specimen, 'RECEIVED', technician),
    ).rejects.toMatchObject(invalid);
    await expect(
      rawStage(o, specimen, 'RECEIVED', wrongDepartment, accession),
    ).rejects.toMatchObject(denied);
    await rawStage(o, specimen, 'RECEIVED', technician, accession);
    expect(await lab(doctor, 'read_specimens', h, o.order, 20)).toMatchObject([
      { specimen_id: specimen, stage: 'RECEIVED', accession },
    ]);
    await expect(
      rawStage(o, specimen, 'ACCEPTED', nurse),
    ).rejects.toMatchObject(denied);
    await expect(
      rawStage(o, specimen, 'REJECTED', technician),
    ).rejects.toMatchObject(invalid);
    await rawStage(o, specimen, 'ACCEPTED', technician);
    const events = await lab<CustodyView>(
      nurse,
      'read_custody',
      h,
      specimen,
      20,
    );
    expect(events.map((event) => event.kind)).toEqual([
      'REGISTERED',
      'COLLECTED',
      'HANDED_OVER',
      'IN_TRANSIT',
      'RECEIVED',
      'ACCEPTED',
    ]);
    expect(
      events.every((event) => event.occurred_at <= event.recorded_at),
    ).toBe(true);
    const second = await open();
    await review(second);
    await expect(
      registered(second, second.items, accession),
    ).rejects.toMatchObject(duplicate);
  });

  it('serializes competing registrations and accept-versus-reject transitions', async () => {
    const o = await open();
    await review(o);
    const accession = code();
    const expected = await latest(o.order);
    const attempts = await Promise.allSettled([
      registered(o, o.items, accession, expected),
      registered(o, o.items, accession, expected),
    ]);
    const winner = attempts.find((attempt) => attempt.status === 'fulfilled');
    const loser = attempts.find((attempt) => attempt.status === 'rejected');
    expect(winner?.value).toEqual(expect.any(String));
    expect(loser?.reason).toMatchObject(stale);
    if (!winner) throw new Error('Missing registration winner.');
    await transit(o, winner.value, accession, false);
    const receptionVersion = await latest(o.order);
    const decisions = await Promise.allSettled([
      rawStage(
        o,
        winner.value,
        'ACCEPTED',
        technician,
        undefined,
        null,
        null,
        receptionVersion,
      ),
      rawStage(
        o,
        winner.value,
        'REJECTED',
        peer,
        undefined,
        null,
        'REVIEW_REQUIRED',
        receptionVersion,
      ),
    ]);
    expect(
      decisions.filter((decision) => decision.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      decisions.find((decision) => decision.status === 'rejected')?.reason,
    ).toMatchObject(stale);
    const events = await lab<CustodyView>(
      verifier,
      'read_custody',
      h,
      winner.value,
      20,
    );
    expect(
      events.filter(({ kind }) => kind === 'ACCEPTED' || kind === 'REJECTED'),
    ).toHaveLength(1);
  });

  it('blocks rejected specimens and preserves exact replacement lineage under concurrent replacement', async () => {
    const o = await open([manual, alternative]);
    await review(o);
    const accession = code();
    const original = await registered(o, o.items, accession);
    await transit(o, original, accession, false);
    await rawStage(
      o,
      original,
      'REJECTED',
      technician,
      undefined,
      null,
      'DOCUMENTATION_MISSING',
    );
    await assign(o, o.items[0]);
    await expect(
      prepare({ ...o, specimen: original, item: o.items[0] }),
    ).rejects.toMatchObject(invalid);
    await expect(registered(o)).rejects.toMatchObject(invalid);
    await expect(complete(o)).rejects.toMatchObject(invalid);
    const expected = await latest(o.order);
    const replacements = await Promise.allSettled(
      [code(), code()].map((ref) =>
        command(nurse, 'replace_specimen', h, original, ref, expected, retry()),
      ),
    );
    const fresh = replacements.find(
      (attempt) => attempt.status === 'fulfilled',
    )?.value;
    expect(fresh).toEqual(expect.any(String));
    expect(
      replacements.find((attempt) => attempt.status === 'rejected')?.reason,
    ).toMatchObject(stale);
    expect(await lab(doctor, 'read_specimens', h, o.order, 20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          specimen_id: original,
          accession,
          stage: 'REJECTED',
          replaces_id: null,
        }),
        expect.objectContaining({
          specimen_id: fresh,
          stage: 'REGISTERED',
          replaces_id: original,
          accession: expect.not.stringMatching(accession),
        }),
      ]),
    );
    expect(await items(o)).toMatchObject([
      { specimen_id: fresh },
      { specimen_id: fresh },
    ]);
    const oldCustody = await lab<CustodyView>(
      nurse,
      'read_custody',
      h,
      original,
      20,
    );
    expect(oldCustody.at(-1)).toMatchObject({
      kind: 'REJECTED',
      rejection_reason: 'DOCUMENTATION_MISSING',
    });
  });

  it('preserves explicit item cancellation, dependency gating and the order completion boundary', async () => {
    const o = await open([manual, alternative]);
    const [item, predecessor] = o.items;
    const expected = await latest(o.order);
    const decisions = await Promise.allSettled([
      command(
        peer,
        'add_dependency',
        h,
        item,
        predecessor,
        'FINISH_TO_START',
        expected,
        retry(),
      ),
      command(peer, 'close_order', h, o.order, expected, retry()),
    ]);
    expect(decisions[0].status).toBe('fulfilled');
    expect(decisions[1]).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ meta: expect.any(Object) }),
    });
    await review(o);
    const accession = code();
    const s = await registered(o, o.items, accession);
    await transit(o, s, accession);
    await assign(o, item);
    await expect(prepare({ ...o, item, specimen: s })).rejects.toMatchObject(
      invalid,
    );
    await expect(
      command(
        doctor,
        'cancel_item',
        h,
        predecessor,
        'SPECIMEN_UNAVAILABLE',
        await latest(o.order),
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    for (const target of [item, predecessor])
      await command(
        doctor,
        'cancel_item',
        h,
        target,
        'ORDERING_REVIEW',
        await latest(o.order),
        retry(),
      );
    await complete(o);
    expect(await lab(technician, 'read_order', h, o.order)).toMatchObject([
      { status: 'CANCELLED', resolved_items: 2n },
    ]);
    expect(await items(o)).toMatchObject([
      { task_status: 'CANCELLED' },
      { task_status: 'CANCELLED' },
    ]);
  });

  it('LB-08 authorizes only the assigned technician and the configured processing mode', async () => {
    const w = await work(instrumentTest);
    const unchecked = await registeredAsset(instrumentCategory);
    const wrong = await commissionedAsset(chairCategory);
    const asset = await commissionedAsset(instrumentCategory);
    await expect(prepare(w)).rejects.toMatchObject(invalid);
    await expect(prepare(w, unchecked)).rejects.toMatchObject(invalid);
    await expect(prepare(w, wrong)).rejects.toMatchObject(invalid);
    await expect(
      command(
        peer,
        'prepare_processing',
        h,
        w.item,
        w.specimen,
        asset,
        await latest(w.order),
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    const run = await prepare(w, asset);
    expect(await items(w)).toMatchObject([
      { processing_status: 'PREPARED', task_status: 'ACCEPTED' },
    ]);
    await expect(writeResult(w)).rejects.toMatchObject(invalid);
    await command(
      technician,
      'cancel_preparation',
      h,
      run,
      await latest(w.order),
      retry(),
    );
    const replacement = await prepare(w, asset);
    await command(
      technician,
      'start_processing',
      h,
      replacement,
      await latest(w.order),
      retry(),
    );
    await expect(
      command(
        technician,
        'cancel_preparation',
        h,
        replacement,
        await latest(w.order),
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    await command(
      technician,
      'finish_processing',
      h,
      replacement,
      await latest(w.order),
      retry(),
    );
    const reservations = (
      await owner.query(
        'SELECT p.state,r.purpose,r.request_id,r.end_reason FROM hospitalflow_laboratory.processing_runs p JOIN hospitalflow_equipment.reservations r ON r.id=p.reservation_id WHERE p.item_id=$1 ORDER BY p.prepared_at',
        [w.item],
      )
    ).rows;
    expect(reservations).toEqual([
      {
        state: 'CANCELLED',
        purpose: 'LABORATORY',
        request_id: w.order,
        end_reason: 'CANCELLED',
      },
      {
        state: 'COMPLETED',
        purpose: 'LABORATORY',
        request_id: w.order,
        end_reason: 'COMPLETED',
      },
    ]);
    expect(
      await lab<CustodyView>(nurse, 'read_custody', h, w.specimen, 20),
    ).toContainEqual(expect.objectContaining({ kind: 'PROCESSED' }));
  });
  it('shares a single canonical equipment hold with concurrent Internal Patient Transport reservations', async () => {
    const w = await work(sharedTest);
    const assetCode = code();
    const asset = await commissionedAsset(chairCategory, assetCode);
    expect(
      await transport(
        home.admin,
        'configure_equipment',
        h,
        assetCode,
        'WHEELCHAIR',
        true,
        true,
        0,
        retry(),
      ),
    ).toBe(asset);
    const p = await person(true);
    const trip = await createTrip(p);
    const [labVersion, transportVersion] = await Promise.all([
      latest(w.order),
      tripVersion(trip),
    ]);
    const [labSide, transportSide] = await Promise.allSettled([
      prepare(w, asset, labVersion),
      transport(
        dispatcher,
        'reserve_equipment',
        h,
        trip,
        asset,
        transportVersion,
        retry(),
      ),
    ]);
    expect(
      [labSide, transportSide].filter(
        (attempt) => attempt.status === 'fulfilled',
      ),
    ).toHaveLength(1);
    expect(
      [labSide, transportSide].find((attempt) => attempt.status === 'rejected')
        ?.reason,
    ).toMatchObject(duplicate);
    const { rows: active } = await owner.query(
      'SELECT id,asset_id,request_id,purpose FROM hospitalflow_equipment.reservations WHERE asset_id=$1 AND released_at IS NULL',
      [asset],
    );
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject(
      labSide.status === 'fulfilled'
        ? { asset_id: asset, request_id: w.order, purpose: 'LABORATORY' }
        : { asset_id: asset, request_id: trip, purpose: 'TRANSPORT' },
    );
    if (labSide.status === 'fulfilled') {
      await expect(
        equipment(
          home.admin,
          'release',
          h,
          asset,
          active[0].id,
          await assetVersion(asset),
          retry(),
        ),
      ).rejects.toMatchObject(denied);
      await command(
        technician,
        'cancel_preparation',
        h,
        labSide.value,
        await latest(w.order),
        retry(),
      );
    }
    await transport(
      dispatcher,
      'finish_transport',
      h,
      trip,
      true,
      await tripVersion(trip),
      retry(),
    );
    expect(await lab(doctor, 'read_order', h, w.order)).toMatchObject([
      { status: 'OPEN', resolved_items: 0n },
    ]);
    const retryRun = await prepare(w, asset);
    expect(retryRun).toEqual(expect.any(String));
  });

  it('serializes concurrent start and restriction, retains interrupted holds and blocks result recording', async () => {
    const w = await work(instrumentTest);
    const a = await commissionedAsset(instrumentCategory);
    const run = await prepare(w, a);
    const orderVersion = await latest(w.order);
    const currentAssetVersion = await assetVersion(a);
    const [started, restricted] = await Promise.allSettled([
      command(technician, 'start_processing', h, run, orderVersion, retry()),
      restrict(a, currentAssetVersion),
    ]);
    if (started.status === 'fulfilled') {
      if (restricted.status === 'rejected') {
        expect(restricted.reason).toMatchObject(stale);
        await restrict(a, await assetVersion(a));
      }
      expect(await items(w)).toMatchObject([
        { processing_status: 'INTERRUPTION_REQUIRED' },
      ]);
      await expect(
        command(
          technician,
          'finish_processing',
          h,
          run,
          await latest(w.order),
          retry(),
        ),
      ).rejects.toMatchObject(invalid);
      await command(
        technician,
        'record_interruption',
        h,
        run,
        await latest(w.order),
        retry(),
      );
    } else {
      expect(restricted.status).toBe('fulfilled');
      expect(started.reason).toMatchObject(invalid);
      await command(
        technician,
        'cancel_preparation',
        h,
        run,
        await latest(w.order),
        retry(),
      );
      expect(await items(w)).toMatchObject([
        { processing_status: null, task_status: 'ACCEPTED' },
      ]);
      const replacement = await commissionedAsset(instrumentCategory);
      const running = await prepare(w, replacement);
      await command(
        technician,
        'start_processing',
        h,
        running,
        await latest(w.order),
        retry(),
      );
      await restrict(replacement, await assetVersion(replacement));
      await command(
        technician,
        'record_interruption',
        h,
        running,
        await latest(w.order),
        retry(),
      );
    }
    expect(await items(w)).toMatchObject([
      { processing_status: 'INTERRUPTED', task_status: 'IN_PROGRESS' },
    ]);
    const hold = (
      await owner.query<{ id: string; asset_id: string }>(
        "SELECT r.id,r.asset_id FROM hospitalflow_equipment.reservations r JOIN hospitalflow_laboratory.processing_runs p ON p.reservation_id=r.id WHERE p.item_id=$1 AND p.state='INTERRUPTED' AND r.started_at IS NOT NULL AND r.released_at IS NULL",
        [w.item],
      )
    ).rows[0];
    expect(hold).toBeDefined();
    await expect(
      equipment(
        home.admin,
        'release',
        h,
        hold.asset_id,
        hold.id,
        await assetVersion(hold.asset_id),
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(writeResult(w)).rejects.toMatchObject(invalid);
    await expect(complete(w)).rejects.toMatchObject(invalid);
    const event = await owner.query(
      "SELECT e.event_type FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox m ON m.event_id=e.id WHERE e.resource_id=$1 AND e.event_type='equipment.laboratory.attention_required'",
      [hold.id],
    );
    expect(event.rowCount).toBe(1);
  });

  it('rejects a prepared authorization after a technical restriction and allows only pre-start disposition', async () => {
    const w = await work(instrumentTest);
    const a = await commissionedAsset(instrumentCategory);
    const run = await prepare(w, a);
    await restrict(a, await assetVersion(a));
    await expect(
      command(
        technician,
        'start_processing',
        h,
        run,
        await latest(w.order),
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    await expect(
      command(
        technician,
        'record_interruption',
        h,
        run,
        await latest(w.order),
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    await command(
      technician,
      'cancel_preparation',
      h,
      run,
      await latest(w.order),
      retry(),
    );
    expect(
      (
        await owner.query(
          'SELECT state FROM hospitalflow_laboratory.processing_runs WHERE id=$1',
          [run],
        )
      ).rows[0],
    ).toEqual({ state: 'CANCELLED' });
  });

  it('LB-09 distinguishes zero, absent components and exact decimals and rejects invalid input', async () => {
    const w = await processed();
    const draft = await writeResult(w, {
      COUNT: { value: '0', unit: 'synthetic-unit' },
    });
    await expect(submit(w, draft)).rejects.toMatchObject(invalid);
    for (const value of [
      'NaN',
      'Infinity',
      '1e-2',
      '123456789012345678901',
      '0.1234567890123456789',
    ])
      await expect(
        writeResult(w, {
          ...fixtureValues,
          COUNT: { value, unit: 'synthetic-unit' },
        }),
      ).rejects.toMatchObject(invalid);
    for (const value of [
      { ...fixtureValues, COUNT: { value: 0, unit: 'synthetic-unit' } },
      { ...fixtureValues, COUNT: { value: '0', unit: 'wrong' } },
      { ...fixtureValues, CHOICE: { value: 'UNDEFINED' } },
      { ...fixtureValues, QUALITY: { value: 'OTHER' } },
      { ...fixtureValues, REMARK: { value: '\n' } },
      { ...fixtureValues, UNDECLARED: { value: '1' } },
    ])
      await expect(writeResult(w, value)).rejects.toMatchObject(invalid);
    const second = await writeResult(w, {
      ...fixtureValues,
      OPTIONAL: { value: precise },
    });
    expect(await lab(verifier, 'review_versions', h, w.item, 20)).toEqual([]);
    const before = await lab(technician, 'review_versions', h, w.item, 20);
    expect(before).toMatchObject([
      {
        version_id: second,
        component_values: {
          COUNT: { value: '0.000000000000000000', unit: 'synthetic-unit' },
          OPTIONAL: { value: precise },
          CHOICE: { value: 'ALPHA' },
          QUALITY: { value: 'DEFINED' },
          REMARK: { value: 'synthetic content' },
        },
      },
      {
        version_id: draft,
        component_values: { COUNT: { value: '0.000000000000000000' } },
      },
    ]);
    expect(before[1].component_values as object).not.toHaveProperty('OPTIONAL');
    expect(await releasedViews(w)).toEqual([]);
    await expect(submit(w, draft)).rejects.toMatchObject(invalid);
    await submit(w, second);
    await expect(writeResult(w)).rejects.toMatchObject(invalid);
  });

  it('LB-10 and LB-11 bind exact independent verification and release to the workflow task', async () => {
    const w = await processed();
    const original = await writeResult(w);
    await expect(verify(w, original)).rejects.toMatchObject(invalid);
    await expect(release(w, original)).rejects.toMatchObject(invalid);
    await submit(w, original);
    for (const by of [technician, unspecialized, wrongDepartment, home.admin])
      await expect(verify(w, original, true, by)).rejects.toMatchObject(denied);
    await verify(w, original, false);
    await expect(release(w, original)).rejects.toMatchObject(invalid);
    expect(await items(w)).toMatchObject([{ task_status: 'IN_PROGRESS' }]);
    const repaired = await writeResult(w);
    await submit(w, repaired);
    await expect(verify(w, original)).rejects.toMatchObject(invalid);
    await verify(w, repaired);
    expect(await items(w)).toMatchObject([
      { task_status: 'VERIFIED', effective_release_id: null },
    ]);
    expect(await releasedViews(w)).toEqual([]);
    await expect(complete(w)).rejects.toMatchObject(invalid);
    await expect(release(w, repaired, false, technician)).rejects.toMatchObject(
      denied,
    );
    const issued = await release(w, repaired, true, peer);
    await expect(release(w, repaired)).rejects.toMatchObject(invalid);
    expect(await items(w)).toMatchObject([
      { task_status: 'COMPLETED', effective_release_id: issued },
    ]);
    expect(await releasedViews(w)).toMatchObject([
      {
        release_id: issued,
        version_id: repaired,
        important: true,
        acknowledged_at: null,
      },
    ]);
    const evidence = await owner.query(
      'SELECT s.version_id,x.approved,w.status FROM hospitalflow_laboratory.result_submissions s JOIN hospitalflow_laboratory.result_verifications x ON x.version_id=s.version_id JOIN hospitalflow_workflow.task_verifications w ON w.id=s.workflow_verification_id WHERE s.version_id IN ($1,$2) ORDER BY x.approved',
      [original, repaired],
    );
    expect(evidence.rows).toEqual([
      { version_id: original, approved: false, status: 'REJECTED' },
      { version_id: repaired, approved: true, status: 'APPROVED' },
    ]);
    const notice = await owner.query(
      "SELECT w.details,o.payload,o.published_at FROM hospitalflow_workflow.workflow_events w JOIN hospitalflow_workflow.outbox o ON o.event_id=w.id WHERE w.event_type='laboratory.result.important_notice' AND w.resource_id=$1",
      [issued],
    );
    expect(notice.rows).toMatchObject([
      {
        details: { versionId: repaired },
        payload: { requestId: w.order, resourceId: issued },
        published_at: null,
      },
    ]);
    expect(notice.rows[0].payload).not.toHaveProperty('patientId');
    expect(notice.rows[0].payload).not.toHaveProperty('values');
  });

  it('P02.11 delivers the exact human-designated release and serializes overdue escalation against notification acknowledgment', async () => {
    const w = await processed();
    const version = await writeResult(w);
    await submit(w, version);
    await verify(w, version);
    const released = await release(w, version, true);
    const source = await key(
      "SELECT id FROM hospitalflow_workflow.workflow_events WHERE event_type='laboratory.result.important_notice' AND resource_id=$1",
      [released],
    );
    const worker = await fixture.connect(roles.notificationWorker);
    const run = <T>(actor: Actor, statement: Prisma.Sql) =>
      db.transactionAs(actor, (tx) => tx.$queryRaw<T[]>(statement));
    try {
      await run(
        home.admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_worker(${h}::uuid,true,0,${retry()}::uuid)`,
      );
      const contract = await key(
        "SELECT id FROM hospitalflow_communication.event_contracts WHERE event_type='laboratory.result.important_notice'",
      );
      const template = await invoke(
        home.admin,
        Prisma.sql`hospitalflow_communication.configure_template(
        ${h}::uuid,'LAB_NOTICE','REVIEW_REQUESTED','SQ',0,${retry()}::uuid)`,
      );
      const policy = await invoke(
        home.admin,
        Prisma.sql`hospitalflow_communication.configure_policy(${h}::uuid,${contract}::uuid,${retry()}::uuid)`,
      );
      await run(
        home.admin,
        Prisma.sql`SELECT hospitalflow_communication.publish_policy(${h}::uuid,${policy}::uuid,${template}::uuid,
        true,'CRITICAL',true,1,true,ARRAY['IN_APP']::hospitalflow_communication.notice_channel[],3,10,0,${retry()}::uuid)`,
      );
      expect(
        (
          await worker.query(
            'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
            [h, source],
          )
        ).rows,
      ).toMatchObject([{ outcome: 'MATERIALIZED', recipient_count: 2 }]);
      const ordinarySource = await key(
        "SELECT id FROM hospitalflow_workflow.workflow_events WHERE event_type='laboratory.result.released' AND resource_id=$1",
        [released],
      );
      const ordinaryContract = await key(
        "SELECT id FROM hospitalflow_communication.event_contracts WHERE event_type='laboratory.result.released'",
      );
      const ordinaryPolicy = await invoke(
        home.admin,
        Prisma.sql`hospitalflow_communication.configure_policy(${h}::uuid,${ordinaryContract}::uuid,${retry()}::uuid)`,
      );
      await run(
        home.admin,
        Prisma.sql`SELECT hospitalflow_communication.publish_policy(${h}::uuid,${ordinaryPolicy}::uuid,${template}::uuid,
        true,'NORMAL',false,NULL,false,ARRAY['IN_APP']::hospitalflow_communication.notice_channel[],3,10,0,${retry()}::uuid)`,
      );
      expect(
        (
          await worker.query(
            'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
            [h, ordinarySource],
          )
        ).rows,
      ).toMatchObject([{ outcome: 'MATERIALIZED', recipient_count: 2 }]);
      expect(
        await run(
          nurse,
          Prisma.sql`SELECT
        hospitalflow_communication.list_inbox(${h}::uuid,'CLINICAL','NORMAL',false,NULL,NULL,10) AS notice`,
        ),
      ).toMatchObject([
        {
          notice: {
            resourceId: released,
            versionReference: version,
            priority: 'NORMAL',
          },
        },
      ]);
      const inbox = (actor: Actor) =>
        run<{ notice: { recipientId: string; readAt?: string } }>(
          actor,
          Prisma.sql`SELECT hospitalflow_communication.list_inbox(${h}::uuid,'CLINICAL','CRITICAL',false,NULL,NULL,10) AS notice`,
        );
      const [{ notice: nurseNotice }] = await inbox(nurse);
      const [{ notice: doctorNotice }] = await inbox(doctor);
      expect(nurseNotice).toMatchObject({
        resourceId: released,
        versionReference: version,
        requestId: w.order,
      });
      expect(nurseNotice).not.toHaveProperty('component_values');
      expect(nurseNotice.recipientId).not.toBe(doctorNotice.recipientId);
      expect(await inbox(unrelated)).toEqual([]);
      expect(nurseNotice).toHaveProperty('acknowledgmentDueAt');
      expect(doctorNotice).toHaveProperty('acknowledgmentDueAt');
      expect(await releasedViews(w, false, doctor)).toMatchObject([
        { release_id: released, acknowledged_at: null },
      ]);

      // Exercise the restricted routine with both notification obligations still outstanding.
      const expected = await latest(w.order);
      const rolledBack = new Error('Restore open order for the notification test');
      await expect(
        db.transactionAs(peer, async (tx) => {
          const result = await tx.$queryRaw<
            { id: string }[]
          >`SELECT ${labSql('close_order', [h, w.order, expected, retry()])} AS id`;
          expect(result).toEqual([{ id: w.order }]);
          const status = await tx.$queryRaw<
            { status: string }[]
          >`SELECT status FROM ${labSql('read_order', [h, w.order])}`;
          expect(status).toEqual([{ status: 'COMPLETED' }]);
          throw rolledBack;
        }),
      ).rejects.toBe(rolledBack);
      expect(await latest(w.order)).toBe(expected);

      const [marked] = await run<{ result: Record<string, unknown> }>(
        nurse,
        Prisma.sql`
        SELECT hospitalflow_communication.mark_read(${h}::uuid,${nurseNotice.recipientId}::uuid) AS result`,
      );
      expect(marked.result).toHaveProperty('readAt');
      expect(marked.result).not.toHaveProperty('acknowledgedAt');
      expect((await inbox(doctor))[0].notice).not.toHaveProperty('readAt');
      await run(
        doctor,
        Prisma.sql`SELECT hospitalflow_communication.acknowledge(${h}::uuid,${doctorNotice.recipientId}::uuid)`,
      );
      await owner.query('SELECT pg_sleep(1.05)');
      await expect(
        worker.query(
          'SELECT * FROM hospitalflow_communication.escalate_due($1,$2)',
          [h, doctorNotice.recipientId],
        ),
      ).rejects.toThrow(/no due escalation/i);
      await worker.query('BEGIN');
      let escalation: { escalation_id: string; outcome: string }[];
      try {
        escalation = (
          await worker.query<{ escalation_id: string; outcome: string }>(
            'SELECT * FROM hospitalflow_communication.escalate_due($1,$2)',
            [h, nurseNotice.recipientId],
          )
        ).rows;
        const ack = run<{ result: Record<string, unknown> }>(
          nurse,
          Prisma.sql`
          SELECT hospitalflow_communication.acknowledge(${h}::uuid,${nurseNotice.recipientId}::uuid) AS result`,
        );
        await worker.query('COMMIT');
        expect((await ack)[0].result).toHaveProperty('acknowledgedAt');
      } catch (error) {
        await worker.query('ROLLBACK');
        throw error;
      }
      expect(escalation).toMatchObject([{ outcome: 'RECORDED' }]);
      expect(
        (
          await worker.query(
            'SELECT * FROM hospitalflow_communication.escalate_due($1,$2)',
            [h, nurseNotice.recipientId],
          )
        ).rows,
      ).toEqual(escalation);
      expect(
        (
          await owner.query(
            'SELECT fallback_recipient_id FROM hospitalflow_communication.escalations WHERE recipient_id=$1',
            [nurseNotice.recipientId],
          )
        ).rows,
      ).toEqual([{ fallback_recipient_id: doctorNotice.recipientId }]);
      expect(await releasedViews(w, false, nurse)).toMatchObject([
        { release_id: released, acknowledged_at: null },
      ]);
      await owner.query(
        "UPDATE hospitalflow_care.care_team_assignments SET ended_at=clock_timestamp() WHERE encounter_id=$1 AND kind='NURSE'",
        [w.person.encounter],
      );
      await expect(
        run(
          nurse,
          Prisma.sql`SELECT hospitalflow_communication.read_notification(${h}::uuid,${nurseNotice.recipientId}::uuid)`,
        ),
      ).rejects.toMatchObject(denied);

      const required = await processed();
      const requiredVersion = await writeResult(required);
      await submit(required, requiredVersion);
      await verify(required, requiredVersion);
      const requiredId = await command(
        verifier,
        'release_result_with_acknowledgement',
        h,
        requiredVersion,
        true,
        true,
        await latest(required.order),
        retry(),
      );
      const requiredSource = await key(
        "SELECT id FROM hospitalflow_workflow.workflow_events WHERE event_type='laboratory.result.important_notice' AND resource_id=$1",
        [requiredId],
      );
      await worker.query(
        'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
        [h, requiredSource],
      );
      const requiredRecipient = await key(
        'SELECT r.id FROM hospitalflow_communication.recipients r JOIN hospitalflow_communication.notifications n ON n.id=r.notification_id WHERE n.event_id=$1 AND r.membership_id=$2',
        [requiredSource, doctor.membership],
      );
      const p15Artifact = process.env.HOSPITALFLOW_P15_RUNTIME_ARTIFACT;
      if (p15Artifact) {
        const http = await acknowledgeCompiledNotification(
          p15Artifact, fixture.urlFor(roles.runtime), h, doctor.id, requiredRecipient,
        );
        expect(http).toMatchObject({
          status: 200, body: { data: { recipientId: requiredRecipient, acknowledgedAt: expect.any(String) } },
        });
        expect(await releasedViews(required, false, doctor)).toMatchObject([
          { release_id: requiredId, acknowledged_at: null },
        ]);
      }
      await run(
        doctor,
        Prisma.sql`SELECT hospitalflow_communication.acknowledge(${h}::uuid,${requiredRecipient}::uuid)`,
      );
      expect(await releasedViews(required, false, doctor)).toMatchObject([
        { release_id: requiredId, acknowledged_at: null },
      ]);
      await expect(complete(required)).rejects.toMatchObject(invalid);
      await acknowledge(required, requiredId, doctor);
      await complete(required);

    } finally {
      await worker.end();
    }
  });

  it('resolves multiple items independently, preserves the occupied bed and makes acknowledgment explicit', async () => {
    const p = await person(true);
    const o = await open([manual, alternative], p);
    await review(o);
    const accession = code();
    const specimen = await registered(o, o.items, accession);
    await transit(o, specimen, accession);
    const w = { ...o, specimen, item: o.items[0] };
    await assign(o, w.item);
    const run = await prepare(w);
    await command(
      technician,
      'start_processing',
      h,
      run,
      await latest(w.order),
      retry(),
    );
    await command(
      technician,
      'finish_processing',
      h,
      run,
      await latest(w.order),
      retry(),
    );
    const version = await writeResult(w);
    await submit(w, version);
    await verify(w, version);
    const result = await release(w, version);
    expect(await lab(doctor, 'read_order', h, w.order)).toMatchObject([
      { status: 'OPEN', resolved_items: 1n },
    ]);
    await expect(complete(o)).rejects.toMatchObject(invalid);
    await command(
      doctor,
      'cancel_item',
      h,
      o.items[1],
      'ORDERING_REVIEW',
      await latest(w.order),
      retry(),
    );
    await complete(o);
    expect(await lab(doctor, 'read_order', h, w.order)).toMatchObject([
      { status: 'COMPLETED', resolved_items: 2n },
    ]);
    expect(await releasedViews(o, false, nurse)).toMatchObject([
      { release_id: result, acknowledged_at: null },
    ]);
    await acknowledge(w, result);
    expect(await releasedViews(o, false, nurse)).toMatchObject([
      { release_id: result, acknowledged_at: expect.any(Date) },
    ]);
    expect(await releasedViews(o, false, doctor)).toMatchObject([
      { release_id: result, acknowledged_at: null },
    ]);
    expect(
      (
        await owner.query(
          'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [p.location],
        )
      ).rows,
    ).toEqual([{ bed_id: p.bed, ended_at: null }]);
    expect(
      (
        await owner.query(
          'SELECT status FROM hospitalflow_care.encounters WHERE id=$1',
          [p.encounter],
        )
      ).rows,
    ).toEqual([{ status: 'ACTIVE' }]);
  });

  it('LB-12 and LB-13 retain corrections, releases, acknowledgments and audit history on the exact version', async () => {
    const w = await published();
    const oldAck = await acknowledge(w, w.released);
    await complete(w);
    const correction = await correct(w, w.released);
    await expect(release(w, correction)).rejects.toMatchObject(invalid);
    expect(await releasedViews(w, false, nurse)).toMatchObject([
      { release_id: w.released, acknowledged_at: expect.any(Date) },
    ]);
    await submit(w, correction);
    await verify(w, correction);
    expect(await releasedViews(w)).toMatchObject([{ release_id: w.released }]);
    const released = await release(w, correction);
    await expect(acknowledge(w, w.released)).rejects.toMatchObject(invalid);
    await expect(correct(w, w.released)).rejects.toMatchObject(invalid);
    expect(await releasedViews(w, false, nurse)).toMatchObject([
      {
        release_id: released,
        version_id: correction,
        number: 2,
        effective: true,
        acknowledged_at: null,
        component_values: { COUNT: { value: precise } },
      },
    ]);
    expect(await releasedViews(w, true, nurse)).toMatchObject([
      { release_id: released, effective: true },
      {
        release_id: w.released,
        version_id: w.version,
        number: 1,
        effective: false,
        acknowledged_at: expect.any(Date),
        component_values: { COUNT: { value: '0.000000000000000000' } },
      },
    ]);
    expect(await acknowledge(w, released)).not.toBe(oldAck);
    const history = await lab(doctor, 'read_history', h, w.order, 100);
    expect(await lab(doctor, 'read_history', h, w.order, 1, 1)).toEqual(
      history.slice(1, 2),
    );
    await expect(
      lab(doctor, 'read_history', h, w.order, 1, -1),
    ).rejects.toMatchObject(invalid);
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event_type: 'laboratory.result.correction_recorded',
          resource_id: correction,
          facts: expect.objectContaining({
            reason: 'VALUE_CORRECTION',
            priorReleaseId: w.released,
          }),
        }),
        expect.objectContaining({
          event_type: 'laboratory.result.released',
          resource_id: released,
        }),
      ]),
    );
    for (const [sql, id] of [
      [
        "UPDATE hospitalflow_laboratory.result_versions SET correction_reason='DOCUMENTATION_CORRECTION' WHERE id=$1",
        correction,
      ],
      [
        'DELETE FROM hospitalflow_laboratory.result_values WHERE version_id=$1',
        w.version,
      ],
      [
        'UPDATE hospitalflow_laboratory.result_releases SET important=true WHERE id=$1',
        w.released,
      ],
      [
        'DELETE FROM hospitalflow_laboratory.acknowledgments WHERE id=$1',
        oldAck,
      ],
    ])
      await expect(owner.query(sql, [id])).rejects.toMatchObject({
        code: '23514',
      });
  });

  it('allows one result draft and one release under concurrent versions and keeps same-key replay exact', async () => {
    const w = await processed();
    const expected = await latest(w.order);
    const idempotency = retry();
    const versions = await Promise.allSettled([
      writeResult(w, fixtureValues, expected, idempotency),
      writeResult(
        w,
        { ...fixtureValues, REMARK: { value: 'synthetic variant' } },
        expected,
      ),
    ]);
    const v = versions.find((attempt) => attempt.status === 'fulfilled')?.value;
    expect(v).toEqual(expect.any(String));
    if (!v) throw new Error('No result version was created.');
    expect(
      versions.find((attempt) => attempt.status === 'rejected')?.reason,
    ).toMatchObject(stale);
    if (versions[0].status === 'fulfilled')
      expect(await writeResult(w, fixtureValues, expected, idempotency)).toBe(
        v,
      );
    await submit(w, v);
    await verify(w, v);
    const ver = await latest(w.order);
    const releases = await Promise.allSettled([
      release(w, v, true, verifier, ver),
      release(w, v, false, peer, ver),
    ]);
    expect(
      releases.filter((decision) => decision.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      releases.find((decision) => decision.status === 'rejected')?.reason,
    ).toMatchObject(stale);
    expect(await releasedViews(w, true)).toHaveLength(1);
  });

  it('serializes correction creation and old acknowledgment, and prevents two effective releases', async () => {
    const w = await published();
    const initial = await latest(w.order);
    const first = await Promise.allSettled([
      correct(w, w.released, precise, initial),
      acknowledge(w, w.released, nurse, initial),
    ]);
    expect(
      first.filter((decision) => decision.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      first.find((decision) => decision.status === 'rejected')?.reason,
    ).toMatchObject(stale);
    const expected = await latest(w.order);
    const alternatives = await Promise.allSettled([
      correct(w, w.released, precise, expected),
      correct(w, w.released, '1', expected),
    ]);
    const correction = alternatives.find(
      (decision) => decision.status === 'fulfilled',
    )?.value;
    if (!correction) throw new Error('No correction was created.');
    expect(
      alternatives.find((decision) => decision.status === 'rejected')?.reason,
    ).toMatchObject(stale);
    await submit(w, correction);
    await verify(w, correction);
    const ver = await latest(w.order);
    const result = await Promise.allSettled([
      release(w, correction, false, verifier, ver),
      acknowledge(w, w.released, doctor, ver),
    ]);
    const effective =
      result[0].status === 'fulfilled'
        ? result[0].value
        : await release(w, correction);
    expect(await releasedViews(w, false, doctor)).toMatchObject([
      { release_id: effective, acknowledged_at: null },
    ]);
    await expect(acknowledge(w, w.released, doctor)).rejects.toMatchObject(
      invalid,
    );
    expect(
      (await releasedViews(w, true)).filter((entry) => entry.effective),
    ).toHaveLength(1);
  });

  it('requires open workflow disposition and correction resolution before closing the encounter', async () => {
    const w = await published();
    await expect(closeEncounter(w.person)).rejects.toMatchObject(invalid);
    await complete(w);
    const correction = await correct(w, w.released);
    await expect(closeEncounter(w.person)).rejects.toMatchObject(invalid);
    expect(
      (
        await owner.query(
          'SELECT status FROM hospitalflow_care.encounters WHERE id=$1',
          [w.person.encounter],
        )
      ).rows,
    ).toEqual([{ status: 'ACTIVE' }]);
    await submit(w, correction);
    await verify(w, correction, false);
    await closeEncounter(w.person);
    await expect(correct(w, w.released)).rejects.toMatchObject(invalid);
    await expect(acknowledge(w, w.released)).rejects.toMatchObject({
      meta: expect.any(Object),
    });
    await expect(releasedViews(w)).rejects.toMatchObject(denied);
    expect(
      (
        await owner.query(
          'SELECT status FROM hospitalflow_care.encounters WHERE id=$1',
          [w.person.encounter],
        )
      ).rows,
    ).toEqual([{ status: 'COMPLETED' }]);
  });

  it('blocks generic workflow mutations, RLS visibility and nonmembers even when object identifiers are known', async () => {
    const w = await published();
    const task = await taskFor(w.item);
    for (const who of [
      unrelated,
      wrongDepartment,
      home.admin,
      departmentAdmin,
      cleaner,
      porter,
      maintainer,
      outsideLab,
    ]) {
      await expect(lab(who, 'read_order', h, w.order)).rejects.toMatchObject(
        denied,
      );
      await expect(releasedViews(w, false, who)).rejects.toMatchObject(denied);
      await expect(
        lab(who, 'read_history', h, w.order, 20),
      ).rejects.toMatchObject(denied);
    }
    await expect(
      lab(outsideLab, 'read_order', foreign.hospital, w.order),
    ).rejects.toMatchObject(denied);
    await expect(
      command(
        outsideLab,
        'close_order',
        h,
        w.order,
        await latest(w.order),
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      command(
        outsideLab,
        'close_order',
        foreign.hospital,
        w.order,
        await latest(w.order),
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      lab(peer, 'read_released', h, w.order, false, 20),
    ).rejects.toMatchObject(denied);
    await expect(
      lab(unspecialized, 'review_versions', h, w.item, 20),
    ).rejects.toMatchObject(denied);
    await expect(
      lab(home.admin, 'review_versions', h, w.item, 20),
    ).rejects.toMatchObject(denied);
    await expect(
      db.transactionAs(
        peer,
        (tx) =>
          tx.$queryRaw`SELECT hospitalflow_workflow.finish_request(${h}::uuid,${w.order}::uuid,false,0,${retry()}::uuid)`,
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      db.transactionAs(
        doctor,
        (tx) =>
          tx.$queryRaw`SELECT hospitalflow_workflow.advance_task(${h}::uuid,${task}::uuid,'CANCEL',0,${retry()}::uuid)`,
      ),
    ).rejects.toMatchObject(denied);
    const generic = await db.transactionAs(
      doctor,
      (tx) =>
        tx.$queryRaw`SELECT id FROM hospitalflow_workflow.service_requests WHERE id=${w.order}::uuid`,
    );
    expect(generic).toEqual([]);
  });

  it('rejects inactive identity, suspended and revoked membership and inactive hospital context', async () => {
    const w = await published();
    const suspended = await actor(h, 'LABORATORY_STAFF', home.lab);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [suspended.membership],
    );
    await expect(
      lab(suspended, 'read_order', h, w.order),
    ).rejects.toMatchObject(denied);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [suspended.membership],
    );
    await expect(
      lab(suspended, 'read_order', h, w.order),
    ).rejects.toMatchObject(denied);
    const inactive = await actor(h, 'LABORATORY_STAFF', home.lab);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [inactive.profile],
    );
    await expect(lab(inactive, 'read_order', h, w.order)).rejects.toMatchObject(
      denied,
    );
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [foreign.hospital],
    );
    try {
      await expect(
        lab(outsideLab, 'read_catalog', foreign.hospital, foreign.lab),
      ).rejects.toMatchObject(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [foreign.hospital],
      );
    }
  });

  it('restricts database roles to reviewed entry points and enforces RLS even with temporary table grants', async () => {
    const runtime = await fixture.connect(roles.runtime);
    const outsider = await fixture.connect(roles.outsider);
    const anon = await fixture.connect(roles.anon);
    const authenticated = await fixture.connect(roles.authenticated);
    const sync = await fixture.connect(roles.sync);
    for (const client of [runtime, outsider, anon, authenticated, sync])
      await expect(
        client.query(
          'SELECT * FROM hospitalflow_laboratory.read_catalog($1,$2)',
          [h, home.lab],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT hospitalflow_laboratory.get_specimen($1,$2)', [
        h,
        retry(),
      ]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT id FROM hospitalflow_laboratory.orders'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('DELETE FROM hospitalflow_laboratory.specimens'),
    ).rejects.toMatchObject({ code: '42501' });
    for (const table of ['workflow_events', 'outbox', 'idempotency'])
      await expect(
        runtime.query('DELETE FROM hospitalflow_workflow.' + table),
      ).rejects.toMatchObject({ code: '42501' });
    const { rows: policies } =
      await owner.query(`SELECT c.relname,c.relrowsecurity,p.polpermissive,
      pg_get_expr(p.polqual,c.oid) AS reads,pg_get_expr(p.polwithcheck,c.oid) AS writes
      FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid WHERE c.relnamespace='hospitalflow_laboratory'::regnamespace`);
    expect(policies).toHaveLength(18);
    for (const policy of policies)
      expect(policy).toMatchObject({
        relrowsecurity: true,
        polpermissive: false,
        reads: 'false',
        writes: 'false',
      });
    const { rows: functions } =
      await owner.query(`SELECT p.proname,p.proconfig,has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') AS runtime,
      has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous,has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE') AS sync
      FROM pg_proc p WHERE p.pronamespace='hospitalflow_laboratory'::regnamespace AND p.prosecdef ORDER BY p.proname`);
    expect(
      functions
        .map((row) => row.proname)
        .sort((left, right) => left.localeCompare(right)),
    ).toEqual(
      [...Object.keys(signatures), 'guard_encounter_correction'].sort(
        (left, right) => left.localeCompare(right),
      ),
    );
    for (const fn of functions)
      expect(fn).toMatchObject({
        proconfig: ['search_path=pg_catalog, pg_temp'],
        runtime: fn.proname !== 'guard_encounter_correction',
        anonymous: false,
        sync: false,
      });
    await owner.query(
      'GRANT SELECT,DELETE ON hospitalflow_laboratory.specimens TO hospitalflow_runtime',
    );
    try {
      expect(
        (
          await runtime.query(
            'SELECT id FROM hospitalflow_laboratory.specimens',
          )
        ).rows,
      ).toEqual([]);
      expect(
        (await runtime.query('DELETE FROM hospitalflow_laboratory.specimens'))
          .rowCount,
      ).toBe(0);
    } finally {
      await owner.query(
        'REVOKE SELECT,DELETE ON hospitalflow_laboratory.specimens FROM hospitalflow_runtime',
      );
    }
    const { rows: indexes } =
      await owner.query(`SELECT i.relname FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid
      WHERE i.relnamespace='hospitalflow_laboratory'::regnamespace AND x.indisunique AND x.indpred IS NOT NULL ORDER BY i.relname`);
    expect(indexes.map((row) => row.relname)).toEqual([
      'laboratory_custody_process_once',
      'laboratory_custody_stage_once',
      'laboratory_one_current_specimen',
      'laboratory_one_effective_run',
    ]);
  });

  it('leaves no laboratory, workflow, audit, outbox or idempotency rows after order rollback', async () => {
    const p = await person();
    const requestKey = retry();
    let id = '';
    await expect(
      db.transactionAs(doctor, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${labSql('create_order', [
            h,
            p.patient,
            p.encounter,
            home.clinical,
            home.lab,
            [manual, alternative],
            requestKey,
          ])} AS id`,
        );
        id = row.id;
        throw new Error('Synthetic order rollback');
      }),
    ).rejects.toThrow('Synthetic order rollback');
    expect(id).toEqual(expect.any(String));
    const { rows } = await owner.query(
      `SELECT
      EXISTS(SELECT 1 FROM hospitalflow_laboratory.orders WHERE id=$1) AS lab,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.service_requests WHERE id=$1) AS workflow,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.tasks WHERE request_id=$1) AS tasks,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS audit,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$2) AS retry`,
      [id, requestKey],
    );
    expect(rows).toEqual([
      {
        lab: false,
        workflow: false,
        tasks: false,
        audit: false,
        outbox: false,
        retry: false,
      },
    ]);
    const committed = await open([manual, alternative], p, doctor, requestKey);
    expect(committed.order).not.toBe(id);
    expect(
      (
        await owner.query(
          'SELECT result_id FROM hospitalflow_workflow.idempotency WHERE key=$1',
          [requestKey],
        )
      ).rows,
    ).toEqual([{ result_id: committed.order }]);
  });

  it('rolls back canonical equipment changes, processing, audit and outbox in one transaction', async () => {
    const w = await work(instrumentTest);
    const a = await commissionedAsset(instrumentCategory);
    const previousVersion = await assetVersion(a);
    const expected = await latest(w.order);
    const requestKey = retry();
    const args = [h, w.item, w.specimen, a, expected, requestKey];
    const auditBefore = (
      await owner.query(
        'SELECT id FROM hospitalflow_workflow.workflow_events WHERE request_id=$1 ORDER BY id',
        [w.order],
      )
    ).rows;
    let run = '';
    await expect(
      db.transactionAs(technician, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${labSql('prepare_processing', args)} AS id`,
        );
        run = row.id;
        throw new Error('Synthetic laboratory hold rollback');
      }),
    ).rejects.toThrow('Synthetic laboratory hold rollback');
    const { rows } = await owner.query(
      `SELECT
      EXISTS(SELECT 1 FROM hospitalflow_laboratory.processing_runs WHERE id=$1) AS run,
      EXISTS(SELECT 1 FROM hospitalflow_equipment.reservations WHERE asset_id=$2 AND released_at IS NULL) AS hold,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1) AS audit,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.outbox WHERE payload->>'resourceId'=$1::text) AS outbox,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$3) AS retry`,
      [run, a, requestKey],
    );
    expect(rows).toEqual([
      { run: false, hold: false, audit: false, outbox: false, retry: false },
    ]);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_workflow.workflow_events WHERE request_id=$1 ORDER BY id',
          [w.order],
        )
      ).rows,
    ).toEqual(auditBefore);
    expect(await assetVersion(a)).toBe(previousVersion);
    expect(await latest(w.order)).toBe(expected);
    const committed = await prepare(w, a, expected, requestKey);
    expect(committed).not.toBe(run);
    const events = (
      await owner.query(
        `SELECT e.actor_auth_user_id,m.published_at,m.schema_version,m.payload
      FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox m ON m.event_id=e.id AND m.hospital_id=e.hospital_id
      WHERE e.resource_id=$1 AND e.event_type='laboratory.processing.prepared'`,
        [committed],
      )
    ).rows;
    expect(events).toEqual([
      {
        actor_auth_user_id: technician.id,
        published_at: null,
        schema_version: 1,
        payload: { requestId: w.order, resourceId: committed },
      },
    ]);
  });

  it('keeps verified pooled identities isolated across success, denial and rollback', async () => {
    const w = await published();
    const another = await published();
    const results = await Promise.allSettled([
      releasedViews(w, false, nurse),
      releasedViews(another, false, doctor),
      releasedViews(w, false, outsideLab),
      releasedViews(another, false, unrelated),
    ]);
    expect(results[0]).toMatchObject({
      status: 'fulfilled',
      value: [{ release_id: w.released }],
    });
    expect(results[1]).toMatchObject({
      status: 'fulfilled',
      value: [{ release_id: another.released }],
    });
    for (const result of results.slice(2))
      expect(result).toMatchObject({ status: 'rejected', reason: denied });
    await expect(
      db.transactionAs(doctor, () => {
        throw new Error('Synthetic identity rollback');
      }),
    ).rejects.toThrow('Synthetic identity rollback');
    await expect(
      db.transaction(
        (tx) =>
          tx.$queryRaw`SELECT * FROM ${labSql('read_released', [h, w.order, false, 20])}`,
      ),
    ).rejects.toMatchObject(denied);
  });

  it('blocks maintenance acquisition during an interrupted laboratory hold and rejects assets undergoing maintenance', async () => {
    const w = await work(instrumentTest);
    const held = await commissionedAsset(instrumentCategory);
    const run = await prepare(w, held);
    await command(
      technician,
      'start_processing',
      h,
      run,
      await latest(w.order),
      retry(),
    );
    await restrict(held, await assetVersion(held));
    await command(
      technician,
      'record_interruption',
      h,
      run,
      await latest(w.order),
      retry(),
    );

    async function maintenanceFor(asset: string) {
      const request = await equipment(
        departmentAdmin,
        'create_maintenance',
        h,
        asset,
        home.lab,
        'INSPECTION',
        null,
        await assetVersion(asset),
        retry(),
      );
      const assignment = await equipment(
        departmentAdmin,
        'assign_task',
        h,
        request,
        maintainer.staff,
        false,
        0,
        retry(),
      );
      await equipment(
        maintainer,
        'respond_assignment',
        h,
        request,
        assignment,
        true,
        1,
        retry(),
      );
      return request;
    }
    const maintenance = await maintenanceFor(held);
    await expect(
      equipment(maintainer, 'start_maintenance', h, maintenance, 2, retry()),
    ).rejects.toMatchObject(duplicate);
    const other = await commissionedAsset(instrumentCategory);
    await restrict(other, await assetVersion(other));
    const job = await maintenanceFor(other);
    await equipment(maintainer, 'start_maintenance', h, job, 2, retry());
    const second = await work(instrumentTest);
    await expect(prepare(second, other)).rejects.toMatchObject(invalid);
  });

  it('does not allow concurrent encounter closure to lose a new laboratory order', async () => {
    const p = await person();
    const [request, closure] = await Promise.allSettled([
      open([manual], p),
      closeEncounter(p),
    ]);
    expect(
      [request, closure].filter(
        (operation) => operation.status === 'fulfilled',
      ),
    ).toHaveLength(1);
    const {
      rows: [actual],
    } = await owner.query(
      `SELECT e.status, EXISTS(SELECT 1 FROM hospitalflow_laboratory.orders o WHERE o.hospital_id=e.hospital_id AND o.encounter_id=e.id) AS ordered
        FROM hospitalflow_care.encounters e WHERE e.id=$1`,
      [p.encounter],
    );
    if (request.status === 'fulfilled') {
      expect(closure).toMatchObject({ status: 'rejected', reason: invalid });
      expect(actual).toEqual({ status: 'ACTIVE', ordered: true });
    } else {
      expect(request.reason).toMatchObject({
        meta: {
          driverAdapterError: {
            cause: { originalCode: expect.stringMatching(/^(42501|23514)$/) },
          },
        },
      });
      expect(actual).toEqual({ status: 'COMPLETED', ordered: false });
    }
  });

  it('exposes the restricted laboratory order and effective release metadata through real contextual HTTP', async () => {
    const w = await processed();
    const version = await writeResult(w);
    const path = `laboratory/${w.order}`;
    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      await http.get(path, technician, h).expect(200, {
        orderId: w.order, departmentId: home.lab, version: await latest(w.order), status: 'OPEN',
      });
      await http.get(path, wrongDepartment, h).expect(404);
      await http.get(path + '/releases', doctor, h).expect(200, []);
      await http.get(path + '/releases', unrelated, h).expect(404);
      await submit(w, version);
      await verify(w, version);
      const releaseId = await release(w, version);
      const allowed = await http.get(path + '/releases', doctor, h).expect(200);
      expect(allowed.body).toEqual([
        { releaseId, itemId: w.item, number: 1, releasedAt: expect.stringMatching(/Z$/) },
      ]);
      await http.get(path + '/releases', unrelated, h).expect(404);
    });
  });

  describe('P14.03 Laboratory Management HTTP', () => {
    const prefix = '/api/v1/hospitals/laboratory';
    const orderPath = '/orders/{orderId}';
    const itemPath = '/items/{itemId}';
    const samplePath = '/specimens/{specimenId}';
    const runPath = '/processing/{processingId}';
    const versionPath = '/result-versions/{versionId}';
    const observed = new Set<string>();
    let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
    let production:
      Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
    let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
    let http: ReturnType<typeof request>;
    let document: OpenApiDocument;
    let validate: ReturnType<typeof createResponseValidator>;

    beforeAll(async () => {
      auth = await startTlsSyntheticAuthProvider();
      const artifact = process.env.HOSPITALFLOW_P1403_RUNTIME_ARTIFACT;
      if (artifact) {
        production = await startCompiledApiRuntime(
          'p1403',
          artifact,
          fixture.urlFor(roles.runtime),
          auth.config,
          auth.certificate,
        );
        http = request(production.origin);
      } else {
        const module = await Test.createTestingModule({ imports: [AppModule] })
          .overrideProvider(AppConfig)
          .useValue({
            settings: validateConfig({
              NODE_ENV: 'test',
              ...auth.config,
              TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
            }),
          })
          .compile();
        app = await startApiTestApp(module);
        http = request(app.app.getHttpServer());
      }
      document = JSON.parse(
        await readFile('../docs/architecture/openapi.json', 'utf8'),
      ) as OpenApiDocument;
      validate = createResponseValidator(document);
    });

    afterAll(async () => {
      try {
        await app?.app.close();
        await production?.stop();
      } finally {
        await auth?.close();
      }
    });

    type Options = {
      ids?: readonly string[];
      status?: number | 'race';
      hospital?: string;
      query?: Record<string, string>;
      key?: string;
      base?: string;
    };

    function call(
      method: 'get' | 'post',
      template: string,
      who: Actor,
      options: Options,
    ) {
      const base = options.base ?? prefix;
      let index = 0;
      const path =
        base +
        template.replace(/\{[^}]+\}/g, () => {
          const id = options.ids?.[index++];
          if (!id) throw new Error('An HTTP path identifier is missing.');
          return id;
        });
      const correlation = retry();
      const response = http[method](path)
        .auth(auth.token(who.id), { type: 'bearer' })
        .query(options.query ?? {})
        .set('X-Hospital-Id', options.hospital ?? h)
        .set('X-Request-Id', correlation)
        .expect('X-Request-Id', correlation)
        .expect('Cache-Control', 'no-store')
        .expect(({ status, body, headers }: Response) => {
          const verb = method.toUpperCase();
          validate({
            method: verb,
            path: base + template,
            status,
            body,
            headers,
          });
          if (status === 200 && base === prefix)
            observed.add(verb + ' ' + base + template);
        });
      if (options.status !== 'race') response.expect(options.status ?? 200);
      return method === 'post'
        ? response.set('Idempotency-Key', options.key ?? retry())
        : response;
    }

    const get = (template: string, who: Actor, options: Options = {}) =>
      call('get', template, who, options);
    const post = (
      template: string,
      who: Actor,
      body: object,
      options: Options = {},
    ) => call('post', template, who, options).send(body);
    const payload = (p: Person, tests = [manual]) => ({
      patientId: p.patient,
      encounterId: p.encounter,
      sourceDepartmentId: home.clinical,
      departmentId: home.lab,
      testIds: tests,
    });
    const commandAt = async (
      path: string,
      who: Actor,
      order: string,
      ids: string[],
      body: object = {},
      status = 200,
    ) =>
      post(path, who, { version: await latest(order), ...body }, { ids, status });
    async function moveSpecimen(
      order: string,
      specimen: string,
      accession: string,
      reject: boolean,
    ) {
      for (const stage of ['/collection', '/handover', '/transfer']) {
        await commandAt(samplePath + stage, nurse, order, [specimen]);
      }
      await commandAt(
        samplePath + '/receipt',
        technician,
        order,
        [specimen],
        { accession: code() },
        409,
      );
      await commandAt(samplePath + '/receipt', technician, order, [specimen], {
        accession,
      });
      await commandAt(
        samplePath + '/evaluation',
        technician,
        order,
        [specimen],
        reject
          ? { decision: 'REJECTED', reason: 'IDENTITY_UNRESOLVED' }
          : { decision: 'ACCEPTED' },
      );
    }

    it('A, B, E–H — exercises orders, specimen replacement, exact decimals, verification, correction and acknowledgement', async () => {
      const p = await person(true);
      const createKey = retry();
      const requestBody = payload(p);
      const response = await post('/orders', doctor, requestBody, {
        key: createKey,
      });
      const order = response.body.data.orderId as string;
      expect(
        (await post('/orders', doctor, requestBody, { key: createKey })).body
          .data,
      ).toEqual({ orderId: order });
      await post('/orders', doctor, payload(p, [alternative]), {
        key: createKey,
        status: 409,
      });
      await post('/orders', departmentAdmin, requestBody, { status: 403 });
      expect(
        (await get(orderPath, doctor, { ids: [order] })).body.data,
      ).toMatchObject({
        orderId: order,
        patientId: p.patient,
        encounterId: p.encounter,
        requesterStaffId: doctor.staff,
        totalItems: 1,
      });
      expect(
        (await get('/orders', doctor, { query: { encounterId: p.encounter } }))
          .body.data,
      ).toEqual([expect.objectContaining({ orderId: order })]);

      const catalog = await get('/departments/{departmentId}/catalog', doctor, {
        ids: [home.lab],
        query: { limit: '2' },
      });
      expect(catalog.body.data).toHaveLength(2);
      const catalogPage = await get(
        '/departments/{departmentId}/catalog',
        doctor,
        {
          ids: [home.lab],
          query: { cursor: catalog.body.meta.pagination.nextCursor as string },
        },
      );
      const definitions = [...catalog.body.data, ...catalogPage.body.data];
      const revision = definitions.find(
        (entry: { testId: string }) => entry.testId === manual,
      ) as { testRevisionId: string };
      expect(
        (
          await get('/catalog/revisions/{testRevisionId}/components', doctor, {
            ids: [revision.testRevisionId],
          })
        ).body.data.components,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'COUNT', unit: 'synthetic-unit' }),
        ]),
      );

      const item = await itemFor(order, manual);
      const extra = (
        await commandAt(orderPath + '/items', doctor, order, [order], {
          testId: alternative,
        })
      ).body.data.itemId as string;
      await commandAt(itemPath + '/dependencies', peer, order, [extra], {
        predecessorId: item,
        rule: 'FINISH_TO_START',
      });
      await commandAt(itemPath + '/cancellation', doctor, order, [extra], {
        reason: 'ORDERING_REVIEW',
      });
      await commandAt(orderPath + '/review', peer, order, [order]);
      await commandAt(
        orderPath + '/completion',
        technician,
        order,
        [order],
        {},
        409,
      );

      const accession = code();
      const registration = {
        patientId: p.patient,
        encounterId: p.encounter,
        typeRevisionId: specimenType,
        accession,
        itemIds: [item],
      };
      await commandAt(
        orderPath + '/specimens',
        nurse,
        order,
        [order],
        { ...registration, patientId: retry() },
        409,
      );
      const specimen = (
        await commandAt(
          orderPath + '/specimens',
          nurse,
          order,
          [order],
          registration,
        )
      ).body.data.specimenId as string;
      await commandAt(
        samplePath + '/receipt',
        technician,
        order,
        [specimen],
        { accession },
        409,
      );
      await moveSpecimen(order, specimen, accession, true);
      const replacementAccession = code();
      const replacement = (
        await commandAt(samplePath + '/replacement', nurse, order, [specimen], {
          accession: replacementAccession,
        })
      ).body.data.specimenId as string;
      await moveSpecimen(order, replacement, replacementAccession, false);
      expect(
        (await get(orderPath + '/specimens', doctor, { ids: [order] })).body.data,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ specimenId: specimen, stage: 'REJECTED' }),
          expect.objectContaining({
            specimenId: replacement,
            stage: 'ACCEPTED',
            replacesId: specimen,
          }),
        ]),
      );
      const oldHistory = (
        await get(samplePath + '/custody', doctor, { ids: [specimen] })
      ).body.data;
      expect(oldHistory).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'REJECTED',
            rejectionReason: 'IDENTITY_UNRESOLVED',
            actorStaffId: technician.staff,
          }),
          expect.objectContaining({
            kind: 'COLLECTED',
            actorStaffId: nurse.staff,
            occurredAt: expect.stringMatching(/Z$/),
          }),
          expect.objectContaining({ kind: 'IN_TRANSIT' }),
        ]),
      );
      expect(oldHistory).toHaveLength(6);
      await commandAt(
        itemPath + '/cancellation',
        doctor,
        order,
        [item],
        { reason: 'ORDERING_REVIEW' },
        409,
      );
      const assignment = (
        await commandAt(itemPath + '/assignments', peer, order, [item], {
          staffId: technician.staff,
          replaceActive: false,
        })
      ).body.data.assignmentId as string;
      await commandAt(
        itemPath + '/assignments/{assignmentId}/response',
        technician,
        order,
        [item, assignment],
        { accept: true },
      );
      await commandAt(
        itemPath + '/processing',
        technician,
        order,
        [item],
        { specimenId: specimen },
        409,
      );
      const run = (
        await commandAt(itemPath + '/processing', technician, order, [item], {
          specimenId: replacement,
        })
      ).body.data.processingId as string;
      await commandAt(runPath + '/start', technician, order, [run]);
      await commandAt(runPath + '/finish', technician, order, [run]);
      expect(
        (await get(itemPath + '/processing', technician, { ids: [item] })).body
          .data,
      ).toEqual([
        expect.objectContaining({ processingId: run, status: 'COMPLETED' }),
      ]);

      const values = {
        ...fixtureValues,
        COUNT: { value: precise, unit: 'synthetic-unit' },
      };
      await commandAt(
        itemPath + '/results',
        technician,
        order,
        [item],
        { values: { COUNT: { value: 1 } } },
        400,
      );
      await commandAt(
        itemPath + '/results',
        technician,
        order,
        [item],
        {
          values: {
            ...values,
            COUNT: { value: precise + '9', unit: 'synthetic-unit' },
          },
        },
        409,
      );
      await commandAt(
        itemPath + '/results',
        technician,
        order,
        [item],
        { values: { ...values, COUNT: { value: precise, unit: 'wrong' } } },
        409,
      );
      const first = (
        await commandAt(itemPath + '/results', technician, order, [item], {
          values,
        })
      ).body.data.versionId as string;
      expect(
        (await get(itemPath + '/results', verifier, { ids: [item] })).body.data,
      ).toEqual([]);
      await commandAt(versionPath + '/submission', technician, order, [first]);
      await commandAt(
        versionPath + '/verification',
        technician,
        order,
        [first],
        { approve: true },
        404,
      );
      await commandAt(
        versionPath + '/release',
        verifier,
        order,
        [first],
        { important: false },
        409,
      );
      await commandAt(versionPath + '/verification', verifier, order, [first], {
        approve: false,
        reason: 'VALUE_REVIEW',
      });
      const repaired = (
        await commandAt(itemPath + '/results', technician, order, [item], {
          values,
        })
      ).body.data.versionId as string;
      await commandAt(
        versionPath + '/verification',
        verifier,
        order,
        [first],
        { approve: true },
        409,
      );
      await commandAt(versionPath + '/submission', technician, order, [repaired]);
      await commandAt(
        versionPath + '/verification',
        verifier,
        order,
        [repaired],
        { approve: true },
      );
      const released = (
        await commandAt(versionPath + '/release', verifier, order, [repaired], {
          important: true,
        })
      ).body.data.releaseId as string;
      const effective = (
        await get(orderPath + '/releases', doctor, { ids: [order] })
      ).body.data;
      expect(effective).toEqual([
        expect.objectContaining({
          releaseId: released,
          versionId: repaired,
          effective: true,
          acknowledgedAt: null,
          componentValues: {
            COUNT: { kind: 'NUMERIC', value: precise, unit: 'synthetic-unit' },
            CHOICE: { kind: 'CODED', value: 'ALPHA' },
            QUALITY: { kind: 'QUALITATIVE', value: 'DEFINED' },
            REMARK: { kind: 'TEXT', value: 'synthetic content' },
          },
        }),
      ]);
      await get(orderPath + '/releases', unrelated, {
        ids: [order],
        status: 404,
      });
      const next = (
        await commandAt(itemPath + '/corrections', technician, order, [item], {
          priorReleaseId: released,
          reason: 'VALUE_CORRECTION',
          values: fixtureValues,
        })
      ).body.data.versionId as string;
      await commandAt(
        orderPath + '/completion',
        technician,
        order,
        [order],
        {},
        409,
      );
      await commandAt(
        versionPath + '/release',
        verifier,
        order,
        [next],
        { important: false },
        409,
      );
      await commandAt(versionPath + '/submission', technician, order, [next]);
      await commandAt(versionPath + '/verification', verifier, order, [next], {
        approve: true,
      });
      const updated = (
        await commandAt(versionPath + '/release', verifier, order, [next], {
          important: false,
        })
      ).body.data.releaseId as string;
      await commandAt(
        '/releases/{releaseId}/acknowledgement',
        doctor,
        order,
        [released],
        {},
        409,
      );
      const acknowledgement = await commandAt(
        '/releases/{releaseId}/acknowledgement',
        doctor,
        order,
        [updated],
      );
      expect(
        (
          await get(orderPath + '/releases', doctor, {
            ids: [order],
            query: { includeHistory: 'true' },
          })
        ).body.data,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            releaseId: released,
            versionId: repaired,
            effective: false,
            acknowledgedAt: null,
            componentValues: expect.objectContaining({
              COUNT: { kind: 'NUMERIC', value: precise, unit: 'synthetic-unit' },
            }),
          }),
          expect.objectContaining({
            releaseId: updated,
            versionId: next,
            effective: true,
            acknowledgedAt: expect.stringMatching(/Z$/),
          }),
        ]),
      );
      expect(
        (await get(itemPath + '/results', verifier, { ids: [item] })).body.data,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            versionId: first,
            approved: false,
            rejectionReason: 'VALUE_REVIEW',
          }),
          expect.objectContaining({
            versionId: next,
            approved: true,
            correctionReason: 'VALUE_CORRECTION',
          }),
        ]),
      );
      expect(
        (await get(orderPath + '/items', technician, { ids: [order] })).body.data
          .items,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ itemId: item, effectiveReleaseId: updated }),
        ]),
      );
      expect(
        (await get(orderPath + '/history', doctor, { ids: [order] })).body.data,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventType: 'laboratory.result.acknowledged',
            resourceId: acknowledgement.body.data.acknowledgementId,
          }),
        ]),
      );
      await commandAt(orderPath + '/completion', technician, order, [order]);
      expect(
        (await get(orderPath, doctor, { ids: [order] })).body.data,
      ).toMatchObject({ status: 'COMPLETED' });
    });

    it('C, D — enforces canonical custody and retains the hold after a technical interruption', async () => {
      const w = await work(instrumentTest);
      const unknown = await registeredAsset(instrumentCategory);
      const asset = await commissionedAsset(instrumentCategory);
      const other = await work(instrumentTest);
      await commandAt(
        itemPath + '/processing',
        technician,
        w.order,
        [w.item],
        { specimenId: w.specimen, assetId: unknown },
        409,
      );
      await commandAt(
        itemPath + '/processing',
        technician,
        w.order,
        [w.item],
        { specimenId: other.specimen, assetId: asset },
        409,
      );
      const first = (
        await commandAt(itemPath + '/processing', technician, w.order, [w.item], {
          specimenId: w.specimen,
          assetId: asset,
        })
      ).body.data.processingId as string;
      await commandAt(
        itemPath + '/processing',
        technician,
        other.order,
        [other.item],
        { specimenId: other.specimen, assetId: asset },
        409,
      );
      await commandAt(runPath + '/cancellation', technician, w.order, [first]);
      const run = (
        await commandAt(itemPath + '/processing', technician, w.order, [w.item], {
          specimenId: w.specimen,
          assetId: asset,
        })
      ).body.data.processingId as string;
      await commandAt(runPath + '/start', technician, w.order, [run]);
      await post(
        '/assets/{assetId}/restrictions',
        home.admin,
        { reason: 'SAFETY_CONCERN', version: await assetVersion(asset) },
        { base: '/api/v1/hospitals/equipment', ids: [asset] },
      );
      const runs = await get(itemPath + '/processing', technician, {
        ids: [w.item],
      });
      expect(runs.body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            processingId: run,
            assetId: asset,
            status: 'INTERRUPTION_REQUIRED',
          }),
          expect.objectContaining({ processingId: first, status: 'CANCELLED' }),
        ]),
      );
      await commandAt(runPath + '/finish', technician, w.order, [run], {}, 409);
      await commandAt(
        runPath + '/cancellation',
        technician,
        w.order,
        [run],
        {},
        409,
      );
      await commandAt(runPath + '/interruption', technician, w.order, [run]);
      await commandAt(
        itemPath + '/results',
        technician,
        w.order,
        [w.item],
        { values: fixtureValues },
        409,
      );
      const reservation = await owner.query(
        'SELECT r.purpose, r.released_at FROM hospitalflow_laboratory.processing_runs p JOIN hospitalflow_equipment.reservations r ON r.id=p.reservation_id WHERE p.id=$1',
        [run],
      );
      expect(reservation.rows).toEqual([
        { purpose: 'LABORATORY', released_at: null },
      ]);
    });

    it('I — binds cursors and replay to current authority and serializes competing order writes', async () => {
      const p = await person();
      const order = (await post('/orders', doctor, payload(p))).body.data
        .orderId as string;
      await post('/orders', doctor, payload(p, [alternative]));
      const first = await get('/orders', doctor, {
        query: { limit: '1', encounterId: p.encounter },
      });
      const cursor = first.body.meta.pagination.nextCursor as string;
      expect(cursor).toBeTypeOf('string');
      await get('/orders', nurse, {
        query: { cursor, encounterId: p.encounter },
        status: 400,
      });
      await get('/orders', doctor, {
        query: { cursor, encounterId: retry() },
        status: 400,
      });
      await get(orderPath, wrongDepartment, { ids: [order], status: 404 });
      await get(orderPath, outsideLab, {
        ids: [order],
        hospital: foreign.hospital,
        status: 404,
      });
      const suspended = await actor(h, 'LABORATORY_STAFF', home.lab);
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
        [suspended.membership],
      );
      await get(orderPath, suspended, { ids: [order], status: 403 });

      const reviewKey = retry();
      const rivalKey = retry();
      const paths = [reviewKey, rivalKey].map((key) =>
        post(
          orderPath + '/review',
          peer,
          { version: 0 },
          { ids: [order], key, status: 'race' },
        ),
      );
      const outcomes = await Promise.all(paths);
      expect(outcomes.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const winnerKey = outcomes[0].status === 200 ? reviewKey : rivalKey;
      expect(
        (
          await post(
            orderPath + '/review',
            peer,
            { version: 0 },
            { ids: [order], key: winnerKey },
          )
        ).body.data,
      ).toEqual({ orderId: order });
      await post(
        orderPath + '/review',
        peer,
        { version: 1 },
        { ids: [order], key: winnerKey, status: 409 },
      );

      const target = await itemFor(order, manual);
      const offered = await commandAt(
        itemPath + '/assignments',
        peer,
        order,
        [target],
        { staffId: technician.staff, replaceActive: false },
      );
      const assignment = offered.body.data.assignmentId as string;
      await commandAt(itemPath + '/assignments', peer, order, [target], {
        staffId: verifier.staff,
        replaceActive: true,
      });
      await commandAt(
        itemPath + '/assignments/{assignmentId}/response',
        technician,
        order,
        [target, assignment],
        { accept: true },
        404,
      );
    });

    it('I — rolls back the order, tasks, events, outbox and native replay claim after an outbox failure', async () => {
      const p = await person();
      const commandKey = retry();
      const counts = async () =>
        (
          await owner.query(
            "SELECT (SELECT count(*) FROM hospitalflow_workflow.workflow_events WHERE hospital_id=$1 AND event_type='laboratory.order.created') AS events, (SELECT count(*) FROM hospitalflow_workflow.outbox WHERE hospital_id=$1 AND event_type='laboratory.order.created') AS outbox",
            [h],
          )
        ).rows;
      const before = await counts();
      await owner.query(`
          CREATE FUNCTION hospitalflow_meta.p1403_reject_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN IF NEW.event_type='laboratory.order.created' THEN
            RAISE EXCEPTION 'synthetic transaction failure' USING ERRCODE='23514';
          END IF; RETURN NEW; END; $$;
          CREATE TRIGGER p1403_reject_outbox BEFORE INSERT ON hospitalflow_workflow.outbox
          FOR EACH ROW EXECUTE FUNCTION hospitalflow_meta.p1403_reject_outbox();
        `);
      try {
        await post('/orders', doctor, payload(p), {
          key: commandKey,
          status: 409,
        });
      } finally {
        await owner.query(`DROP TRIGGER p1403_reject_outbox ON hospitalflow_workflow.outbox;
            DROP FUNCTION hospitalflow_meta.p1403_reject_outbox();`);
      }
      const state = await owner.query(
        `
          SELECT EXISTS(SELECT 1 FROM hospitalflow_laboratory.orders WHERE encounter_id=$1) AS orders,
            EXISTS(SELECT 1 FROM hospitalflow_workflow.service_requests WHERE encounter_id=$1) AS workflow,
            EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$2) AS claim`,
        [p.encounter, commandKey],
      );
      expect(state.rows).toEqual([
        { orders: false, workflow: false, claim: false },
      ]);
      expect(await counts()).toEqual(before);
      await post('/orders', doctor, payload(p), { key: commandKey });
    });

    const acknowledgePath = '/releases/{releaseId}/acknowledgement';
    const completePath = orderPath + '/completion';

    it('P14.03.01 A, B, G and J — keeps technical completion, publication and clinical acknowledgement separate', async () => {
      const asset = await commissionedAsset(instrumentCategory);
      const w = await processed(instrumentTest, asset);
      const physical = await owner.query(
        `SELECT p.state, p.ended_at, r.released_at,
              EXISTS (SELECT 1 FROM hospitalflow_laboratory.custody_events e
                WHERE e.processing_id=p.id AND e.specimen_id=p.specimen_id AND e.kind='PROCESSED') AS processed
              FROM hospitalflow_laboratory.processing_runs p
              JOIN hospitalflow_equipment.reservations r ON r.id=p.reservation_id AND r.hospital_id=p.hospital_id
              WHERE p.id=$1 AND p.asset_id=$2`,
        [w.run, asset],
      );
      expect(physical.rows).toEqual([
        {
          state: 'COMPLETED',
          ended_at: expect.any(Date),
          released_at: expect.any(Date),
          processed: true,
        },
      ]);

      const v = await writeResult(w);
      await submit(w, v);
      await verify(w, v);
      const releases = () =>
        get(orderPath + '/releases', doctor, { ids: [w.order] });
      expect((await releases()).body.data).toEqual([]);
      const { releaseId } = (
        await commandAt(versionPath + '/release', verifier, w.order, [v], {
          important: true,
        })
      ).body.data as { releaseId: string };
      const publishedVersion = await latest(w.order);
      expect((await releases()).body.data).toEqual([
        expect.objectContaining({
          releaseId,
          versionId: v,
          effective: true,
          important: true,
          acknowledgedAt: null,
        }),
      ]);
      expect(await latest(w.order)).toBe(publishedVersion);
      await commandAt(acknowledgePath, unrelated, w.order, [releaseId], {}, 404);
      await owner.query(
        'UPDATE hospitalflow_care.care_team_assignments SET ended_at=GREATEST(started_at,clock_timestamp()) WHERE encounter_id=$1 AND staff_id=$2',
        [w.person.encounter, nurse.staff],
      );
      await commandAt(acknowledgePath, nurse, w.order, [releaseId], {}, 404);
      await commandAt(completePath, wrongDepartment, w.order, [w.order], {}, 404);
      const suspended = await actor(h, 'LABORATORY_STAFF', home.lab);
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
        [suspended.membership],
      );
      await commandAt(completePath, suspended, w.order, [w.order], {}, 403);

      await commandAt(completePath, technician, w.order, [w.order]);
      expect(
        (await get(orderPath, doctor, { ids: [w.order] })).body.data.status,
      ).toBe('COMPLETED');
      expect((await releases()).body.data[0]).toMatchObject({
        releaseId,
        acknowledgedAt: null,
      });
      const { acknowledgementId } = (
        await commandAt(acknowledgePath, doctor, w.order, [releaseId])
      ).body.data as { acknowledgementId: string };
      expect((await releases()).body.data[0]).toMatchObject({
        releaseId,
        acknowledgedAt: expect.stringMatching(/Z$/),
      });
      expect(
        (
          await owner.query(
            'SELECT release_id, acknowledged_by_staff_id FROM hospitalflow_laboratory.acknowledgments WHERE id=$1',
            [acknowledgementId],
          )
        ).rows,
      ).toEqual([
        { release_id: releaseId, acknowledged_by_staff_id: doctor.staff },
      ]);
    });

    it('P14.03.01 D, F and H — serializes correction, acknowledgement and closure and preserves exact-version evidence', async () => {
      const w = await published();
      await commandAt(acknowledgePath, nurse, w.order, [w.released]);
      const version = await latest(w.order);
      const correctionBody = {
        version,
        priorReleaseId: w.released,
        reason: 'VALUE_CORRECTION',
        values: fixtureValues,
      };
      const [correction, acknowledgement, closure] = await Promise.all([
        post(itemPath + '/corrections', technician, correctionBody, {
          ids: [w.item],
          status: 'race',
        }),
        post(
          acknowledgePath,
          doctor,
          { version },
          { ids: [w.released], status: 'race' },
        ),
        post(
          completePath,
          technician,
          { version },
          { ids: [w.order], status: 'race' },
        ),
      ]);
      expect(
        [correction.status, acknowledgement.status, closure.status].sort(
          (a, b) => a - b,
        ),
      ).toEqual([200, 409, 409]);
      expect(await latest(w.order)).toBe(version + 1);
      const correctionId =
        correction.status === 200
          ? (correction.body.data.versionId as string)
          : await correct(w, w.released);
      if (closure.status !== 200) {
        await commandAt(completePath, technician, w.order, [w.order], {}, 409);
      }
      await submit(w, correctionId);
      await verify(w, correctionId);
      const corrected = await release(w, correctionId);
      await commandAt(acknowledgePath, doctor, w.order, [w.released], {}, 409);
      const history = () =>
        get(orderPath + '/releases', nurse, {
          ids: [w.order],
          query: { includeHistory: 'true' },
        });
      expect((await history()).body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            releaseId: w.released,
            effective: false,
            acknowledgedAt: expect.stringMatching(/Z$/),
          }),
          expect.objectContaining({
            releaseId: corrected,
            versionId: correctionId,
            effective: true,
            acknowledgedAt: null,
          }),
        ]),
      );
      await commandAt(acknowledgePath, nurse, w.order, [corrected]);
      expect(
        (await history()).body.data.find(
          (entry: { releaseId: string }) => entry.releaseId === corrected,
        ),
      ).toMatchObject({
        effective: true,
        acknowledgedAt: expect.stringMatching(/Z$/),
      });
      if (closure.status !== 200) {
        await commandAt(completePath, technician, w.order, [w.order]);
      }
      expect(
        (await get(orderPath, doctor, { ids: [w.order] })).body.data.status,
      ).toBe('COMPLETED');
    });

    it('P14.03.01 I — rolls back late acknowledgement and closure failures and preserves native replay', async () => {
      const w = await published();
      const ackKey = retry();
      const closeKey = retry();
      const version = await latest(w.order);
      const state = async () =>
        (
          await owner.query(
            `SELECT o.version, r.status,
              (SELECT count(*)::integer FROM hospitalflow_laboratory.acknowledgments WHERE release_id=$2) AS acknowledgements,
              (SELECT count(*) FROM hospitalflow_workflow.workflow_events WHERE request_id=o.id) AS events,
              (SELECT count(*) FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=o.id::text) AS outbox,
              (SELECT count(*)::integer FROM hospitalflow_workflow.idempotency WHERE key IN ($3,$4)) AS claims
              FROM hospitalflow_laboratory.orders o
              JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=o.hospital_id AND r.id=o.id
              WHERE o.id=$1`,
            [w.order, w.released, ackKey, closeKey],
          )
        ).rows;
      const initial = await state();
      await owner.query(`
            CREATE FUNCTION hospitalflow_meta.reject_lab_ack_closure_outbox()
              RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
              IF NEW.event_type IN ('laboratory.result.acknowledged', 'laboratory.order.completed') THEN
                RAISE EXCEPTION 'synthetic outbox write failure' USING ERRCODE='23514';
              END IF;
              RETURN NEW;
            END;
            $$;
            CREATE TRIGGER reject_lab_ack_closure_outbox BEFORE INSERT ON hospitalflow_workflow.outbox
              FOR EACH ROW EXECUTE FUNCTION hospitalflow_meta.reject_lab_ack_closure_outbox();
          `);
      try {
        await post(
          acknowledgePath,
          doctor,
          { version },
          { ids: [w.released], key: ackKey, status: 409 },
        );
        expect(await state()).toEqual(initial);
        await post(
          completePath,
          technician,
          { version },
          { ids: [w.order], key: closeKey, status: 409 },
        );
        expect(await state()).toEqual(initial);
      } finally {
        await owner.query(`DROP TRIGGER reject_lab_ack_closure_outbox ON hospitalflow_workflow.outbox;
              DROP FUNCTION hospitalflow_meta.reject_lab_ack_closure_outbox();`);
      }

      const disposition = { ids: [w.order], key: closeKey };
      expect(
        (await post(completePath, technician, { version }, disposition)).body.data,
      ).toEqual({ orderId: w.order });
      const current = { version: await latest(w.order) };
      const options = { ids: [w.released], key: ackKey };
      const ack = await post(acknowledgePath, doctor, current, options);
      expect(
        (await post(acknowledgePath, doctor, current, options)).body.data,
      ).toEqual(ack.body.data);
      expect(
        (await post(completePath, technician, { version }, disposition)).body.data,
      ).toEqual({ orderId: w.order });
      expect(await state()).toMatchObject([
        {
          version: version + 2,
          status: 'COMPLETED',
          acknowledgements: 1,
          claims: 2,
        },
      ]);
    });

    const publicationPath = versionPath + '/release';
    const acknowledgementCount = async (order: string) => {
      const response = await get(orderPath, technician, { ids: [order] });
      return response.body.data.pendingRequiredAcknowledgements as number;
    };

    it('P14.03.02 — blocks closure until every explicitly required effective release has its own acknowledgement', async () => {
      const w = await open([manual, alternative]);
      await review(w);
      const accession = code();
      const specimen = await registered(w, w.items, accession);
      await transit(w, specimen, accession);
      const released: string[] = [];
      for (const item of w.items) {
        await assign(w, item);
        const workItem = { ...w, item, specimen };
        const run = await prepare(workItem);
        await commandAt(runPath + '/start', technician, w.order, [run]);
        await commandAt(runPath + '/finish', technician, w.order, [run]);
        const result = await writeResult(workItem);
        await submit(workItem, result);
        await verify(workItem, result);
        const body = {
          version: await latest(w.order),
          important: false,
          acknowledgementRequired: true,
        };
        const options = { ids: [result], key: retry() };
        const first = await post(publicationPath, verifier, body, options);
        expect(
          (await post(publicationPath, verifier, body, options)).body.data,
        ).toEqual(first.body.data);
        await post(
          publicationPath,
          verifier,
          { ...body, acknowledgementRequired: false },
          { ...options, status: 409 },
        );
        released.push(first.body.data.releaseId as string);
      }
      expect(await acknowledgementCount(w.order)).toBe(2);
      const before = await latest(w.order);
      const visible = (
        await get(orderPath + '/releases', doctor, { ids: [w.order] })
      ).body.data;
      expect(visible).toHaveLength(2);
      expect(visible).toEqual(
        expect.arrayContaining(
          released.map((releaseId) =>
            expect.objectContaining({
              releaseId,
              important: false,
              acknowledgementRequired: true,
              acknowledgementPolicyNumber: 1,
              acknowledgementSatisfied: false,
              acknowledgedAt: null,
            }),
          ),
        ),
      );
      expect(await latest(w.order)).toBe(before);
      const failedKey = retry();
      const events = async () =>
        (
          await owner.query(
            `SELECT (SELECT count(*) FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS audit,
               (SELECT count(*) FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
               (SELECT count(*) FROM hospitalflow_workflow.idempotency WHERE key=$2) AS claim`,
            [w.order, failedKey],
          )
        ).rows;
      const initialEvents = await events();
      const denied = await post(
        completePath,
        technician,
        { version: before },
        { ids: [w.order], key: failedKey, status: 409 },
      );
      expect(denied.body.error.code).toBe('BUSINESS_STATE_CONFLICT');
      expect(await latest(w.order)).toBe(before);
      expect(await events()).toEqual(initialEvents);
      const foreignDoctor = await actor(
        foreign.hospital,
        'DOCTOR',
        foreign.clinical,
      );
      await post(
        acknowledgePath,
        foreignDoctor,
        { version: before },
        { ids: [released[0]], hospital: foreign.hospital, status: 404 },
      );
      await commandAt(acknowledgePath, unrelated, w.order, [released[0]], {}, 404);
      await commandAt(acknowledgePath, nurse, w.order, [released[0]]);
      expect(await acknowledgementCount(w.order)).toBe(1);
      await owner.query(
        'UPDATE hospitalflow_care.care_team_assignments SET ended_at=GREATEST(started_at,clock_timestamp()) WHERE encounter_id=$1 AND staff_id=$2',
        [w.person.encounter, nurse.staff],
      );
      await commandAt(acknowledgePath, nurse, w.order, [released[1]], {}, 404);
      expect(await acknowledgementCount(w.order)).toBe(1);
      await commandAt(completePath, technician, w.order, [w.order], {}, 409);
      await commandAt(acknowledgePath, doctor, w.order, [released[1]]);
      expect(await acknowledgementCount(w.order)).toBe(0);
      await post(
        completePath,
        technician,
        { version: await latest(w.order) },
        { ids: [w.order], key: failedKey },
      );
      const status = (await get(orderPath, doctor, { ids: [w.order] })).body.data
        .status;
      expect(status).toBe('COMPLETED');
    });

    it('P14.03.02 — preserves historical evidence and accepts an explicit declaration on an authorized open legacy correction', async () => {
      expect(
        await release(
          legacy,
          legacy.resultVersion,
          true,
          verifier,
          legacy.releaseVersion,
          legacy.releaseKey,
        ),
      ).toBe(legacy.releaseId);
      const original = await owner.query(
        `SELECT to_jsonb(e)-ARRAY['acknowledgement_required','acknowledgement_policy_number'] AS evidence,
               acknowledgement_required, acknowledgement_policy_number
             FROM hospitalflow_laboratory.result_releases e WHERE id=$1`,
        [legacy.releaseId],
      );
      expect(original.rows).toEqual([
        {
          evidence: legacy.evidence,
          acknowledgement_required: null,
          acknowledgement_policy_number: null,
        },
      ]);
      const revised = await correct(legacy, legacy.releaseId);
      await submit(legacy, revised);
      await verify(legacy, revised);
      const body = { important: true, acknowledgementRequired: false };
      await commandAt(publicationPath, doctor, legacy.order, [revised], body, 403);
      await commandAt(
        publicationPath,
        unspecialized,
        legacy.order,
        [revised],
        body,
        404,
      );
      const publication = await commandAt(
        publicationPath,
        verifier,
        legacy.order,
        [revised],
        body,
      );
      const id = publication.body.data.releaseId as string;
      expect(await acknowledgementCount(legacy.order)).toBe(0);
      const view = (
        await get(orderPath + '/releases', doctor, {
          ids: [legacy.order],
          query: { includeHistory: 'true' },
        })
      ).body.data;
      expect(view).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            releaseId: legacy.releaseId,
            effective: false,
            acknowledgementRequired: null,
            acknowledgementPolicyNumber: null,
          }),
          expect.objectContaining({
            releaseId: id,
            effective: true,
            important: true,
            acknowledgementRequired: false,
            acknowledgementPolicyNumber: 2,
            acknowledgementSatisfied: false,
          }),
        ]),
      );
      const provenance = await owner.query(
        'SELECT released_by_staff_id,number,acknowledgement_policy_number FROM hospitalflow_laboratory.result_releases WHERE id=$1',
        [id],
      );
      expect(provenance.rows).toEqual([
        {
          released_by_staff_id: verifier.staff,
          number: 2,
          acknowledgement_policy_number: 2,
        },
      ]);
      await expect(
        owner.query(
          'UPDATE hospitalflow_laboratory.result_releases SET acknowledgement_required=true WHERE id=$1',
          [id],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await commandAt(completePath, technician, legacy.order, [legacy.order]);
    });

    it('P14.03.02 — protects the declared obligation through races, correction and completed-order evidence', async () => {
      const w = await processed();
      const result = await writeResult(w);
      await submit(w, result);
      await verify(w, result);
      const { releaseId } = (
        await commandAt(publicationPath, verifier, w.order, [result], {
          important: false,
          acknowledgementRequired: true,
        })
      ).body.data as { releaseId: string };
      await commandAt(acknowledgePath, nurse, w.order, [releaseId]);
      const next = await correct(w, releaseId);
      await submit(w, next);
      await verify(w, next);
      const version = await latest(w.order);
      const forbiddenKey = retry();
      await post(
        publicationPath,
        verifier,
        { version, important: false, acknowledgementRequired: false },
        { ids: [next], key: forbiddenKey, status: 409 },
      );
      expect(await latest(w.order)).toBe(version);
      expect(
        (
          await owner.query(
            'SELECT key FROM hospitalflow_workflow.idempotency WHERE key=$1',
            [forbiddenKey],
          )
        ).rows,
      ).toEqual([]);

      const [published, acknowledged, closed] = await Promise.all([
        post(
          publicationPath,
          verifier,
          { version, important: false },
          { ids: [next], status: 'race' },
        ),
        post(
          acknowledgePath,
          doctor,
          { version },
          { ids: [releaseId], status: 'race' },
        ),
        post(
          completePath,
          technician,
          { version },
          { ids: [w.order], status: 'race' },
        ),
      ]);
      expect(closed.status).toBe(409);
      expect([published.status, acknowledged.status].sort((a, b) => a - b)).toEqual(
        [200, 409],
      );
      const corrected =
        published.status === 200
          ? (published.body.data.releaseId as string)
          : await release(w, next);

      const releasesFor = (who: Actor) =>
        get(orderPath + '/releases', who, {
          ids: [w.order],
          query: { includeHistory: 'true' },
        });
      expect((await releasesFor(nurse)).body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            releaseId,
            effective: false,
            acknowledgedAt: expect.stringMatching(/Z$/),
          }),
          expect.objectContaining({
            releaseId: corrected,
            effective: true,
            acknowledgementRequired: true,
            acknowledgementPolicyNumber: 1,
            acknowledgementSatisfied: false,
            acknowledgedAt: null,
          }),
        ]),
      );
      expect(await acknowledgementCount(w.order)).toBe(1);
      await commandAt(acknowledgePath, nurse, w.order, [releaseId], {}, 409);
      await commandAt(completePath, technician, w.order, [w.order], {}, 409);

      // One authorized current acknowledgement satisfies the effective release for the order.
      await commandAt(acknowledgePath, doctor, w.order, [corrected]);
      expect(
        (await releasesFor(nurse)).body.data.find(
          (entry: { releaseId: string }) => entry.releaseId === corrected,
        ),
      ).toMatchObject({ acknowledgedAt: null, acknowledgementSatisfied: true });
      await commandAt(completePath, technician, w.order, [w.order]);
      const versionAfterClosure = await correct(w, corrected);
      await submit(w, versionAfterClosure);
      await verify(w, versionAfterClosure);
      const afterClosure = await release(w, versionAfterClosure);
      expect(
        (await get(orderPath, doctor, { ids: [w.order] })).body.data,
      ).toMatchObject({ status: 'COMPLETED', pendingRequiredAcknowledgements: 1 });
      expect(
        (await releasesFor(doctor)).body.data.find(
          (entry: { releaseId: string }) => entry.releaseId === afterClosure,
        ),
      ).toMatchObject({
        effective: true,
        acknowledgementRequired: true,
        acknowledgementPolicyNumber: 1,
        acknowledgementSatisfied: false,
      });
    });

    it('J — validates all Laboratory operations against OpenAPI and preserves production health boundaries', async () => {
      const operations = Object.entries(document.paths)
        .filter(([path]) => path.startsWith(prefix + '/'))
        .flatMap(([path, methods]) =>
          Object.keys(methods).map((method) => method.toUpperCase() + ' ' + path),
        );
      expect(operations).toHaveLength(37);
      expect([...observed].sort()).toEqual(operations.sort());
      await http.get('/health').expect(200);
      await http.get('/health/ready').expect(200);
      for (const path of [
        '/swagger',
        '/api/docs',
        '/openapi.json',
        '/hospitals/context-probe',
      ]) {
        await http.get(path).expect(404);
      }
      if (production) {
        await db.onApplicationShutdown();
        await fixture.stop();
        fixtureClosed = true;
        await http.get('/health/ready').expect(503);
        await http.get('/health').expect(200);
      }
    });
  });
});
