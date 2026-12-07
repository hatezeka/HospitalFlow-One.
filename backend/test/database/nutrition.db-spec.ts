import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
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
  pharmacyMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const domain = 'hospitalflow_nutrition';
const signatures = {
  configure_policy: 'uuid,uuid,uuid',
  configure_allergen: 'uuid,text,text,text,uuid',
  configure_ingredient: 'uuid,text,uuid',
  publish_ingredient: 'uuid,uuid,text,boolean,text,jsonb,integer,uuid',
  configure_diet: 'uuid,text,text,text,uuid',
  configure_meal: 'uuid,text,boolean,integer,uuid',
  publish_meal:
    'uuid,uuid,text,text,text,boolean,boolean,text,uuid[],uuid[],jsonb,integer,uuid',
  configure_period: 'uuid,uuid,date,text,text,text,boolean,integer,uuid',
  configure_offer: 'uuid,uuid,uuid,integer,boolean,integer,uuid',
  authorize_diet: 'uuid,uuid,uuid,uuid,text,text,integer,uuid',
  record_restriction:
    'uuid,uuid,uuid,hospitalflow_nutrition.restriction_kind,uuid,uuid,text,text,text,uuid,text,integer,uuid',
  revoke_restriction: 'uuid,uuid,uuid,uuid,text,integer,uuid',
  report_sensitivity:
    'uuid,uuid,uuid,uuid,hospitalflow_nutrition.sensitivity_kind,hospitalflow_nutrition.actor_source,text,uuid',
  decide_sensitivity:
    'uuid,uuid,uuid,uuid,hospitalflow_nutrition.sensitivity_status,text,integer,uuid',
  record_preference:
    'uuid,uuid,uuid,uuid,hospitalflow_nutrition.preference_kind,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,integer,uuid,hospitalflow_nutrition.actor_source,uuid',
  review_request:
    'uuid,uuid,boolean,hospitalflow_nutrition.eligibility_status,integer,uuid',
  modify_request:
    'uuid,uuid,uuid,integer,uuid,hospitalflow_nutrition.actor_source,integer,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  reserve_portions: 'uuid,uuid,integer,uuid',
  release_portions: 'uuid,uuid,integer,uuid',
  prepare_meal: 'uuid,uuid,uuid,integer,integer,uuid',
  verify_preparation:
    'uuid,uuid,uuid,boolean,hospitalflow_nutrition.exception_reason,integer,uuid',
  issue_meal: 'uuid,uuid,uuid,integer,uuid,integer,uuid',
  record_delivery: 'uuid,uuid,uuid,uuid,integer,uuid',
  confirm_delivery:
    'uuid,uuid,uuid,boolean,integer,hospitalflow_nutrition.actor_source,integer,uuid',
  report_exception:
    'uuid,uuid,hospitalflow_nutrition.exception_reason,boolean,integer,uuid',
  resolve_exception:
    'uuid,uuid,uuid,hospitalflow_nutrition.exception_outcome,text,integer,uuid',
  cancel_request: 'uuid,uuid,hospitalflow_nutrition.actor_source,integer,uuid',
  complete_request: 'uuid,uuid,integer,uuid',
  read_api_context: 'uuid,uuid,uuid',
  read_api_service: 'uuid,uuid',
  read_api_preparations: 'uuid,uuid,integer,integer',
  read_api_custody: 'uuid,uuid',
  read_api_requests: 'uuid,uuid,uuid,integer,integer',
  read_catalog: 'uuid,uuid,date,integer',
  evaluate_offer: 'uuid,uuid,uuid,uuid',
  read_meal: 'uuid,uuid',
  read_diets: 'uuid,uuid,uuid,integer',
  read_sensitivities: 'uuid,uuid,uuid,integer',
  read_restrictions: 'uuid,uuid,uuid,integer',
  read_request: 'uuid,uuid',
  read_history: 'uuid,uuid,integer,integer',
  read_capacity: 'uuid,uuid',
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
} as const;
const radiologyCalls = {
  configure_examination: 'uuid,uuid,text,boolean,integer,uuid',
  publish_examination:
    'uuid,uuid,text,hospitalflow_radiology.modality,integer,hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,uuid,boolean,jsonb,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,uuid[],hospitalflow_workflow.priority,uuid',
  review_item:
    'uuid,uuid,boolean,hospitalflow_radiology.item_reason,integer,uuid',
  assign_operator: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  schedule_exam: 'uuid,uuid,uuid,uuid,text,integer,uuid',
} as const;
const labCalls = {
  configure_specimen_type: 'uuid,text,text,boolean,integer,uuid',
  configure_test: 'uuid,uuid,text,boolean,integer,uuid',
  publish_test_revision:
    'uuid,uuid,text,uuid,uuid,hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,jsonb,integer,uuid',
  create_order: 'uuid,uuid,uuid,uuid,uuid,uuid[],uuid',
} as const;
const transportCalls = {
  configure_mode: 'uuid,hospitalflow_transport.mode_code,boolean,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,uuid,uuid,hospitalflow_transport.transport_kind,hospitalflow_transport.purpose,timestamptz,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  confirm_pickup: 'uuid,uuid,uuid,integer,uuid',
  start_transport: 'uuid,uuid,integer,uuid',
  confirm_arrival: 'uuid,uuid,uuid,uuid,integer,uuid',
} as const;
type Member = { id: string; email: null; profile: string; membership: string };
type Staff = Member & { staff: string };
type Person = {
  patient: string;
  encounter: string;
  self: Member;
  location: string;
};
type Meal = {
  id: string;
  revision: string;
  ingredient: string;
  ingredientRevision: string;
  code: string;
};
type Service = { id: string; date: string; code: string };
type Work = {
  request: string;
  person: Person;
  offer: string;
  meal: Meal;
  portions: number;
};
type Prepared = Work & { preparation: string };
type Issued = Prepared & { issue: string };
type Delivered = Issued & { delivery: string };
type Migration = { migration_name: string; checksum: string };
const retry = randomUUID;
const code = () => 'S' + retry().slice(0, 9).replace('-', '').toUpperCase();
const denied = '42501',
  invalid = '23514',
  stale = '40001',
  duplicate = '23505';
function pgError(sqlState: string | RegExp) {
  return {
    meta: {
      driverAdapterError: {
        cause: {
          originalCode:
            typeof sqlState === 'string'
              ? sqlState
              : expect.stringMatching(sqlState),
        },
      },
    },
  };
}
function expression(
  schema: string,
  op: string,
  signature: string,
  args: unknown[],
) {
  const types = signature.split(',');
  if (args.length !== types.length)
    throw new Error('Wrong SQL fixture argument count.');
  return Prisma.sql`${Prisma.raw(schema + '.' + op)}(${Prisma.join(args.map((arg, index) => Prisma.sql`${arg}::${Prisma.raw(types[index])}`))})`;
}

describe('Nutrition services in isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let fixtureClosed = false;
  let db: DatabaseService;
  let h: string,
    foreign: string,
    ward: string,
    department: string,
    otherDepartment: string,
    foreignDepartment: string;
  let radiologyDepartment: string,
    radiologyRoom: string,
    room: string,
    otherRoom: string,
    specialization: string;
  let admin: Staff,
    foreignAdmin: Staff,
    departmentAdmin: Staff,
    doctor: Staff,
    nurse: Staff,
    unrelated: Staff;
  let manager: Staff,
    worker: Staff,
    reviewer: Staff,
    workerElsewhere: Staff,
    foreignWorker: Staff,
    porter: Staff,
    transportManager: Staff;
  let allergen: string,
    secondAllergen: string,
    diet: string,
    alternativeDiet: string;
  let service: Service, standard: Meal, offer: string;
  let staged: Migration[], deployed: Migration[];
  let legacyAsset: string,
    legacySlot: string,
    legacyStock: string,
    legacyTx: string,
    legacyPharmacyRequest: string;
  let legacyStudy: { request: string; item: string },
    legacyLab: { request: string; item: string };
  let legacySnapshot: Record<string, unknown>;

  function scalar<T = string>(who: Member, value: Prisma.Sql) {
    return db.transactionAs(who, async (tx) => {
      const [result] = await tx.$queryRaw<{ value: T }[]>(
        Prisma.sql`SELECT ${value} AS value`,
      );
      return result.value;
    });
  }
  function call(op: keyof typeof signatures, args: unknown[]) {
    return expression(domain, op, signatures[op], args);
  }
  function command<T = string>(
    who: Member,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return scalar<T>(who, call(op, args));
  }
  function read<T = Record<string, unknown>>(
    who: Member,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return db.transactionAs(who, (tx) =>
      tx.$queryRaw<T[]>(Prisma.sql`SELECT * FROM ${call(op, args)}`),
    );
  }
  function related(
    who: Member,
    schema: string,
    op: string,
    signature: string,
    ...args: unknown[]
  ) {
    return scalar(who, expression(schema, op, signature, args));
  }
  function equip(
    who: Member,
    op: keyof typeof equipmentCalls,
    ...args: unknown[]
  ) {
    return related(
      who,
      'hospitalflow_equipment',
      op,
      equipmentCalls[op],
      ...args,
    );
  }
  function rad(
    who: Member,
    op: keyof typeof radiologyCalls,
    ...args: unknown[]
  ) {
    return related(
      who,
      'hospitalflow_radiology',
      op,
      radiologyCalls[op],
      ...args,
    );
  }
  function lab(who: Member, op: keyof typeof labCalls, ...args: unknown[]) {
    return related(who, 'hospitalflow_laboratory', op, labCalls[op], ...args);
  }
  function transport(
    who: Member,
    op: keyof typeof transportCalls,
    ...args: unknown[]
  ) {
    return related(
      who,
      'hospitalflow_transport',
      op,
      transportCalls[op],
      ...args,
    );
  }
  async function first<T extends Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) {
    return (await owner.query<T>(sql, params)).rows[0];
  }
  async function key(sql: string, params: unknown[] = []) {
    return (await first<{ id: string }>(sql, params)).id;
  }
  async function member(hospital: string, role: string): Promise<Member> {
    const id = retry();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic nutrition participant') RETURNING id",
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
    return { id, email: null, profile, membership };
  }
  async function actor(
    hospital: string,
    role: string,
    deptKey?: string,
  ): Promise<Staff> {
    const who = await member(hospital, role);
    const staff = await key(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [hospital, who.membership, code()],
    );
    if (deptKey)
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [hospital, staff, deptKey],
      );
    return { ...who, staff };
  }
  function hospital(label: string) {
    return key(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic nutrition hospital','UTC') RETURNING id",
      [label],
    );
  }
  function dept(hospitalKey: string) {
    return key(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id",
      [hospitalKey, code()],
    );
  }
  async function person(configured = false, who?: Member): Promise<Person> {
    const self = who ?? (await member(h, 'PATIENT'));
    const patient = await key(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',clock_timestamp()) RETURNING id",
      [h, code()],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.patient_account_links(hospital_id,patient_id,profile_id) VALUES($1,$2,$3)',
      [h, patient, self.profile],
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
    const location = await related(
      doctor,
      'hospitalflow_care',
      'move_encounter',
      'uuid,uuid,uuid,uuid,uuid,uuid,uuid',
      h,
      encounter,
      ward,
      null,
      room,
      null,
      null,
    );
    const p = { patient, encounter, self, location };
    if (configured) await authorizeDiet(p);
    return p;
  }
  async function discharge(p: Person) {
    await db.transactionAs(doctor, async (tx) => {
      await tx.$executeRaw`SELECT hospitalflow_care.move_encounter(${h}::uuid,${p.encounter}::uuid,NULL,NULL,NULL,NULL,${p.location}::uuid)`;
      await tx.$executeRaw`SELECT hospitalflow_care.transition_encounter(${h}::uuid,${p.encounter}::uuid,'COMPLETED')`;
    });
  }
  async function reqVersion(request: string) {
    return (
      await first<{ version: number }>(
        'SELECT version FROM hospitalflow_nutrition.requests WHERE id=$1',
        [request],
      )
    ).version;
  }
  async function contextVersion(p: Person) {
    return (
      (
        await first<{ version: number }>(
          'SELECT version FROM hospitalflow_nutrition.patient_contexts WHERE hospital_id=$1 AND patient_id=$2',
          [h, p.patient],
        )
      )?.version ?? 0
    );
  }
  async function assetVersion(asset: string) {
    return (
      await first<{ version: number }>(
        'SELECT version FROM hospitalflow_equipment.assets WHERE id=$1',
        [asset],
      )
    ).version;
  }
  async function history() {
    return (
      await owner.query<Migration>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }
  function authorizeDiet(
    p: Person,
    dietKey = diet,
    expected = 0,
    actorKey: Member = doctor,
    until: string | null = null,
  ) {
    return command(
      actorKey,
      'authorize_diet',
      h,
      p.patient,
      p.encounter,
      dietKey,
      until,
      code(),
      expected,
      retry(),
    );
  }
  async function restriction(
    p: Person,
    kind = 'ORAL_HOLD',
    opts: {
      ingredient?: string;
      allergen?: string;
      policy?: string;
      from?: string;
      until?: string;
      prior?: string;
      actor?: Member;
      expected?: number;
    } = {},
  ) {
    return command(
      opts.actor ?? doctor,
      'record_restriction',
      h,
      p.patient,
      p.encounter,
      kind,
      opts.ingredient ?? null,
      opts.allergen ?? null,
      opts.policy ?? null,
      opts.from ?? null,
      opts.until ?? null,
      opts.prior ?? null,
      code(),
      opts.expected ?? (await contextVersion(p)),
      retry(),
    );
  }
  function report(
    p: Person,
    allergenKey: string | null = allergen,
    source = 'PATIENT',
    actorKey: Member = p.self,
    keyValue = retry(),
    kind = 'ALLERGY',
  ) {
    return command(
      actorKey,
      'report_sensitivity',
      h,
      p.patient,
      p.encounter,
      allergenKey,
      kind,
      source,
      source === 'CARE' ? 'SYNTHETIC_SOURCE' : null,
      keyValue,
    );
  }
  function evaluate(p: Person, offerKey = offer, actorKey: Member = p.self) {
    return command(
      actorKey,
      'evaluate_offer',
      h,
      p.patient,
      p.encounter,
      offerKey,
    );
  }
  const declaration = (allergenKey: string, state: string) => ({
    allergenId: allergenKey,
    declaration: state,
    sourceReference: 'SYNTHETIC_SOURCE',
  });
  async function newMeal(
    options: {
      ingredientState?: string | null;
      mealState?: string | null;
      complete?: boolean;
      composition?: boolean;
      dietKeys?: string[];
      allergenKey?: string;
      mealCode?: string;
    } = {},
  ): Promise<Meal> {
    const target = options.allergenKey ?? allergen;
    const ingredient = await command(
      admin,
      'configure_ingredient',
      h,
      code(),
      retry(),
    );
    const ingredientRevision = await command(
      admin,
      'publish_ingredient',
      h,
      ingredient,
      'Synthetic ingredient',
      true,
      code(),
      JSON.stringify(
        options.ingredientState === null
          ? []
          : [declaration(target, options.ingredientState ?? 'ABSENT')],
      ),
      0,
      retry(),
    );
    const mealCode = options.mealCode ?? code();
    const id = await command(
      admin,
      'configure_meal',
      h,
      mealCode,
      true,
      0,
      retry(),
    );
    const revision = await command(
      admin,
      'publish_meal',
      h,
      id,
      'Synthetic meal',
      'SYNTHETIC_CATEGORY',
      'SYNTHETIC_TEXTURE',
      options.composition ?? true,
      options.complete ?? true,
      code(),
      [ingredientRevision],
      options.dietKeys ?? [diet],
      JSON.stringify(
        options.mealState === null
          ? []
          : [declaration(target, options.mealState ?? 'ABSENT')],
      ),
      0,
      retry(),
    );
    return { id, revision, ingredient, ingredientRevision, code: mealCode };
  }
  async function period(
    keyCode = code(),
    by: Member = departmentAdmin,
    deptKey = department,
    hospitalKey = h,
  ): Promise<Service> {
    const today = new Date();
    const date = today.toISOString().slice(0, 10);
    const next = new Date(
      Date.parse(date + 'T00:00:00Z') + 86400000,
    ).toISOString();
    const id = await command(
      by,
      'configure_period',
      hospitalKey,
      deptKey,
      new Date(date + 'T00:00:00Z'),
      keyCode,
      date + 'T00:00:00Z',
      next,
      true,
      0,
      retry(),
    );
    return { id, date, code: keyCode };
  }
  function publishOffer(
    p: Service,
    meal: Meal,
    cap = 5,
    expected = 0,
    active = true,
    by: Member = departmentAdmin,
    hospitalKey = h,
  ) {
    return command(
      by,
      'configure_offer',
      hospitalKey,
      p.id,
      meal.revision,
      cap,
      active,
      expected,
      retry(),
    );
  }
  async function create(
    p?: Person,
    meal = standard,
    offerKey = offer,
    portions = 2,
    source = 'PATIENT',
    who?: Member,
    keyValue = retry(),
    preference: string | null = null,
  ): Promise<Work> {
    const patient = p ?? (await person(true));
    const request = await command(
      who ?? (source === 'PATIENT' ? patient.self : nurse),
      'create_request',
      h,
      patient.patient,
      patient.encounter,
      offerKey,
      portions,
      preference,
      source,
      keyValue,
    );
    return { request, person: patient, offer: offerKey, meal, portions };
  }
  async function review(w: Work, approved = true, who: Member = reviewer) {
    return command(
      who,
      'review_request',
      h,
      w.request,
      approved,
      approved ? null : 'REVIEW_REQUIRED',
      await reqVersion(w.request),
      retry(),
    );
  }
  async function assign(w: Work, to = worker, by: Member = manager) {
    const assignment = await command(
      by,
      'assign_task',
      h,
      w.request,
      to.staff,
      false,
      await reqVersion(w.request),
      retry(),
    );
    await command(
      to,
      'respond_assignment',
      h,
      w.request,
      assignment,
      true,
      await reqVersion(w.request),
      retry(),
    );
    return assignment;
  }
  async function ready(
    p?: Person,
    meal = standard,
    offerKey = offer,
    portions = 2,
  ) {
    const w = await create(p, meal, offerKey, portions);
    await review(w);
    await assign(w);
    return w;
  }
  async function reserve(
    w: Work,
    expected?: number,
    keyValue = retry(),
    by: Member = worker,
  ) {
    return command(
      by,
      'reserve_portions',
      h,
      w.request,
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  async function prepare(
    w: Work,
    revision = w.meal.revision,
    portions = w.portions,
    expected?: number,
    by: Member = worker,
  ) {
    return command(
      by,
      'prepare_meal',
      h,
      w.request,
      revision,
      portions,
      expected ?? (await reqVersion(w.request)),
      retry(),
    );
  }
  async function prepared(w?: Work): Promise<Prepared> {
    const work = w ?? (await ready());
    await reserve(work);
    const preparation = await prepare(work);
    return { ...work, preparation };
  }
  async function verify(
    w: Prepared,
    approved = true,
    by: Member = reviewer,
    expected?: number,
  ) {
    return command(
      by,
      'verify_preparation',
      h,
      w.request,
      w.preparation,
      approved,
      approved ? null : 'INCORRECT_MEAL',
      expected ?? (await reqVersion(w.request)),
      retry(),
    );
  }
  async function issue(
    w: Prepared,
    roomKey = room,
    expected?: number,
    keyValue = retry(),
    by: Member = worker,
  ) {
    return command(
      by,
      'issue_meal',
      h,
      w.request,
      w.preparation,
      w.portions,
      roomKey,
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  async function issued(w?: Prepared): Promise<Issued> {
    const item = w ?? (await prepared());
    await verify(item);
    const result = await issue(item);
    return { ...item, issue: result };
  }
  async function deliver(
    w: Issued,
    roomKey = room,
    expected?: number,
    keyValue = retry(),
  ) {
    return command(
      worker,
      'record_delivery',
      h,
      w.request,
      w.issue,
      roomKey,
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  async function delivered(w?: Issued): Promise<Delivered> {
    const item = w ?? (await issued());
    return { ...item, delivery: await deliver(item) };
  }
  async function receive(
    w: Delivered,
    accepted = true,
    quantity = w.portions,
    by: Member = w.person.self,
    source = 'PATIENT',
    expected?: number,
    retryKey = retry(),
  ) {
    return command(
      by,
      'confirm_delivery',
      h,
      w.request,
      w.delivery,
      accepted,
      quantity,
      source,
      expected ?? (await reqVersion(w.request)),
      retryKey,
    );
  }
  async function complete(w: Work) {
    return command(
      manager,
      'complete_request',
      h,
      w.request,
      await reqVersion(w.request),
      retry(),
    );
  }
  async function cancel(w: Work, expected?: number, keyValue = retry()) {
    return command(
      w.person.self,
      'cancel_request',
      h,
      w.request,
      'PATIENT',
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  function capacity(offerKey = offer) {
    return read(worker, 'read_capacity', h, offerKey);
  }
  function view(w: Work, who: Member = worker) {
    return read(who, 'read_request', h, w.request);
  }

  async function seedPreviousDomains() {
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [h, code()],
    );
    const floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [h, building],
    );
    radiologyRoom = await key(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'RADIOLOGY') RETURNING id",
      [h, floor, code()],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
      [h, radiologyRoom, radiologyDepartment],
    );
    const imagingWorker = await actor(
      h,
      'RADIOLOGY_STAFF',
      radiologyDepartment,
    );
    const imagingReviewer = await actor(
      h,
      'RADIOLOGY_STAFF',
      radiologyDepartment,
    );
    const equipmentWorker = await actor(
      h,
      'MAINTENANCE_STAFF',
      radiologyDepartment,
    );
    const category = await equip(
      admin,
      'configure_category',
      h,
      'RADIOLOGY_EQUIPMENT',
      'Synthetic equipment category',
      true,
      0,
      retry(),
    );
    const revision = await equip(
      admin,
      'publish_checklist',
      h,
      category,
      JSON.stringify([
        {
          code: 'SYNTHETIC_CHECK',
          label: 'Synthetic checklist',
          mandatory: true,
        },
      ]),
      0,
      retry(),
    );
    legacyAsset = await equip(
      admin,
      'register_asset',
      h,
      category,
      code(),
      'Synthetic legacy asset',
      null,
      null,
      null,
      radiologyDepartment,
      retry(),
    );
    const hold = await equip(
      equipmentWorker,
      'reserve',
      h,
      legacyAsset,
      'INSPECTION',
      await assetVersion(legacyAsset),
      retry(),
    );
    const inspection = await equip(
      equipmentWorker,
      'record_inspection',
      h,
      legacyAsset,
      hold,
      revision,
      JSON.stringify({ SYNTHETIC_CHECK: 'PASS' }),
      await assetVersion(legacyAsset),
      retry(),
    );
    await equip(
      equipmentWorker,
      'release',
      h,
      legacyAsset,
      hold,
      await assetVersion(legacyAsset),
      retry(),
    );
    await equip(
      admin,
      'restore_service',
      h,
      legacyAsset,
      inspection,
      await assetVersion(legacyAsset),
      retry(),
    );
    await equip(
      admin,
      'relocate',
      h,
      legacyAsset,
      radiologyRoom,
      null,
      null,
      null,
      null,
      await assetVersion(legacyAsset),
      retry(),
    );
    const exam = await rad(
      admin,
      'configure_examination',
      h,
      radiologyDepartment,
      code(),
      true,
      0,
      retry(),
    );
    await rad(
      admin,
      'publish_examination',
      h,
      exam,
      'Synthetic legacy examination',
      'OTHER',
      60,
      'RADIOLOGY_EQUIPMENT',
      'IMAGING_SUPPORT',
      specialization,
      false,
      '[]',
      0,
      retry(),
    );
    const p = await person();
    const request = await rad(
      doctor,
      'create_request',
      h,
      p.patient,
      p.encounter,
      ward,
      radiologyDepartment,
      [exam],
      'NORMAL',
      retry(),
    );
    const item = await key(
      'SELECT id FROM hospitalflow_radiology.request_items WHERE request_id=$1',
      [request],
    );
    await rad(imagingReviewer, 'review_item', h, item, true, null, 0, retry());
    const assignment = await rad(
      imagingReviewer,
      'assign_operator',
      h,
      item,
      imagingWorker.staff,
      false,
      1,
      retry(),
    );
    await rad(
      imagingWorker,
      'respond_assignment',
      h,
      item,
      assignment,
      true,
      2,
      retry(),
    );
    const schedule = await rad(
      imagingReviewer,
      'schedule_exam',
      h,
      item,
      legacyAsset,
      radiologyRoom,
      new Date(Date.now() + 3600000).toISOString(),
      3,
      retry(),
    );
    legacySlot = await key(
      'SELECT reservation_id AS id FROM hospitalflow_radiology.schedules WHERE id=$1',
      [schedule],
    );
    legacyStudy = { request, item };

    const specimen = await lab(
      admin,
      'configure_specimen_type',
      h,
      code(),
      'Synthetic legacy specimen',
      true,
      0,
      retry(),
    );
    const test = await lab(
      admin,
      'configure_test',
      h,
      radiologyDepartment,
      code(),
      true,
      0,
      retry(),
    );
    await lab(
      admin,
      'publish_test_revision',
      h,
      test,
      'Synthetic legacy definition',
      specimen,
      specialization,
      null,
      null,
      JSON.stringify([
        {
          code: 'ENTRY',
          label: 'Synthetic entry',
          kind: 'TEXT',
          required: true,
        },
      ]),
      0,
      retry(),
    );
    const l = await lab(
      doctor,
      'create_order',
      h,
      p.patient,
      p.encounter,
      ward,
      radiologyDepartment,
      [test],
      retry(),
    );
    legacyLab = {
      request: l,
      item: await key(
        'SELECT id FROM hospitalflow_laboratory.order_items WHERE order_id=$1',
        [l],
      ),
    };
    const pharmacyWorker = await actor(h, 'PHARMACIST', otherDepartment);
    const pharma = (
      who: Member,
      action: string,
      signature: string,
      ...args: unknown[]
    ) => related(who, 'hospitalflow_pharmacy', action, signature, ...args);
    const unit = await pharma(
      admin,
      'configure_unit',
      'uuid,text,text,integer,uuid',
      h,
      code(),
      'Synthetic inventory unit',
      0,
      retry(),
    );
    const product = await pharma(
      admin,
      'configure_product',
      'uuid,text,uuid,boolean,integer,uuid',
      h,
      code(),
      unit,
      true,
      0,
      retry(),
    );
    const productRevision = await pharma(
      admin,
      'publish_product',
      'uuid,uuid,text,text,text,text,text,text,uuid,jsonb,integer,uuid',
      h,
      product,
      'Synthetic inventory product',
      'SYNTHETIC_FORM',
      'Synthetic strength',
      null,
      'FIXTURE',
      code(),
      specialization,
      '[]',
      0,
      retry(),
    );
    const location = await pharma(
      admin,
      'configure_location',
      'uuid,uuid,uuid,text,text,hospitalflow_pharmacy.location_kind,boolean,integer,uuid',
      h,
      otherDepartment,
      null,
      code(),
      'Synthetic pharmacy store',
      'ORDINARY',
      true,
      0,
      retry(),
    );
    const future = new Date(Date.now() + 30 * 86400000)
      .toISOString()
      .slice(0, 10);
    legacyStock = await pharma(
      pharmacyWorker,
      'register_batch',
      'uuid,uuid,uuid,text,date,text,uuid',
      h,
      otherDepartment,
      productRevision,
      code(),
      new Date(future + 'T00:00:00Z'),
      code(),
      retry(),
    );
    legacyTx = await pharma(
      pharmacyWorker,
      'receive_stock',
      'uuid,uuid,uuid,uuid,text,text,uuid',
      h,
      legacyStock,
      location,
      unit,
      '7',
      code(),
      retry(),
    );
    legacyPharmacyRequest = await pharma(
      doctor,
      'create_request',
      'uuid,uuid,uuid,uuid,uuid,jsonb,hospitalflow_workflow.priority,uuid',
      h,
      p.patient,
      p.encounter,
      ward,
      otherDepartment,
      JSON.stringify([{ productId: product, unitId: unit, quantity: '2' }]),
      'NORMAL',
      retry(),
    );
  }

  async function takeTemporaryJourney(p: Person) {
    const mode = await transport(
      admin,
      'configure_mode',
      h,
      'WALKING_ASSISTANCE',
      true,
      0,
      retry(),
    );
    const journey = await transport(
      doctor,
      'create_request',
      h,
      p.patient,
      p.encounter,
      p.location,
      otherRoom,
      null,
      mode,
      'TEMPORARY',
      'INTERNAL_SERVICE',
      null,
      retry(),
    );
    const assignment = await transport(
      transportManager,
      'assign_task',
      h,
      journey,
      porter.staff,
      false,
      0,
      retry(),
    );
    await transport(
      porter,
      'respond_assignment',
      h,
      journey,
      assignment,
      true,
      1,
      retry(),
    );
    const plan = await key(
      'SELECT id FROM hospitalflow_transport.plans WHERE request_id=$1',
      [journey],
    );
    await transport(nurse, 'confirm_pickup', h, journey, plan, 2, retry());
    await transport(porter, 'start_transport', h, journey, 3, retry());
    await transport(
      porter,
      'confirm_arrival',
      h,
      journey,
      plan,
      otherRoom,
      4,
      retry(),
    );
    return journey;
  }

  function snapshot() {
    return first(
      `SELECT
      (SELECT to_jsonb(a) FROM hospitalflow_equipment.assets a WHERE a.id=$1) AS asset,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM hospitalflow_equipment.reservations r WHERE r.asset_id=$1) AS reservations,
      (SELECT to_jsonb(s) FROM hospitalflow_radiology.request_items s WHERE s.id=$2) AS radiology,
      (SELECT to_jsonb(l) FROM hospitalflow_laboratory.order_items l WHERE l.id=$3) AS lab,
      (SELECT to_jsonb(x) FROM hospitalflow_pharmacy.stock_transactions x WHERE x.id=$4) AS pharmacy_transaction,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.line_number) FROM hospitalflow_pharmacy.stock_entries e WHERE e.transaction_id=$4) AS pharmacy_entries,
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY b.location_id) FROM hospitalflow_pharmacy.stock_balances b WHERE b.batch_id=$5) AS pharmacy_balance`,
      [legacyAsset, legacyStudy.item, legacyLab.item, legacyTx, legacyStock],
    );
  }

  beforeAll(async () => {
    const began = performance.now();
    fixture = await startPostgres('hospitalflow_p021007_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('pharmacy');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    db = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    h = await hospital('NUTRITION-A');
    foreign = await hospital('NUTRITION-B');
    ward = await dept(h);
    department = await dept(h);
    otherDepartment = await dept(h);
    radiologyDepartment = await dept(h);
    foreignDepartment = await dept(foreign);
    admin = await actor(h, 'HOSPITAL_ADMIN');
    foreignAdmin = await actor(foreign, 'HOSPITAL_ADMIN');
    departmentAdmin = await actor(h, 'DEPARTMENT_ADMIN', department);
    doctor = await actor(h, 'DOCTOR', ward);
    nurse = await actor(h, 'NURSE', ward);
    unrelated = await actor(h, 'DOCTOR', ward);
    manager = await actor(h, 'NUTRITION_STAFF', department);
    worker = await actor(h, 'NUTRITION_STAFF', department);
    reviewer = await actor(h, 'NUTRITION_STAFF', department);
    workerElsewhere = await actor(h, 'NUTRITION_STAFF', otherDepartment);
    foreignWorker = await actor(foreign, 'NUTRITION_STAFF', foreignDepartment);
    porter = await actor(h, 'TRANSPORT_STAFF', ward);
    transportManager = await actor(h, 'TRANSPORT_COORDINATOR', ward);
    specialization = await key(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,'SYNTHETIC_SCOPE','Synthetic nutrition authority') RETURNING id",
      [h],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
      [h, doctor.staff, specialization],
    );
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [h, code()],
    );
    const floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [h, building],
    );
    const newRoom = () =>
      key(
        "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'INPATIENT') RETURNING id",
        [h, floor, code()],
      );
    room = await newRoom();
    otherRoom = await newRoom();
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$4),($1,$3,$4)',
      [h, room, otherRoom, ward],
    );
    await seedPreviousDomains();
    staged = await history();
    legacySnapshot = await snapshot();
    const started = performance.now();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    const incremental = Math.round(performance.now() - started);
    deployed = await history();
    await command(admin, 'configure_policy', h, specialization, retry());
    diet = await command(
      admin,
      'configure_diet',
      h,
      'SYNTHETIC_DIET',
      'Synthetic diet definition',
      code(),
      retry(),
    );
    alternativeDiet = await command(
      admin,
      'configure_diet',
      h,
      'SYNTHETIC_ALTERNATIVE',
      'Synthetic alternative diet',
      code(),
      retry(),
    );
    allergen = await command(
      admin,
      'configure_allergen',
      h,
      'SYNTHETIC_ALLERGEN',
      'Synthetic allergen',
      code(),
      retry(),
    );
    secondAllergen = await command(
      admin,
      'configure_allergen',
      h,
      'SYNTHETIC_SECOND',
      'Synthetic second allergen',
      code(),
      retry(),
    );
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'P02.10.07 fixture setup: %d ms (incremental deploy: %d ms)',
        Math.round(performance.now() - began),
        incremental,
      );
  });

  beforeEach(async () => {
    service = await period();
    standard = await newMeal();
    offer = await publishOffer(service, standard);
  });

  afterAll(async () => {
    try {
      if (!fixtureClosed) await db?.onApplicationShutdown();
    } finally {
      if (!fixtureClosed) await fixture?.stop();
    }
  });

  it('preserves the fifteen installed migrations and exact Pharmacy, Laboratory, Radiology and Equipment records on incremental and repeat deploy', async () => {
    expect(staged).toHaveLength(15);
    expect(staged.at(-1)).toEqual({
      migration_name: pharmacyMigration,
      checksum:
        '856046922fc9a497f6bf3589c2bb5ac12711fbe5350f4f90576c0b3a8600d777',
    });
    expect(deployed).toHaveLength(42);
    expect(deployed.slice(0, 15)).toEqual(staged);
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
    for (const applied of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + applied.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        applied.checksum,
      );
    }
    expect(legacySnapshot).toMatchObject({
      reservations: expect.arrayContaining([
        expect.objectContaining({
          id: legacySlot,
          purpose: 'RADIOLOGY',
          confirmed_at: expect.any(String),
          released_at: null,
        }),
        expect.objectContaining({
          purpose: 'INSPECTION',
          released_at: expect.any(String),
        }),
      ]),
      radiology: { request_id: legacyStudy.request },
      lab: { order_id: legacyLab.request },
      pharmacy_transaction: { id: legacyTx, kind: 'RECEIPT' },
      pharmacy_entries: [
        { transaction_id: legacyTx, batch_id: legacyStock, signed_quantity: 7 },
      ],
      pharmacy_balance: [{ batch_id: legacyStock, on_hand: 7, reserved: 0 }],
    });
    expect(await snapshot()).toEqual(legacySnapshot);
    expect(
      (await runPrisma(fixture, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await history()).toEqual(deployed);
    expect(await snapshot()).toEqual(legacySnapshot);
  });

  it('NT-02 authorizes a recorded diet only in the exact active care context and retains nonoverlapping evidence', async () => {
    const p = await person();
    const wrong = await person();
    expect(await evaluate(p)).toBe('AUTHORIZATION_EXPIRED');
    for (const who of [p.self, nurse, unrelated, worker, admin])
      await expect(authorizeDiet(p, diet, 0, who)).rejects.toMatchObject(
        pgError(denied),
      );
    await expect(
      command(
        doctor,
        'authorize_diet',
        h,
        wrong.patient,
        p.encounter,
        diet,
        null,
        code(),
        0,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        doctor,
        'authorize_diet',
        foreign,
        p.patient,
        p.encounter,
        diet,
        null,
        code(),
        0,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    const authorized = await authorizeDiet(p);
    expect(await evaluate(p)).toBe('NO_KNOWN_CONFLICT');
    await expect(authorizeDiet(p, diet, 0)).rejects.toMatchObject(
      pgError(stale),
    );
    const next = await authorizeDiet(p, alternativeDiet, 1);
    expect(await evaluate(p)).toBe('CONFLICT');
    expect(
      await read(p.self, 'read_diets', h, p.patient, p.encounter, 20),
    ).toMatchObject([
      {
        authorization_id: next,
        revision: 2,
        prior_id: authorized,
        valid_until: null,
      },
      {
        authorization_id: authorized,
        revision: 1,
        superseded_at: expect.stringMatching(/Z$/),
      },
    ]);
    await expect(
      read(worker, 'read_diets', h, p.patient, p.encounter, 20),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      owner.query(
        'UPDATE hospitalflow_nutrition.dietary_authorizations SET diet_id=$2 WHERE id=$1',
        [authorized, alternativeDiet],
      ),
    ).rejects.toMatchObject({ code: invalid });
    await expect(
      owner.query(
        `INSERT INTO hospitalflow_nutrition.dietary_authorizations(hospital_id,patient_id,encounter_id,diet_id,revision,effective_from,supersedes_id,authorized_by_staff_id,source_reference)
        VALUES($1,$2,$3,$4,3,clock_timestamp(),$5,$6,'FIXTURE')`,
        [h, p.patient, p.encounter, diet, next, doctor.staff],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
  });

  it('denies a diet whose validity ends before service and forbids self-authorization by a dual-role clinician', async () => {
    const p = await person();
    const end = new Date(Date.now() + 3600000).toISOString();
    const start = new Date(Date.now() + 72 * 3600000);
    start.setUTCHours(12, 0, 0, 0);
    const date = start.toISOString().slice(0, 10);
    const id = await command(
      admin,
      'configure_period',
      h,
      department,
      new Date(date + 'T00:00:00Z'),
      code(),
      start.toISOString(),
      new Date(start.getTime() + 3600000).toISOString(),
      true,
      0,
      retry(),
    );
    const upcoming = await publishOffer(
      { id, date, code: 'SYNTHETIC' },
      standard,
    );
    await authorizeDiet(p, diet, 0, doctor, end);
    expect(await evaluate(p, upcoming)).toBe('AUTHORIZATION_EXPIRED');
    await expect(create(p, standard, upcoming)).rejects.toMatchObject(
      pgError(invalid),
    );
    const dual = await person(false, doctor);
    await expect(authorizeDiet(dual)).rejects.toMatchObject(pgError(denied));
  });

  it('preserves reported, verified, disputed and resolved evidence without letting another patient read or change it', async () => {
    const p = await person(true);
    const other = await person(true);
    const conflict = await newMeal({ ingredientState: 'CROSS_CONTACT' });
    const conflictOffer = await publishOffer(service, conflict);
    const keyValue = retry();
    const sensitivity = await report(p, allergen, 'PATIENT', p.self, keyValue);
    expect(await report(p, allergen, 'PATIENT', p.self, keyValue)).toBe(
      sensitivity,
    );
    expect(await evaluate(p, conflictOffer)).toBe('CONFLICT');
    expect(await evaluate(other, conflictOffer)).toBe('NO_KNOWN_CONFLICT');
    await expect(
      read(other.self, 'read_sensitivities', h, p.patient, p.encounter, 20),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      report(p, allergen, 'PATIENT', other.self),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        nurse,
        'decide_sensitivity',
        h,
        p.patient,
        p.encounter,
        sensitivity,
        'VERIFIED',
        code(),
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await command(
      doctor,
      'decide_sensitivity',
      h,
      p.patient,
      p.encounter,
      sensitivity,
      'VERIFIED',
      code(),
      1,
      retry(),
    );
    await report(p, allergen, 'CARE', nurse);
    expect(
      await read(p.self, 'read_sensitivities', h, p.patient, p.encounter, 20),
    ).toMatchObject([
      {
        sensitivity_id: sensitivity,
        evidence_status: 'REPORTED',
        current_status: 'VERIFIED',
        source: 'CARE',
        revision: 3,
      },
      { evidence_status: 'VERIFIED', current_status: 'VERIFIED', revision: 2 },
      { evidence_status: 'REPORTED', source: 'PATIENT', revision: 1 },
    ]);
    await command(
      doctor,
      'decide_sensitivity',
      h,
      p.patient,
      p.encounter,
      sensitivity,
      'DISPUTED',
      code(),
      3,
      retry(),
    );
    expect(await evaluate(p, conflictOffer)).toBe('REVIEW_REQUIRED');
    await command(
      doctor,
      'decide_sensitivity',
      h,
      p.patient,
      p.encounter,
      sensitivity,
      'RESOLVED',
      code(),
      4,
      retry(),
    );
    expect(await evaluate(p, conflictOffer)).toBe('NO_KNOWN_CONFLICT');
    expect(
      await read(p.self, 'read_sensitivities', h, p.patient, p.encounter, 20),
    ).toHaveLength(5);
  });

  it('blocks unresolved unidentified sensitivities and requires explicit absence for recorded allergies and intolerances', async () => {
    const p = await person(true);
    const unidentified = await report(
      p,
      null,
      'CARE',
      nurse,
      retry(),
      'INTOLERANCE',
    );
    expect(await evaluate(p)).toBe('REVIEW_REQUIRED');
    await expect(
      command(
        doctor,
        'decide_sensitivity',
        h,
        p.patient,
        p.encounter,
        unidentified,
        'VERIFIED',
        code(),
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await command(
      doctor,
      'decide_sensitivity',
      h,
      p.patient,
      p.encounter,
      unidentified,
      'RESOLVED',
      code(),
      1,
      retry(),
    );
    expect(await evaluate(p)).toBe('NO_KNOWN_CONFLICT');
    await report(p, allergen, 'CARE', nurse, retry(), 'INTOLERANCE');
    const missing = await newMeal({ ingredientState: null });
    const missingOffer = await publishOffer(service, missing);
    expect(await evaluate(p, missingOffer)).toBe('MISSING_INFORMATION');
    await expect(create(p, missing, missingOffer)).rejects.toMatchObject(
      pgError(invalid),
    );
    const unknown = await newMeal({ mealState: 'UNKNOWN' });
    expect(await evaluate(p, await publishOffer(service, unknown))).toBe(
      'MISSING_INFORMATION',
    );
    const declared = await newMeal({ ingredientState: 'POSSIBLE' });
    expect(await evaluate(p, await publishOffer(service, declared))).toBe(
      'CONFLICT',
    );
  });

  it('NT-01 publishes immutable composition and restricts stale, unauthorized and foreign catalog changes', async () => {
    const p = await person(true);
    const readOffer = async () =>
      (
        await read(
          p.self,
          'read_catalog',
          h,
          department,
          new Date(service.date + 'T00:00:00Z'),
          100,
        )
      ).filter((row) => row.offer_id === offer);
    expect(await readOffer()).toMatchObject([
      {
        offer_id: offer,
        meal_revision_id: standard.revision,
        declared_capacity: 5,
        available_portions: 5,
      },
    ]);
    const original = await read(p.self, 'read_meal', h, standard.revision);
    expect(original).toMatchObject([
      {
        ingredients: [
          {
            id: standard.ingredientRevision,
            allergens: [{ allergenId: allergen, declaration: 'ABSENT' }],
          },
        ],
      },
    ]);
    await expect(
      command(worker, 'configure_ingredient', h, code(), retry()),
    ).rejects.toMatchObject(pgError(denied));
    const foreignIngredient = await command(
      foreignAdmin,
      'configure_ingredient',
      foreign,
      code(),
      retry(),
    );
    const foreignRevision = await command(
      foreignAdmin,
      'publish_ingredient',
      foreign,
      foreignIngredient,
      'Synthetic outside ingredient',
      true,
      code(),
      '[]',
      0,
      retry(),
    );
    await expect(
      command(
        admin,
        'publish_meal',
        h,
        standard.id,
        'Synthetic alternate',
        'SYNTHETIC_CATEGORY',
        'SYNTHETIC_TEXTURE',
        true,
        true,
        code(),
        [foreignRevision],
        [diet],
        '[]',
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      owner.query(
        "INSERT INTO hospitalflow_nutrition.meal_allergens(hospital_id,meal_revision_id,allergen_id,declaration,source_reference) VALUES($1,$2,$3,'ABSENT','FIXTURE')",
        [h, standard.revision, secondAllergen],
      ),
    ).rejects.toMatchObject({ code: invalid });
    const latest = await command(
      admin,
      'publish_ingredient',
      h,
      standard.ingredient,
      'Synthetic updated ingredient',
      true,
      code(),
      JSON.stringify([declaration(allergen, 'PRESENT')]),
      1,
      retry(),
    );
    expect(await evaluate(p)).toBe('REVIEW_REQUIRED');
    const updated = await command(
      admin,
      'publish_meal',
      h,
      standard.id,
      'Synthetic new revision',
      'SYNTHETIC_CATEGORY',
      'SYNTHETIC_TEXTURE',
      true,
      true,
      code(),
      [latest],
      [diet],
      JSON.stringify([declaration(allergen, 'PRESENT')]),
      1,
      retry(),
    );
    await publishOffer(service, { ...standard, revision: updated }, 6, 1);
    expect(await read(p.self, 'read_meal', h, standard.revision)).toEqual(
      original,
    );
    expect(await readOffer()).toMatchObject([
      {
        offer_id: offer,
        meal_revision_id: updated,
        offer_version: 2,
        declared_capacity: 6,
      },
    ]);
    await command(admin, 'configure_meal', h, standard.code, false, 2, retry());
    expect(await evaluate(p)).toBe('UNAVAILABLE');
    await expect(create(p)).rejects.toMatchObject(pgError(invalid));
  });

  it('uses explicit hospital-local service dates, validates DST gaps and serializes folded instants in UTC', async () => {
    await owner.query(
      "UPDATE hospitalflow.hospitals SET timezone='Europe/Berlin' WHERE id=$1",
      [h],
    );
    try {
      const year = new Date().getUTCFullYear() + 1;
      const lastSunday = (month: number) => {
        const last = new Date(Date.UTC(year, month, 0));
        last.setUTCDate(last.getUTCDate() - last.getUTCDay());
        return last.toISOString().slice(0, 10);
      };
      const spring = lastSunday(3),
        autumn = lastSunday(10),
        periodCode = code();
      const opening = autumn + 'T02:15:00+02:00',
        closing = autumn + 'T02:45:00+01:00';
      await expect(
        command(
          admin,
          'configure_period',
          h,
          department,
          new Date(spring + 'T00:00:00Z'),
          code(),
          spring + 'T02:15:00+01:00',
          spring + 'T04:00:00+02:00',
          true,
          0,
          retry(),
        ),
      ).rejects.toMatchObject(pgError('22007'));
      await expect(
        command(
          admin,
          'configure_period',
          h,
          department,
          new Date(autumn + 'T00:00:00Z'),
          periodCode,
          closing,
          opening,
          true,
          0,
          retry(),
        ),
      ).rejects.toMatchObject(pgError(invalid));
      const id = await command(
        admin,
        'configure_period',
        h,
        department,
        new Date(autumn + 'T00:00:00Z'),
        periodCode,
        opening,
        closing,
        true,
        0,
        retry(),
      );
      const offered = await publishOffer(
        { id, date: autumn, code: periodCode },
        standard,
      );
      await expect(
        command(
          admin,
          'configure_period',
          h,
          department,
          new Date(autumn + 'T00:00:00Z'),
          periodCode,
          opening,
          autumn + 'T02:55:00+01:00',
          true,
          0,
          retry(),
        ),
      ).rejects.toMatchObject(pgError(invalid));
      expect(
        await read(
          admin,
          'read_catalog',
          h,
          department,
          new Date(autumn + 'T00:00:00Z'),
          20,
        ),
      ).toMatchObject([
        {
          offer_id: offered,
          opens_at: autumn + 'T00:15:00.000Z',
          closes_at: autumn + 'T01:45:00.000Z',
        },
      ]);
      expect(
        await command(
          admin,
          'configure_period',
          h,
          department,
          new Date(autumn + 'T00:00:00Z'),
          periodCode,
          opening,
          closing,
          false,
          0,
          retry(),
        ),
      ).toBe(id);
      expect(
        await read(
          admin,
          'read_catalog',
          h,
          department,
          new Date(autumn + 'T00:00:00Z'),
          20,
        ),
      ).toEqual([]);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET timezone='UTC' WHERE id=$1",
        [h],
      );
    }
  });

  it('NT-03 and NT-04 apply self-service and assisted authorization, refuse invalid quantities, and serialize duplicate requests', async () => {
    const p = await person(true);
    const other = await person(true);
    await expect(
      create(p, standard, offer, 1, 'PATIENT', other.self),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      create(p, standard, offer, 1, 'CARE', unrelated),
    ).rejects.toMatchObject(pgError(denied));
    await expect(create(p, standard, offer, 0)).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(create(p, standard, offer, -1)).rejects.toMatchObject(
      pgError(invalid),
    );
    const idempotency = retry();
    const [first, second] = await Promise.all([
      create(p, standard, offer, 2, 'PATIENT', p.self, idempotency),
      create(p, standard, offer, 2, 'PATIENT', p.self, idempotency),
    ]);
    expect(first.request).toBe(second.request);
    await expect(
      create(p, standard, offer, 3, 'PATIENT', p.self, idempotency),
    ).rejects.toMatchObject(pgError(duplicate));
    await expect(create(p)).rejects.toMatchObject(pgError(duplicate));
    const races = await Promise.allSettled([
      create(other),
      create(other, standard, offer, 2, 'CARE', nurse),
    ]);
    expect(races.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(races.find((r) => r.status === 'rejected')).toMatchObject({
      reason: pgError(duplicate),
    });
    const assisted = await create(
      await person(true),
      standard,
      offer,
      1,
      'CARE',
      nurse,
    );
    expect(await firstRow(assisted.request)).toEqual({
      requester_source: 'CARE',
      requester_staff_id: nurse.staff,
    });
  });

  function firstRow(request: string) {
    return first(
      'SELECT requester_source,requester_staff_id FROM hospitalflow_nutrition.requests WHERE id=$1',
      [request],
    );
  }

  it('NT-02 and NT-04 enforce specific restrictions and keep preferences separate from clinical eligibility', async () => {
    const p = await person(true);
    const pref = await command(
      p.self,
      'record_preference',
      h,
      p.patient,
      p.encounter,
      standard.id,
      'PREFER',
      retry(),
    );
    const ingredientHold = await restriction(p, 'INGREDIENT', {
      ingredient: standard.ingredient,
    });
    expect(await evaluate(p)).toBe('CONFLICT');
    await expect(
      create(p, standard, offer, 2, 'PATIENT', p.self, retry(), pref),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        nurse,
        'revoke_restriction',
        h,
        p.patient,
        p.encounter,
        ingredientHold,
        code(),
        await contextVersion(p),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    const oralHold = await restriction(p, 'ORAL_HOLD', {
      prior: ingredientHold,
    });
    expect(await evaluate(p)).toBe('CONFLICT');
    expect(
      await read(p.self, 'read_restrictions', h, p.patient, p.encounter, 20),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          restriction_id: ingredientHold,
          revoked_at: expect.stringMatching(/Z$/),
        }),
        expect.objectContaining({
          restriction_id: oralHold,
          prior_id: ingredientHold,
          kind: 'ORAL_HOLD',
        }),
      ]),
    );
    await command(
      doctor,
      'revoke_restriction',
      h,
      p.patient,
      p.encounter,
      oralHold,
      code(),
      await contextVersion(p),
      retry(),
    );
    expect(await evaluate(p)).toBe('NO_KNOWN_CONFLICT');
    const w = await create(
      p,
      standard,
      offer,
      2,
      'PATIENT',
      p.self,
      retry(),
      pref,
    );
    expect(await view(w, p.self)).toMatchObject([
      { eligibility: 'NO_KNOWN_CONFLICT', request_status: 'OPEN' },
    ]);
  });

  it('NT-05 limits assignment to active local staff and requires explicit acceptance before allocations', async () => {
    const w = await create();
    await expect(
      command(
        manager,
        'assign_task',
        h,
        w.request,
        worker.staff,
        false,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await review(w);
    for (const target of [manager, workerElsewhere, foreignWorker])
      await expect(
        command(
          manager,
          'assign_task',
          h,
          w.request,
          target.staff,
          false,
          1,
          retry(),
        ),
      ).rejects.toMatchObject(pgError(denied));
    const inactive = await actor(h, 'NUTRITION_STAFF', department);
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [inactive.staff],
    );
    await expect(
      command(
        manager,
        'assign_task',
        h,
        w.request,
        inactive.staff,
        false,
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    const assignment = await command(
      manager,
      'assign_task',
      h,
      w.request,
      worker.staff,
      false,
      1,
      retry(),
    );
    await expect(reserve(w)).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        reviewer,
        'respond_assignment',
        h,
        w.request,
        assignment,
        true,
        2,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await command(
      worker,
      'respond_assignment',
      h,
      w.request,
      assignment,
      true,
      2,
      retry(),
    );
    await expect(
      reserve(w, undefined, retry(), reviewer),
    ).rejects.toMatchObject(pgError(denied));
    await reserve(w);
    expect(await view(w)).toMatchObject([
      { task_status: 'ACCEPTED', portion_status: 'HELD' },
    ]);
    await expect(
      owner.query(
        'UPDATE hospitalflow_nutrition.menu_offers SET committed=0 WHERE id=$1',
        [offer],
      ),
    ).rejects.toMatchObject({ code: invalid });
    expect(await capacity()).toMatchObject([
      { capacity: 5, committed: 2, consistent: true },
    ]);
  });

  it('prevents concurrent over-reservation and validates release replay and bounded capacity', async () => {
    const [a, b] = await Promise.all([
      ready(undefined, standard, offer, 4),
      ready(undefined, standard, offer, 3),
    ]);
    const results = await Promise.allSettled([reserve(a), reserve(b)]);
    const winner = results[0].status === 'fulfilled' ? a : b;
    const loser = winner === a ? b : a;
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: pgError(invalid),
    });
    expect(await capacity()).toMatchObject([
      {
        capacity: 5,
        committed: winner.portions,
        historical_commitments: BigInt(winner.portions),
        consistent: true,
      },
    ]);
    await expect(
      publishOffer(service, standard, winner.portions - 1, 1),
    ).rejects.toMatchObject(pgError(invalid));
    const releaseKey = retry();
    const previous = await reqVersion(winner.request);
    const freed = await command(
      worker,
      'release_portions',
      h,
      winner.request,
      previous,
      releaseKey,
    );
    expect(
      await command(
        worker,
        'release_portions',
        h,
        winner.request,
        previous,
        releaseKey,
      ),
    ).toBe(freed);
    expect(await capacity()).toMatchObject([
      { capacity: 5, committed: 0, consistent: true },
    ]);
    await reserve(loser);
    await expect(reserve(loser)).rejects.toMatchObject(pgError(duplicate));
    expect(await capacity()).toMatchObject([
      { committed: loser.portions, consistent: true },
    ]);
  });

  it('serializes a capacity reduction against allocation and preserves every earlier schedule revision', async () => {
    const w = await ready(undefined, standard, offer, 4);
    const [changed, held] = await Promise.allSettled([
      publishOffer(service, standard, 3, 1),
      reserve(w),
    ]);
    if (held.status === 'fulfilled') {
      expect(changed).toMatchObject({
        status: 'rejected',
        reason: pgError(invalid),
      });
      expect(await capacity()).toMatchObject([
        { capacity: 5, committed: 4, version: 1, consistent: true },
      ]);
      await command(
        worker,
        'release_portions',
        h,
        w.request,
        await reqVersion(w.request),
        retry(),
      );
      await publishOffer(service, standard, 3, 1);
    } else {
      expect(held.reason).toMatchObject(pgError(invalid));
      expect(changed.status).toBe('fulfilled');
    }
    expect(
      (
        await owner.query(
          'SELECT revision,declared_capacity FROM hospitalflow_nutrition.menu_revisions WHERE offer_id=$1 ORDER BY revision',
          [offer],
        )
      ).rows,
    ).toEqual([
      { revision: 1, declared_capacity: 5 },
      { revision: 2, declared_capacity: 3 },
    ]);
    expect(await capacity()).toMatchObject([
      { capacity: 3, committed: 0, version: 2, consistent: true },
    ]);
  });

  it('NT-11 preserves existing holds on failed changes and requires a new review and reservation after a successful amendment', async () => {
    const w = await ready();
    const originalHolding = await reserve(w);
    const alternative = await newMeal();
    const alternateOffer = await publishOffer(service, alternative, 1);
    const expected = await reqVersion(w.request);
    const change = (qty: number, version = expected) =>
      command(
        w.person.self,
        'modify_request',
        h,
        w.request,
        alternateOffer,
        qty,
        null,
        'PATIENT',
        version,
        retry(),
      );
    await expect(change(2)).rejects.toMatchObject(pgError(invalid));
    expect(await view(w)).toMatchObject([
      {
        reservation_id: originalHolding,
        selection_revision: 1,
        portion_status: 'HELD',
        version: expected,
      },
    ]);
    expect(await capacity(offer)).toMatchObject([{ committed: 2 }]);
    expect(await capacity(alternateOffer)).toMatchObject([{ committed: 0 }]);
    await publishOffer(service, alternative, 4, 1);
    await change(2);
    expect(await capacity(offer)).toMatchObject([
      { committed: 0, consistent: true },
    ]);
    expect(await view(w)).toMatchObject([
      {
        selection_revision: 2,
        meal_revision_id: alternative.revision,
        review_approved: null,
        reservation_id: null,
      },
    ]);
    await expect(reserve(w)).rejects.toMatchObject(pgError(invalid));
    await review(w);
    await reserve(w);
    expect(await capacity(alternateOffer)).toMatchObject([
      { committed: 2, consistent: true },
    ]);
    await expect(change(2)).rejects.toMatchObject(pgError(stale));
    await cancel(w);
    expect(await capacity(alternateOffer)).toMatchObject([
      { committed: 0, consistent: true },
    ]);
    expect(await view(w)).toMatchObject([{ request_status: 'CANCELLED' }]);
    expect((await create(w.person)).request).not.toBe(w.request);
  });

  it('NT-06 and NT-07 require exact preparation, independent decisions and a new proof after rejection', async () => {
    const w = await ready();
    await expect(prepare(w)).rejects.toMatchObject(pgError(invalid));
    await reserve(w);
    await expect(prepare(w, retry())).rejects.toMatchObject(pgError(invalid));
    await expect(prepare(w, w.meal.revision, 1)).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(
      prepare(w, w.meal.revision, 2, undefined, reviewer),
    ).rejects.toMatchObject(pgError(denied));
    const p = { ...w, preparation: await prepare(w) };
    await expect(issue(p)).rejects.toMatchObject(pgError(invalid));
    await expect(verify(p, true, worker)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(verify(p, true, nurse)).rejects.toMatchObject(pgError(denied));
    await verify(p, false);
    await expect(issue(p)).rejects.toMatchObject(pgError(invalid));
    const corrected = { ...w, preparation: await prepare(w) };
    expect(corrected.preparation).not.toBe(p.preparation);
    await expect(verify(p)).rejects.toMatchObject(pgError(invalid));
    await expect(issue(corrected)).rejects.toMatchObject(pgError(invalid));
    await verify(corrected);
    expect(await view(corrected)).toMatchObject([
      {
        preparation_id: corrected.preparation,
        preparation_approved: true,
        verification_current: true,
      },
    ]);
    const historyRows = await read(
      worker,
      'read_history',
      h,
      w.request,
      100,
      0,
    );
    expect(historyRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event_type: 'nutrition.meal.rejected',
          resource_id: p.preparation,
        }),
        expect.objectContaining({
          event_type: 'nutrition.meal.verified',
          resource_id: corrected.preparation,
        }),
      ]),
    );
  });

  it('serializes verification and a competing amendment without replacing the prepared selection', async () => {
    const p = await prepared();
    const replacement = await newMeal();
    const replacementOffer = await publishOffer(service, replacement);
    const expected = await reqVersion(p.request);
    const [verified, changed] = await Promise.allSettled([
      verify(p, true, reviewer, expected),
      command(
        p.person.self,
        'modify_request',
        h,
        p.request,
        replacementOffer,
        2,
        null,
        'PATIENT',
        expected,
        retry(),
      ),
    ]);
    expect(verified.status).toBe('fulfilled');
    expect(changed).toMatchObject({
      status: 'rejected',
      reason: pgError(/^(40001|23514)$/),
    });
    expect(await view(p)).toMatchObject([
      {
        preparation_id: p.preparation,
        meal_revision_id: standard.revision,
        verification_current: true,
      },
    ]);
    expect(await capacity(replacementOffer)).toMatchObject([
      { committed: 0, consistent: true },
    ]);
  });

  it('keeps a newly restricted reservation on record and blocks preparation without taking the portions back', async () => {
    const dangerous = await newMeal({ mealState: 'CROSS_CONTACT' });
    const keyValue = await publishOffer(service, dangerous);
    const w = await ready(undefined, dangerous, keyValue);
    await reserve(w);
    await report(w.person);
    await expect(prepare(w)).rejects.toMatchObject(pgError(invalid));
    expect(await view(w)).toMatchObject([
      { eligibility: 'CONFLICT', portion_status: 'HELD', preparation_id: null },
    ]);
    expect(await capacity(w.offer)).toMatchObject([
      { committed: 2, consistent: true },
    ]);
    const pending = await read(worker, 'read_history', h, w.request, 40, 0);
    expect(pending).toContainEqual(
      expect.objectContaining({
        event_type: 'nutrition.request.context_changed',
      }),
    );
    await cancel(w);
    expect(await capacity(w.offer)).toMatchObject([
      { committed: 0, consistent: true },
    ]);
  });

  it('P02.12 registers a linked patient and closes the same encounter only after nursing review, lab disposition and nutrition custody are resolved', async () => {
    const registrar = await actor(h, 'RECEPTIONIST', ward);
    const self = await member(h, 'PATIENT');
    const head = await actor(h, 'HEAD_NURSE', ward);
    const labStaff = await actor(h, 'LABORATORY_STAFF', radiologyDepartment);
    const patientCode = code();
    const patient = await related(
      registrar,
      'hospitalflow_care',
      'register_patient',
      'uuid,text',
      h,
      patientCode,
    );
    const identitySync = await fixture.connect(roles.sync);
    expect(
      (
        await identitySync.query(
          'SELECT hospitalflow_care.verify_patient($1,$2) AS verified',
          [h, patient],
        )
      ).rows,
    ).toEqual([{ verified: true }]);
    expect(
      (
        await identitySync.query(
          'SELECT hospitalflow_care.set_patient_account($1,$2,$3,true) AS linked',
          [h, patient, self.profile],
        )
      ).rows,
    ).toEqual([{ linked: true }]);
    const encounter = await related(
      registrar,
      'hospitalflow_care',
      'register_encounter',
      'uuid,uuid,text,hospitalflow_care.encounter_type',
      h,
      patient,
      code(),
      'INPATIENT',
    );
    for (const [assigned, duty] of [
      [doctor, 'PHYSICIAN'],
      [nurse, 'NURSE'],
      [head, 'NURSE'],
    ] as const) {
      await related(
        registrar,
        'hospitalflow_care',
        'set_team_assignment',
        'uuid,uuid,uuid,hospitalflow_care.care_team_kind,boolean',
        h,
        encounter,
        assigned.staff,
        duty,
        true,
      );
    }

    const transition = (status: string) =>
      db.transactionAs(
        doctor,
        (tx) => tx.$executeRaw`
      SELECT hospitalflow_care.transition_encounter(${h}::uuid,${encounter}::uuid,${status}::hospitalflow_care.encounter_status)`,
      );
    await transition('ACTIVE');
    const bed = await key(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [h, room, code()],
    );
    const location = await related(
      doctor,
      'hospitalflow_care',
      'move_encounter',
      'uuid,uuid,uuid,uuid,uuid,uuid,uuid',
      h,
      encounter,
      ward,
      null,
      room,
      bed,
      null,
    );
    const p = { patient, encounter, self, location };
    async function taskVersion(task: string) {
      return (
        await first<{ version: number }>(
          'SELECT version FROM hospitalflow_workflow.tasks WHERE id=$1',
          [task],
        )
      ).version;
    }
    async function workflowVersion(request: string) {
      return (
        await first<{ version: number }>(
          'SELECT version FROM hospitalflow_workflow.service_requests WHERE id=$1',
          [request],
        )
      ).version;
    }

    const requestKey = retry();
    const request = () =>
      related(
        self,
        'hospitalflow_workflow',
        'create_request',
        'uuid,text,uuid,uuid,uuid,uuid,uuid,uuid',
        h,
        'PATIENT_ASSISTANCE',
        patient,
        encounter,
        null,
        null,
        null,
        requestKey,
      );
    const nursingRequest = await request();
    expect(await request()).toBe(nursingRequest);
    const task = await related(
      head,
      'hospitalflow_workflow',
      'create_task',
      'uuid,uuid,text,uuid,boolean,boolean,integer,uuid',
      h,
      nursingRequest,
      'NURSING',
      null,
      true,
      false,
      await workflowVersion(nursingRequest),
      retry(),
    );
    const offerId = await related(
      head,
      'hospitalflow_workflow',
      'assign_task',
      'uuid,uuid,uuid,boolean,integer,uuid',
      h,
      task,
      nurse.staff,
      false,
      await taskVersion(task),
      retry(),
    );
    const step = async (who: Member, taskId: string, action: string) =>
      related(
        who,
        'hospitalflow_workflow',
        'advance_task',
        'uuid,uuid,text,integer,uuid',
        h,
        taskId,
        action,
        await taskVersion(taskId),
        retry(),
      );
    const accept = async (who: Member, taskId: string, assignmentId: string) =>
      related(
        who,
        'hospitalflow_workflow',
        'respond_assignment',
        'uuid,uuid,boolean,integer,uuid',
        h,
        assignmentId,
        true,
        await taskVersion(taskId),
        retry(),
      );
    await accept(nurse, task, offerId);
    await step(nurse, task, 'START');
    const reviewKey = await related(
      nurse,
      'hospitalflow_coordination',
      'escalate_to_doctor',
      'uuid,uuid,uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid',
      h,
      task,
      doctor.staff,
      ward,
      'ASSISTANCE',
      await taskVersion(task),
      retry(),
    );
    const reviewIds = await first<{ task: string; offer: string }>(
      `SELECT c.doctor_task_id AS task,a.id AS offer
      FROM hospitalflow_coordination.reviews c JOIN hospitalflow_workflow.task_assignments a ON a.task_id=c.doctor_task_id WHERE c.id=$1`,
      [reviewKey],
    );
    await accept(doctor, reviewIds.task, reviewIds.offer);
    await step(doctor, reviewIds.task, 'START');
    const response = await related(
      doctor,
      'hospitalflow_coordination',
      'submit_response',
      'uuid,uuid,hospitalflow_coordination.response_outcome,integer,uuid',
      h,
      reviewKey,
      'REVIEW_COMPLETED',
      await taskVersion(reviewIds.task),
      retry(),
    );
    await expect(
      step(doctor, reviewIds.task, 'COMPLETE'),
    ).rejects.toMatchObject(pgError(invalid));
    await related(
      nurse,
      'hospitalflow_coordination',
      'acknowledge_response',
      'uuid,uuid,integer,uuid',
      h,
      response,
      await taskVersion(task),
      retry(),
    );
    await step(doctor, reviewIds.task, 'COMPLETE');
    await related(
      nurse,
      'hospitalflow_coordination',
      'resolve_review',
      'uuid,uuid,integer,uuid',
      h,
      reviewKey,
      await taskVersion(task),
      retry(),
    );
    await step(nurse, task, 'COMPLETE');
    await related(
      head,
      'hospitalflow_workflow',
      'finish_request',
      'uuid,uuid,boolean,integer,uuid',
      h,
      nursingRequest,
      false,
      await workflowVersion(nursingRequest),
      retry(),
    );

    const definition = await key(
      'SELECT test_id AS id FROM hospitalflow_laboratory.order_items WHERE id=$1',
      [legacyLab.item],
    );
    const order = await lab(
      doctor,
      'create_order',
      h,
      patient,
      encounter,
      ward,
      radiologyDepartment,
      [definition],
      retry(),
    );
    const labItem = await first<{ id: string; task_id: string }>(
      'SELECT id,task_id FROM hospitalflow_laboratory.order_items WHERE order_id=$1',
      [order],
    );
    await expect(
      step(doctor, labItem.task_id, 'COMPLETE'),
    ).rejects.toMatchObject(pgError(/^(42501|23514)$/));
    const labVersion = async () =>
      (
        await first<{ version: number }>(
          'SELECT version FROM hospitalflow_laboratory.orders WHERE id=$1',
          [order],
        )
      ).version;
    await related(
      doctor,
      'hospitalflow_laboratory',
      'cancel_item',
      'uuid,uuid,hospitalflow_laboratory.cancellation_reason,integer,uuid',
      h,
      labItem.id,
      'ORDERING_REVIEW',
      await labVersion(),
      retry(),
    );
    await related(
      labStaff,
      'hospitalflow_laboratory',
      'close_order',
      'uuid,uuid,integer,uuid',
      h,
      order,
      await labVersion(),
      retry(),
    );

    await authorizeDiet(p);
    const meal = await newMeal();
    const menu = await publishOffer(service, meal);
    const w = await delivered(
      await issued(await prepared(await ready(p, meal, menu))),
    );
    await expect(complete(w)).rejects.toMatchObject(pgError(invalid));
    await expect(
      db.transactionAs(doctor, async (tx) => {
        await tx.$queryRaw`SELECT hospitalflow_care.move_encounter(${h}::uuid,${encounter}::uuid,NULL,NULL,NULL,NULL,${location}::uuid)`;
        await tx.$executeRaw`SELECT hospitalflow_care.transition_encounter(${h}::uuid,${encounter}::uuid,'COMPLETED')`;
      }),
    ).rejects.toMatchObject(pgError(invalid));
    expect(
      await first(
        'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
        [location],
      ),
    ).toEqual({ bed_id: bed, ended_at: null });
    await receive(w);
    await complete(w);
    await related(
      doctor,
      'hospitalflow_care',
      'move_encounter',
      'uuid,uuid,uuid,uuid,uuid,uuid,uuid',
      h,
      encounter,
      null,
      null,
      null,
      null,
      location,
    );
    await transition('COMPLETED');
    expect(
      await first(
        `SELECT e.status,e.patient_id,(l.ended_at IS NOT NULL) AS bed_released,
      (SELECT count(*)::int FROM hospitalflow_care.care_team_assignments t WHERE t.encounter_id=e.id AND t.ended_at IS NULL) AS active_team,
      (SELECT count(*)::int FROM hospitalflow_care.patients p WHERE p.hospital_id=e.hospital_id AND p.record_code=$3) AS patient_count
      FROM hospitalflow_care.encounters e JOIN hospitalflow_care.encounter_locations l ON l.id=$2 WHERE e.id=$1`,
        [encounter, location, patientCode],
      ),
    ).toEqual({
      status: 'COMPLETED',
      patient_id: patient,
      bed_released: true,
      active_team: 0,
      patient_count: 1,
    });
    const domainHistory = await owner.query(
      `SELECT id,status::text,patient_id,encounter_id FROM hospitalflow_workflow.service_requests
      WHERE id=ANY($1::uuid[]) ORDER BY status,id`,
      [[nursingRequest, order, w.request]],
    );
    expect(domainHistory.rows).toEqual(
      expect.arrayContaining([
        {
          id: nursingRequest,
          status: 'COMPLETED',
          patient_id: patient,
          encounter_id: encounter,
        },
        {
          id: order,
          status: 'CANCELLED',
          patient_id: patient,
          encounter_id: encounter,
        },
        {
          id: w.request,
          status: 'COMPLETED',
          patient_id: patient,
          encounter_id: encounter,
        },
      ]),
    );
  });

  it('P02.11 routes a Nutrition context change to the assigned care team without exposing dietary evidence', async () => {
    const meal = await newMeal({ mealState: 'CROSS_CONTACT' });
    const offerKey = await publishOffer(service, meal);
    const w = await ready(undefined, meal, offerKey);
    await reserve(w);
    await report(w.person);
    const eventKey = await key(
      "SELECT id FROM hospitalflow_workflow.workflow_events WHERE request_id=$1 AND event_type='nutrition.request.context_changed' ORDER BY created_at DESC,id DESC LIMIT 1",
      [w.request],
    );
    const workerConnection = await fixture.connect(roles.notificationWorker);
    const app = <T>(who: Member, sql: Prisma.Sql) =>
      db.transactionAs(who, (tx) => tx.$queryRaw<T[]>(sql));
    try {
      await app(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_worker(${h}::uuid,true,0,${retry()}::uuid)`,
      );
      const contract = await key(
        "SELECT id FROM hospitalflow_communication.event_contracts WHERE event_type='nutrition.request.context_changed'",
      );
      const template = await scalar(
        admin,
        Prisma.sql`hospitalflow_communication.configure_template(
        ${h}::uuid,'NUTRITION_NOTICE','REVIEW_REQUESTED','SQ',0,${retry()}::uuid)`,
      );
      const policy = await scalar(
        admin,
        Prisma.sql`hospitalflow_communication.configure_policy(${h}::uuid,${contract}::uuid,${retry()}::uuid)`,
      );
      await app(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.publish_policy(${h}::uuid,${policy}::uuid,${template}::uuid,
        true,'NORMAL',false,NULL,false,ARRAY['IN_APP']::hospitalflow_communication.notice_channel[],3,10,0,${retry()}::uuid)`,
      );
      expect(
        (
          await workerConnection.query(
            'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
            [h, eventKey],
          )
        ).rows,
      ).toMatchObject([{ outcome: 'MATERIALIZED', recipient_count: 2 }]);
      const inbox = (who: Member) =>
        app<{ value: Record<string, unknown> }>(
          who,
          Prisma.sql`SELECT
        hospitalflow_communication.list_inbox(${h}::uuid,'CLINICAL',NULL,false,NULL,NULL,10) AS value`,
        );
      const [{ value: notice }] = await inbox(nurse);
      expect(notice).toMatchObject({
        requestId: w.request,
        resourceId: w.request,
        category: 'CLINICAL',
      });
      expect(Object.keys(notice).sort()).toEqual([
        'body',
        'category',
        'createdAt',
        'escalation',
        'priority',
        'recipientId',
        'requestId',
        'resourceId',
        'title',
      ]);
      expect(await inbox(w.person.self)).toEqual([]);
      expect(await inbox(unrelated)).toEqual([]);
      expect(await capacity(w.offer)).toMatchObject([
        { committed: 2, consistent: true },
      ]);
      await cancel(w);
    } finally {
      await workerConnection.end();
    }
  });

  it('invalidates previously approved authorization and preserves prepared portions after a new restriction or its clearance', async () => {
    const w = await prepared();
    await verify(w);
    const hold = await restriction(w.person);
    expect(await view(w)).toMatchObject([
      {
        preparation_id: w.preparation,
        preparation_approved: true,
        verification_current: false,
        eligibility: 'CONFLICT',
      },
    ]);
    await expect(issue(w)).rejects.toMatchObject(pgError(invalid));
    await command(
      doctor,
      'revoke_restriction',
      h,
      w.person.patient,
      w.person.encounter,
      hold,
      code(),
      await contextVersion(w.person),
      retry(),
    );
    expect(await evaluate(w.person)).toBe('NO_KNOWN_CONFLICT');
    await expect(issue(w)).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        worker,
        'release_portions',
        h,
        w.request,
        await reqVersion(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await cancel(w);
    const [{ open_exception_id: exceptionKey }] = await view(w);
    expect(exceptionKey).toEqual(expect.any(String));
    await command(
      manager,
      'resolve_exception',
      h,
      w.request,
      exceptionKey,
      'CLOSE_UNFULFILLED',
      code(),
      await reqVersion(w.request),
      retry(),
    );
    expect(await view(w)).toMatchObject([
      {
        request_status: 'CANCELLED',
        preparation_id: w.preparation,
        portion_status: 'RETAINED',
        open_exception_id: null,
      },
    ]);
    expect(await capacity()).toMatchObject([
      { committed: 2, consistent: true },
    ]);
    await expect(create(w.person)).rejects.toMatchObject(pgError(duplicate));
  });

  it('serializes an active dietary change against preparation using the encounter and patient context lock', async () => {
    const w = await ready();
    await reserve(w);
    const expected = await reqVersion(w.request);
    const [preparedResult, hold] = await Promise.allSettled([
      prepare(w, w.meal.revision, w.portions, expected),
      restriction(w.person),
    ]);
    expect(hold.status).toBe('fulfilled');
    if (preparedResult.status === 'fulfilled') {
      const p = { ...w, preparation: preparedResult.value };
      expect(await view(w)).toMatchObject([
        { preparation_id: p.preparation, eligibility: 'CONFLICT' },
      ]);
      await expect(verify(p)).rejects.toMatchObject(pgError(invalid));
    } else {
      expect(preparedResult.reason).toMatchObject(pgError(invalid));
      expect(await view(w)).toMatchObject([
        { preparation_id: null, eligibility: 'CONFLICT' },
      ]);
    }
    expect(await capacity()).toMatchObject([
      { committed: 2, consistent: true },
    ]);
  });

  it('NT-08 and NT-09 issue and report delivery once at the exact authorized destination, then record receipt separately', async () => {
    const p = await prepared();
    await verify(p);
    await expect(issue(p, otherRoom)).rejects.toMatchObject(pgError(invalid));
    const version = await reqVersion(p.request),
      issueKey = retry();
    const [firstId, secondId] = await Promise.all([
      issue(p, room, version, issueKey),
      issue(p, room, version, issueKey),
    ]);
    expect(secondId).toBe(firstId);
    const w = { ...p, issue: firstId };
    expect(await view(w)).toMatchObject([
      {
        issue_id: firstId,
        delivery_id: null,
        receipt_accepted: null,
        portion_status: 'ISSUED',
        room_id: room,
      },
    ]);
    expect(await capacity()).toMatchObject([
      { capacity: 5, committed: 2, consistent: true },
    ]);
    await expect(deliver(w, otherRoom)).rejects.toMatchObject(pgError(invalid));
    await expect(complete(w)).rejects.toMatchObject(pgError(invalid));
    const deliveryVersion = await reqVersion(w.request),
      deliverKey = retry();
    const [a, b] = await Promise.all([
      deliver(w, room, deliveryVersion, deliverKey),
      deliver(w, room, deliveryVersion, deliverKey),
    ]);
    expect(a).toBe(b);
    await expect(deliver(w)).rejects.toMatchObject(pgError(duplicate));
    const d = { ...w, delivery: a };
    await expect(receive(d, true, 1)).rejects.toMatchObject(pgError(invalid));
    const other = await person(true);
    await expect(
      receive(d, true, d.portions, other.self),
    ).rejects.toMatchObject(pgError(denied));
    const receiptVersion = await reqVersion(w.request),
      receiptKey = retry();
    const acknowledgments = await Promise.all([
      receive(d, true, 2, nurse, 'CARE', receiptVersion, receiptKey),
      receive(d, true, 2, nurse, 'CARE', receiptVersion, receiptKey),
    ]);
    expect(acknowledgments).toEqual([a, a]);
    expect(await complete(w)).toBe(w.request);
    const [summary] = await view(w, w.person.self);
    expect(summary).toMatchObject({
      request_status: 'COMPLETED',
      task_status: 'COMPLETED',
      receipt_accepted: true,
    });
    expect(summary).not.toHaveProperty('consumed_at');
    expect(await capacity()).toMatchObject([
      { capacity: 5, committed: 2, consistent: true },
    ]);
    const facts = await first(
      `SELECT o.payload,o.published_at FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox o
      ON o.event_id=e.id WHERE e.resource_id=$1 AND e.event_type='nutrition.meal.delivery_reported'`,
      [a],
    );
    expect(facts).toEqual({
      payload: { requestId: w.request, resourceId: a },
      published_at: null,
    });
  });

  it('denies delivery during an actual temporary transport while the original Care room remains allocated', async () => {
    const w = await issued();
    const transportKey = await takeTemporaryJourney(w.person);
    expect(
      await first(
        `SELECT r.phase,p.destination_room_id,j.taken_at,j.released_at FROM hospitalflow_transport.requests r
       JOIN hospitalflow_transport.journeys j ON j.id=r.journey_id
       JOIN hospitalflow_transport.plans p ON p.request_id=r.request_id AND p.revision=r.plan_revision WHERE r.request_id=$1`,
        [transportKey],
      ),
    ).toMatchObject({
      phase: 'ARRIVED',
      destination_room_id: otherRoom,
      taken_at: expect.any(Date),
      released_at: null,
    });
    expect(
      await first(
        'SELECT room_id FROM hospitalflow_care.encounter_locations WHERE id=$1 AND ended_at IS NULL',
        [w.person.location],
      ),
    ).toEqual({ room_id: room });
    await expect(deliver(w, room)).rejects.toMatchObject(pgError(invalid));
    await expect(deliver(w, otherRoom)).rejects.toMatchObject(pgError(invalid));
    await command(
      worker,
      'report_exception',
      h,
      w.request,
      'DESTINATION',
      false,
      await reqVersion(w.request),
      retry(),
    );
    expect(await view(w)).toMatchObject([
      {
        issue_id: w.issue,
        delivery_id: null,
        open_exception_id: expect.any(String),
        portion_status: 'ISSUED',
      },
    ]);
  });

  it('NT-10 keeps receipt disagreements unresolved and requires an independent accountable disposition', async () => {
    const w = await delivered();
    await receive(w, false, 1);
    const [{ open_exception_id: exceptionKey }] = await view(w);
    expect(typeof exceptionKey).toBe('string');
    await expect(complete(w)).rejects.toMatchObject(pgError(invalid));
    await expect(receive(w)).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        nurse,
        'resolve_exception',
        h,
        w.request,
        exceptionKey,
        'CLOSE_UNFULFILLED',
        code(),
        await reqVersion(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        manager,
        'resolve_exception',
        h,
        w.request,
        exceptionKey,
        'CONTINUE',
        code(),
        await reqVersion(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    const before = await reqVersion(w.request);
    const resolution = retry();
    const ref = code();
    const resolve = () =>
      command(
        manager,
        'resolve_exception',
        h,
        w.request,
        exceptionKey,
        'CLOSE_UNFULFILLED',
        ref,
        before,
        resolution,
      );
    const [a, b] = await Promise.all([resolve(), resolve()]);
    expect(a).toBe(exceptionKey);
    expect(b).toBe(a);
    expect(await view(w)).toMatchObject([
      {
        request_status: 'CANCELLED',
        receipt_accepted: false,
        portion_status: 'ISSUED',
        open_exception_id: null,
      },
    ]);
    expect(
      await first(
        `SELECT e.outcome,e.resolution_reference,s.resolved_at FROM hospitalflow_nutrition.delivery_exceptions e
      JOIN hospitalflow_workflow.task_escalations s ON s.id=e.escalation_id WHERE e.id=$1`,
        [a],
      ),
    ).toEqual({
      outcome: 'CLOSE_UNFULFILLED',
      resolution_reference: ref,
      resolved_at: expect.any(Date),
    });
    expect(await capacity()).toMatchObject([
      { committed: 2, consistent: true },
    ]);
    await discharge(w.person);
  });

  it('serializes a new food allergy with physical delivery recording without rewriting issued history', async () => {
    const meal = await newMeal({ mealState: 'PRESENT' });
    const mealOffer = await publishOffer(service, meal);
    const w = await issued(
      await prepared(await ready(undefined, meal, mealOffer)),
    );
    const expected = await reqVersion(w.request);
    const [delivery, allergy] = await Promise.allSettled([
      deliver(w, room, expected),
      report(w.person),
    ]);
    expect(allergy.status).toBe('fulfilled');
    if (delivery.status === 'fulfilled') {
      expect(await view(w)).toMatchObject([
        {
          delivery_id: delivery.value,
          issue_id: w.issue,
          eligibility: 'CONFLICT',
        },
      ]);
    } else {
      expect(delivery.reason).toMatchObject(pgError(invalid));
      expect(await view(w)).toMatchObject([
        { delivery_id: null, issue_id: w.issue, eligibility: 'CONFLICT' },
      ]);
    }
    expect(await capacity(mealOffer)).toMatchObject([
      { committed: 2, consistent: true },
    ]);
    await expect(deliver(w)).rejects.toMatchObject(pgError(/^(23514|23505)$/));
  });

  it('serializes a new oral-intake restriction with delivery and leaves prior issue evidence in place', async () => {
    const w = await issued();
    const expected = await reqVersion(w.request);
    const [delivery, hold] = await Promise.allSettled([
      deliver(w, room, expected),
      restriction(w.person),
    ]);
    expect(hold.status).toBe('fulfilled');
    if (delivery.status === 'rejected') {
      expect(delivery.reason).toMatchObject(pgError(invalid));
    }
    expect(await view(w)).toMatchObject([
      {
        delivery_id: delivery.status === 'fulfilled' ? delivery.value : null,
        issue_id: w.issue,
        eligibility: 'CONFLICT',
        verification_current: false,
      },
    ]);
    expect(await capacity()).toMatchObject([
      { committed: 2, consistent: true },
    ]);
  });

  it('serializes cancellation with preparation and preserves capacity whenever preparation committed', async () => {
    const w = await ready();
    await reserve(w);
    const expected = await reqVersion(w.request);
    const [preparation, cancelled] = await Promise.allSettled([
      prepare(w, w.meal.revision, 2, expected),
      cancel(w, expected),
    ]);
    expect(
      [preparation, cancelled].filter((x) => x.status === 'fulfilled'),
    ).toHaveLength(1);
    if (preparation.status === 'fulfilled') {
      expect(cancelled).toMatchObject({
        status: 'rejected',
        reason: pgError(stale),
      });
      expect(await view(w)).toMatchObject([
        { preparation_id: preparation.value, portion_status: 'HELD' },
      ]);
      expect(await capacity()).toMatchObject([{ committed: 2 }]);
    } else {
      expect(preparation.reason).toMatchObject(
        pgError(/^(42501|40001|23514)$/),
      );
      expect(await view(w)).toMatchObject([
        { request_status: 'CANCELLED', portion_status: 'RELEASED' },
      ]);
      expect(await capacity()).toMatchObject([{ committed: 0 }]);
    }
  });

  it('serializes cancellation against delivery and retains outstanding custody after issue', async () => {
    const w = await issued();
    const expected = await reqVersion(w.request);
    const [deliveredResult, cancelled] = await Promise.allSettled([
      deliver(w, room, expected),
      cancel(w, expected),
    ]);
    expect(
      [deliveredResult, cancelled].filter((r) => r.status === 'fulfilled'),
    ).toHaveLength(1);
    if (cancelled.status === 'fulfilled') {
      expect(deliveredResult).toMatchObject({
        status: 'rejected',
        reason: pgError(stale),
      });
      expect(await view(w)).toMatchObject([
        {
          issue_id: w.issue,
          delivery_id: null,
          open_exception_id: expect.any(String),
          request_status: 'OPEN',
        },
      ]);
    } else {
      expect(cancelled.reason).toMatchObject(pgError(stale));
      expect(await view(w)).toMatchObject([
        {
          issue_id: w.issue,
          delivery_id: expect.any(String),
          open_exception_id: null,
        },
      ]);
    }
    expect(await capacity()).toMatchObject([
      { committed: 2, consistent: true },
    ]);
  });

  it('serializes encounter closure against creation and retains authorized past history without reopening the encounter', async () => {
    const p = await person(true);
    const [work, closed] = await Promise.allSettled([create(p), discharge(p)]);
    expect([work, closed].filter((x) => x.status === 'fulfilled')).toHaveLength(
      1,
    );
    if (work.status === 'fulfilled') {
      expect(closed).toMatchObject({
        status: 'rejected',
        reason: pgError(invalid),
      });
      await cancel(work.value);
      await discharge(p);
      expect(await view(work.value, p.self)).toMatchObject([
        { request_status: 'CANCELLED' },
      ]);
      expect(
        await read(p.self, 'read_history', h, work.value.request, 30, 0),
      ).toContainEqual(
        expect.objectContaining({ event_type: 'nutrition.request.cancelled' }),
      );
    } else {
      expect(work.reason).toMatchObject(pgError(/^(23514|42501)$/));
    }
    await expect(create(p)).rejects.toMatchObject(pgError(/^(23514|42501)$/));
    expect(
      await first(
        'SELECT status FROM hospitalflow_care.encounters WHERE id=$1',
        [p.encounter],
      ),
    ).toEqual({ status: 'COMPLETED' });
  });

  it('rolls back a competing premature discharge and preserves delivery and receipt responsibility', async () => {
    const w = await issued();
    const [delivery, closed] = await Promise.allSettled([
      deliver(w),
      discharge(w.person),
    ]);
    expect(delivery.status).toBe('fulfilled');
    expect(closed).toMatchObject({
      status: 'rejected',
      reason: pgError(invalid),
    });
    if (delivery.status !== 'fulfilled') throw delivery.reason;
    expect(
      await first(
        'SELECT ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
        [w.person.location],
      ),
    ).toEqual({ ended_at: null });
    const d = { ...w, delivery: delivery.value };
    await receive(d);
    await complete(w);
    await discharge(w.person);
    expect(await view(w, w.person.self)).toMatchObject([
      { request_status: 'COMPLETED', receipt_accepted: true },
    ]);
  });

  it('keeps clinical data private and denies generic workflow bypass and unverified subjects', async () => {
    const w = await ready();
    const other = await person(true);
    const cleaner = await actor(h, 'CLEANER', department);
    const maintainer = await actor(h, 'MAINTENANCE_STAFF', department);
    expect(await view(w, w.person.self)).toMatchObject([
      { request_id: w.request },
    ]);
    for (const who of [
      other.self,
      unrelated,
      admin,
      workerElsewhere,
      foreignWorker,
      cleaner,
      porter,
      maintainer,
    ])
      await expect(view(w, who)).rejects.toMatchObject(pgError(denied));
    await expect(
      read(foreignWorker, 'read_request', foreign, w.request),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        foreignAdmin,
        'configure_offer',
        foreign,
        service.id,
        standard.revision,
        5,
        true,
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      read(
        worker,
        'read_restrictions',
        h,
        w.person.patient,
        w.person.encounter,
        10,
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(evaluate(w.person, w.offer, worker)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(
      db.transaction((tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${call('read_request', [h, w.request])}`,
        ),
      ),
    ).rejects.toMatchObject(pgError(denied));
    expect(
      await scalar<boolean>(
        worker,
        expression('hospitalflow_care', 'may_read_patient', 'uuid,uuid', [
          h,
          w.person.patient,
        ]),
      ),
    ).toBe(false);
    expect(
      await scalar<boolean>(
        w.person.self,
        expression('hospitalflow_workflow', 'read_request', 'uuid,uuid', [
          h,
          w.request,
        ]),
      ),
    ).toBe(false);
    const task = await key(
      'SELECT id FROM hospitalflow_workflow.tasks WHERE request_id=$1',
      [w.request],
    );
    await expect(
      related(
        worker,
        'hospitalflow_workflow',
        'advance_task',
        'uuid,uuid,text,integer,uuid',
        h,
        task,
        'START',
        2,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      related(
        manager,
        'hospitalflow_workflow',
        'finish_request',
        'uuid,uuid,boolean,integer,uuid',
        h,
        w.request,
        true,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    for (const [schema, record, item] of [
      ['hospitalflow_laboratory', legacyLab.request, legacyLab.item],
      ['hospitalflow_radiology', legacyStudy.request, legacyStudy.item],
    ]) {
      for (const [op, args, signature] of [
        [
          'read_released',
          [h, record, true, 20, 0],
          'uuid,uuid,boolean,integer,integer',
        ],
        ['review_versions', [h, item, 20, 0], 'uuid,uuid,integer,integer'],
      ] as const) {
        const query = expression(schema, op, signature, [...args]);
        await expect(
          db.transactionAs(worker, (tx) =>
            tx.$queryRaw(Prisma.sql`SELECT * FROM ${query}`),
          ),
        ).rejects.toMatchObject(pgError(denied));
      }
    }
    await expect(
      related(
        worker,
        'hospitalflow_pharmacy',
        'read_request',
        'uuid,uuid',
        h,
        legacyPharmacyRequest,
      ),
    ).rejects.toMatchObject(pgError(denied));
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [worker.profile],
    );
    try {
      await expect(view(w)).rejects.toMatchObject(pgError(denied));
    } finally {
      await owner.query(
        "UPDATE hospitalflow_iam.application_profiles SET status='ACTIVE' WHERE id=$1",
        [worker.profile],
      );
    }
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [h],
    );
    try {
      await expect(view(w, w.person.self)).rejects.toMatchObject(
        pgError(denied),
      );
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [h],
      );
    }
    for (const status of ['SUSPENDED', 'REVOKED']) {
      const former = await actor(h, 'NUTRITION_STAFF', department);
      await owner.query(
        'UPDATE hospitalflow_iam.hospital_memberships SET status=$2 WHERE id=$1',
        [former.membership, status],
      );
      await expect(view(w, former)).rejects.toMatchObject(pgError(denied));
      await expect(
        reserve(w, undefined, retry(), former),
      ).rejects.toMatchObject(pgError(denied));
    }
  });

  it('verifies the catalog, exclusion and capacity constraints, restricted privileges and RLS with an isolated temporary grant', async () => {
    expect(
      await first(`SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind='r' AND n.nspname ~ '^hospitalflow($|_)' AND n.nspname<>'hospitalflow_meta') AS tables,
      (SELECT count(*)::int FROM hospitalflow_iam.roles) AS roles,
      (SELECT count(*)::int FROM hospitalflow_iam.permissions) AS permissions,
      (SELECT count(*)::int FROM hospitalflow_iam.role_permissions) AS mappings`),
    ).toEqual({ tables: 249, roles: 23, permissions: 340, mappings: 778 });
    const tablePolicies =
      await owner.query(`SELECT c.relname,c.relrowsecurity,p.polpermissive,
      pg_get_expr(p.polqual,c.oid) AS reads,pg_get_expr(p.polwithcheck,c.oid) AS writes
      FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid
      WHERE c.relnamespace='hospitalflow_nutrition'::regnamespace AND p.polname='nutrition_runtime_deny'`);
    expect(tablePolicies.rows).toHaveLength(30);
    for (const row of tablePolicies.rows)
      expect(row).toMatchObject({
        relrowsecurity: true,
        polpermissive: false,
        reads: 'false',
        writes: 'false',
      });
    const functions = await owner.query<{
      proname: string;
    }>(`SELECT p.proname,p.prosecdef,p.proconfig,
      has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE') AS sync,
      has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous,
      has_function_privilege('authenticated',p.oid,'EXECUTE') AS standard
      FROM pg_proc p WHERE p.pronamespace='hospitalflow_nutrition'::regnamespace
        AND has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') ORDER BY p.proname`);
    expect(functions.rows.map((f) => f.proname)).toEqual(
      Object.keys(signatures).sort(),
    );
    for (const f of functions.rows)
      expect(f).toMatchObject({
        prosecdef: true,
        proconfig: ['search_path=pg_catalog, pg_temp'],
        sync: false,
        anonymous: false,
        standard: false,
      });
    expect(
      await first(`SELECT contype,pg_get_constraintdef(oid) AS definition FROM pg_constraint
      WHERE conname='nutrition_diet_no_overlap' AND connamespace='hospitalflow_nutrition'::regnamespace`),
    ).toMatchObject({
      contype: 'x',
      definition: expect.stringContaining('tstzrange'),
    });
    expect(
      await first(
        `SELECT tgdeferrable,tginitdeferred FROM pg_trigger WHERE tgname='nutrition_offer_projection_check'`,
      ),
    ).toEqual({ tgdeferrable: true, tginitdeferred: true });
    const w = await create();
    const raw = await fixture.connect(roles.runtime);
    for (const role of [
      roles.anon,
      roles.authenticated,
      roles.sync,
      roles.outsider,
    ]) {
      const client = await fixture.connect(role);
      await expect(
        client.query('SELECT hospitalflow_nutrition.read_request($1,$2)', [
          h,
          w.request,
        ]),
      ).rejects.toMatchObject({ code: denied });
    }
    await expect(
      raw.query('SELECT hospitalflow_nutrition.read_request($1,$2)', [
        h,
        w.request,
      ]),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      raw.query('SELECT hospitalflow_nutrition.lock_context($1,$2,$3)', [
        h,
        w.person.patient,
        w.person.encounter,
      ]),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      raw.query(
        "DELETE FROM hospitalflow_workflow.workflow_events WHERE event_type LIKE 'nutrition.%'",
      ),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      raw.query(
        "UPDATE hospitalflow_workflow.outbox SET published_at=clock_timestamp() WHERE event_type LIKE 'nutrition.%'",
      ),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      raw.query('UPDATE hospitalflow_nutrition.menu_offers SET committed=0'),
    ).rejects.toMatchObject({ code: denied });
    await owner.query(
      'GRANT SELECT, UPDATE ON hospitalflow_nutrition.requests TO hospitalflow_runtime',
    );
    try {
      expect(
        (
          await raw.query(
            'SELECT id FROM hospitalflow_nutrition.requests WHERE id=$1',
            [w.request],
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await raw.query(
            'UPDATE hospitalflow_nutrition.requests SET version=version+1 WHERE id=$1',
            [w.request],
          )
        ).rowCount,
      ).toBe(0);
    } finally {
      await owner.query(
        'REVOKE SELECT, UPDATE ON hospitalflow_nutrition.requests FROM hospitalflow_runtime',
      );
    }
  });

  it('rolls back workflow, business evidence, allocation, audit, outbox and retry keys in the same transaction', async () => {
    const p = await person(true);
    const createKey = retry();
    let temporaryRequest = '';
    const createCall = call('create_request', [
      h,
      p.patient,
      p.encounter,
      offer,
      2,
      null,
      'PATIENT',
      createKey,
    ]);
    await expect(
      db.transactionAs(p.self, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${createCall} AS id`,
        );
        temporaryRequest = row.id;
        throw new Error('Synthetic request rollback');
      }),
    ).rejects.toThrow('Synthetic request rollback');
    expect(temporaryRequest).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      await first(
        `SELECT (SELECT count(*)::int FROM hospitalflow_nutrition.requests WHERE id=$1) AS nutrition,
      (SELECT count(*)::int FROM hospitalflow_workflow.service_requests WHERE id=$1) AS workflow,
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS audit,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
      (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS keys`,
        [temporaryRequest, createKey],
      ),
    ).toEqual({ nutrition: 0, workflow: 0, audit: 0, outbox: 0, keys: 0 });
    const w = await create(p, standard, offer, 2, 'PATIENT', p.self, createKey);
    await review(w);
    await assign(w);
    const current = await reqVersion(w.request),
      reserveKey = retry();
    const reserveCall = call('reserve_portions', [
      h,
      w.request,
      current,
      reserveKey,
    ]);
    await expect(
      db.transactionAs(worker, async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT ${reserveCall}`);
        throw new Error('Synthetic allocation rollback');
      }),
    ).rejects.toThrow('Synthetic allocation rollback');
    expect(await capacity()).toMatchObject([
      { committed: 0, consistent: true },
    ]);
    expect(await view(w)).toMatchObject([
      { reservation_id: null, version: current },
    ]);
    expect(
      await first(
        'SELECT count(*)::int AS count FROM hospitalflow_workflow.idempotency WHERE key=$1',
        [reserveKey],
      ),
    ).toEqual({ count: 0 });
    await reserve(w, current, reserveKey);
    expect(await capacity()).toMatchObject([
      { committed: 2, consistent: true },
    ]);
  });

  it('does not retain authenticated pool identity after successful, failing or rolled-back work', async () => {
    const w = await ready();
    await expect(
      db.transactionAs(w.person.self, async (tx) => {
        expect(
          await tx.$queryRaw(
            Prisma.sql`SELECT * FROM ${call('read_request', [h, w.request])}`,
          ),
        ).toMatchObject([{ request_id: w.request }]);
        throw new Error('Synthetic identity rollback');
      }),
    ).rejects.toThrow('Synthetic identity rollback');
    const [allowed, outside, missing] = await Promise.allSettled([
      view(w, nurse),
      view(w, workerElsewhere),
      db.transaction((tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${call('read_request', [h, w.request])}`,
        ),
      ),
    ]);
    expect(allowed.status).toBe('fulfilled');
    for (const result of [outside, missing])
      expect(result).toMatchObject({
        status: 'rejected',
        reason: pgError(denied),
      });
  });

  it('rejects a stale delivery snapshot after a new allergy commits', async () => {
    const meal = await newMeal({ mealState: 'CROSS_CONTACT' });
    const menu = await publishOffer(service, meal);
    const w = await issued(await prepared(await ready(undefined, meal, menu)));
    const expected = await reqVersion(w.request);
    const runtime = await fixture.connect(roles.runtime);
    await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [worker.id],
      );
      expect(
        (
          await runtime.query(
            'SELECT eligibility FROM hospitalflow_nutrition.read_request($1,$2)',
            [h, w.request],
          )
        ).rows,
      ).toEqual([{ eligibility: 'NO_KNOWN_CONFLICT' }]);
      await report(w.person);
      await expect(
        runtime.query(
          'SELECT hospitalflow_nutrition.record_delivery($1,$2,$3,$4,$5,$6)',
          [h, w.request, w.issue, room, expected, retry()],
        ),
      ).rejects.toMatchObject({ code: stale });
    } finally {
      await runtime.query('ROLLBACK');
    }
    expect(await view(w)).toMatchObject([
      { issue_id: w.issue, delivery_id: null, eligibility: 'CONFLICT' },
    ]);
    expect(await capacity(menu)).toMatchObject([
      { committed: 2, consistent: true },
    ]);
  });

  it('serializes publication of a new menu composition against a reservation for the prior revision', async () => {
    const w = await ready();
    const expected = await reqVersion(w.request);
    const [published, held] = await Promise.allSettled([
      command(
        admin,
        'publish_meal',
        h,
        standard.id,
        'Synthetic replacement',
        'SYNTHETIC_CATEGORY',
        'SYNTHETIC_TEXTURE',
        true,
        true,
        code(),
        [standard.ingredientRevision],
        [diet],
        JSON.stringify([declaration(allergen, 'ABSENT')]),
        1,
        retry(),
      ),
      reserve(w, expected),
    ]);
    expect(published.status).toBe('fulfilled');
    if (published.status !== 'fulfilled') throw published.reason;
    await publishOffer(
      service,
      { ...standard, revision: published.value },
      5,
      1,
    );
    if (held.status === 'fulfilled') {
      expect(await view(w)).toMatchObject([
        {
          meal_revision_id: standard.revision,
          eligibility: 'REVIEW_REQUIRED',
          portion_status: 'HELD',
        },
      ]);
      await expect(prepare(w)).rejects.toMatchObject(pgError(invalid));
      expect(await capacity()).toMatchObject([
        { committed: 2, consistent: true },
      ]);
    } else {
      expect(held.reason).toMatchObject(pgError(invalid));
      expect(await capacity()).toMatchObject([
        { committed: 0, consistent: true },
      ]);
    }
    expect(
      await read(w.person.self, 'read_meal', h, standard.revision),
    ).toHaveLength(1);
  });
  describe('P14.06 Nutrition Management HTTP', () => {
    const prefix = '/api/v1/hospitals/nutrition';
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
      const artifact = process.env.HOSPITALFLOW_P1406_RUNTIME_ARTIFACT;
      if (artifact) {
        production = await startCompiledApiRuntime(
          'p1406',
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
      ids?: string[];
      status?: number | 'race';
      hospital?: string;
      query?: Record<string, string>;
      key?: string;
    };
    function call(
      method: 'get' | 'post',
      template: string,
      who: Member,
      options: Options,
    ) {
      let index = 0;
      const path =
        prefix +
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
            path: prefix + template,
            status,
            body,
            headers,
          });
          if (status === 200) observed.add(verb + ' ' + prefix + template);
        });
      if (options.status !== 'race') response.expect(options.status ?? 200);
      return method === 'post'
        ? response.set('Idempotency-Key', options.key ?? retry())
        : response;
    }
    const get = (route: string, who: Member, options: Options = {}) =>
      call('get', route, who, options);
    const post = (
      route: string,
      who: Member,
      body: object,
      options: Options = {},
    ) => call('post', route, who, options).send(body);
    const data = <T>(response: Response) => (response.body as { data: T }).data;
    const id = (response: Response, field: string) =>
      data<Record<string, string>>(response)[field];
    const cursor = (response: Response) =>
      (response.body as { meta: { pagination: { nextCursor: string } } }).meta
        .pagination.nextCursor;

    const r = '/requests/{requestId}';
    const c = '/patients/{patientId}/encounters/{encounterId}';
    const ctx = (p: Person) => ({ ids: [p.patient, p.encounter] });
    const at = async (
      route: string,
      who: Member,
      w: Work,
      body: object = {},
      rest: string[] = [],
      status = 200,
    ) =>
      post(
        r + route,
        who,
        { ...body, version: await reqVersion(w.request) },
        { ids: [w.request, ...rest], status },
      );
    const payload = (p: Person, source = 'PATIENT') => ({
      patientId: p.patient,
      encounterId: p.encounter,
      offerId: offer,
      portions: 2,
      source,
    });

    it('P14.06 A/D — publishes authorized catalog revisions and preserves the hospital-local service date', async () => {
      const foreignSpec = await key(
        "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,$2,'Synthetic policy') RETURNING id",
        [foreign, code()],
      );
      expect(
        data(
          await post(
            '/policy',
            foreignAdmin,
            { specializationId: foreignSpec },
            { hospital: foreign },
          ),
        ),
      ).toEqual({ hospitalId: foreign });
      const allergenId = id(
        await post('/allergens', admin, {
          code: code(),
          label: 'Synthetic allergen',
          sourceReference: code(),
        }),
        'allergenId',
      );
      const ingredientId = id(
        await post('/ingredients', admin, { code: code() }),
        'ingredientId',
      );
      const ingredientRevisionId = id(
        await post(
          '/ingredients/{ingredientId}/revisions',
          admin,
          {
            label: 'Synthetic component',
            declarationsComplete: true,
            sourceReference: code(),
            declarations: [declaration(allergenId, 'UNKNOWN')],
            version: 0,
          },
          { ids: [ingredientId] },
        ),
        'ingredientRevisionId',
      );
      const dietId = id(
        await post('/diets', admin, {
          code: code(),
          label: 'Synthetic requirement',
          sourceReference: code(),
        }),
        'dietId',
      );
      const mealId = id(
        await post('/meals', admin, { code: code(), active: true, version: 0 }),
        'mealId',
      );
      const mealRevisionId = id(
        await post(
          '/meals/{mealId}/revisions',
          admin,
          {
            label: 'Synthetic meal',
            categoryCode: 'SYNTHETIC_CATEGORY',
            textureCode: 'SYNTHETIC_TEXTURE',
            compositionComplete: true,
            declarationsComplete: true,
            sourceReference: code(),
            ingredientRevisionIds: [ingredientRevisionId],
            dietIds: [dietId],
            declarations: [declaration(allergenId, 'UNKNOWN')],
            version: 0,
          },
          { ids: [mealId] },
        ),
        'mealRevisionId',
      );
      expect(
        data(
          await get('/meal-revisions/{mealRevisionId}', doctor, {
            ids: [mealRevisionId],
          }),
        ),
      ).toMatchObject({
        mealId,
        ingredients: [
          {
            id: ingredientRevisionId,
            allergens: [{ allergenId, declaration: 'UNKNOWN' }],
          },
        ],
      });
      await get('/meal-revisions/{mealRevisionId}', foreignAdmin, {
        ids: [mealRevisionId],
        status: 404,
        hospital: foreign,
      });
      await owner.query(
        "UPDATE hospitalflow.hospitals SET timezone='Europe/Berlin' WHERE id=$1",
        [h],
      );
      try {
        const periodBody = {
          serviceDate: '2099-06-15',
          periodCode: code(),
          startsAt: '2099-06-15T01:00:00+02:00',
          endsAt: '2099-06-15T06:00:00+02:00',
          active: true,
          version: 0,
        };
        await post(
          '/departments/{departmentId}/periods',
          departmentAdmin,
          { ...periodBody, startsAt: '2099-06-15T01:00:00+01:00' },
          { ids: [department], status: 400 },
        );
        const serviceId = id(
          await post(
            '/departments/{departmentId}/periods',
            departmentAdmin,
            periodBody,
            { ids: [department] },
          ),
          'serviceId',
        );
        expect(
          data(
            await get('/periods/{serviceId}', departmentAdmin, {
              ids: [serviceId],
            }),
          ),
        ).toMatchObject({
          serviceDate: '2099-06-15',
          timeZone: 'Europe/Berlin',
          startsAt: '2099-06-14T23:00:00.000Z',
        });
        const offerId = id(
          await post(
            '/periods/{serviceId}/offers',
            departmentAdmin,
            { mealRevisionId, capacity: 6, active: true, version: 0 },
            { ids: [serviceId] },
          ),
          'offerId',
        );
        expect(
          data(
            await get(
              '/departments/{departmentId}/catalog/{serviceDate}',
              doctor,
              { ids: [department, periodBody.serviceDate] },
            ),
          ),
        ).toMatchObject({ items: [{ offerId, mealRevisionId }] });
      } finally {
        await owner.query(
          "UPDATE hospitalflow.hospitals SET timezone='UTC' WHERE id=$1",
          [h],
        );
      }
    });

    it('P14.06 B/C/H — keeps clinical authority, provenance and unresolved sensitivities separate from preferences', async () => {
      const p = await person();
      const other = await person(true);
      const ctxPath = ctx(p);
      const authBody = { dietId: diet, sourceReference: code(), version: 0 };
      await post(c + '/diet-authorizations', worker, authBody, {
        ...ctxPath,
        status: 403,
      });
      const authorizationId = id(
        await post(c + '/diet-authorizations', doctor, authBody, ctxPath),
        'authorizationId',
      );
      expect(
        data(await get(c + '/diet-authorizations', p.self, ctxPath)),
      ).toMatchObject({ items: [{ authorizationId, revision: 1 }] });
      await get(c + '/diet-authorizations', other.self, {
        ...ctxPath,
        status: 404,
      });
      expect(data(await get(c + '/context', doctor, ctxPath))).toMatchObject({
        contextVersion: await contextVersion(p),
      });
      const selection = id(
        await post(
          c + '/preferences',
          p.self,
          { mealId: standard.id, choice: 'PREFER' },
          ctxPath,
        ),
        'preferenceId',
      );
      await post(
        '/requests',
        p.self,
        { ...payload(p), encounterId: other.encounter },
        { status: 404 },
      );
      const w: Work = {
        request: id(
          await post('/requests', p.self, {
            ...payload(p),
            preferenceId: selection,
          }),
          'requestId',
        ),
        person: p,
        offer,
        meal: standard,
        portions: 2,
      };
      const restrictionId = id(
        await post(
          c + '/restrictions',
          doctor,
          {
            kind: 'INGREDIENT',
            ingredientId: standard.ingredient,
            sourceReference: code(),
            contextVersion: await contextVersion(p),
          },
          ctxPath,
        ),
        'restrictionId',
      );
      expect(
        data(await get(c + '/restrictions', doctor, ctxPath)),
      ).toMatchObject({
        items: [{ restrictionId, ingredientId: standard.ingredient }],
      });
      expect(
        data(
          await get(c + '/offers/{offerId}/eligibility', p.self, {
            ids: [p.patient, p.encounter, offer],
          }),
        ),
      ).toEqual({ eligibility: 'CONFLICT' });
      await at('/review', reviewer, w, { approved: false, reason: 'CONFLICT' });
      await post(
        c + '/restrictions/{restrictionId}/revocation',
        doctor,
        { sourceReference: code(), contextVersion: await contextVersion(p) },
        { ids: [p.patient, p.encounter, restrictionId] },
      );
      const unknown = id(
        await post(
          c + '/sensitivities',
          p.self,
          { kind: 'INTOLERANCE', source: 'PATIENT' },
          ctxPath,
        ),
        'sensitivityId',
      );
      expect(
        data(
          await get(c + '/offers/{offerId}/eligibility', p.self, {
            ids: [p.patient, p.encounter, offer],
          }),
        ),
      ).toEqual({ eligibility: 'REVIEW_REQUIRED' });
      await post(
        c + '/sensitivities/{sensitivityId}/decisions',
        doctor,
        { decision: 'RESOLVED', sourceReference: code(), version: 1 },
        { ids: [p.patient, p.encounter, unknown] },
      );
      const sensitive = id(
        await post(
          c + '/sensitivities',
          nurse,
          {
            allergenId: allergen,
            kind: 'ALLERGY',
            source: 'CARE',
            sourceReference: code(),
          },
          ctxPath,
        ),
        'sensitivityId',
      );
      await post(
        c + '/sensitivities/{sensitivityId}/decisions',
        doctor,
        { decision: 'VERIFIED', sourceReference: code(), version: 1 },
        { ids: [p.patient, p.encounter, sensitive] },
      );
      expect(
        data(await get(c + '/sensitivities', p.self, ctxPath)),
      ).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({
            sensitivityId: sensitive,
            evidenceStatus: 'REPORTED',
            source: 'CARE',
          }),
          expect.objectContaining({
            sensitivityId: sensitive,
            evidenceStatus: 'VERIFIED',
            currentStatus: 'VERIFIED',
          }),
        ]),
      });
      const incomplete = await newMeal({ ingredientState: null });
      const incompleteOffer = await publishOffer(service, incomplete);
      expect(
        data(
          await get(c + '/offers/{offerId}/eligibility', p.self, {
            ids: [p.patient, p.encounter, incompleteOffer],
          }),
        ),
      ).toEqual({ eligibility: 'MISSING_INFORMATION' });
      await post('/requests', nurse, payload(other, 'CARE'));

      const incompatible = await newMeal({ ingredientState: 'PRESENT' });
      const otherOffer = await publishOffer(service, incompatible);
      expect(
        data(
          await get(c + '/offers/{offerId}/eligibility', p.self, {
            ids: [p.patient, p.encounter, otherOffer],
          }),
        ),
      ).toEqual({ eligibility: 'CONFLICT' });
      await at(
        '/selections',
        p.self,
        w,
        { offerId: otherOffer, portions: 2, source: 'PATIENT' },
        [],
        409,
      );
    });

    it('P14.06 E/M — reserves concurrently, releases capacity and replaces an unprepared selection', async () => {
      const first = await create(undefined, standard, offer, 3);
      const second = await create(undefined, standard, offer, 3);
      for (const w of [first, second]) {
        await at('/review', reviewer, w, { approved: true });
        const assignment = id(
          await at('/assignments', manager, w, {
            staffId: worker.staff,
            replaceActive: false,
          }),
          'assignmentId',
        );
        await at(
          '/assignments/{assignmentId}/response',
          worker,
          w,
          { accepted: true },
          [assignment],
        );
      }
      const results = await Promise.all(
        [first, second].map(async (w) =>
          post(
            r + '/reservation',
            worker,
            { version: await reqVersion(w.request) },
            { ids: [w.request], status: 'race' },
          ),
        ),
      );
      expect(results.map((x) => x.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const winner = results[0].status === 200 ? first : second;
      expect(
        data(await get('/offers/{offerId}/capacity', worker, { ids: [offer] })),
      ).toMatchObject({ capacity: 5, committed: 3, consistent: true });
      await at('/reservation-release', worker, winner);
      await at('/selections', winner.person.self, winner, {
        offerId: offer,
        portions: 2,
        source: 'PATIENT',
      });
      expect(
        data(await get(r, winner.person.self, { ids: [winner.request] })),
      ).toMatchObject({ selectionRevision: 2, portions: 2 });
      await at('/cancellation', winner.person.self, winner, {
        source: 'PATIENT',
      });
      expect(
        data(await get('/offers/{offerId}/capacity', worker, { ids: [offer] })),
      ).toMatchObject({ committed: 0, consistent: true });
    });

    it('P14.06 F/G/J/K/L — retains the rejected preparation and records authorized issue, delivery and receipt separately', async () => {
      const w = await ready();
      await reserve(w);
      const prepBody = {
        mealRevisionId: w.meal.revision,
        portions: w.portions,
      };
      const prior = id(
        await at('/preparations', worker, w, prepBody),
        'preparationId',
      );
      await at(
        '/preparations/{preparationId}/verification',
        worker,
        w,
        { approved: true },
        [prior],
        404,
      );
      await at(
        '/preparations/{preparationId}/verification',
        reviewer,
        w,
        { approved: false, reason: 'INCORRECT_MEAL' },
        [prior],
      );
      const preparationId = id(
        await at('/preparations', worker, w, prepBody),
        'preparationId',
      );
      await at(
        '/preparations/{preparationId}/verification',
        reviewer,
        w,
        { approved: true },
        [prior],
        409,
      );
      await at(
        '/preparations/{preparationId}/verification',
        reviewer,
        w,
        { approved: true },
        [preparationId],
      );
      expect(
        data(
          await get(r + '/preparations', w.person.self, { ids: [w.request] }),
        ),
      ).toMatchObject([
        {
          preparationId,
          approved: true,
          preparedByStaffId: worker.staff,
          verifiedByStaffId: reviewer.staff,
        },
        {
          preparationId: prior,
          approved: false,
          rejectionReason: 'INCORRECT_MEAL',
        },
      ]);
      await at(
        '/issues',
        worker,
        w,
        { preparationId, portions: w.portions, roomId: otherRoom },
        [],
        409,
      );
      const issueId = id(
        await at('/issues', worker, w, {
          preparationId,
          portions: w.portions,
          roomId: room,
        }),
        'issueId',
      );
      expect(
        data(await get(r + '/custody', w.person.self, { ids: [w.request] })),
      ).toMatchObject({
        issueId,
        preparationId,
        deliveryId: null,
        accepted: null,
      });
      await at(
        '/deliveries',
        worker,
        w,
        { issueId, roomId: otherRoom },
        [],
        409,
      );
      const deliveryId = id(
        await at('/deliveries', worker, w, { issueId, roomId: room }),
        'deliveryId',
      );
      await at('/completion', manager, w, {}, [], 409);
      await at(
        '/deliveries/{deliveryId}/receipt',
        (await person(true)).self,
        w,
        { accepted: true, reportedPortions: w.portions, source: 'PATIENT' },
        [deliveryId],
        404,
      );
      await at(
        '/deliveries/{deliveryId}/receipt',
        nurse,
        w,
        { accepted: true, reportedPortions: w.portions, source: 'CARE' },
        [deliveryId],
      );
      expect(
        data(await get(r + '/custody', nurse, { ids: [w.request] })),
      ).toMatchObject({
        issueId,
        deliveryId,
        issuedAt: expect.any(String),
        deliveredAt: expect.any(String),
        receivedAt: expect.any(String),
        accepted: true,
        receivedByStaffId: nurse.staff,
        receiptSource: 'CARE',
      });
      await at('/completion', manager, w);
      await get(r + '/history', w.person.self, { ids: [w.request] });
    });

    it('P14.06 I/M — invalidates stale diet and allergy evidence while retaining prepared and issued obligations', async () => {
      const p = await prepared();
      await verify(p);
      await post(
        c + '/diet-authorizations',
        doctor,
        { dietId: alternativeDiet, sourceReference: code(), version: 1 },
        ctx(p.person),
      );
      expect(
        data(await get(r, p.person.self, { ids: [p.request] })),
      ).toMatchObject({
        verificationCurrent: false,
        preparationId: p.preparation,
      });
      await at(
        '/issues',
        worker,
        p,
        { preparationId: p.preparation, portions: p.portions, roomId: room },
        [],
        409,
      );
      await at('/cancellation', p.person.self, p, { source: 'PATIENT' });
      const pending = data<{ openExceptionId: string; requestStatus: string }>(
        await get(r, p.person.self, { ids: [p.request] }),
      );
      expect(pending).toMatchObject({
        requestStatus: 'OPEN',
        openExceptionId: expect.any(String),
      });
      await at('/completion', manager, p, {}, [], 409);
      await at(
        '/exceptions/{exceptionId}/resolution',
        manager,
        p,
        { outcome: 'CLOSE_UNFULFILLED', reference: code() },
        [pending.openExceptionId],
      );

      const incidentService = await period();
      const incidentMeal = await newMeal({
        ingredientState: 'PRESENT',
        mealState: 'PRESENT',
      });
      const incidentOffer = await publishOffer(incidentService, incidentMeal);
      const x = await issued(
        await prepared(await ready(undefined, incidentMeal, incidentOffer)),
      );
      await post(
        c + '/sensitivities',
        x.person.self,
        { allergenId: allergen, kind: 'ALLERGY', source: 'PATIENT' },
        ctx(x.person),
      );
      await at(
        '/deliveries',
        worker,
        x,
        { issueId: x.issue, roomId: room },
        [],
        409,
      );
      const exception = id(
        await at('/exceptions', worker, x, {
          reason: 'CONTEXT_CHANGED',
          asPatient: false,
        }),
        'exceptionId',
      );
      await at(
        '/exceptions/{exceptionId}/resolution',
        manager,
        x,
        { outcome: 'CLOSE_UNFULFILLED', reference: code() },
        [exception],
      );
      expect(
        data(await get(r + '/custody', x.person.self, { ids: [x.request] })),
      ).toMatchObject({ issueId: x.issue, deliveryId: null });
    });

    it('P14.06 N/O — reauthorizes reads, cursors and idempotent replays', async () => {
      const p = await person(true);
      const keyValue = retry();
      const response = await post('/requests', p.self, payload(p), {
        key: keyValue,
      });
      const requestId = id(response, 'requestId');
      expect(
        data(await post('/requests', p.self, payload(p), { key: keyValue })),
      ).toEqual(data(response));
      await post(
        '/requests',
        p.self,
        { ...payload(p), portions: 1 },
        { key: keyValue, status: 409 },
      );
      await get(r, workerElsewhere, { ids: [requestId], status: 404 });
      await get(r, foreignWorker, {
        hospital: foreign,
        ids: [requestId],
        status: 404,
      });
      await create();
      const first = await get('/requests', worker, { query: { limit: '1' } });
      const next = cursor(first);
      expect(next).toBeTruthy();
      await get('/requests', worker, { query: { limit: '1', cursor: next } });
      await get('/requests', reviewer, {
        query: { limit: '1', cursor: next },
        status: 400,
      });
      await get('/requests', worker, {
        query: { limit: '1', cursor: next, departmentId: department },
        status: 400,
      });
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
        [p.self.membership],
      );
      try {
        await post('/requests', p.self, payload(p), {
          key: keyValue,
          status: 403,
        });
      } finally {
        await owner.query(
          "UPDATE hospitalflow_iam.hospital_memberships SET status='ACTIVE' WHERE id=$1",
          [p.self.membership],
        );
      }
    });

    it('P14.06 N — rolls back a reservation, capacity, audit, outbox and idempotency claim together', async () => {
      const w = await ready();
      const version = await reqVersion(w.request);
      const requestKey = retry();
      const options = { ids: [w.request], key: requestKey };
      const inventory = () =>
        first(
          `SELECT
          (SELECT count(*)::int FROM hospitalflow_nutrition.portion_reservations WHERE request_id=$1) AS reservations,
          (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS audit,
          (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox,
          (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS claims`,
          [w.request, requestKey],
        );
      const before = await inventory();
      await owner.query(`
        CREATE FUNCTION hospitalflow_nutrition.p1406_test_fail_outbox() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
        BEGIN
          IF NEW.payload->>'requestId'=TG_ARGV[0] THEN
            RAISE EXCEPTION 'Synthetic outbox failure' USING ERRCODE='23514';
          END IF;
          RETURN NEW;
        END;
        $$`);
      await owner.query(`CREATE TRIGGER p1406_test_fail_outbox BEFORE INSERT ON hospitalflow_workflow.outbox
        FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.p1406_test_fail_outbox('${w.request}')`);
      try {
        await post(
          r + '/reservation',
          worker,
          { version },
          { ...options, status: 409 },
        );
        expect(await inventory()).toEqual(before);
        expect(await reqVersion(w.request)).toBe(version);
        expect(await capacity()).toMatchObject([
          { committed: 0, consistent: true },
        ]);
      } finally {
        await owner.query(
          'DROP TRIGGER p1406_test_fail_outbox ON hospitalflow_workflow.outbox',
        );
        await owner.query(
          'DROP FUNCTION hospitalflow_nutrition.p1406_test_fail_outbox()',
        );
      }
      const committed = await post(
        r + '/reservation',
        worker,
        { version },
        options,
      );
      expect(
        data(await post(r + '/reservation', worker, { version }, options)),
      ).toEqual(data(committed));
      expect(await inventory()).toMatchObject({ reservations: 1, claims: 1 });
    });

    it('P14.06 — exercises every operation and verifies health and unavailable public routes', async () => {
      const operations = Object.entries(document.paths)
        .filter(([path]) => path.startsWith(prefix + '/'))
        .flatMap(([path, methods]) =>
          Object.keys(methods).map(
            (method) => method.toUpperCase() + ' ' + path,
          ),
        );
      expect(operations).toHaveLength(45);
      expect([...observed].sort()).toEqual(operations.sort());
      await http.get('/health').expect(200);
      await http.get('/health/ready').expect(200);
      for (const path of [
        '/swagger',
        '/api/docs',
        '/openapi.json',
        '/hospitals/context-probe',
      ])
        await http.get(path).expect(404);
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
