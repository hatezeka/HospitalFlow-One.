import { acknowledgeCompiledNotification } from '../support/compiled-notification-ack.js';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from 'pg';
import { Test } from '@nestjs/testing';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig } from '../../src/config/app-config.js';
import type { OpenApiDocument } from '../../src/http/openapi-document.js';
import { startApiTestApp } from '../support/api-http.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  laboratoryMigration,
  radiologyMigration,
  radiologyManagementMigration,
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

const namespace = 'hospitalflow_radiology';
const signatures = {
  configure_examination: 'uuid,uuid,text,boolean,integer,uuid',
  publish_examination:
    'uuid,uuid,text,hospitalflow_radiology.modality,integer,hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,uuid,boolean,jsonb,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,uuid[],hospitalflow_workflow.priority,uuid',
  review_item:
    'uuid,uuid,boolean,hospitalflow_radiology.item_reason,integer,uuid',
  cancel_item: 'uuid,uuid,hospitalflow_radiology.item_reason,integer,uuid',
  assign_operator: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  assign_reporter: 'uuid,uuid,uuid,integer,uuid',
  schedule_exam: 'uuid,uuid,uuid,uuid,text,integer,uuid',
  reschedule_exam: 'uuid,uuid,uuid,uuid,uuid,text,integer,uuid',
  cancel_schedule: 'uuid,uuid,boolean,integer,uuid',
  record_preparation: 'uuid,uuid,uuid,boolean,integer,uuid',
  record_clearance: 'uuid,uuid,boolean,integer,uuid',
  link_transport:
    'uuid,uuid,uuid,hospitalflow_radiology.transport_leg,integer,uuid',
  confirm_arrival: 'uuid,uuid,uuid,uuid,uuid,integer,uuid',
  start_exam: 'uuid,uuid,integer,uuid',
  end_exam: 'uuid,uuid,boolean,integer,uuid',
  register_study: 'uuid,uuid,uuid,uuid,text,text,text,text,integer,uuid',
  record_report: 'uuid,uuid,uuid,text,integer,uuid',
  correct_report:
    'uuid,uuid,uuid,hospitalflow_radiology.correction_reason,uuid,text,integer,uuid',
  submit_report: 'uuid,uuid,integer,uuid',
  verify_report:
    'uuid,uuid,boolean,hospitalflow_radiology.verification_rejection,integer,uuid',
  release_report: 'uuid,uuid,boolean,integer,uuid',
  acknowledge_report: 'uuid,uuid,integer,uuid',
  close_request: 'uuid,uuid,integer,uuid',
  read_catalog: 'uuid,uuid',
  read_requirements: 'uuid,uuid',
  discover_equipment: 'uuid,uuid,uuid,text,integer',
  read_request: 'uuid,uuid',
  read_items: 'uuid,uuid',
  read_schedules: 'uuid,uuid,integer,integer',
  read_transport: 'uuid,uuid',
  read_studies: 'uuid,uuid,integer,integer',
  read_released: 'uuid,uuid,boolean,integer,integer',
  review_versions: 'uuid,uuid,integer,integer',
  read_history: 'uuid,uuid,integer,integer',
} as const;
const equipmentCalls = {
  configure_category:
    'uuid,hospitalflow_equipment.category_code,text,boolean,integer,uuid',
  publish_checklist: 'uuid,uuid,jsonb,integer,uuid',
  register_asset: 'uuid,uuid,text,text,text,text,text,uuid,uuid',
  reserve: 'uuid,uuid,hospitalflow_equipment.reservation_purpose,integer,uuid',
  record_inspection: 'uuid,uuid,uuid,uuid,jsonb,integer,uuid',
  release: 'uuid,uuid,uuid,integer,uuid',
  restore_service: 'uuid,uuid,uuid,integer,uuid',
  relocate: 'uuid,uuid,uuid,uuid,uuid,uuid,uuid,integer,uuid',
  restrict_asset:
    'uuid,uuid,hospitalflow_equipment.restriction_reason,integer,uuid',
  create_maintenance:
    'uuid,uuid,uuid,hospitalflow_equipment.work_kind,uuid,integer,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  start_maintenance: 'uuid,uuid,integer,uuid',
  plan_maintenance_slot: 'uuid,uuid,text,text,integer,uuid',
  change_maintenance_slot: 'uuid,uuid,uuid,text,integer,uuid',
} as const;
const transportCalls = {
  configure_mode: 'uuid,hospitalflow_transport.mode_code,boolean,integer,uuid',
  configure_equipment:
    'uuid,text,hospitalflow_transport.equipment_kind,boolean,boolean,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,uuid,uuid,hospitalflow_transport.transport_kind,hospitalflow_transport.purpose,timestamptz,uuid',
  reserve_equipment: 'uuid,uuid,uuid,integer,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  confirm_pickup: 'uuid,uuid,uuid,integer,uuid',
  start_transport: 'uuid,uuid,integer,uuid',
  confirm_arrival: 'uuid,uuid,uuid,uuid,integer,uuid',
  submit_handover: 'uuid,uuid,uuid,integer,uuid',
  confirm_handover: 'uuid,uuid,uuid,integer,uuid',
  finish_transport: 'uuid,uuid,boolean,integer,uuid',
  create_return: 'uuid,uuid,uuid,timestamptz,integer,uuid',
} as const;
const labCalls = {
  configure_specimen_type: 'uuid,text,text,boolean,integer,uuid',
  configure_test: 'uuid,uuid,text,boolean,integer,uuid',
  publish_test_revision:
    'uuid,uuid,text,uuid,uuid,hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,jsonb,integer,uuid',
  create_order: 'uuid,uuid,uuid,uuid,uuid,uuid[],uuid',
  review_order: 'uuid,uuid,integer,uuid',
  register_specimen: 'uuid,uuid,uuid,uuid,uuid,text,uuid[],integer,uuid',
  transition_specimen:
    'uuid,uuid,hospitalflow_laboratory.custody_kind,text,timestamptz,hospitalflow_laboratory.specimen_rejection,integer,uuid',
  assign_processing: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  prepare_processing: 'uuid,uuid,uuid,uuid,integer,uuid',
  start_processing: 'uuid,uuid,integer,uuid',
  finish_processing: 'uuid,uuid,integer,uuid',
  cancel_preparation: 'uuid,uuid,integer,uuid',
} as const;
const retry = randomUUID;
const code = () => 'S' + retry().slice(0, 8).toUpperCase();
const later = (seconds = 90) => new Date(Date.now() + 1000 * seconds);
const until = (time: Date) =>
  delay(Math.max(0, time.getTime() - Date.now() + 25));
const content = 'Synthetic narrative only\nSecond synthetic line';
const revisionRequirements = [
  {
    code: 'SYNTHETIC_REQUIRED',
    label: 'Synthetic acknowledgment',
    required: true,
    validityMinutes: 4,
  },
  {
    code: 'SYNTHETIC_OPTIONAL',
    label: 'Synthetic optional entry',
    required: false,
  },
];
const denied = '42501';
const invalid = '23514';
const stale = '40001';
const duplicate = '23505';
const overlap = '23P01';
function pgError(originalCode: string | RegExp) {
  return {
    meta: {
      driverAdapterError: {
        cause: {
          originalCode:
            typeof originalCode === 'string'
              ? originalCode
              : expect.stringMatching(originalCode),
        },
      },
    },
  };
}
type Actor = {
  id: string;
  email: null;
  profile: string;
  membership: string;
  staff: string;
};
type Person = {
  patient: string;
  encounter: string;
  location: string | null;
  bed: string | null;
};
type Order = { request: string; person: Person; items: string[] };
type Work = Order & { item: string; operator: Actor };
type Scheduled = Work & {
  id: string;
  asset: string;
  room: string;
  starts: Date;
  ends: Date;
  slot: string;
};
type Completed = Scheduled & { execution: string; study: string };
type Definition = {
  type: string;
  revision: string;
  requirement: string;
  code: string;
};
type History = { migration_name: string; checksum: string };
type Appointment = {
  reservation_id: string;
  revision: number;
  starts_at: string;
  ends_at: string;
  end_reason: string | null;
  reservation_phase: string;
  time_zone: string;
};
function expression(
  schema: string,
  op: string,
  signature: string,
  args: unknown[],
) {
  const types = signature.split(',');
  if (args.length !== types.length)
    throw new Error('Wrong number of arguments in SQL fixture.');
  return Prisma.sql`${Prisma.raw(schema + '.' + op)}(${Prisma.join(args.map((x, i) => Prisma.sql`${x}::${Prisma.raw(types[i])}`))})`;
}

describe('Radiology and canonical temporal reservations in PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let db: DatabaseService;
  let h: string;
  let foreign: string;
  let ward: string;
  let department: string;
  let otherDepartment: string;
  let floor: string;
  let room: string;
  let otherRoom: string;
  let wardRoom: string;
  let admin: Actor;
  let departmentAdmin: Actor;
  let doctor: Actor;
  let nurse: Actor;
  let receivingNurse: Actor;
  let unrelated: Actor;
  let operator: Actor;
  let otherOperator: Actor;
  let author: Actor;
  let verifier: Actor;
  let secondVerifier: Actor;
  let wrongDepartment: Actor;
  let foreignWorker: Actor;
  let cleaner: Actor;
  let maintainer: Actor;
  let porter: Actor;
  let dispatcher: Actor;
  let returnDispatcher: Actor;
  let returnPorter: Actor;
  let labWorker: Actor;
  let labPeer: Actor;
  let specialization: string;
  let imagingCategory: string;
  let chairCategory: string;
  let standard: Definition;
  let brief: Definition;
  let shared: Definition;
  let labType: string;
  let labTest: string;
  let historicalOrder: Order;
  let historyBefore: History[];
  let historyAfter: History[];
  let historicalAsset: string;
  let legacyHold: string;
  let historicalSnapshot: Record<string, unknown>[];
  let apiBaseline: { order: string; evidence: Record<string, unknown>; history: History[] };
  let fixtureClosed = false;
  let transportMode: string;
  let walkMode: string;

  async function scalar(who: Actor, call: Prisma.Sql) {
    const [row] = await db.transactionAs(who, (tx) =>
      tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${call} AS id`),
    );
    return row.id;
  }
  function radSql(op: keyof typeof signatures, args: unknown[]) {
    return expression(namespace, op, signatures[op], args);
  }
  function command(
    who: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return scalar(who, radSql(op, args));
  }
  function read<T = Record<string, unknown>>(
    who: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return db.transactionAs(who, (tx) =>
      tx.$queryRaw<T[]>(Prisma.sql`SELECT * FROM ${radSql(op, args)}`),
    );
  }
  function equip(
    who: Actor,
    op: keyof typeof equipmentCalls,
    ...args: unknown[]
  ) {
    return scalar(
      who,
      expression('hospitalflow_equipment', op, equipmentCalls[op], args),
    );
  }
  function transport(
    who: Actor,
    op: keyof typeof transportCalls,
    ...args: unknown[]
  ) {
    return scalar(
      who,
      expression('hospitalflow_transport', op, transportCalls[op], args),
    );
  }
  function lab(who: Actor, op: keyof typeof labCalls, ...args: unknown[]) {
    return scalar(
      who,
      expression('hospitalflow_laboratory', op, labCalls[op], args),
    );
  }
  async function first<T extends Record<string, unknown>>(
    sql: string,
    values: unknown[] = [],
  ) {
    return (await owner.query<T>(sql, values)).rows[0];
  }
  async function key(sql: string, values: unknown[] = []) {
    return (await first<{ id: string }>(sql, values)).id;
  }
  async function actor(
    hospital: string,
    role: string,
    dept?: string,
  ): Promise<Actor> {
    const id = retry();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic participant') RETURNING id",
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
    if (dept)
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [hospital, staff, dept],
      );
    return { id, email: null, profile, membership, staff };
  }
  function hospital(value: string) {
    return key(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic hospital','Europe/Berlin') RETURNING id",
      [value],
    );
  }
  function dept(hospitalKey: string) {
    return key(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id",
      [hospitalKey, code()],
    );
  }
  async function person(
    place: 'radiology' | 'ward' | 'none' = 'radiology',
    roomKey = room,
  ): Promise<Person> {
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
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN'),($1,$2,$4,'NURSE'),($1,$2,$5,'NURSE')",
      [h, encounter, doctor.staff, nurse.staff, receivingNurse.staff],
    );
    if (place === 'none')
      return { patient, encounter, location: null, bed: null };
    const bed =
      place === 'ward'
        ? await key(
            'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
            [h, wardRoom, code()],
          )
        : null;
    const location = await key(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [
        h,
        encounter,
        place === 'ward' ? ward : department,
        place === 'ward' ? wardRoom : roomKey,
        bed,
      ],
    );
    return { patient, encounter, location, bed };
  }
  async function version(request: string) {
    return (
      await first<{ version: number }>(
        'SELECT version FROM hospitalflow_radiology.requests WHERE id=$1',
        [request],
      )
    ).version;
  }
  async function assetVersion(asset: string) {
    return (
      await first<{ version: number }>(
        'SELECT version FROM hospitalflow_equipment.assets WHERE id=$1',
        [asset],
      )
    ).version;
  }
  async function maintenanceVersion(request: string) {
    return (
      await first<{ version: number }>(
        'SELECT version FROM hospitalflow_equipment.maintenance_requests WHERE request_id=$1',
        [request],
      )
    ).version;
  }
  async function registerAsset(category = imagingCategory, ref = code()) {
    return equip(
      admin,
      'register_asset',
      h,
      category,
      ref,
      'Synthetic fixture asset',
      null,
      null,
      null,
      department,
      retry(),
    );
  }
  async function eligibleAsset(
    category = imagingCategory,
    roomKey = room,
    ref = code(),
  ) {
    const asset = await registerAsset(category, ref);
    const revision = await key(
      'SELECT id FROM hospitalflow_equipment.inspection_revisions WHERE category_id=$1 ORDER BY revision DESC LIMIT 1',
      [category],
    );
    const hold = await equip(
      maintainer,
      'reserve',
      h,
      asset,
      'INSPECTION',
      await assetVersion(asset),
      retry(),
    );
    const inspection = await equip(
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
    await equip(
      maintainer,
      'release',
      h,
      asset,
      hold,
      await assetVersion(asset),
      retry(),
    );
    await equip(
      admin,
      'restore_service',
      h,
      asset,
      inspection,
      await assetVersion(asset),
      retry(),
    );
    await equip(
      admin,
      'relocate',
      h,
      asset,
      roomKey,
      null,
      null,
      null,
      null,
      await assetVersion(asset),
      retry(),
    );
    return asset;
  }
  async function define(
    definitionCode = code(),
    duration = 40,
    studyRequired = true,
    sharedEquipment = false,
  ) {
    const type = await command(
      departmentAdmin,
      'configure_examination',
      h,
      department,
      definitionCode,
      true,
      0,
      retry(),
    );
    const revision = await command(
      departmentAdmin,
      'publish_examination',
      h,
      type,
      'Synthetic catalog entry',
      'OTHER',
      duration,
      sharedEquipment ? 'WHEELCHAIR' : 'RADIOLOGY_EQUIPMENT',
      sharedEquipment ? 'PATIENT_MOVEMENT' : 'IMAGING_SUPPORT',
      specialization,
      studyRequired,
      JSON.stringify(revisionRequirements),
      0,
      retry(),
    );
    const requirement = await key(
      'SELECT id FROM hospitalflow_radiology.preparation_requirements WHERE exam_revision_id=$1 AND required',
      [revision],
    );
    return { type, revision, requirement, code: definitionCode };
  }
  async function open(
    definitions = [standard],
    selected?: Person,
    by = doctor,
    retryKey = retry(),
  ): Promise<Order> {
    const p = selected ?? (await person());
    const request = await command(
      by,
      'create_request',
      h,
      p.patient,
      p.encounter,
      ward,
      department,
      definitions.map((x) => x.type),
      'NORMAL',
      retryKey,
    );
    const items = await Promise.all(
      definitions.map((def) =>
        key(
          'SELECT id FROM hospitalflow_radiology.request_items WHERE request_id=$1 AND type_id=$2',
          [request, def.type],
        ),
      ),
    );
    return { request, person: p, items };
  }
  async function accept(o: Order, index = 0, to = operator): Promise<Work> {
    const item = o.items[index];
    await command(
      verifier,
      'review_item',
      h,
      item,
      true,
      null,
      await version(o.request),
      retry(),
    );
    const assignment = await command(
      verifier,
      'assign_operator',
      h,
      item,
      to.staff,
      false,
      await version(o.request),
      retry(),
    );
    await command(
      to,
      'respond_assignment',
      h,
      item,
      assignment,
      true,
      await version(o.request),
      retry(),
    );
    return { ...o, item, operator: to };
  }
  async function ready(
    def = standard,
    selected?: Person,
    to = operator,
  ): Promise<Work> {
    return accept(await open([def], selected), 0, to);
  }
  async function book(
    w: Work,
    asset: string,
    when = later(),
    roomKey = room,
    expected?: number,
    keyValue = retry(),
  ): Promise<Scheduled> {
    const id = await command(
      verifier,
      'schedule_exam',
      h,
      w.item,
      asset,
      roomKey,
      when.toISOString(),
      expected ?? (await version(w.request)),
      keyValue,
    );
    return booked(w, id, asset, roomKey);
  }
  async function booked(
    w: Work,
    id: string,
    asset: string,
    roomKey: string,
  ): Promise<Scheduled> {
    const row = await first<{
      reservation_id: string;
      starts_at: Date;
      ends_at: Date;
    }>(
      'SELECT reservation_id,starts_at,ends_at FROM hospitalflow_radiology.schedules WHERE id=$1',
      [id],
    );
    return {
      ...w,
      id,
      asset,
      room: roomKey,
      starts: row.starts_at,
      ends: row.ends_at,
      slot: row.reservation_id,
    };
  }
  async function preparation(s: Scheduled, def = standard, readyValue = true) {
    return command(
      nurse,
      'record_preparation',
      h,
      s.id,
      def.requirement,
      readyValue,
      await version(s.request),
      retry(),
    );
  }
  async function arrival(s: Scheduled, by = verifier) {
    return command(
      by,
      'confirm_arrival',
      h,
      s.id,
      s.person.patient,
      s.person.encounter,
      s.room,
      await version(s.request),
      retry(),
    );
  }
  async function clear(s: Scheduled, approved = true, by = verifier) {
    return command(
      by,
      'record_clearance',
      h,
      s.id,
      approved,
      await version(s.request),
      retry(),
    );
  }
  async function prepare(s: Scheduled, def = standard) {
    await arrival(s);
    await preparation(s, def);
    await clear(s);
  }
  async function start(s: Scheduled, expected?: number, keyValue = retry()) {
    return command(
      s.operator,
      'start_exam',
      h,
      s.id,
      expected ?? (await version(s.request)),
      keyValue,
    );
  }
  async function end(s: Scheduled, x: string, interrupted = false) {
    return command(
      s.operator,
      'end_exam',
      h,
      x,
      interrupted,
      await version(s.request),
      retry(),
    );
  }
  async function close(o: Order) {
    return command(
      verifier,
      'close_request',
      h,
      o.request,
      await version(o.request),
      retry(),
    );
  }
  async function cancel(s: Scheduled, missed = false, expected?: number) {
    return command(
      verifier,
      'cancel_schedule',
      h,
      s.id,
      missed,
      expected ?? (await version(s.request)),
      retry(),
    );
  }
  async function study(s: Scheduled, x: string, accession = code()) {
    return command(
      s.operator,
      'register_study',
      h,
      x,
      s.person.patient,
      s.person.encounter,
      'LOCAL',
      accession,
      null,
      null,
      await version(s.request),
      retry(),
    );
  }
  async function appointAuthor(w: Work, by = author) {
    return command(
      verifier,
      'assign_reporter',
      h,
      w.item,
      by.staff,
      await version(w.request),
      retry(),
    );
  }
  async function finished(w?: Work): Promise<Completed> {
    const order = w ?? (await ready());
    await appointAuthor(order);
    const asset = await eligibleAsset();
    const s = await book(order, asset, later(1.5));
    await prepare(s);
    await until(s.starts);
    const execution = await start(s);
    await end(s, execution);
    const ref = await study(s, execution);
    return { ...s, execution, study: ref };
  }
  async function record(
    w: Completed,
    textValue = content,
    expected?: number,
    keyValue = retry(),
  ) {
    return command(
      author,
      'record_report',
      h,
      w.item,
      w.study,
      textValue,
      expected ?? (await version(w.request)),
      keyValue,
    );
  }
  async function submit(w: Work, v: string) {
    return command(
      author,
      'submit_report',
      h,
      v,
      await version(w.request),
      retry(),
    );
  }
  async function verify(w: Work, v: string, positive = true, by = verifier) {
    return command(
      by,
      'verify_report',
      h,
      v,
      positive,
      positive ? null : 'CONTENT_REVIEW',
      await version(w.request),
      retry(),
    );
  }
  async function publish(
    w: Work,
    v: string,
    important = false,
    by = verifier,
    expected?: number,
  ) {
    return command(
      by,
      'release_report',
      h,
      v,
      important,
      expected ?? (await version(w.request)),
      retry(),
    );
  }
  async function released(w?: Completed) {
    const item = w ?? (await finished());
    const report = await record(item);
    await submit(item, report);
    await verify(item, report);
    const release = await publish(item, report);
    return { ...item, report, release };
  }
  async function correct(
    w: Completed,
    prior: string,
    textValue = 'Synthetic corrected narrative',
    expected?: number,
  ) {
    return command(
      author,
      'correct_report',
      h,
      w.item,
      prior,
      'CONTENT_CORRECTION',
      w.study,
      textValue,
      expected ?? (await version(w.request)),
      retry(),
    );
  }
  async function ack(w: Work, release: string, by = nurse, expected?: number) {
    return command(
      by,
      'acknowledge_report',
      h,
      release,
      expected ?? (await version(w.request)),
      retry(),
    );
  }
  function releasedView(w: Order, includeHistory = false, by = doctor) {
    return read(by, 'read_released', h, w.request, includeHistory, 40, 0);
  }
  async function encounterClose(o: Order) {
    await db.transactionAs(
      doctor,
      (tx) =>
        tx.$executeRaw`SELECT hospitalflow_care.transition_encounter(${h}::uuid,${o.person.encounter}::uuid,'COMPLETED')`,
    );
  }
  async function trip(
    p: Person,
    when: Date | null = null,
    mode = transportMode,
  ) {
    return transport(
      nurse,
      'create_request',
      h,
      p.patient,
      p.encounter,
      p.location,
      room,
      null,
      mode,
      'TEMPORARY',
      'EXAMINATION',
      when,
      retry(),
    );
  }
  async function tripView(request: string) {
    return first<{
      version: number;
      plan: string;
      target: string;
      phase: string;
    }>(
      `SELECT d.version,d.phase,p.id AS plan,p.destination_room_id AS target FROM hospitalflow_transport.requests d
        JOIN hospitalflow_transport.plans p ON p.hospital_id=d.hospital_id AND p.request_id=d.request_id AND p.revision=d.plan_revision
        WHERE d.request_id=$1`,
      [request],
    );
  }
  async function assignedTrip(
    request: string,
    coordinate: Actor,
    worker: Actor,
  ) {
    const assignment = await transport(
      coordinate,
      'assign_task',
      h,
      request,
      worker.staff,
      false,
      (await tripView(request)).version,
      retry(),
    );
    await transport(
      worker,
      'respond_assignment',
      h,
      request,
      assignment,
      true,
      (await tripView(request)).version,
      retry(),
    );
  }
  async function pickup(request: string, by: Actor) {
    const d = await tripView(request);
    return transport(
      by,
      'confirm_pickup',
      h,
      request,
      d.plan,
      d.version,
      retry(),
    );
  }
  async function handover(
    request: string,
    worker: Actor,
    receiver: Actor,
    coordinate: Actor,
  ) {
    const d = await tripView(request);
    await transport(worker, 'start_transport', h, request, d.version, retry());
    const moved = await tripView(request);
    await transport(
      worker,
      'confirm_arrival',
      h,
      request,
      moved.plan,
      moved.target,
      moved.version,
      retry(),
    );
    const offered = await transport(
      worker,
      'submit_handover',
      h,
      request,
      receiver.staff,
      (await tripView(request)).version,
      retry(),
    );
    await transport(
      receiver,
      'confirm_handover',
      h,
      request,
      offered,
      (await tripView(request)).version,
      retry(),
    );
    await transport(
      coordinate,
      'finish_transport',
      h,
      request,
      false,
      (await tripView(request)).version,
      retry(),
    );
  }
  function maintenance(asset: string) {
    return assetVersion(asset).then((expected) =>
      equip(
        departmentAdmin,
        'create_maintenance',
        h,
        asset,
        department,
        'INSPECTION',
        null,
        expected,
        retry(),
      ),
    );
  }
  async function assignMaintenance(request: string) {
    const id = await equip(
      departmentAdmin,
      'assign_task',
      h,
      request,
      maintainer.staff,
      false,
      await maintenanceVersion(request),
      retry(),
    );
    await equip(
      maintainer,
      'respond_assignment',
      h,
      request,
      id,
      true,
      await maintenanceVersion(request),
      retry(),
    );
  }
  async function restrict(asset: string, expected?: number) {
    return equip(
      admin,
      'restrict_asset',
      h,
      asset,
      'SAFETY_CONCERN',
      expected ?? (await assetVersion(asset)),
      retry(),
    );
  }
  async function labOrder() {
    const p = await person('ward');
    const request = await lab(
      doctor,
      'create_order',
      h,
      p.patient,
      p.encounter,
      ward,
      department,
      [labTest],
      retry(),
    );
    const item = await key(
      'SELECT id FROM hospitalflow_laboratory.order_items WHERE order_id=$1',
      [request],
    );
    return { request, person: p, items: [item] };
  }
  async function labVersion(order: string) {
    return (
      await first<{ version: number }>(
        'SELECT version FROM hospitalflow_laboratory.orders WHERE id=$1',
        [order],
      )
    ).version;
  }
  async function labReady() {
    const o = await labOrder();
    await lab(
      labPeer,
      'review_order',
      h,
      o.request,
      await labVersion(o.request),
      retry(),
    );
    const accession = code();
    const s = await lab(
      nurse,
      'register_specimen',
      h,
      o.request,
      o.person.patient,
      o.person.encounter,
      labType,
      accession,
      o.items,
      await labVersion(o.request),
      retry(),
    );
    for (const stage of [
      'COLLECTED',
      'HANDED_OVER',
      'IN_TRANSIT',
      'RECEIVED',
      'ACCEPTED',
    ])
      await lab(
        stage === 'RECEIVED' || stage === 'ACCEPTED' ? labWorker : nurse,
        'transition_specimen',
        h,
        s,
        stage,
        stage === 'RECEIVED' ? accession : null,
        null,
        null,
        await labVersion(o.request),
        retry(),
      );
    const assignment = await lab(
      labPeer,
      'assign_processing',
      h,
      o.items[0],
      labWorker.staff,
      false,
      await labVersion(o.request),
      retry(),
    );
    await lab(
      labWorker,
      'respond_assignment',
      h,
      o.items[0],
      assignment,
      true,
      await labVersion(o.request),
      retry(),
    );
    return { ...o, specimen: s };
  }
  async function migrationHistory() {
    return (
      await owner.query<History>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }
  async function oldReservationHistory() {
    return (
      await owner.query(
        `SELECT to_jsonb(a) AS asset,(to_jsonb(r)-ARRAY['planned_start','planned_end','confirmed_at']) AS reservation
      FROM hospitalflow_equipment.assets a JOIN hospitalflow_equipment.reservations r ON r.hospital_id=a.hospital_id AND r.asset_id=a.id
      WHERE a.id=$1 ORDER BY r.id`,
        [historicalAsset],
      )
    ).rows;
  }

  async function createRoom(roomType: string, roomDepartment: string) {
    const id = await key(
      'INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,$4) RETURNING id',
      [h, floor, code(), roomType],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
      [h, id, roomDepartment],
    );
    return id;
  }

  function orderEvidence(order: string) {
    return first(`
      SELECT to_jsonb(r) AS request,
        (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM hospitalflow_radiology.request_items i
          WHERE i.hospital_id=r.hospital_id AND i.request_id=r.id) AS items,
        (SELECT count(*)::integer FROM hospitalflow_workflow.workflow_events e
          WHERE e.hospital_id=r.hospital_id AND e.request_id=r.id) AS events
      FROM hospitalflow_radiology.requests r WHERE r.id=$1`, [order]);
  }

  beforeAll(async () => {
    const began = performance.now();
    fixture = await startPostgres('hospitalflow_p021005_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('laboratory');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    db = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    h = await hospital('RADIOLOGY-A');
    foreign = await hospital('RADIOLOGY-B');
    ward = await dept(h);
    department = await dept(h);
    otherDepartment = await dept(h);
    const foreignDepartment = await dept(foreign);
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [h, code()],
    );
    floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [h, building],
    );
    room = await createRoom('RADIOLOGY', department);
    otherRoom = await createRoom('RADIOLOGY', department);
    wardRoom = await createRoom('INPATIENT', ward);
    admin = await actor(h, 'HOSPITAL_ADMIN');
    departmentAdmin = await actor(h, 'DEPARTMENT_ADMIN', department);
    doctor = await actor(h, 'DOCTOR', ward);
    nurse = await actor(h, 'NURSE', ward);
    receivingNurse = await actor(h, 'NURSE', department);
    unrelated = await actor(h, 'DOCTOR', ward);
    author = await actor(h, 'RADIOLOGY_STAFF', department);
    verifier = await actor(h, 'RADIOLOGY_STAFF', department);
    secondVerifier = await actor(h, 'RADIOLOGY_STAFF', department);
    wrongDepartment = await actor(h, 'RADIOLOGY_STAFF', otherDepartment);
    foreignWorker = await actor(foreign, 'RADIOLOGY_STAFF', foreignDepartment);
    cleaner = await actor(h, 'CLEANER', department);
    maintainer = await actor(h, 'MAINTENANCE_STAFF', department);
    dispatcher = await actor(h, 'TRANSPORT_COORDINATOR', ward);
    porter = await actor(h, 'TRANSPORT_STAFF', ward);
    returnDispatcher = await actor(h, 'TRANSPORT_COORDINATOR', department);
    returnPorter = await actor(h, 'TRANSPORT_STAFF', department);
    labWorker = await actor(h, 'LABORATORY_STAFF', department);
    labPeer = await actor(h, 'LABORATORY_STAFF', department);
    specialization = await key(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,'SYNTHETIC_SCOPE','Synthetic verification role') RETURNING id",
      [h],
    );
    for (const who of [author, verifier, secondVerifier, wrongDepartment])
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
        [h, who.staff, specialization],
      );
    imagingCategory = await equip(
      admin,
      'configure_category',
      h,
      'RADIOLOGY_EQUIPMENT',
      'Synthetic fixture category',
      true,
      0,
      retry(),
    );
    chairCategory = await equip(
      admin,
      'configure_category',
      h,
      'WHEELCHAIR',
      'Synthetic shared fixture category',
      true,
      0,
      retry(),
    );
    for (const category of [imagingCategory, chairCategory])
      await equip(
        admin,
        'publish_checklist',
        h,
        category,
        JSON.stringify([
          {
            code: 'SYNTHETIC_CHECK',
            label: 'Synthetic fixture inspection',
            mandatory: true,
          },
        ]),
        0,
        retry(),
      );
    historicalAsset = await eligibleAsset();
    legacyHold = await equip(
      admin,
      'reserve',
      h,
      historicalAsset,
      'OPERATIONS',
      await assetVersion(historicalAsset),
      retry(),
    );
    historicalSnapshot = await oldReservationHistory();
    transportMode = await transport(
      admin,
      'configure_mode',
      h,
      'WHEELCHAIR',
      true,
      0,
      retry(),
    );
    walkMode = await transport(
      admin,
      'configure_mode',
      h,
      'WALKING_ASSISTANCE',
      true,
      0,
      retry(),
    );
    labType = await lab(
      admin,
      'configure_specimen_type',
      h,
      'SYNTHETIC_RAD_TYPE',
      'Synthetic specimen',
      true,
      0,
      retry(),
    );
    labTest = await lab(
      departmentAdmin,
      'configure_test',
      h,
      department,
      'SYNTHETIC_RAD_TEST',
      true,
      0,
      retry(),
    );
    await lab(
      departmentAdmin,
      'publish_test_revision',
      h,
      labTest,
      'Synthetic laboratory hardware conflict case',
      labType,
      specialization,
      'RADIOLOGY_EQUIPMENT',
      'IMAGING_SUPPORT',
      JSON.stringify([
        {
          code: 'SYNTHETIC',
          label: 'Synthetic field',
          kind: 'TEXT',
          required: true,
        },
      ]),
      0,
      retry(),
    );
    historicalOrder = await labOrder();
    historyBefore = await migrationHistory();
    const incremental = performance.now();
    const stage39 = await fixture.stageMigrations('laboratory-acknowledgement');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage39]);
    standard = await define('SYNTHETIC_STANDARD');
    const priorOrder = (await open()).request;
    apiBaseline = { order: priorOrder, evidence: await orderEvidence(priorOrder), history: await migrationHistory() };
    const runtime = await fixture.connect(roles.runtime);
    try {
      for (const relation of ['requests', 'schedules', 'preparation_evidence', 'executions', 'report_versions', 'report_releases', 'acknowledgments']) {
        await expect(runtime.query('SELECT 1 FROM hospitalflow_radiology.' + relation + ' LIMIT 1')).rejects.toMatchObject({ code: '42501' });
      }
      await expect(runtime.query('SELECT hospitalflow_radiology.read_api_preparation(NULL::uuid,NULL::uuid)'))
        .rejects.toMatchObject({ code: '42883' });
    } finally {
      await runtime.end();
    }
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    const elapsed = Math.round(performance.now() - incremental);
    historyAfter = await migrationHistory();
    brief = await define('SYNTHETIC_BRIEF', 2, false);
    shared = await define('SYNTHETIC_SHARED', 60, false, true);
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'P02.10.05 fixture setup: %d ms (incremental deploy: %d ms)',
        Math.round(performance.now() - began),
        elapsed,
      );
  });

  beforeEach(async () => {
    room = await createRoom('RADIOLOGY', department);
    otherRoom = await createRoom('RADIOLOGY', department);
    operator = await actor(h, 'RADIOLOGY_STAFF', department);
    otherOperator = await actor(h, 'RADIOLOGY_STAFF', department);
  });

  afterAll(async () => {
    try {
      if (!fixtureClosed) await db?.onApplicationShutdown();
    } finally {
      if (!fixtureClosed) await fixture?.stop();
    }
  });

  it('preserves thirteen checksums, canonical identities, active holds and historical reservations across repeated deployment', async () => {
    expect(historyBefore).toHaveLength(13);
    expect(historyBefore.at(-1)?.migration_name).toBe(laboratoryMigration);
    expect(historyAfter).toHaveLength(43);
    expect(historyAfter.slice(0, 13)).toEqual(historyBefore);
    expect(apiBaseline.history).toHaveLength(39);
    expect(historyAfter.slice(0, 39)).toEqual(apiBaseline.history);
    expect(historyAfter[39].migration_name).toBe(radiologyManagementMigration);
    expect(await orderEvidence(apiBaseline.order)).toEqual(apiBaseline.evidence);
    expect(historyAfter[13]?.migration_name).toBe(radiologyMigration);
    expect(historyAfter[14]?.migration_name).toBe(pharmacyMigration);
    expect(historyAfter[15]?.migration_name).toBe(nutritionMigration);
    expect(historyAfter[16]?.migration_name).toBe(communicationMigration);
    expect(historyAfter[17]?.migration_name).toBe(integrationMigration);
    expect(historyAfter[18]?.migration_name).toBe(identityLifecycleMigration);
    expect(historyAfter[19]?.migration_name).toBe(ownHospitalMembershipMigration);
    expect(historyAfter[20]?.migration_name).toBe(patientSelfAccessMigration);
    expect(historyAfter[21]?.migration_name).toBe(workflowAuthorizedReadsMigration);
    expect(historyAfter[22]?.migration_name).toBe(patientSelfServiceMigration);
    expect(historyAfter[23]?.migration_name).toBe(patientInformationMigration);
    expect(historyAfter[24]?.migration_name).toBe(nursingContractsMigration);
    expect(historyAfter[25]?.migration_name).toBe(doctorContractsMigration);
    expect(historyAfter[26]?.migration_name).toBe(appointmentManagementMigration);
    expect(historyAfter[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(historyAfter[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(historyAfter[29]?.migration_name).toBe(ambulanceTransportMigration);
    for (const migration of historyAfter) {
      const bytes = await readFile(
        'prisma/migrations/' + migration.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        migration.checksum,
      );
    }
    expect(await oldReservationHistory()).toEqual(historicalSnapshot);
    expect(historicalSnapshot).toHaveLength(2);
    expect(
      await first(
        'SELECT planned_start,planned_end,confirmed_at,released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [legacyHold],
      ),
    ).toEqual({
      planned_start: null,
      planned_end: null,
      confirmed_at: null,
      released_at: null,
    });
    expect(
      await first(
        'SELECT patient_id,encounter_id FROM hospitalflow_laboratory.orders WHERE id=$1',
        [historicalOrder.request],
      ),
    ).toEqual({
      patient_id: historicalOrder.person.patient,
      encounter_id: historicalOrder.person.encounter,
    });
    expect(
      (await runPrisma(fixture, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await migrationHistory()).toEqual(historyAfter);
    expect(await oldReservationHistory()).toEqual(historicalSnapshot);
  });

  it('RD-01 scopes configuration, validates requirements and preserves a pinned examination revision', async () => {
    const definition = await define();
    const request = await open([definition]);
    expect(await read(doctor, 'read_catalog', h, department)).toContainEqual(
      expect.objectContaining({
        type_id: definition.type,
        revision_id: definition.revision,
      }),
    );
    expect(
      await read(nurse, 'read_requirements', h, definition.revision),
    ).toContainEqual(
      expect.objectContaining({
        requirement_id: definition.requirement,
        required: true,
        validity_minutes: 4,
      }),
    );
    await expect(
      command(
        departmentAdmin,
        'configure_examination',
        h,
        otherDepartment,
        code(),
        true,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        doctor,
        'configure_examination',
        h,
        department,
        code(),
        true,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    const args = [h, definition.type, 'Synthetic revision', 'OTHER'];
    await expect(
      command(
        departmentAdmin,
        'publish_examination',
        ...args,
        0,
        'RADIOLOGY_EQUIPMENT',
        'IMAGING_SUPPORT',
        specialization,
        true,
        '[]',
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        departmentAdmin,
        'publish_examination',
        ...args,
        37,
        'RADIOLOGY_EQUIPMENT',
        'PATIENT_MOVEMENT',
        specialization,
        true,
        '[]',
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    const rev = await command(
      departmentAdmin,
      'publish_examination',
      ...args,
      37,
      'RADIOLOGY_EQUIPMENT',
      'IMAGING_SUPPORT',
      specialization,
      false,
      '[]',
      1,
      retry(),
    );
    expect(await read(doctor, 'read_items', h, request.request)).toMatchObject([
      { exam_revision_id: definition.revision },
    ]);
    const current = await open([definition]);
    expect(await read(doctor, 'read_items', h, current.request)).toMatchObject([
      { exam_revision_id: rev },
    ]);
    await command(
      departmentAdmin,
      'configure_examination',
      h,
      department,
      definition.code,
      false,
      2,
      retry(),
    );
    await expect(open([definition])).rejects.toMatchObject(pgError(invalid));
    expect(await read(doctor, 'read_items', h, request.request)).toMatchObject([
      { exam_revision_id: definition.revision },
    ]);
  });

  it('RD-02 and RD-03 authorize orders, pin patient context and review each item independently', async () => {
    const p = await person();
    const wrong = await person();
    const idempotency = retry();
    const o = await open([standard, brief], p, doctor, idempotency);
    expect(
      (await open([standard, brief], p, doctor, idempotency)).request,
    ).toBe(o.request);
    await expect(
      open([standard], p, doctor, idempotency),
    ).rejects.toMatchObject(pgError(duplicate));
    await expect(open([standard], p, nurse)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(open([standard], p, unrelated)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(
      command(
        doctor,
        'create_request',
        h,
        wrong.patient,
        p.encounter,
        ward,
        department,
        [standard.type],
        'NORMAL',
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        foreignWorker,
        'create_request',
        h,
        p.patient,
        p.encounter,
        ward,
        department,
        [standard.type],
        'NORMAL',
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        wrongDepartment,
        'review_item',
        h,
        o.items[0],
        true,
        null,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(verifier, 'review_item', h, o.items[1], false, null, 0, retry()),
    ).rejects.toMatchObject(pgError(invalid));
    await command(
      verifier,
      'review_item',
      h,
      o.items[1],
      false,
      'CONTEXT_UNRESOLVED',
      0,
      retry(),
    );
    expect(await read(doctor, 'read_request', h, o.request)).toMatchObject([
      { status: 'OPEN', total_items: 2n, resolved_items: 1n },
    ]);
    await expect(close(o)).rejects.toMatchObject(pgError(invalid));
    await command(
      doctor,
      'cancel_item',
      h,
      o.items[0],
      'ORDERING_REVIEW',
      await version(o.request),
      retry(),
    );
    await close(o);
    expect(await read(doctor, 'read_request', h, o.request)).toMatchObject([
      { status: 'CANCELLED', resolved_items: 2n },
    ]);
  });

  it('RD-04 and RD-05 accept adjacent half-open schedules and expose one Canonical hold for each appointment', async () => {
    const firstWork = await ready();
    const secondWork = await ready();
    const overlapWork = await ready();
    const asset = await eligibleAsset();
    const when = later();
    expect(
      await read(
        verifier,
        'discover_equipment',
        h,
        firstWork.item,
        room,
        when.toISOString(),
        50,
      ),
    ).toContainEqual(expect.objectContaining({ asset_id: asset }));
    const firstSlot = await book(firstWork, asset, when);
    const adjacent = await book(secondWork, asset, firstSlot.ends);
    expect(adjacent.starts).toEqual(firstSlot.ends);
    await expect(
      book(overlapWork, asset, new Date(when.getTime() + 1000)),
    ).rejects.toMatchObject(pgError(overlap));
    expect(
      await read<Appointment>(
        doctor,
        'read_schedules',
        h,
        firstWork.item,
        20,
        0,
      ),
    ).toMatchObject([
      {
        reservation_id: firstSlot.slot,
        starts_at: when.toISOString(),
        ends_at: firstSlot.ends.toISOString(),
        time_zone: 'Europe/Berlin',
        reservation_phase: 'CONFIRMED',
        revision: 1,
      },
    ]);
    expect(
      await first(
        'SELECT planned_start,planned_end,confirmed_at,request_id,purpose FROM hospitalflow_equipment.reservations WHERE id=$1',
        [adjacent.slot],
      ),
    ).toMatchObject({
      planned_start: adjacent.starts,
      planned_end: adjacent.ends,
      confirmed_at: expect.any(Date),
      request_id: secondWork.request,
      purpose: 'RADIOLOGY',
    });
    const window = await db.transactionAs(
      admin,
      (tx) =>
        tx.$queryRaw`SELECT * FROM hospitalflow_equipment.read_reservation_schedule(${h}::uuid,${asset}::uuid,20)`,
    );
    expect(window).toContainEqual(
      expect.objectContaining({
        reservation_id: firstSlot.slot,
        starts_at: when.toISOString(),
        ends_at: firstSlot.ends.toISOString(),
      }),
    );
    await expect(
      equip(
        admin,
        'release',
        h,
        asset,
        firstSlot.slot,
        await assetVersion(asset),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
  });

  it('requires explicit UTC or a matching hospital offset and preserves both instants of a DST fold', async () => {
    const year = new Date().getUTCFullYear() + 1;
    function sunday(month: number) {
      const last = new Date(Date.UTC(year, month + 1, 0));
      return last.getUTCDate() - last.getUTCDay();
    }
    const gap = year + '-03-' + sunday(2) + 'T02:30:00';
    const fold = year + '-10-' + sunday(9) + 'T02:30:00';
    const x = await ready();
    const y = await ready();
    const asset = await eligibleAsset();
    const schedule = (w: Work, local: string) =>
      version(w.request).then((v) =>
        command(
          verifier,
          'schedule_exam',
          h,
          w.item,
          asset,
          room,
          local,
          v,
          retry(),
        ),
      );
    for (const value of [gap + '+01:00', fold, fold + '+03:00'])
      await expect(schedule(x, value)).rejects.toMatchObject(pgError('22007'));
    const early = await booked(
      x,
      await schedule(x, fold + '+02:00'),
      asset,
      room,
    );
    const late = await booked(
      y,
      await schedule(y, fold + '+01:00'),
      asset,
      room,
    );
    expect(late.starts.getTime() - early.starts.getTime()).toBe(3600000);
    expect(early.starts.toISOString()).toBe(
      fold.replace('02:30:00', '00:30:00') + '.000Z',
    );
    await expect(book(await ready(), asset, new Date(0))).rejects.toMatchObject(
      pgError(invalid),
    );
  });

  it('serializes overlapping bookings and an immediate-versus-future reservation race', async () => {
    const a = await eligibleAsset();
    const x = await ready();
    const y = await ready();
    const when = later();
    const races = await Promise.allSettled([
      book(x, a, when),
      book(y, a, when),
    ]);
    expect(races.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(races.find((r) => r.status === 'rejected')?.reason).toMatchObject(
      pgError(overlap),
    );
    const b = await eligibleAsset(imagingCategory, otherRoom);
    const z = await ready(
      standard,
      await person('radiology', otherRoom),
      otherOperator,
    );
    const before = await assetVersion(b);
    const [booking, immediate] = await Promise.allSettled([
      book(z, b, when, otherRoom),
      equip(admin, 'reserve', h, b, 'OPERATIONS', before, retry()),
    ]);
    expect(
      [booking, immediate].filter((r) => r.status === 'fulfilled'),
    ).toHaveLength(1);
    if (immediate.status === 'fulfilled') {
      expect(booking).toMatchObject({
        status: 'rejected',
        reason: pgError(overlap),
      });
      await equip(
        admin,
        'release',
        h,
        b,
        immediate.value,
        await assetVersion(b),
        retry(),
      );
      expect(await book(z, b, when, otherRoom)).toMatchObject({ asset: b });
    } else {
      expect(immediate.reason).toMatchObject(pgError(/^(40001|23505)$/));
      await expect(
        equip(
          admin,
          'reserve',
          h,
          b,
          'OPERATIONS',
          await assetVersion(b),
          retry(),
        ),
      ).rejects.toMatchObject(pgError(duplicate));
    }
  });

  it('rejects invalid room, capability and inactive assignment during scheduling or activation', async () => {
    const w = await ready();
    const unknown = await registerAsset();
    const wrong = await eligibleAsset(chairCategory);
    const proper = await eligibleAsset();
    await expect(book(w, unknown)).rejects.toMatchObject(pgError(invalid));
    await expect(book(w, wrong)).rejects.toMatchObject(pgError(invalid));
    await expect(book(w, proper, later(), otherRoom)).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(
      command(
        wrongDepartment,
        'schedule_exam',
        h,
        w.item,
        proper,
        room,
        later().toISOString(),
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    const noMember = await actor(h, 'RADIOLOGY_STAFF', department);
    const staffOrder = await ready(standard, undefined, noMember);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [noMember.membership],
    );
    await expect(book(staffOrder, proper)).rejects.toMatchObject(
      pgError(denied),
    );
  });

  it('preserves the previous schedule and reservation when replacement fails on the room, then reschedules atomically', async () => {
    const w = await ready();
    const independent = await ready(
      standard,
      await person('radiology', otherRoom),
      otherOperator,
    );
    const a = await eligibleAsset();
    const b = await eligibleAsset(imagingCategory, otherRoom);
    const replacement = await eligibleAsset(imagingCategory, otherRoom);
    const when = later();
    const firstSlot = await book(w, a, when);
    await book(independent, b, when, otherRoom);
    const current = await version(w.request);
    const before = await assetVersion(replacement);
    const args = [h, w.item, firstSlot.id, replacement, otherRoom];
    await expect(
      command(
        verifier,
        'reschedule_exam',
        ...args,
        when.toISOString(),
        current,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(overlap));
    expect(await assetVersion(replacement)).toBe(before);
    expect(
      await read<Appointment>(verifier, 'read_schedules', h, w.item, 20, 0),
    ).toMatchObject([
      { reservation_id: firstSlot.slot, revision: 1, end_reason: null },
    ]);
    expect(
      await first(
        'SELECT released_at,end_reason FROM hospitalflow_equipment.reservations WHERE id=$1',
        [firstSlot.slot],
      ),
    ).toEqual({ released_at: null, end_reason: null });
    expect(
      (
        await first<{ count: number }>(
          'SELECT count(*)::int AS count FROM hospitalflow_equipment.reservations WHERE asset_id=$1 AND released_at IS NULL',
          [replacement],
        )
      ).count,
    ).toBe(0);
    const next = await command(
      verifier,
      'reschedule_exam',
      ...args,
      new Date(when.getTime() + 40000).toISOString(),
      current,
      retry(),
    );
    expect(
      await read<Appointment>(verifier, 'read_schedules', h, w.item, 20, 0),
    ).toMatchObject([
      { schedule_id: next, revision: 2, end_reason: null },
      {
        reservation_id: firstSlot.slot,
        revision: 1,
        end_reason: 'RESCHEDULED',
      },
    ]);
    expect(
      await first(
        'SELECT end_reason FROM hospitalflow_equipment.reservations WHERE id=$1',
        [firstSlot.slot],
      ),
    ).toEqual({ end_reason: 'CANCELLED' });
    await expect(
      command(
        verifier,
        'reschedule_exam',
        ...args,
        later(180).toISOString(),
        current,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(stale));
  });

  it('prevents overlapping operator bookings across distinct assets and rooms', async () => {
    const x = await ready();
    const y = await ready();
    const a = await eligibleAsset();
    const b = await eligibleAsset(imagingCategory, otherRoom);
    const when = later();
    const decisions = await Promise.allSettled([
      book(x, a, when),
      book(y, b, when, otherRoom),
    ]);
    expect(decisions.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
    expect(
      decisions.find((d) => d.status === 'rejected')?.reason,
    ).toMatchObject(pgError(overlap));
    expect(
      await first(
        'SELECT count(*)::int count FROM hospitalflow_equipment.reservations WHERE asset_id IN ($1,$2) AND released_at IS NULL',
        [a, b],
      ),
    ).toEqual({ count: 1 });
  });

  it('uses the same interval gate for planned maintenance and radiology', async () => {
    const asset = await eligibleAsset();
    const w = await ready();
    const maintenanceRequest = await maintenance(asset);
    const when = later();
    const addPlan = (firstAt: Date, lastAt: Date) =>
      maintenanceVersion(maintenanceRequest).then((expected) =>
        equip(
          departmentAdmin,
          'plan_maintenance_slot',
          h,
          maintenanceRequest,
          firstAt.toISOString(),
          lastAt.toISOString(),
          expected,
          retry(),
        ),
      );
    await expect(addPlan(when, when)).rejects.toMatchObject(pgError(invalid));
    const maintenanceStart = new Date(when.getTime() + 20_000);
    const maintenanceEnd = new Date(maintenanceStart.getTime() + 80_000);
    const planned = await addPlan(maintenanceStart, maintenanceEnd);
    expect(
      await first(
        'SELECT purpose,confirmed_at,started_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [planned],
      ),
    ).toEqual({ purpose: 'MAINTENANCE', confirmed_at: null, started_at: null });
    await expect(book(w, asset, when)).rejects.toMatchObject(pgError(overlap));
    await equip(
      departmentAdmin,
      'change_maintenance_slot',
      h,
      maintenanceRequest,
      planned,
      'CONFIRM',
      await maintenanceVersion(maintenanceRequest),
      retry(),
    );
    expect(
      await first(
        'SELECT confirmed_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [planned],
      ),
    ).toMatchObject({ confirmed_at: expect.any(Date) });
    await assignMaintenance(maintenanceRequest);
    await expect(
      equip(
        maintainer,
        'start_maintenance',
        h,
        maintenanceRequest,
        await maintenanceVersion(maintenanceRequest),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    const s = await book(w, asset, maintenanceEnd);
    expect(s.starts).toEqual(maintenanceEnd);
    await equip(
      departmentAdmin,
      'change_maintenance_slot',
      h,
      maintenanceRequest,
      planned,
      'CANCEL',
      await maintenanceVersion(maintenanceRequest),
      retry(),
    );
    expect(
      await first(
        'SELECT end_reason FROM hospitalflow_equipment.reservations WHERE id=$1',
        [planned],
      ),
    ).toEqual({ end_reason: 'CANCELLED' });
  });

  it('keeps a transport hold and a radiology interval mutually exclusive on the same canonical asset', async () => {
    const ref = code();
    const asset = await eligibleAsset(chairCategory, room, ref);
    expect(
      await transport(
        admin,
        'configure_equipment',
        h,
        ref,
        'WHEELCHAIR',
        true,
        true,
        0,
        retry(),
      ),
    ).toBe(asset);
    const t = await trip(await person('ward'));
    const w = await ready(shared);
    const time = later();
    const a = await transport(
      dispatcher,
      'reserve_equipment',
      h,
      t,
      asset,
      (await tripView(t)).version,
      retry(),
    );
    await expect(book(w, asset, time)).rejects.toMatchObject(pgError(overlap));
    expect(
      await first(
        'SELECT asset_id,purpose,released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [a],
      ),
    ).toEqual({ asset_id: asset, purpose: 'TRANSPORT', released_at: null });
    await transport(
      dispatcher,
      'finish_transport',
      h,
      t,
      true,
      (await tripView(t)).version,
      retry(),
    );
    const slot = await book(w, asset, time);
    const newTrip = await trip(await person('ward'));
    await expect(
      transport(
        dispatcher,
        'reserve_equipment',
        h,
        newTrip,
        asset,
        (await tripView(newTrip)).version,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(duplicate));
    expect(
      await first(
        'SELECT purpose,started_at,released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [slot.slot],
      ),
    ).toEqual({ purpose: 'RADIOLOGY', started_at: null, released_at: null });
  });

  it('blocks simultaneous radiology and laboratory reservations and reopens capacity only after true laboratory release', async () => {
    const a = await eligibleAsset();
    const labOrder = await labReady();
    const w = await ready();
    const labV = await labVersion(labOrder.request);
    const [bookedResult, labResult] = await Promise.allSettled([
      book(w, a),
      lab(
        labWorker,
        'prepare_processing',
        h,
        labOrder.items[0],
        labOrder.specimen,
        a,
        labV,
        retry(),
      ),
    ]);
    expect(
      [bookedResult, labResult].filter((r) => r.status === 'fulfilled'),
    ).toHaveLength(1);
    let run: string;
    if (bookedResult.status === 'fulfilled') {
      expect(labResult).toMatchObject({
        status: 'rejected',
        reason: pgError(duplicate),
      });
      await cancel(bookedResult.value);
      run = await lab(
        labWorker,
        'prepare_processing',
        h,
        labOrder.items[0],
        labOrder.specimen,
        a,
        labV,
        retry(),
      );
    } else {
      expect(bookedResult.reason).toMatchObject(pgError(overlap));
      if (labResult.status !== 'fulfilled')
        throw new Error('Expected one lab hold.');
      run = labResult.value;
    }
    await lab(
      labWorker,
      'start_processing',
      h,
      run,
      await labVersion(labOrder.request),
      retry(),
    );
    await expect(book(w, a)).rejects.toMatchObject(pgError(overlap));
    await lab(
      labWorker,
      'finish_processing',
      h,
      run,
      await labVersion(labOrder.request),
      retry(),
    );
    expect(await book(w, a)).toMatchObject({ asset: a });
  });

  it('does not release actual active use when the interval ends and makes missed handling explicit', async () => {
    const asset = await eligibleAsset();
    const running = await ready(brief);
    const next = await ready();
    const draft = await ready(
      brief,
      await person('radiology', otherRoom),
      otherOperator,
    );
    const b = await eligibleAsset(imagingCategory, otherRoom);
    const when = later(2);
    const early = await book(running, asset, when);
    const adjacent = await book(next, asset, early.ends);
    const missed = await book(draft, b, when, otherRoom);
    await prepare(early, brief);
    await prepare(adjacent);
    await expect(cancel(missed, true)).rejects.toMatchObject(pgError(invalid));
    await until(early.starts);
    const exam = await start(early);
    await until(early.ends);
    expect(await read(verifier, 'read_items', h, early.request)).toMatchObject([
      { execution_status: 'RUNNING', reservation_phase: 'OVERRUN' },
    ]);
    await expect(start(adjacent)).rejects.toMatchObject(pgError(duplicate));
    await expect(cancel(early, true)).rejects.toMatchObject(pgError(invalid));
    expect(
      await first(
        'SELECT released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [early.slot],
      ),
    ).toEqual({ released_at: null });
    expect(await read(verifier, 'read_items', h, missed.request)).toMatchObject(
      [{ reservation_phase: 'MISSED_PENDING' }],
    );
    await cancel(missed, true);
    expect(
      await first(
        'SELECT end_reason,started_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [missed.slot],
      ),
    ).toEqual({ end_reason: 'MISSED', started_at: null });
    await end(early, exam);
    expect(await start(adjacent)).toEqual(expect.any(String));
  });

  it('RD-07 records actual arrival before preparation, then requires exact preparation and human clearance to begin', async () => {
    const w = await ready();
    const a = await eligibleAsset();
    const s = await book(w, a, later(2));
    const wrong = await person();
    await expect(
      command(
        verifier,
        'confirm_arrival',
        h,
        s.id,
        wrong.patient,
        s.person.encounter,
        room,
        await version(s.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(arrival(s, porter)).rejects.toMatchObject(pgError(denied));
    const proof = await arrival(s);
    expect(await read(verifier, 'read_items', h, w.request)).toMatchObject([
      { arrival_id: proof, execution_id: null, task_status: 'ACCEPTED' },
    ]);
    await expect(preparation(s, brief)).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        maintainer,
        'record_preparation',
        h,
        s.id,
        standard.requirement,
        true,
        await version(s.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(clear(s, true, operator)).rejects.toMatchObject(
      pgError(denied),
    );
    await clear(s);
    await until(s.starts);
    await expect(start(s)).rejects.toMatchObject(pgError(invalid));
    await preparation(s);
    await preparation(s, standard, false);
    await expect(start(s)).rejects.toMatchObject(pgError(invalid));
    await preparation(s);
    await clear(s, false);
    await expect(start(s)).rejects.toMatchObject(pgError(invalid));
    await clear(s);
    const expected = await version(s.request);
    const keyValue = retry();
    const execution = await start(s, expected, keyValue);
    expect(await start(s, expected, keyValue)).toBe(execution);
    await expect(start(s)).rejects.toMatchObject(pgError(invalid));
    await end(s, execution);
    expect(await read(verifier, 'read_items', h, w.request)).toMatchObject([
      {
        execution_status: 'COMPLETED',
        reservation_phase: 'COMPLETED',
        effective_release_id: null,
        task_status: 'IN_PROGRESS',
      },
    ]);
    await expect(close(w)).rejects.toMatchObject(pgError(invalid));
  });

  it('blocks activation after restriction and preserves the historical schedule for cancellation', async () => {
    const a = await eligibleAsset();
    const w = await ready();
    const s = await book(w, a, later(2));
    await prepare(s);
    await restrict(a);
    expect(await read(verifier, 'read_items', h, w.request)).toMatchObject([
      { reservation_phase: 'REVIEW_REQUIRED' },
    ]);
    await until(s.starts);
    await expect(start(s)).rejects.toMatchObject(pgError(invalid));
    await cancel(s);
    const r = await read<Appointment>(
      doctor,
      'read_schedules',
      h,
      w.item,
      20,
      0,
    );
    expect(r).toMatchObject([
      { reservation_id: s.slot, end_reason: 'CANCELLED' },
    ]);
    expect(r[0].starts_at).toBe(s.starts.toISOString());
  });

  it('serializes restriction versus activation and preserves active responsibility after an interruption', async () => {
    const a = await eligibleAsset();
    const w = await ready();
    const s = await book(w, a, later(2));
    await prepare(s);
    await until(s.starts);
    const assetExpected = await assetVersion(a);
    const [started, restricted] = await Promise.allSettled([
      start(s),
      restrict(a, assetExpected),
    ]);
    let active = s;
    let execution: string;
    if (started.status === 'fulfilled') {
      execution = started.value;
      if (restricted.status === 'rejected') {
        expect(restricted.reason).toMatchObject(pgError(stale));
        await restrict(a);
      }
    } else {
      expect(started.reason).toMatchObject(pgError(invalid));
      expect(restricted.status).toBe('fulfilled');
      await cancel(s);
      const another = await eligibleAsset();
      active = await book(w, another, later(2));
      await prepare(active);
      await until(active.starts);
      execution = await start(active);
      await restrict(another);
    }
    expect(await read(verifier, 'read_items', h, w.request)).toMatchObject([
      { execution_status: 'INTERRUPTION_REQUIRED' },
    ]);
    await expect(end(active, execution)).rejects.toMatchObject(
      pgError(invalid),
    );
    await end(active, execution, true);
    await expect(cancel(active)).rejects.toMatchObject(pgError(invalid));
    const j = await maintenance(active.asset);
    await assignMaintenance(j);
    await expect(
      equip(
        maintainer,
        'start_maintenance',
        h,
        j,
        await maintenanceVersion(j),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(duplicate));
    expect(
      await first(
        'SELECT released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [active.slot],
      ),
    ).toEqual({ released_at: null });
    expect(
      await first(
        "SELECT event_type FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1 AND event_type='equipment.radiology.attention_required'",
        [active.slot],
      ),
    ).toEqual({ event_type: 'equipment.radiology.attention_required' });
    await expect(study(active, execution)).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(close(w)).rejects.toMatchObject(pgError(invalid));
  });

  it('prevents cancellation and activation from both succeeding', async () => {
    const s = await book(await ready(), await eligibleAsset(), later(2));
    await prepare(s);
    await until(s.starts);
    const current = await version(s.request);
    const [started, disposed] = await Promise.allSettled([
      start(s, current),
      cancel(s, false, current),
    ]);
    expect(
      [started, disposed].filter((d) => d.status === 'fulfilled'),
    ).toHaveLength(1);
    const slot = await first(
      'SELECT started_at,released_at,end_reason FROM hospitalflow_equipment.reservations WHERE id=$1',
      [s.slot],
    );
    if (started.status === 'fulfilled') {
      expect(disposed).toMatchObject({
        status: 'rejected',
        reason: pgError(stale),
      });
      expect(slot).toMatchObject({
        started_at: expect.any(Date),
        released_at: null,
      });
    } else {
      expect(started.reason).toMatchObject(pgError(stale));
      expect(slot).toMatchObject({
        started_at: null,
        released_at: expect.any(Date),
        end_reason: 'CANCELLED',
      });
    }
  });

  it('RD-06 ties actual temporary outbound and return trips to the exact examination without changing the bed', async () => {
    const w = await ready(standard, await person('ward'));
    const a = await eligibleAsset();
    const s = await book(w, a, later(4));
    const outbound = await trip(w.person, null, walkMode);
    const otherTrip = await trip(await person('ward'), null, walkMode);
    await expect(
      command(
        nurse,
        'link_transport',
        h,
        s.id,
        otherTrip,
        'OUTBOUND',
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await command(
      nurse,
      'link_transport',
      h,
      s.id,
      outbound,
      'OUTBOUND',
      await version(w.request),
      retry(),
    );
    await expect(arrival(s)).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        verifier,
        'reschedule_exam',
        h,
        w.item,
        s.id,
        a,
        room,
        later(120).toISOString(),
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await assignedTrip(outbound, dispatcher, porter);
    await pickup(outbound, nurse);
    const before = await tripView(outbound);
    await transport(
      porter,
      'start_transport',
      h,
      outbound,
      before.version,
      retry(),
    );
    const moved = await tripView(outbound);
    await transport(
      porter,
      'confirm_arrival',
      h,
      outbound,
      moved.plan,
      moved.target,
      moved.version,
      retry(),
    );
    await arrival(s);
    await preparation(s);
    await clear(s);
    await until(s.starts);
    await expect(start(s)).rejects.toMatchObject(pgError(invalid));
    const offered = await transport(
      porter,
      'submit_handover',
      h,
      outbound,
      receivingNurse.staff,
      (await tripView(outbound)).version,
      retry(),
    );
    await transport(
      receivingNurse,
      'confirm_handover',
      h,
      outbound,
      offered,
      (await tripView(outbound)).version,
      retry(),
    );
    await transport(
      dispatcher,
      'finish_transport',
      h,
      outbound,
      false,
      (await tripView(outbound)).version,
      retry(),
    );
    expect(await read(doctor, 'read_items', h, w.request)).toMatchObject([
      { execution_id: null, task_status: 'ACCEPTED' },
    ]);
    const execution = await start(s);
    const back = await transport(
      receivingNurse,
      'create_return',
      h,
      outbound,
      walkMode,
      null,
      (await tripView(outbound)).version,
      retry(),
    );
    await command(
      receivingNurse,
      'link_transport',
      h,
      s.id,
      back,
      'RETURN',
      await version(w.request),
      retry(),
    );
    await assignedTrip(back, returnDispatcher, returnPorter);
    await expect(pickup(back, receivingNurse)).rejects.toMatchObject(
      pgError(invalid),
    );
    await end(s, execution);
    expect((await tripView(back)).phase).toBe('REQUESTED');
    await pickup(back, receivingNurse);
    await handover(back, returnPorter, nurse, returnDispatcher);
    expect(await read(doctor, 'read_transport', h, s.id)).toMatchObject([
      { leg: 'OUTBOUND', transport_request_id: outbound, phase: 'COMPLETED' },
      { leg: 'RETURN', transport_request_id: back, phase: 'COMPLETED' },
    ]);
    expect(await releasedView(w)).toEqual([]);
    expect(
      await first(
        'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
        [w.person.location],
      ),
    ).toEqual({ bed_id: w.person.bed, ended_at: null });
  });

  it('activates a confirmed maintenance slot only inside its interval and keeps native maintenance verification requirements', async () => {
    const a = await eligibleAsset();
    const j = await maintenance(a);
    await assignMaintenance(j);
    const from = later(2);
    const to = new Date(from.getTime() + 40000);
    const slot = await equip(
      departmentAdmin,
      'plan_maintenance_slot',
      h,
      j,
      from.toISOString(),
      to.toISOString(),
      await maintenanceVersion(j),
      retry(),
    );
    await equip(
      departmentAdmin,
      'change_maintenance_slot',
      h,
      j,
      slot,
      'CONFIRM',
      await maintenanceVersion(j),
      retry(),
    );
    await restrict(a);
    await expect(
      equip(
        maintainer,
        'start_maintenance',
        h,
        j,
        await maintenanceVersion(j),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await until(from);
    expect(
      await equip(
        maintainer,
        'start_maintenance',
        h,
        j,
        await maintenanceVersion(j),
        retry(),
      ),
    ).toBe(slot);
    expect(
      await first(
        'SELECT started_at,released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [slot],
      ),
    ).toMatchObject({ started_at: expect.any(Date), released_at: null });
    await expect(
      equip(
        departmentAdmin,
        'change_maintenance_slot',
        h,
        j,
        slot,
        'MISSED',
        await maintenanceVersion(j),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    expect(
      await first(
        'SELECT condition FROM hospitalflow_equipment.assets WHERE id=$1',
        [a],
      ),
    ).toEqual({ condition: 'UNDER_MAINTENANCE' });
    await expect(book(await ready(), a)).rejects.toMatchObject(
      pgError(invalid),
    );
  });

  it('RD-08 to RD-10 record a local study only for the exact completed examination, then require exact study provenance', async () => {
    const w = await finished();
    const second = await finished();
    expect(
      await read(author, 'read_studies', h, w.execution, 20, 0),
    ).toMatchObject([{ reference_id: w.study, source_system: 'LOCAL' }]);
    const accession = (
      await first<{ accession: string }>(
        'SELECT accession FROM hospitalflow_radiology.study_references WHERE id=$1',
        [w.study],
      )
    ).accession;
    await expect(study(w, w.execution, accession)).rejects.toMatchObject(
      pgError(duplicate),
    );
    await expect(
      command(
        verifier,
        'register_study',
        h,
        w.execution,
        w.person.patient,
        w.person.encounter,
        'LOCAL',
        code(),
        null,
        null,
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        operator,
        'register_study',
        h,
        w.execution,
        second.person.patient,
        w.person.encounter,
        'LOCAL',
        code(),
        null,
        null,
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        author,
        'record_report',
        h,
        w.item,
        second.study,
        content,
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        author,
        'record_report',
        h,
        w.item,
        null,
        content,
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        operator,
        'record_report',
        h,
        w.item,
        w.study,
        content,
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        verifier,
        'record_report',
        h,
        w.item,
        w.study,
        content,
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    expect(await record(w)).toEqual(expect.any(String));
    await expect(
      owner.query(
        'UPDATE hospitalflow_radiology.study_references SET accession=$2 WHERE id=$1',
        [w.study, code()],
      ),
    ).rejects.toMatchObject({ code: invalid });
  });

  it('RD-11 verifies the exact independently authored report, rejects a negative decision, and releases only the approved version', async () => {
    const w = await finished();
    const firstVersion = await record(w);
    expect(await releasedView(w)).toEqual([]);
    expect(await read(verifier, 'review_versions', h, w.item, 20, 0)).toEqual(
      [],
    );
    expect(
      await read(author, 'review_versions', h, w.item, 20, 0),
    ).toMatchObject([{ version_id: firstVersion, narrative: content }]);
    await expect(verify(w, firstVersion)).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(publish(w, firstVersion)).rejects.toMatchObject(
      pgError(invalid),
    );
    await submit(w, firstVersion);
    await expect(verify(w, firstVersion, true, operator)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(verify(w, firstVersion, true, author)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(
      verify(w, firstVersion, true, wrongDepartment),
    ).rejects.toMatchObject(pgError(denied));
    await verify(w, firstVersion, false);
    await expect(publish(w, firstVersion)).rejects.toMatchObject(
      pgError(invalid),
    );
    const second = await record(w, 'Synthetic amended text');
    await submit(w, second);
    await expect(verify(w, firstVersion)).rejects.toMatchObject(
      pgError(invalid),
    );
    await verify(w, second);
    expect(await releasedView(w)).toEqual([]);
    await expect(close(w)).rejects.toMatchObject(pgError(invalid));
    await expect(publish(w, second, false, author)).rejects.toMatchObject(
      pgError(denied),
    );
    const issued = await publish(w, second, true, secondVerifier);
    await expect(publish(w, second)).rejects.toMatchObject(pgError(invalid));
    expect(await releasedView(w)).toMatchObject([
      {
        release_id: issued,
        version_id: second,
        important: true,
        study_reference_id: w.study,
      },
    ]);
    expect(
      await first(
        `SELECT w.status,v.submitted_by_staff_id FROM hospitalflow_radiology.report_submissions s
      JOIN hospitalflow_workflow.task_verifications v ON v.id=s.workflow_verification_id
      JOIN hospitalflow_workflow.tasks w ON w.id=v.task_id WHERE s.version_id=$1`,
        [second],
      ),
    ).toEqual({ status: 'COMPLETED', submitted_by_staff_id: author.staff });
    expect(
      await first(
        `SELECT m.payload,m.published_at FROM hospitalflow_workflow.workflow_events e
      JOIN hospitalflow_workflow.outbox m ON m.event_id=e.id WHERE e.event_type='radiology.report.important_notice' AND e.resource_id=$1`,
        [issued],
      ),
    ).toEqual({
      payload: { requestId: w.request, resourceId: issued, versionId: second },
      published_at: null,
    });
  });

  it('P02.11 projects both radiology release contracts with their exact shared source version', async () => {
    const exam = await finished();
    const revision = await record(exam);
    await submit(exam, revision);
    await verify(exam, revision);
    const released = await publish(exam, revision, true, secondVerifier);
    const worker = await fixture.connect(roles.notificationWorker);
    const app = <T>(who: Actor, call: Prisma.Sql) =>
      db.transactionAs(who, (tx) => tx.$queryRaw<T[]>(call));
    try {
      await app(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_worker(${h}::uuid,true,0,${retry()}::uuid)`,
      );
      const template = await scalar(
        admin,
        Prisma.sql`hospitalflow_communication.configure_template(
        ${h}::uuid,'RAD_NOTICE','REVIEW_REQUESTED','SQ',0,${retry()}::uuid)`,
      );
      const { rows: events } = await owner.query<{
        id: string;
        event_type: string;
      }>(
        `
        SELECT id,event_type FROM hospitalflow_workflow.workflow_events
        WHERE resource_id=$1 AND event_type IN ('radiology.report.released','radiology.report.important_notice') ORDER BY event_type`,
        [released],
      );
      expect(events).toHaveLength(2);
      for (const e of events) {
        const contract = await key(
          'SELECT id FROM hospitalflow_communication.event_contracts WHERE event_type=$1',
          [e.event_type],
        );
        const policy = await scalar(
          admin,
          Prisma.sql`hospitalflow_communication.configure_policy(${h}::uuid,${contract}::uuid,${retry()}::uuid)`,
        );
        const priority = e.event_type.endsWith('important_notice')
          ? 'CRITICAL'
          : 'NORMAL';
        await app(
          admin,
          Prisma.sql`SELECT hospitalflow_communication.publish_policy(${h}::uuid,${policy}::uuid,${template}::uuid,
          true,${priority}::hospitalflow_communication.notice_priority,false,NULL,false,
          ARRAY['IN_APP']::hospitalflow_communication.notice_channel[],3,10,0,${retry()}::uuid)`,
        );
        expect(
          (
            await worker.query(
              'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
              [h, e.id],
            )
          ).rows,
        ).toMatchObject([{ outcome: 'MATERIALIZED', recipient_count: 3 }]);
        const authorized = await owner.query<{ membership_id: string }>(
          `
          SELECT r.membership_id FROM hospitalflow_communication.recipients r
          JOIN hospitalflow_communication.notifications n ON n.id=r.notification_id WHERE n.event_id=$1`,
          [e.id],
        );
        expect(
          authorized.rows.map((member) => member.membership_id).sort(),
        ).toEqual(
          [
            doctor.membership,
            nurse.membership,
            receivingNurse.membership,
          ].sort(),
        );
      }
      const inbox = (who: Actor) =>
        app<{ value: Record<string, unknown> }>(
          who,
          Prisma.sql`SELECT
        hospitalflow_communication.list_inbox(${h}::uuid,'CLINICAL',NULL,false,NULL,NULL,10) AS value`,
        );
      const nurseNotices = (await inbox(nurse)).map((row) => row.value);
      expect(nurseNotices).toHaveLength(2);
      expect(nurseNotices).toEqual(
        expect.arrayContaining(
          ['NORMAL', 'CRITICAL'].map((priority) =>
            expect.objectContaining({
              requestId: exam.request,
              resourceId: released,
              versionReference: revision,
              priority,
            }),
          ),
        ),
      );
      expect(JSON.stringify(nurseNotices)).not.toContain(content);
      expect(await inbox(unrelated)).toEqual([]);
    } finally {
      await worker.end();
    }
  });

  it('RD-12 and RD-13 retain the superseded report and its acknowledgment through independent correction and release', async () => {
    const w = await released();
    await ack(w, w.release);
    await close(w);
    const current = await correct(w, w.release);
    await expect(publish(w, current)).rejects.toMatchObject(pgError(invalid));
    expect(await releasedView(w, false, nurse)).toMatchObject([
      { release_id: w.release, acknowledged_at: expect.any(String) },
    ]);
    await submit(w, current);
    await verify(w, current);
    const replacement = await publish(w, current, true, secondVerifier);
    expect(await releasedView(w, false, nurse)).toMatchObject([
      {
        release_id: replacement,
        acknowledged_at: null,
        effective: true,
        number: 2,
      },
    ]);
    expect(await releasedView(w, true, nurse)).toMatchObject([
      { release_id: replacement, effective: true },
      {
        release_id: w.release,
        effective: false,
        acknowledged_at: expect.any(String),
        narrative: content,
      },
    ]);
    await expect(ack(w, w.release)).rejects.toMatchObject(pgError(invalid));
    await expect(ack(w, replacement, unrelated)).rejects.toMatchObject(
      pgError(denied),
    );
    await ack(w, replacement);
    await expect(ack(w, replacement)).rejects.toMatchObject(pgError(duplicate));
    const manifest = await read(doctor, 'read_history', h, w.request, 100, 0);
    expect(manifest).toContainEqual(
      expect.objectContaining({
        event_type: 'radiology.report.correction_recorded',
        resource_id: current,
        facts: expect.objectContaining({
          priorReleaseId: w.release,
          reason: 'CONTENT_CORRECTION',
        }),
      }),
    );
    expect(await read(doctor, 'read_history', h, w.request, 1, 1)).toEqual(
      manifest.slice(1, 2),
    );
    await expect(
      owner.query(
        "UPDATE hospitalflow_radiology.report_versions SET narrative='Synthetic replacement' WHERE id=$1",
        [w.report],
      ),
    ).rejects.toMatchObject({ code: invalid });
    await expect(
      owner.query(
        'DELETE FROM hospitalflow_radiology.report_releases WHERE id=$1',
        [w.release],
      ),
    ).rejects.toMatchObject({ code: invalid });
  });

  it('serializes report submission, amendment, concurrent release and correction-versus-acknowledgment', async () => {
    const w = await finished();
    const firstVersion = await record(w);
    const expected = await version(w.request);
    const submissions = await Promise.allSettled(
      [retry(), retry()].map((keyValue) =>
        command(author, 'submit_report', h, firstVersion, expected, keyValue),
      ),
    );
    expect(
      submissions.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      submissions.find((result) => result.status === 'rejected')?.reason,
    ).toMatchObject(pgError(stale));
    const submitted = await version(w.request);
    const [decided, amended] = await Promise.allSettled([
      command(
        verifier,
        'verify_report',
        h,
        firstVersion,
        true,
        null,
        submitted,
        retry(),
      ),
      record(w, 'Synthetic conflicting narrative', submitted),
    ]);
    expect(decided.status).toBe('fulfilled');
    expect(amended).toMatchObject({
      status: 'rejected',
      reason: pgError(/^(23514|40001)$/),
    });
    const verified = await version(w.request);
    const decisions = await Promise.allSettled([
      publish(w, firstVersion, true, verifier, verified),
      publish(w, firstVersion, false, secondVerifier, verified),
    ]);
    expect(
      decisions.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const prior = decisions.find(
      (result) => result.status === 'fulfilled',
    )?.value;
    if (!prior) throw new Error('Missing first publication.');
    const before = await version(w.request);
    const alternatives = await Promise.allSettled([
      correct(w, prior, content, before),
      correct(w, prior, 'Synthetic alternative', before),
    ]);
    expect(
      alternatives.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const correction = alternatives.find(
      (result) => result.status === 'fulfilled',
    )?.value;
    if (!correction) throw new Error('Missing correction.');
    await submit(w, correction);
    await verify(w, correction);
    const expectedRelease = await version(w.request);
    const [releaseRace, ackRace] = await Promise.allSettled([
      publish(w, correction, true, secondVerifier, expectedRelease),
      ack(w, prior, nurse, expectedRelease),
    ]);
    expect(
      [releaseRace, ackRace].filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const final =
      releaseRace.status === 'fulfilled'
        ? releaseRace.value
        : await publish(w, correction);
    expect(await releasedView(w, false, nurse)).toMatchObject([
      { release_id: final, acknowledged_at: null },
    ]);
    expect(
      (await releasedView(w, true)).filter((row) => row.effective === true),
    ).toHaveLength(1);
  });

  it('requires every item to receive a disposition and keeps capacity and acknowledgment outside administrative completion', async () => {
    const o = await open([standard, brief]);
    const w = await released(await finished(await accept(o)));
    expect(await read(doctor, 'read_request', h, w.request)).toMatchObject([
      { status: 'OPEN', total_items: 2n, resolved_items: 1n },
    ]);
    await expect(close(w)).rejects.toMatchObject(pgError(invalid));
    await command(
      verifier,
      'review_item',
      h,
      o.items[1],
      false,
      'CONTEXT_UNRESOLVED',
      await version(o.request),
      retry(),
    );
    await close(w);
    expect(await read(doctor, 'read_request', h, w.request)).toMatchObject([
      { status: 'COMPLETED', resolved_items: 2n },
    ]);
    expect(await releasedView(w, false, nurse)).toMatchObject([
      { acknowledged_at: null },
    ]);
    expect(
      await first(
        'SELECT end_reason,released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [w.slot],
      ),
    ).toMatchObject({ end_reason: 'COMPLETED', released_at: expect.any(Date) });
  });

  it('preserves encounter guards during active, pending and corrected reports and blocks late clinical access without a care mandate', async () => {
    const w = await ready();
    await appointAuthor(w);
    const s = await book(w, await eligibleAsset(), later(2));
    await prepare(s);
    await until(s.starts);
    const execution = await start(s);
    const move = () =>
      db.transactionAs(
        doctor,
        (tx) =>
          tx.$queryRaw`SELECT hospitalflow_care.move_encounter(${h}::uuid,${w.person.encounter}::uuid,NULL,NULL,NULL,NULL,${w.person.location}::uuid)`,
      );
    await expect(move()).rejects.toMatchObject(pgError(invalid));
    await end(s, execution);
    const resolved = { ...s, execution, study: await study(s, execution) };
    await move();
    await expect(encounterClose(w)).rejects.toMatchObject(pgError(invalid));
    const published = await released(resolved);
    await close(w);
    const correction = await correct(published, published.release);
    await expect(encounterClose(w)).rejects.toMatchObject(pgError(invalid));
    await submit(w, correction);
    await verify(w, correction, false);
    await encounterClose(w);
    await expect(releasedView(w)).rejects.toMatchObject(pgError(denied));
    await expect(correct(published, published.release)).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(ack(w, published.release)).rejects.toMatchObject(
      pgError(denied),
    );
  });

  it('denies generic workflow bypass and clinical report access outside the care team and department', async () => {
    const w = await released();
    const task = await key(
      'SELECT task_id AS id FROM hospitalflow_radiology.request_items WHERE id=$1',
      [w.item],
    );
    for (const who of [
      admin,
      departmentAdmin,
      porter,
      cleaner,
      maintainer,
      wrongDepartment,
      foreignWorker,
      unrelated,
      operator,
    ])
      await expect(releasedView(w, false, who)).rejects.toMatchObject(
        pgError(denied),
      );
    for (const who of [
      wrongDepartment,
      foreignWorker,
      unrelated,
      admin,
      cleaner,
    ])
      await expect(
        read(who, 'read_request', h, w.request),
      ).rejects.toMatchObject(pgError(denied));
    await expect(
      read(foreignWorker, 'read_request', foreign, w.request),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        foreignWorker,
        'close_request',
        h,
        w.request,
        await version(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      db.transactionAs(
        verifier,
        (tx) =>
          tx.$queryRaw`SELECT hospitalflow_workflow.finish_request(${h}::uuid,${w.request}::uuid,false,0,${retry()}::uuid)`,
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      db.transactionAs(
        operator,
        (tx) =>
          tx.$queryRaw`SELECT hospitalflow_workflow.advance_task(${h}::uuid,${task}::uuid,'COMPLETE',0,${retry()}::uuid)`,
      ),
    ).rejects.toMatchObject(pgError(denied));
    expect(
      await db.transactionAs(
        doctor,
        (tx) =>
          tx.$queryRaw`SELECT id FROM hospitalflow_workflow.service_requests WHERE id=${w.request}::uuid`,
      ),
    ).toEqual([]);
  });

  it('revalidates active profile, hospital, membership and pooled verified identity', async () => {
    const w = await released();
    const disabled = await actor(h, 'RADIOLOGY_STAFF', department);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [disabled.profile],
    );
    await expect(
      read(disabled, 'read_request', h, w.request),
    ).rejects.toMatchObject(pgError(denied));
    const membership = await actor(h, 'RADIOLOGY_STAFF', department);
    for (const status of ['SUSPENDED', 'REVOKED']) {
      await owner.query(
        'UPDATE hospitalflow_iam.hospital_memberships SET status=$2 WHERE id=$1',
        [membership.membership, status],
      );
      await expect(
        read(membership, 'read_request', h, w.request),
      ).rejects.toMatchObject(pgError(denied));
    }
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [foreign],
    );
    try {
      await expect(
        read(foreignWorker, 'read_catalog', foreign, department),
      ).rejects.toMatchObject(pgError(denied));
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [foreign],
      );
    }
    const outcomes = await Promise.allSettled([
      releasedView(w),
      releasedView(w, false, foreignWorker),
      releasedView(w, false, nurse),
    ]);
    expect(outcomes[0]).toMatchObject({
      status: 'fulfilled',
      value: [{ release_id: w.release }],
    });
    expect(outcomes[1]).toMatchObject({
      status: 'rejected',
      reason: pgError(denied),
    });
    expect(outcomes[2]).toMatchObject({
      status: 'fulfilled',
      value: [{ release_id: w.release }],
    });
    await expect(
      db.transaction(
        (tx) =>
          tx.$queryRaw`SELECT * FROM ${radSql('read_released', [h, w.request, false, 20, 0])}`,
      ),
    ).rejects.toMatchObject(pgError(denied));
  });

  it('uses catalog constraints and deny-by-default grants under restricted PostgreSQL roles', async () => {
    const runtime = await fixture.connect(roles.runtime);
    const sync = await fixture.connect(roles.sync);
    const anon = await fixture.connect(roles.anon);
    const outsider = await fixture.connect(roles.outsider);
    for (const client of [runtime, sync, anon, outsider])
      await expect(
        client.query(
          'SELECT * FROM hospitalflow_radiology.read_catalog($1,$2)',
          [h, department],
        ),
      ).rejects.toMatchObject({ code: denied });
    await expect(
      runtime.query('SELECT id FROM hospitalflow_radiology.report_versions'),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      runtime.query('SELECT hospitalflow_radiology.get_schedule($1,$2)', [
        h,
        retry(),
      ]),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      runtime.query('DELETE FROM hospitalflow_equipment.reservations'),
    ).rejects.toMatchObject({ code: denied });
    for (const table of ['workflow_events', 'outbox', 'idempotency'])
      await expect(
        runtime.query('DELETE FROM hospitalflow_workflow.' + table),
      ).rejects.toMatchObject({ code: denied });
    const { rows: policies } =
      await owner.query(`SELECT c.relrowsecurity,p.polpermissive,pg_get_expr(p.polqual,c.oid) AS reads,
      pg_get_expr(p.polwithcheck,c.oid) AS writes FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid
      WHERE c.relnamespace='hospitalflow_radiology'::regnamespace`);
    expect(policies).toHaveLength(18);
    for (const policy of policies)
      expect(policy).toEqual({
        relrowsecurity: true,
        polpermissive: false,
        reads: 'false',
        writes: 'false',
      });
    const { rows: api } = await owner.query<{
      name: string;
      runtime: boolean;
      anon: boolean;
      settings: string[];
    }>(`SELECT p.proname AS name,
      has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') AS runtime,has_function_privilege('anon',p.oid,'EXECUTE') AS anon,p.proconfig AS settings
      FROM pg_proc p WHERE p.pronamespace='hospitalflow_radiology'::regnamespace AND p.prosecdef`);
    expect(
      api
        .filter((p) => p.runtime)
        .map((p) => p.name)
        .sort((left, right) => left.localeCompare(right)),
    ).toEqual(
      [
        ...Object.keys(signatures),
        'read_api_candidates',
        'read_api_catalog',
        'read_api_history',
        'read_api_orders',
        'read_api_preparation',
        'read_api_releases',
        'read_api_revision',
        'read_api_schedules',
        'read_api_studies',
        'read_api_versions',
      ].sort((left, right) => left.localeCompare(right)),
    );
    expect(
      api.every(
        (p) =>
          !p.anon && p.settings.includes('search_path=pg_catalog, pg_temp'),
      ),
    ).toBe(true);
    const { rows: checks } =
      await owner.query(`SELECT conname FROM pg_constraint WHERE contype='x' AND
      conrelid IN ('hospitalflow_equipment.reservations'::regclass,'hospitalflow_radiology.schedules'::regclass) ORDER BY conname`);
    expect(checks).toEqual([
      { conname: 'equipment_reservation_no_overlap' },
      { conname: 'radiology_schedule_room_no_overlap' },
      { conname: 'radiology_schedule_staff_no_overlap' },
    ]);
    await owner.query(
      'GRANT SELECT,DELETE ON hospitalflow_radiology.report_versions TO hospitalflow_runtime',
    );
    try {
      expect(
        (
          await runtime.query(
            'SELECT id FROM hospitalflow_radiology.report_versions',
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await runtime.query(
            'DELETE FROM hospitalflow_radiology.report_versions',
          )
        ).rowCount,
      ).toBe(0);
    } finally {
      await owner.query(
        'REVOKE SELECT,DELETE ON hospitalflow_radiology.report_versions FROM hospitalflow_runtime',
      );
    }
  });

  it('rolls back the request, task, schedule, reservation, audit, outbox and idempotency in the initiating transaction', async () => {
    const p = await person();
    const requestKey = retry();
    let transient = '';
    await expect(
      db.transactionAs(doctor, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${radSql('create_request', [
            h,
            p.patient,
            p.encounter,
            ward,
            department,
            [standard.type],
            'NORMAL',
            requestKey,
          ])} AS id`,
        );
        transient = row.id;
        throw new Error('Synthetic request rollback');
      }),
    ).rejects.toThrow('Synthetic request rollback');
    expect(
      await first(
        `SELECT EXISTS(SELECT 1 FROM hospitalflow_radiology.requests WHERE id=$1) AS request,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.service_requests WHERE id=$1) AS workflow,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.tasks WHERE request_id=$1) AS task,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS audit,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$2) AS retry`,
        [transient, requestKey],
      ),
    ).toEqual({
      request: false,
      workflow: false,
      task: false,
      audit: false,
      outbox: false,
      retry: false,
    });
    const w = await accept(await open([standard], p, doctor, requestKey));
    const a = await eligibleAsset();
    const keyValue = retry();
    const when = later();
    const baseline = await assetVersion(a);
    const expected = await version(w.request);
    let scheduleId = '';
    await expect(
      db.transactionAs(verifier, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${radSql('schedule_exam', [
            h,
            w.item,
            a,
            room,
            when.toISOString(),
            expected,
            keyValue,
          ])} AS id`,
        );
        scheduleId = row.id;
        throw new Error('Synthetic schedule rollback');
      }),
    ).rejects.toThrow('Synthetic schedule rollback');
    expect(
      await first(
        `SELECT EXISTS(SELECT 1 FROM hospitalflow_radiology.schedules WHERE id=$1) AS schedule,
      EXISTS(SELECT 1 FROM hospitalflow_equipment.reservations WHERE asset_id=$2 AND released_at IS NULL) AS reservation,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1) AS audit,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.outbox WHERE payload->>'resourceId'=$1::text) AS outbox,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$3) AS retry`,
        [scheduleId, a, keyValue],
      ),
    ).toEqual({
      schedule: false,
      reservation: false,
      audit: false,
      outbox: false,
      retry: false,
    });
    expect(await assetVersion(a)).toBe(baseline);
    expect(await version(w.request)).toBe(expected);
    const committed = await book(w, a, when, room, expected, keyValue);
    expect(committed.id).not.toBe(scheduleId);
    expect((await book(w, a, when, room, expected, keyValue)).id).toBe(
      committed.id,
    );
  });

  it('serializes concurrent replacements under the same expected request version', async () => {
    const w = await ready();
    const a = await eligibleAsset();
    const firstSlot = await book(w, a, later());
    const one = await eligibleAsset(imagingCategory, room);
    const two = await eligibleAsset(imagingCategory, otherRoom);
    const expected = await version(w.request);
    const when = later(120).toISOString();
    const decisions = await Promise.allSettled([
      command(
        verifier,
        'reschedule_exam',
        h,
        w.item,
        firstSlot.id,
        one,
        room,
        when,
        expected,
        retry(),
      ),
      command(
        verifier,
        'reschedule_exam',
        h,
        w.item,
        firstSlot.id,
        two,
        otherRoom,
        when,
        expected,
        retry(),
      ),
    ]);
    expect(decisions.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      decisions.find((r) => r.status === 'rejected')?.reason,
    ).toMatchObject(pgError(stale));
    expect(
      await read(verifier, 'read_schedules', h, w.item, 20, 0),
    ).toMatchObject([
      { revision: 2, end_reason: null },
      { revision: 1, end_reason: 'RESCHEDULED' },
    ]);
  });

  it('serializes a concurrent encounter closure with new radiology ordering', async () => {
    const p = await person('none');
    const [request, closure] = await Promise.allSettled([
      open([standard], p),
      encounterClose({ request: '', person: p, items: [] }),
    ]);
    expect(
      [request, closure].filter((r) => r.status === 'fulfilled'),
    ).toHaveLength(1);
    const actual = await first(
      `SELECT e.status,EXISTS(SELECT 1 FROM hospitalflow_radiology.requests r WHERE r.encounter_id=e.id) AS ordered
      FROM hospitalflow_care.encounters e WHERE e.id=$1`,
      [p.encounter],
    );
    if (request.status === 'fulfilled') {
      expect(closure).toMatchObject({
        status: 'rejected',
        reason: pgError(invalid),
      });
      expect(actual).toEqual({ status: 'ACTIVE', ordered: true });
    } else {
      expect(request.reason).toMatchObject(pgError(/^(42501|23514)$/));
      expect(actual).toEqual({ status: 'COMPLETED', ordered: false });
    }
  });

  it('forces an older Care snapshot to retry instead of moving a patient after examination activation', async () => {
    const w = await ready();
    const slot = await book(w, await eligibleAsset(), later(2));
    await prepare(slot);
    const older = await fixture.connect(roles.runtime);
    await older.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await older.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [doctor.id],
      );
      await older.query(
        'SELECT * FROM hospitalflow_radiology.read_items($1,$2)',
        [h, w.request],
      );
      await until(slot.starts);
      const execution = await start(slot);
      await expect(
        older.query(
          'SELECT hospitalflow_care.move_encounter($1,$2,NULL,NULL,NULL,NULL,$3)',
          [h, w.person.encounter, w.person.location],
        ),
      ).rejects.toMatchObject({ code: stale });
      expect(
        await first(
          'SELECT ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [w.person.location],
        ),
      ).toEqual({ ended_at: null });
      await end(slot, execution);
    } finally {
      await older.query('ROLLBACK');
    }
  });

  describe('P14.04 Radiology Management HTTP', () => {
    const prefix = '/api/v1/hospitals/radiology';
    const transportPrefix = '/api/v1/hospitals/internal-transport';
    const equipmentPrefix = '/api/v1/hospitals/equipment';
    const orderPath = '/orders/{orderId}';
    const itemPath = '/items/{itemId}';
    const schedulePath = '/schedules/{scheduleId}';
    const executionPath = '/executions/{executionId}';
    const reportPath = '/report-versions/{versionId}';
    const transportPath = '/requests/{requestId}';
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
      const artifact = process.env.HOSPITALFLOW_P1404_RUNTIME_ARTIFACT;
      if (artifact) {
        production = await startCompiledApiRuntime(
          'p1404',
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
      const requestId = retry();
      const response = http[method](path)
        .auth(auth.token(who.id), { type: 'bearer' })
        .set('X-Hospital-Id', options.hospital ?? h)
        .set('X-Request-Id', requestId)
        .query(options.query ?? {})
        .expect('X-Request-Id', requestId)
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
    const data = <T,>(response: Response) =>
      (response.body as { data: T }).data;
    const idFrom = (response: Response, field: string) =>
      data<Record<string, string>>(response)[field];
    const cursorFrom = (response: Response) =>
      (response.body as { meta: { pagination: { nextCursor: string | null } } })
        .meta.pagination.nextCursor;
    const itemData = (response: Response) =>
      data<{ items: { itemId: string; examRevisionId: string }[] }>(response)
        .items;
    const payload = (person: Person, definitions = [standard]) => ({
      patientId: person.patient,
      encounterId: person.encounter,
      sourceDepartmentId: ward,
      departmentId: department,
      typeIds: definitions.map((entry) => entry.type),
      priority: 'HIGH',
    });
    const at = async (
      template: string,
      who: Actor,
      order: string,
      ids: string[],
      body: object = {},
      status = 200,
    ) =>
      post(
        template,
        who,
        { ...body, version: await version(order) },
        { ids, status },
      );
    const schedulePayload = (
      asset: string,
      startsAt: string,
      roomKey = room,
    ) => ({
      assetId: asset,
      roomId: roomKey,
      startsAt,
    });
    const arrive = (s: Scheduled, status = 200) =>
      at(
        schedulePath + '/arrival',
        verifier,
        s.request,
        [s.id],
        {
          patientId: s.person.patient,
          encounterId: s.person.encounter,
          roomId: s.room,
        },
        status,
      );
    const begin = (s: Scheduled, status = 200) =>
      at(schedulePath + '/start', s.operator, s.request, [s.id], {}, status);
    const endExam = (
      s: Scheduled,
      execution: string,
      interrupted: boolean,
      status = 200,
    ) =>
      at(
        executionPath + '/outcome',
        s.operator,
        s.request,
        [execution],
        { interrupted },
        status,
      );
    const readReleases = (order: string, includeHistory = false, by = doctor) =>
      get(orderPath + '/releases', by, {
        ids: [order],
        query: { includeHistory: String(includeHistory) },
      });

    async function offerWork(
      o: Order,
      item: string,
      worker: Actor,
    ): Promise<Work> {
      await at(itemPath + '/review', verifier, o.request, [item], {
        accept: true,
      });
      const offered = idFrom(
        await at(itemPath + '/assignments', verifier, o.request, [item], {
          staffId: worker.staff,
          replaceActive: false,
        }),
        'assignmentId',
      );
      await at(
        itemPath + '/assignments/{assignmentId}/response',
        otherOperator,
        o.request,
        [item, offered],
        { accept: true },
        404,
      );
      await at(
        itemPath + '/assignments/{assignmentId}/response',
        worker,
        o.request,
        [item, offered],
        { accept: true },
      );
      return { ...o, item, operator: worker };
    }

    async function schedule(
      w: Work,
      asset: string,
      starts = later(),
      roomKey = room,
    ) {
      const response = await at(
        itemPath + '/schedules',
        verifier,
        w.request,
        [w.item],
        schedulePayload(asset, starts.toISOString(), roomKey),
      );
      return booked(w, idFrom(response, 'scheduleId'), asset, roomKey);
    }

    it('P14.04 A — uses authorized catalog revisions, distinct examination items, priority and explicit review decisions', async () => {
      const newCode = code();
      const configure = { code: newCode, active: true, version: 0 };
      const catalogPath = '/departments/{departmentId}/catalog';
      await post(catalogPath, doctor, configure, {
        ids: [department],
        status: 403,
      });
      const type = idFrom(
        await post(catalogPath, departmentAdmin, configure, {
          ids: [department],
        }),
        'typeId',
      );
      const definition = {
        version: 0,
        label: 'Synthetic revision label',
        modality: 'OTHER',
        durationSeconds: 40,
        equipmentCategory: 'RADIOLOGY_EQUIPMENT',
        equipmentCapability: 'IMAGING_SUPPORT',
        specializationId: specialization,
        requiresStudy: true,
        requirements: revisionRequirements,
      };
      const revision = idFrom(
        await post(
          '/catalog/types/{typeId}/revisions',
          departmentAdmin,
          definition,
          { ids: [type] },
        ),
        'revisionId',
      );
      const published = await get('/catalog/revisions/{revisionId}', doctor, {
        ids: [revision],
      });
      expect(data(published)).toMatchObject({
        revisionId: revision,
        typeId: type,
        revision: 1,
        requirements: expect.arrayContaining([
          expect.objectContaining({
            code: 'SYNTHETIC_REQUIRED',
            required: true,
            validityMinutes: 4,
          }),
        ]),
      });
      await get('/catalog/revisions/{revisionId}', foreignWorker, {
        ids: [revision],
        hospital: foreign,
        status: 404,
      });
      const catalog = await get(catalogPath, doctor, {
        ids: [department],
        query: { limit: '1' },
      });
      const cursor = cursorFrom(catalog);
      expect(cursor).toEqual(expect.any(String));
      await get(catalogPath, doctor, {
        ids: [otherDepartment],
        query: { cursor: cursor! },
        status: 400,
      });

      const p = await person();
      const orderBody = { ...payload(p), typeIds: [type, shared.type] };
      await post('/orders', unrelated, orderBody, { status: 404 });
      await post(
        '/orders',
        doctor,
        { ...orderBody, typeIds: [type, type] },
        { status: 400 },
      );
      await post(
        '/orders',
        doctor,
        { ...orderBody, patientId: (await person()).patient },
        { status: 409 },
      );
      const order = idFrom(await post('/orders', doctor, orderBody), 'orderId');
      expect(
        data(await get(orderPath, doctor, { ids: [order] })),
      ).toMatchObject({
        orderId: order,
        patientId: p.patient,
        encounterId: p.encounter,
        requesterStaffId: doctor.staff,
        sourceDepartmentId: ward,
        departmentId: department,
        priority: 'HIGH',
        status: 'OPEN',
        totalItems: 2,
      });
      await get(orderPath, wrongDepartment, { ids: [order], status: 404 });
      const items = itemData(
        await get(orderPath + '/items', doctor, { ids: [order] }),
      );
      const ordered = items.find((entry) => entry.examRevisionId === revision)!;
      const other = items.find(
        (entry) => entry.examRevisionId === shared.revision,
      )!;
      expect(ordered).toBeDefined();
      expect(other).toBeDefined();
      await at(itemPath + '/review', verifier, order, [ordered.itemId], {
        accept: false,
        reason: 'ORDERING_REVIEW',
      });
      await at(itemPath + '/cancellation', doctor, order, [other.itemId], {
        reason: 'DUPLICATE_REQUEST',
      });
      await at(orderPath + '/completion', verifier, order, [order]);
      expect(
        data(await get(orderPath, verifier, { ids: [order] })),
      ).toMatchObject({ status: 'CANCELLED', resolvedItems: 2 });
      await post(
        catalogPath,
        departmentAdmin,
        { ...configure, active: false, version: 1 },
        { ids: [department] },
      );
      expect(
        itemData(await get(orderPath + '/items', doctor, { ids: [order] })),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            examRevisionId: revision,
            disposition: 'REJECTED',
          }),
        ]),
      );
      expect(
        data(
          await get('/catalog/revisions/{revisionId}', doctor, {
            ids: [revision],
          }),
        ),
      ).toMatchObject({ revisionId: revision });
    });

    it('P14.04 B — honors the hospital offset and canonical interval exclusion during concurrent scheduling and rescheduling', async () => {
      const one = await ready();
      const two = await ready(standard, undefined, otherOperator);
      const asset = await eligibleAsset();
      const alternative = await eligibleAsset();
      const ineligible = await registerAsset();
      const startsAt = '2099-01-25T11:00:00+01:00';
      const candidatesPath = itemPath + '/equipment-candidates';
      const query = { roomId: room, startsAt, limit: '1' };
      const firstPage = await get(candidatesPath, verifier, {
        ids: [one.item],
        query,
      });
      const cursor = cursorFrom(firstPage);
      expect(cursor).toEqual(expect.any(String));
      const following = await get(candidatesPath, verifier, {
        ids: [one.item],
        query: { ...query, cursor: cursor! },
      });
      expect(
        [
          ...data<{ assetId: string }[]>(firstPage),
          ...data<{ assetId: string }[]>(following),
        ]
          .map((entry) => entry.assetId)
          .sort(),
      ).toEqual([asset, alternative].sort());
      await get(candidatesPath, verifier, {
        ids: [one.item],
        query: { ...query, startsAt: '2099-01-25T11:00:00+02:00' },
        status: 400,
      });
      await get(candidatesPath, verifier, {
        ids: [one.item],
        query: { ...query, roomId: otherRoom, cursor: cursor! },
        status: 400,
      });
      await at(
        itemPath + '/schedules',
        verifier,
        one.request,
        [one.item],
        schedulePayload(asset, '2099-01-25T11:00:00+02:00'),
        400,
      );
      await at(
        itemPath + '/schedules',
        verifier,
        one.request,
        [one.item],
        schedulePayload(ineligible, startsAt),
        409,
      );
      const versions = await Promise.all(
        [one, two].map((w) => version(w.request)),
      );
      const outcomes = await Promise.all(
        [one, two].map((w, i) =>
          post(
            itemPath + '/schedules',
            verifier,
            { ...schedulePayload(asset, startsAt), version: versions[i] },
            { ids: [w.item], status: 'race' },
          ),
        ),
      );
      expect(
        outcomes.map(({ status }) => status).sort((a, b) => a - b),
      ).toEqual([200, 409]);
      const index = outcomes.findIndex(({ status }) => status === 200);
      const winner = [one, two][index];
      const loser = [one, two][1 - index];
      expect(await version(loser.request)).toBe(versions[1 - index]);
      const scheduleId = idFrom(outcomes[index], 'scheduleId');
      const schedules = itemPath + '/schedules';
      expect(
        data(await get(schedules, verifier, { ids: [winner.item] })),
      ).toMatchObject([
        {
          scheduleId,
          assetId: asset,
          roomId: room,
          timeZone: 'Europe/Berlin',
          startsAt: '2099-01-25T10:00:00.000Z',
          endsAt: '2099-01-25T10:00:40.000Z',
          reservationPhase: 'CONFIRMED',
          releasedAt: null,
        },
      ]);
      const newSchedule = idFrom(
        await at(
          itemPath + '/rescheduling',
          verifier,
          winner.request,
          [winner.item],
          {
            ...schedulePayload(alternative, '2099-01-25T11:00:40+01:00'),
            previousScheduleId: scheduleId,
          },
        ),
        'scheduleId',
      );
      await at(
        schedulePath + '/disposition',
        verifier,
        winner.request,
        [newSchedule],
        { missed: false },
      );
      const latest = await get(schedules, verifier, {
        ids: [winner.item],
        query: { limit: '1' },
      });
      expect(data(latest)).toMatchObject([
        { scheduleId: newSchedule, revision: 2, endReason: 'CANCELLED' },
      ]);
      expect(
        data(
          await get(schedules, verifier, {
            ids: [winner.item],
            query: { cursor: cursorFrom(latest)! },
          }),
        ),
      ).toMatchObject([
        {
          scheduleId,
          revision: 1,
          endReason: 'RESCHEDULED',
          releasedAt: expect.any(String),
        },
      ]);
    });

    it('P14.04 C and F — protects canonical active-use overrun and keeps responsibility after a technical interruption', async () => {
      const w = await ready(brief);
      const asset = await eligibleAsset();
      const s = await schedule(w, asset, later(4));
      await prepare(s, brief);
      await until(s.starts);
      const execution = idFrom(await begin(s), 'executionId');
      await until(s.ends);
      const schedules = itemPath + '/schedules';
      expect(
        data(await get(schedules, verifier, { ids: [w.item] })),
      ).toMatchObject([
        {
          scheduleId: s.id,
          reservationId: s.slot,
          reservationPhase: 'OVERRUN',
          releasedAt: null,
        },
      ]);
      const competing = await ready(brief, undefined, otherOperator);
      await at(
        itemPath + '/schedules',
        verifier,
        competing.request,
        [competing.item],
        schedulePayload(asset, later().toISOString()),
        409,
      );
      await post(
        '/assets/{assetId}/restrictions',
        admin,
        {
          reason: 'SAFETY_CONCERN',
          version: await assetVersion(asset),
        },
        { base: equipmentPrefix, ids: [asset] },
      );
      expect(
        itemData(
          await get(orderPath + '/items', verifier, { ids: [w.request] }),
        ),
      ).toMatchObject([
        {
          executionId: execution,
          executionStatus: 'INTERRUPTION_REQUIRED',
        },
      ]);
      await endExam(s, execution, false, 409);
      await endExam(s, execution, true);
      expect(
        data(await get(schedules, verifier, { ids: [w.item] })),
      ).toMatchObject([
        {
          executionId: execution,
          executionState: 'INTERRUPTED',
          reservationPhase: 'OVERRUN',
          releasedAt: null,
        },
      ]);
      await at(
        executionPath + '/studies',
        w.operator,
        w.request,
        [execution],
        {
          patientId: w.person.patient,
          encounterId: w.person.encounter,
          sourceSystem: 'LOCAL',
          accession: code(),
        },
        409,
      );
      await at(
        orderPath + '/completion',
        verifier,
        w.request,
        [w.request],
        {},
        409,
      );
      expect(
        await first(
          'SELECT hospitalflow_radiology.active_responsibility($1,$2) AS active',
          [h, w.person.encounter],
        ),
      ).toEqual({ active: true });
    });

    async function transportCommand(
      suffix: string,
      request: string,
      who: Actor,
      body: object = {},
      status = 200,
    ) {
      return post(
        transportPath + suffix,
        who,
        { version: (await tripView(request)).version, ...body },
        { base: transportPrefix, ids: [request], status },
      );
    }

    async function transportAssignment(
      request: string,
      coordinator: Actor,
      worker: Actor,
    ) {
      const response = await transportCommand(
        '/assignments',
        request,
        coordinator,
        { workerStaffId: worker.staff, replace: false },
      );
      await post(
        transportPath + '/assignments/{assignmentId}/response',
        worker,
        { version: (await tripView(request)).version, decision: 'ACCEPT' },
        { base: transportPrefix, ids: [request, idFrom(response, 'id')] },
      );
    }

    async function transportHandover(
      request: string,
      worker: Actor,
      receiver: Actor,
      coordinator: Actor,
    ) {
      const submission = await transportCommand(
        '/handover/submission',
        request,
        worker,
        { receivingStaffId: receiver.staff },
      );
      await transportCommand('/handover/confirmation', request, receiver, {
        submissionId: idFrom(submission, 'id'),
      });
      await transportCommand('/complete', request, coordinator);
    }

    it('P14.04 D, E and G — coordinates actual temporary transport, arrival, readiness, human execution and independent return', async () => {
      const p = await person('ward');
      const order = idFrom(
        await post('/orders', doctor, payload(p)),
        'orderId',
      );
      const items = itemData(
        await get(orderPath + '/items', doctor, { ids: [order] }),
      );
      const w = await offerWork(
        { request: order, person: p, items: [items[0].itemId] },
        items[0].itemId,
        operator,
      );
      const s = await schedule(w, await eligibleAsset(), later(3));
      const outbound = idFrom(
        await post(
          '/requests',
          nurse,
          {
            patientId: p.patient,
            encounterId: p.encounter,
            expectedLocationId: p.location,
            destinationRoomId: room,
            modeId: walkMode,
            kind: 'TEMPORARY',
            purpose: 'EXAMINATION',
          },
          { base: transportPrefix, status: 201 },
        ),
        'id',
      );
      const link = { transportRequestId: outbound, leg: 'OUTBOUND' };
      await at(
        schedulePath + '/transport-links',
        verifier,
        order,
        [s.id],
        link,
        403,
      );
      await at(schedulePath + '/transport-links', nurse, order, [s.id], link);
      await arrive(s, 409);
      await transportAssignment(outbound, dispatcher, porter);
      const movement = await tripView(outbound);
      await transportCommand('/pickup', outbound, nurse, {
        planId: movement.plan,
      });
      await transportCommand('/start', outbound, porter);
      await transportCommand('/arrival', outbound, porter, {
        planId: movement.plan,
        roomId: room,
      });
      await arrive(s);
      const preparation = schedulePath + '/preparation';
      expect(
        data(await get(preparation, doctor, { ids: [s.id] })),
      ).toMatchObject({
        arrival: { receivedByStaffId: verifier.staff },
        clearance: null,
        requirements: expect.arrayContaining([
          expect.objectContaining({
            requirementId: standard.requirement,
            evidence: null,
          }),
        ]),
      });
      await until(s.starts);
      await begin(s, 409);
      await at(preparation, nurse, order, [s.id], {
        requirementId: standard.requirement,
        ready: true,
      });
      await at(
        schedulePath + '/clearance',
        operator,
        order,
        [s.id],
        { approved: true },
        404,
      );
      await at(schedulePath + '/clearance', verifier, order, [s.id], {
        approved: true,
      });
      await begin(s, 409);
      await transportHandover(outbound, porter, receivingNurse, dispatcher);
      expect(
        data(await get(preparation, verifier, { ids: [s.id] })),
      ).toMatchObject({
        clearance: { approved: true, recordedByStaffId: verifier.staff },
        requirements: expect.arrayContaining([
          expect.objectContaining({
            requirementId: standard.requirement,
            evidence: expect.objectContaining({
              ready: true,
              expiresAt: expect.any(String),
            }),
          }),
        ]),
      });
      const execution = idFrom(await begin(s), 'executionId');
      const back = idFrom(
        await transportCommand(
          '/return',
          outbound,
          receivingNurse,
          { modeId: walkMode },
          201,
        ),
        'id',
      );
      await at(
        schedulePath + '/transport-links',
        receivingNurse,
        order,
        [s.id],
        { transportRequestId: back, leg: 'RETURN' },
      );
      await transportAssignment(back, returnDispatcher, returnPorter);
      const returnPlan = await tripView(back);
      await transportCommand(
        '/pickup',
        back,
        receivingNurse,
        { planId: returnPlan.plan },
        409,
      );
      await endExam(s, execution, false);
      expect(
        data(await get(itemPath + '/schedules', verifier, { ids: [w.item] })),
      ).toMatchObject([
        {
          scheduleId: s.id,
          executionState: 'COMPLETED',
          reservationPhase: 'COMPLETED',
          releasedAt: expect.any(String),
        },
      ]);
      await transportCommand('/pickup', back, receivingNurse, {
        planId: returnPlan.plan,
      });
      await transportCommand('/start', back, returnPorter);
      await transportCommand('/arrival', back, returnPorter, {
        planId: returnPlan.plan,
        roomId: wardRoom,
      });
      await transportHandover(back, returnPorter, nurse, returnDispatcher);
      expect(
        data(
          await get(schedulePath + '/transport-links', doctor, { ids: [s.id] }),
        ),
      ).toMatchObject({
        links: [
          {
            leg: 'OUTBOUND',
            transportRequestId: outbound,
            linkedRevision: 1,
            effectiveRevision: 1,
            phase: 'COMPLETED',
          },
          {
            leg: 'RETURN',
            transportRequestId: back,
            linkedRevision: 1,
            effectiveRevision: 1,
            phase: 'COMPLETED',
          },
        ],
      });
      expect(
        await first(
          'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [p.location],
        ),
      ).toEqual({ bed_id: p.bed, ended_at: null });
      expect(data(await readReleases(order))).toEqual([]);
      expect(
        data(await get(orderPath, doctor, { ids: [order] })),
      ).toMatchObject({ status: 'OPEN' });
      await at(orderPath + '/completion', verifier, order, [order], {}, 409);
    });

    async function acknowledgeImportantNotice(release: string) {
      const contract = await key(
        "SELECT id FROM hospitalflow_communication.event_contracts WHERE event_type='radiology.report.important_notice'",
      );
      const workerVersion = await first<{ version?: number }>(
        'SELECT version FROM hospitalflow_communication.worker_hospitals WHERE hospital_id=$1',
        [h],
      );
      await scalar(
        admin,
        Prisma.sql`hospitalflow_communication.configure_worker(
        ${h}::uuid,true,${workerVersion?.version ?? 0}::integer,${retry()}::uuid)`,
      );
      const template = await scalar(
        admin,
        Prisma.sql`hospitalflow_communication.configure_template(
        ${h}::uuid,${code()}::text,'REVIEW_REQUESTED','SQ',0,${retry()}::uuid)`,
      );
      const existing = await first<{ id: string; version: number }>(
        'SELECT id,version FROM hospitalflow_communication.policies WHERE hospital_id=$1 AND contract_id=$2',
        [h, contract],
      );
      const policy =
        existing?.id ??
        (await scalar(
          admin,
          Prisma.sql`hospitalflow_communication.configure_policy(${h}::uuid,${contract}::uuid,${retry()}::uuid)`,
        ));
      await scalar(
        admin,
        Prisma.sql`hospitalflow_communication.publish_policy(
        ${h}::uuid,${policy}::uuid,${template}::uuid,true,'CRITICAL',true,60,false,
        ARRAY['IN_APP']::hospitalflow_communication.notice_channel[],3,10,${existing?.version ?? 0}::integer,${retry()}::uuid)`,
      );
      const event = await key(
        "SELECT id FROM hospitalflow_workflow.workflow_events WHERE event_type='radiology.report.important_notice' AND resource_id=$1",
        [release],
      );
      const worker = await fixture.connect(roles.notificationWorker);
      try {
        expect(
          (
            await worker.query(
              'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
              [h, event],
            )
          ).rows,
        ).toMatchObject([{ outcome: 'MATERIALIZED' }]);
        const recipient = await first<{
          id: string;
          acknowledgment_due_at: Date;
        }>(
          `
          SELECT r.id,r.acknowledgment_due_at FROM hospitalflow_communication.recipients r
          JOIN hospitalflow_communication.notifications n ON n.id=r.notification_id
          WHERE n.event_id=$1 AND r.membership_id=$2`,
          [event, doctor.membership],
        );
        expect(recipient.acknowledgment_due_at).toEqual(expect.any(Date));
        const p15Artifact = process.env.HOSPITALFLOW_P15_RUNTIME_ARTIFACT;
        if (p15Artifact) {
          const http = await acknowledgeCompiledNotification(
            p15Artifact, fixture.urlFor(roles.runtime), h, doctor.id, recipient.id,
          );
          expect(http).toMatchObject({
            status: 200, body: { data: { recipientId: recipient.id, acknowledgedAt: expect.any(String) } },
          });
        }
        await db.transactionAs(
          doctor,
          (tx) => tx.$queryRaw`
          SELECT hospitalflow_communication.acknowledge(${h}::uuid,${recipient.id}::uuid)`,
        );
        expect(
          await first(
            'SELECT acknowledged_at FROM hospitalflow_communication.recipients WHERE id=$1',
            [recipient.id],
          ),
        ).toEqual({ acknowledged_at: expect.any(Date) });
      } finally {
        await worker.end();
      }
    }

    it('P14.04 H, I and J — preserves immutable report evidence, independent decisions and exact effective acknowledgement', async () => {
      const w = await ready();
      const s = await schedule(w, await eligibleAsset(), later(2));
      await prepare(s);
      await until(s.starts);
      const execution = idFrom(await begin(s), 'executionId');
      await endExam(s, execution, false);
      const scope = {
        patientId: w.person.patient,
        encounterId: w.person.encounter,
      };
      const study = { ...scope, accession: code(), sourceSystem: 'LOCAL' };
      await at(
        executionPath + '/studies',
        operator,
        w.request,
        [execution],
        { ...study, patientId: (await person()).patient },
        409,
      );
      const ref = idFrom(
        await at(
          executionPath + '/studies',
          operator,
          w.request,
          [execution],
          study,
        ),
        'studyId',
      );
      expect(
        data(
          await get(executionPath + '/studies', operator, { ids: [execution] }),
        ),
      ).toMatchObject([
        { studyId: ref, accession: study.accession, sourceSystem: 'LOCAL' },
      ]);
      await get(executionPath + '/studies', wrongDepartment, {
        ids: [execution],
        status: 404,
      });
      await at(itemPath + '/reporter', verifier, w.request, [w.item], {
        staffId: author.staff,
      });
      const versions = itemPath + '/report-versions';
      const narrative = 'Synthetic report narrative for version evidence';
      await at(versions, author, w.request, [w.item], { narrative }, 409);
      const draft = idFrom(
        await at(versions, author, w.request, [w.item], {
          narrative,
          studyId: ref,
        }),
        'versionId',
      );
      expect(
        data(await get(versions, author, { ids: [w.item] })),
      ).toMatchObject([
        {
          versionId: draft,
          authorStaffId: author.staff,
          narrative,
          submitted: false,
        },
      ]);
      expect(data(await get(versions, verifier, { ids: [w.item] }))).toEqual(
        [],
      );
      await get(versions, wrongDepartment, { ids: [w.item], status: 404 });
      await at(reportPath + '/submission', author, w.request, [draft]);
      await at(
        reportPath + '/verification',
        author,
        w.request,
        [draft],
        { approve: true },
        404,
      );
      await at(reportPath + '/verification', verifier, w.request, [draft], {
        approve: false,
        reason: 'CONTENT_REVIEW',
      });
      await at(
        reportPath + '/release',
        verifier,
        w.request,
        [draft],
        { important: true },
        409,
      );
      const revised = idFrom(
        await at(versions, author, w.request, [w.item], {
          narrative: narrative + ' revised',
          studyId: ref,
        }),
        'versionId',
      );
      await at(reportPath + '/submission', author, w.request, [revised]);
      await at(reportPath + '/verification', verifier, w.request, [revised], {
        approve: true,
      });
      const publish = (version: string, important: boolean) =>
        at(reportPath + '/release', secondVerifier, w.request, [version], {
          important,
        });
      const firstRelease = idFrom(await publish(revised, true), 'releaseId');
      const ackPath = '/releases/{releaseId}/acknowledgement';
      await readReleases(w.request);
      await get(orderPath + '/releases', unrelated, {
        ids: [w.request],
        status: 404,
      });
      await acknowledgeImportantNotice(firstRelease);
      expect(data(await readReleases(w.request))).toMatchObject([
        {
          releaseId: firstRelease,
          versionId: revised,
          important: true,
          acknowledgedAt: null,
        },
      ]);
      await at(orderPath + '/completion', verifier, w.request, [w.request]);
      await at(ackPath, unrelated, w.request, [firstRelease], {}, 404);
      await at(ackPath, doctor, w.request, [firstRelease]);

      const corrected = idFrom(
        await at(itemPath + '/corrections', author, w.request, [w.item], {
          priorReleaseId: firstRelease,
          reason: 'DOCUMENTATION_CORRECTION',
          narrative: narrative + ' corrected',
          studyId: ref,
        }),
        'versionId',
      );
      await at(reportPath + '/submission', author, w.request, [corrected]);
      await at(
        reportPath + '/verification',
        secondVerifier,
        w.request,
        [corrected],
        { approve: true },
      );
      const latest = idFrom(await publish(corrected, false), 'releaseId');
      expect(
        data(await get(orderPath, doctor, { ids: [w.request] })),
      ).toMatchObject({ status: 'COMPLETED' });
      expect(data(await readReleases(w.request))).toMatchObject([
        {
          releaseId: latest,
          versionId: corrected,
          acknowledgedAt: null,
          effective: true,
        },
      ]);
      await at(ackPath, doctor, w.request, [firstRelease], {}, 409);
      expect(data(await readReleases(w.request, true))).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            releaseId: firstRelease,
            effective: false,
            acknowledgedAt: expect.any(String),
          }),
          expect.objectContaining({
            releaseId: latest,
            effective: true,
            acknowledgedAt: null,
          }),
        ]),
      );
      await at(ackPath, doctor, w.request, [latest]);
      expect(data(await readReleases(w.request))).toMatchObject([
        { releaseId: latest, acknowledgedAt: expect.any(String) },
      ]);

      const page = await get(versions, verifier, {
        ids: [w.item],
        query: { limit: '1' },
      });
      expect(data(page)).toMatchObject([
        { versionId: corrected, replacesNumber: 2, releaseId: latest },
      ]);
      expect(
        data(
          await get(versions, verifier, {
            ids: [w.item],
            query: { cursor: cursorFrom(page)! },
          }),
        ),
      ).toMatchObject([
        {
          versionId: revised,
          approved: true,
          narrative: narrative + ' revised',
        },
        { versionId: draft, approved: false, narrative },
      ]);
    });

    it('P14.04 K — enforces scoped cursors, live authority, expected versions and full rollback before exact replay', async () => {
      const p = await person();
      const intakeKey = retry();
      const body = payload(p);
      const opening = await post('/orders', doctor, body, { key: intakeKey });
      const order = idFrom(opening, 'orderId');
      expect(
        data(await post('/orders', doctor, body, { key: intakeKey })),
      ).toEqual(data(opening));
      const conflict = await post(
        '/orders',
        doctor,
        { ...body, priority: 'URGENT' },
        { key: intakeKey, status: 409 },
      );
      expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
      await post('/orders', doctor, body);
      const filter = { encounterId: p.encounter, limit: '1' };
      const page = await get('/orders', doctor, { query: filter });
      const cursor = cursorFrom(page);
      expect(cursor).toEqual(expect.any(String));
      await get('/orders', nurse, {
        query: { ...filter, cursor: cursor! },
        status: 400,
      });
      await get('/orders', doctor, {
        query: { ...filter, departmentId: otherDepartment, cursor: cursor! },
        status: 400,
      });
      expect(
        data(
          await get('/orders', doctor, {
            query: { ...filter, cursor: cursor! },
          }),
        ),
      ).toMatchObject([{ orderId: order }]);

      const item = itemData(
        await get(orderPath + '/items', doctor, { ids: [order] }),
      )[0].itemId;
      await offerWork(
        { request: order, person: p, items: [item] },
        item,
        operator,
      );
      const asset = await eligibleAsset();
      const expected = await version(order);
      const proposed = schedulePayload(asset, later().toISOString());
      const scheduleKey = retry();
      const staleWrite = await post(
        itemPath + '/schedules',
        verifier,
        { ...proposed, version: expected - 1 },
        {
          ids: [item],
          status: 409,
        },
      );
      expect(staleWrite.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');

      const counts = () =>
        first(
          `
        SELECT (SELECT count(*)::int FROM hospitalflow_radiology.schedules WHERE request_id=$1) AS schedules,
          (SELECT count(*)::int FROM hospitalflow_equipment.reservations WHERE asset_id=$2 AND purpose='RADIOLOGY') AS reservations,
          (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS events,
          (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
          (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$3) AS claims`,
          [order, asset, scheduleKey],
        );
      const before = await counts();
      await owner.query(`
        CREATE FUNCTION hospitalflow_radiology.p1404_test_fail_outbox() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
        BEGIN
          IF NEW.event_type='radiology.schedule.confirmed' AND NEW.payload->>'requestId'=TG_ARGV[0] THEN
            RAISE EXCEPTION 'Synthetic outbox write failure' USING ERRCODE='23514';
          END IF;
          RETURN NEW;
        END;
        $$`);
      await owner.query(`CREATE TRIGGER p1404_test_fail_outbox BEFORE INSERT ON hospitalflow_workflow.outbox
        FOR EACH ROW EXECUTE FUNCTION hospitalflow_radiology.p1404_test_fail_outbox('${order}')`);
      const command = { ...proposed, version: expected };
      try {
        await post(itemPath + '/schedules', verifier, command, {
          ids: [item],
          key: scheduleKey,
          status: 409,
        });
        expect(await counts()).toEqual(before);
        expect(await version(order)).toBe(expected);
      } finally {
        await owner.query(
          'DROP TRIGGER p1404_test_fail_outbox ON hospitalflow_workflow.outbox',
        );
        await owner.query(
          'DROP FUNCTION hospitalflow_radiology.p1404_test_fail_outbox()',
        );
      }
      const scheduled = await post(itemPath + '/schedules', verifier, command, {
        ids: [item],
        key: scheduleKey,
      });
      expect(
        data(
          await post(itemPath + '/schedules', verifier, command, {
            ids: [item],
            key: scheduleKey,
          }),
        ),
      ).toEqual(data(scheduled));
      expect(await counts()).toMatchObject({
        schedules: 1,
        reservations: 1,
        claims: 1,
      });

      const history = await get(orderPath + '/history', doctor, {
        ids: [order],
        query: { limit: '1' },
      });
      expect(data(history)).toMatchObject([
        {
          eventType: 'radiology.schedule.confirmed',
          resourceId: idFrom(scheduled, 'scheduleId'),
        },
      ]);
      expect(cursorFrom(history)).toEqual(expect.any(String));
      await get(orderPath, foreignWorker, {
        ids: [order],
        hospital: foreign,
        status: 404,
      });
      await owner.query(
        'UPDATE hospitalflow_care.care_team_assignments SET ended_at=GREATEST(clock_timestamp(),started_at) WHERE encounter_id=$1 AND staff_id=$2',
        [p.encounter, doctor.staff],
      );
      await get(orderPath + '/history', doctor, {
        ids: [order],
        query: { cursor: cursorFrom(history)! },
        status: 404,
      });
      expect(
        data(
          await get('/orders', doctor, {
            query: { ...filter, cursor: cursor! },
          }),
        ),
      ).toEqual([]);
      await post('/orders', doctor, body, { key: intakeKey, status: 404 });
    });

    it('P14.04 L — shares the canonical reservation boundary with Laboratory and the Equipment ledger', async () => {
      const w = await ready();
      const asset = await eligibleAsset();
      const s = await schedule(w, asset);
      const sample = await labReady();
      const labPath = '/items/{itemId}/processing';
      const labOptions = {
        ids: [sample.items[0]],
        base: '/api/v1/hospitals/laboratory',
      };
      const labBody = {
        version: await labVersion(sample.request),
        specimenId: sample.specimen,
        assetId: asset,
      };
      await post(labPath, labWorker, labBody, { ...labOptions, status: 409 });
      const equipment = await get('/assets/{assetId}/reservations', admin, {
        ids: [asset],
        base: equipmentPrefix,
      });
      expect(data(equipment)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            reservationId: s.slot,
            purpose: 'RADIOLOGY',
            releasedAt: null,
          }),
        ]),
      );
      await at(schedulePath + '/disposition', verifier, w.request, [s.id], {
        missed: false,
      });
      await post(labPath, labWorker, labBody, labOptions);
      expect(
        await first(
          `
        SELECT count(*)::int AS active FROM hospitalflow_equipment.reservations
        WHERE hospital_id=$1 AND asset_id=$2 AND purpose='LABORATORY' AND released_at IS NULL`,
          [h, asset],
        ),
      ).toEqual({ active: 1 });
      await expect(encounterClose(w)).rejects.toMatchObject(pgError(invalid));
    });

    it('P14.04 L — executes every production Radiology operation against OpenAPI and checks runtime health exclusions', async () => {
      const operations = Object.entries(document.paths)
        .filter(([path]) => path.startsWith(prefix + '/'))
        .flatMap(([path, methods]) =>
          Object.keys(methods).map(
            (method) => method.toUpperCase() + ' ' + path,
          ),
        );
      expect(operations).toHaveLength(38);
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
