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
  radiologyMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const domain = 'hospitalflow_pharmacy';
const signatures = {
  configure_unit: 'uuid,text,text,integer,uuid',
  configure_product: 'uuid,text,uuid,boolean,integer,uuid',
  publish_product:
    'uuid,uuid,text,text,text,text,text,text,uuid,jsonb,integer,uuid',
  configure_location:
    'uuid,uuid,uuid,text,text,hospitalflow_pharmacy.location_kind,boolean,integer,uuid',
  register_batch: 'uuid,uuid,uuid,text,date,text,uuid',
  receive_stock: 'uuid,uuid,uuid,uuid,text,text,uuid',
  transfer_stock: 'uuid,uuid,uuid,uuid,uuid,text,text,uuid',
  record_disposal: 'uuid,uuid,uuid,uuid,text,text,uuid',
  restrict_batch:
    'uuid,uuid,hospitalflow_pharmacy.restriction_reason,text,integer,uuid',
  clear_restriction: 'uuid,uuid,text,integer,uuid',
  record_count:
    'uuid,uuid,uuid,text,hospitalflow_pharmacy.count_reason,uuid,integer,uuid',
  approve_count: 'uuid,uuid,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,jsonb,hospitalflow_workflow.priority,uuid',
  review_item:
    'uuid,uuid,hospitalflow_pharmacy.review_decision,hospitalflow_pharmacy.item_reason,integer,uuid',
  correct_item: 'uuid,uuid,uuid,text,integer,uuid',
  cancel_item: 'uuid,uuid,hospitalflow_pharmacy.item_reason,integer,uuid',
  add_dependency:
    'uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid',
  assign_item: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  reserve_stock: 'uuid,uuid,uuid,boolean,integer,uuid',
  release_stock: 'uuid,uuid,integer,uuid',
  prepare_item: 'uuid,uuid,uuid[],text,integer,uuid',
  verify_preparation:
    'uuid,uuid,boolean,hospitalflow_pharmacy.verification_reason,integer,uuid',
  issue_item: 'uuid,uuid,uuid,integer,uuid',
  confirm_handover:
    'uuid,uuid,boolean,text,hospitalflow_pharmacy.custody_discrepancy,integer,uuid',
  record_return:
    'uuid,uuid,uuid,uuid,uuid,uuid,text,hospitalflow_pharmacy.return_condition,text,uuid',
  close_request: 'uuid,uuid,integer,uuid',
  read_api_revision: 'uuid,uuid',
  read_api_requests: 'uuid,uuid,uuid,uuid,integer,integer',
  read_api_preparations: 'uuid,uuid,integer,integer',
  read_api_custody: 'uuid,uuid',
  read_units: 'uuid',
  read_catalog: 'uuid,integer,integer',
  read_conversions: 'uuid,uuid',
  read_locations: 'uuid,uuid',
  read_availability: 'uuid,uuid,uuid,integer,integer',
  read_ledger: 'uuid,uuid,uuid,integer,integer',
  verify_inventory: 'uuid,uuid,uuid,integer,integer',
  read_counts: 'uuid,uuid,uuid,integer,integer',
  read_restrictions: 'uuid,uuid,integer,integer',
  read_request: 'uuid,uuid',
  read_items: 'uuid,uuid',
  read_allocations: 'uuid,uuid,integer,integer',
  read_handover: 'uuid,uuid,integer,integer',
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
const retry = randomUUID;
const code = () => 'S' + retry().slice(0, 8).toUpperCase();
const day = (delta: number) =>
  new Date(Date.now() + delta * 86400000).toISOString().slice(0, 10);
const denied = '42501';
const invalid = '23514';
const stale = '40001';
const duplicate = '23505';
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
type Actor = {
  id: string;
  email: null;
  profile: string;
  membership: string;
  staff: string;
};
type Person = { patient: string; encounter: string };
type Product = { id: string; revision: string; base: string; code: string };
type ItemInput = { productId: string; unitId: string; quantity: string };
type Order = { request: string; person: Person; items: string[] };
type Work = Order & { item: string };
type Preparation = Work & {
  prep: string;
  stock: string;
  product: Product;
  quantity: string;
};
type Issued = Preparation & {
  handover: string;
  lines: { line_id: string; batch_id: string; issued_quantity: string }[];
};
type Migration = { migration_name: string; checksum: string };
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

describe('Pharmacy and authoritative stock in PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let db: DatabaseService;
  let owner: Client;
  let fixtureClosed = false;
  let h: string;
  let foreign: string;
  let ward: string;
  let department: string;
  let elsewhere: string;
  let radiologyDepartment: string;
  let radiologyRoom: string;
  let foreignDepartment: string;
  let admin: Actor;
  let departmentAdmin: Actor;
  let foreignAdmin: Actor;
  let doctor: Actor;
  let nurse: Actor;
  let anotherNurse: Actor;
  let unrelated: Actor;
  let manager: Actor;
  let worker: Actor;
  let reviewer: Actor;
  let noSpecialization: Actor;
  let outsideDepartment: Actor;
  let foreignPharmacist: Actor;
  let cleaner: Actor;
  let porter: Actor;
  let maintainer: Actor;
  let specialization: string;
  let unit: string;
  let packageUnit: string;
  let fractionalUnit: string;
  let dispenseUnit: string;
  let incompatibleUnit: string;
  let ordinary: string;
  let alternative: string;
  let quarantine: string;
  let foreignLocation: string;
  let product: Product;
  let legacyStudy: { request: string; item: string };
  let legacyLab: { request: string; item: string };
  let legacyAsset: string;
  let legacySlot: string;
  let legacySnapshot: Record<string, unknown>[];
  let staged: Migration[];
  let deployed: Migration[];

  async function scalar(who: Actor, call: Prisma.Sql) {
    const [row] = await db.transactionAs(who, (tx) =>
      tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT ${call} AS id`),
    );
    return row.id;
  }
  function call(op: keyof typeof signatures, args: unknown[]) {
    return expression(domain, op, signatures[op], args);
  }
  function command(
    who: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return scalar(who, call(op, args));
  }
  function read<T = Record<string, unknown>>(
    who: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return db.transactionAs(who, (tx) =>
      tx.$queryRaw<T[]>(Prisma.sql`SELECT * FROM ${call(op, args)}`),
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
  function rad(
    who: Actor,
    op: keyof typeof radiologyCalls,
    ...args: unknown[]
  ) {
    return scalar(
      who,
      expression('hospitalflow_radiology', op, radiologyCalls[op], args),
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
    params: unknown[] = [],
  ) {
    return (await owner.query<T>(sql, params)).rows[0];
  }
  async function key(sql: string, params: unknown[] = []) {
    return (await first<{ id: string }>(sql, params)).id;
  }
  async function actor(
    hospital: string,
    role: string,
    dept?: string,
  ): Promise<Actor> {
    const id = retry();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic pharmacy participant') RETURNING id",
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
  function hospital(label: string) {
    return key(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic pharmacy site','Europe/Berlin') RETURNING id",
      [label],
    );
  }
  function dept(hospitalKey: string) {
    return key(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id",
      [hospitalKey, code()],
    );
  }
  async function person(): Promise<Person> {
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
      [h, encounter, doctor.staff, nurse.staff, anotherNurse.staff],
    );
    return { patient, encounter };
  }
  async function reqVersion(request: string) {
    return (
      await first<{ version: number }>(
        'SELECT version FROM hospitalflow_pharmacy.requests WHERE id=$1',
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
  async function generation(stock: string) {
    return (
      await first<{ safety_generation: number }>(
        'SELECT safety_generation FROM hospitalflow_pharmacy.batches WHERE id=$1',
        [stock],
      )
    ).safety_generation;
  }
  async function balance(batch: string, location = ordinary) {
    return first<{ on_hand: string; reserved: string; version: number }>(
      'SELECT on_hand::text,reserved::text,version FROM hospitalflow_pharmacy.stock_balances WHERE batch_id=$1 AND location_id=$2',
      [batch, location],
    );
  }
  async function newProduct(
    base = unit,
    strength = 'Synthetic strength A',
    form = 'SYNTHETIC_FORM',
    conversions: object[] = [
      { unitId: packageUnit, kind: 'PACKAGE', factor: '3' },
    ],
  ): Promise<Product> {
    const ref = code();
    const id = await command(
      admin,
      'configure_product',
      h,
      ref,
      base,
      true,
      0,
      retry(),
    );
    const revision = await command(
      admin,
      'publish_product',
      h,
      id,
      'Synthetic inventory product',
      form,
      strength,
      null,
      'FIXTURE',
      code(),
      specialization,
      JSON.stringify(conversions),
      0,
      retry(),
    );
    return { id, revision, base, code: ref };
  }
  function location(
    kind = 'ORDINARY',
    deptKey = department,
    who = departmentAdmin,
    hospitalKey = h,
  ) {
    return command(
      who,
      'configure_location',
      hospitalKey,
      deptKey,
      null,
      code(),
      'Synthetic stock area',
      kind,
      true,
      0,
      retry(),
    );
  }
  function batch(p = product, expiry: string | null = day(60), lot = code()) {
    return command(
      worker,
      'register_batch',
      h,
      department,
      p.revision,
      lot,
      expiry === null ? null : new Date(expiry + 'T00:00:00Z'),
      code(),
      retry(),
    );
  }
  function receive(
    stock: string,
    quantity: string,
    locationKey = ordinary,
    inputUnit = unit,
    who = worker,
    ref = code(),
    keyValue = retry(),
  ) {
    return command(
      who,
      'receive_stock',
      h,
      stock,
      locationKey,
      inputUnit,
      quantity,
      ref,
      keyValue,
    );
  }
  async function stocked(
    quantity = '12',
    p = product,
    expiry: string | null = day(60),
    locationKey = ordinary,
  ) {
    const stock = await batch(p, expiry);
    await receive(stock, quantity, locationKey, p.base);
    return stock;
  }
  function transfer(
    stock: string,
    quantity: string,
    from = ordinary,
    to = alternative,
    inputUnit = unit,
  ) {
    return command(
      worker,
      'transfer_stock',
      h,
      stock,
      from,
      to,
      inputUnit,
      quantity,
      code(),
      retry(),
    );
  }
  const ordered = (
    p: Product,
    quantity: string,
    unitKey = p.base,
  ): ItemInput => ({ productId: p.id, unitId: unitKey, quantity });
  async function order(
    items: ItemInput[] = [ordered(product, '6')],
    p?: Person,
    who = doctor,
    keyValue = retry(),
    priority = 'NORMAL',
  ): Promise<Order> {
    const context = p ?? (await person());
    const request = await command(
      who,
      'create_request',
      h,
      context.patient,
      context.encounter,
      ward,
      department,
      JSON.stringify(items),
      priority,
      keyValue,
    );
    const raw = await owner.query<{ id: string }>(
      'SELECT id FROM hospitalflow_pharmacy.request_items WHERE request_id=$1 ORDER BY position',
      [request],
    );
    return { request, person: context, items: raw.rows.map((i) => i.id) };
  }
  async function review(
    o: Order,
    item = o.items[0],
    outcome = 'APPROVED',
    reason: string | null = null,
    by = reviewer,
  ) {
    return command(
      by,
      'review_item',
      h,
      item,
      outcome,
      reason,
      await reqVersion(o.request),
      retry(),
    );
  }
  async function assign(o: Order, item = o.items[0], to = worker) {
    const assignment = await command(
      manager,
      'assign_item',
      h,
      item,
      to.staff,
      false,
      await reqVersion(o.request),
      retry(),
    );
    await command(
      to,
      'respond_assignment',
      h,
      item,
      assignment,
      true,
      await reqVersion(o.request),
      retry(),
    );
    return { ...o, item };
  }
  async function ready(quantity = '6', p = product, context?: Person) {
    const o = await order([ordered(p, quantity)], context);
    await review(o);
    return assign(o);
  }
  async function reserve(
    w: Work,
    partial = false,
    locationKey = ordinary,
    expected?: number,
    keyValue = retry(),
  ) {
    return command(
      worker,
      'reserve_stock',
      h,
      w.item,
      locationKey,
      partial,
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  async function release(
    w: Work,
    who = worker,
    expected?: number,
    keyValue = retry(),
  ) {
    return command(
      who,
      'release_stock',
      h,
      w.item,
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  async function allocations(w: Work) {
    const rows = await read<{
      reservation_id: string;
      batch_id: string;
      quantity: string;
      status: string;
    }>(worker, 'read_allocations', h, w.item, 100, 0);
    return rows;
  }
  async function prepare(
    w: Work,
    quantity = '6',
    ids?: string[],
    who = worker,
    keyValue = retry(),
  ) {
    return command(
      who,
      'prepare_item',
      h,
      w.item,
      ids ?? (await allocations(w)).map((a) => a.reservation_id),
      quantity,
      await reqVersion(w.request),
      keyValue,
    );
  }
  async function verify(
    w: Work,
    prep: string,
    approve = true,
    who = reviewer,
    expected?: number,
  ) {
    return command(
      who,
      'verify_preparation',
      h,
      prep,
      approve,
      approve ? null : 'ALLOCATION_REVIEW',
      expected ?? (await reqVersion(w.request)),
      retry(),
    );
  }
  async function prepared(
    quantity = '6',
    p = product,
    stockKey?: string,
  ): Promise<Preparation> {
    const stock = stockKey ?? (await stocked('12', p));
    const w = await ready(quantity, p);
    await reserve(w);
    const prep = await prepare(w, quantity);
    return { ...w, prep, stock, product: p, quantity };
  }
  async function issue(
    w: Work,
    prep: string,
    receiver = nurse,
    expected?: number,
    keyValue = retry(),
    who = worker,
  ) {
    return command(
      who,
      'issue_item',
      h,
      prep,
      receiver.staff,
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  async function issued(p?: Preparation): Promise<Issued> {
    const w = p ?? (await prepared());
    await verify(w, w.prep);
    const handover = await issue(w, w.prep);
    const lines = await read<Issued['lines'][number]>(
      worker,
      'read_handover',
      h,
      handover,
      100,
      0,
    );
    return { ...w, handover, lines };
  }
  async function confirm(
    w: Issued,
    quantity = w.quantity,
    accepted = true,
    who = nurse,
    expected?: number,
    keyValue = retry(),
  ) {
    return command(
      who,
      'confirm_handover',
      h,
      w.handover,
      accepted,
      quantity,
      accepted ? null : 'QUANTITY',
      expected ?? (await reqVersion(w.request)),
      keyValue,
    );
  }
  function returnStock(
    w: Issued,
    quantity: string,
    ref = code(),
    keyValue = retry(),
    stockKey = w.stock,
    destination = quarantine,
  ) {
    return command(
      worker,
      'record_return',
      h,
      w.lines[0].line_id,
      w.product.id,
      stockKey,
      destination,
      w.product.base,
      quantity,
      'UNRESOLVED',
      ref,
      keyValue,
    );
  }
  async function restrict(
    stock: string,
    reason = 'RECALL',
    expected?: number,
    who = reviewer,
  ) {
    return command(
      who,
      'restrict_batch',
      h,
      stock,
      reason,
      code(),
      expected ?? (await generation(stock)),
      retry(),
    );
  }
  async function close(o: Order) {
    return command(
      manager,
      'close_request',
      h,
      o.request,
      await reqVersion(o.request),
      retry(),
    );
  }
  async function count(
    stock: string,
    value: string,
    prev: string | null = null,
    who = worker,
    expected?: number,
  ) {
    return command(
      who,
      'record_count',
      h,
      stock,
      ordinary,
      value,
      'COUNT_VARIANCE',
      prev,
      expected ?? (await balance(stock)).version,
      retry(),
    );
  }
  async function approve(stock: string, countKey: string, who = reviewer) {
    return command(
      who,
      'approve_count',
      h,
      countKey,
      (await balance(stock)).version,
      retry(),
    );
  }
  async function closeEncounter(p: Person) {
    return db.transactionAs(
      doctor,
      (tx) =>
        tx.$executeRaw`SELECT hospitalflow_care.transition_encounter(${h}::uuid,${p.encounter}::uuid,'COMPLETED')`,
    );
  }
  async function history() {
    return (
      await owner.query<Migration>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }
  async function equipmentSnapshot() {
    return (
      await owner.query(
        `SELECT to_jsonb(a) AS asset,to_jsonb(r) AS reservation
      FROM hospitalflow_equipment.assets a JOIN hospitalflow_equipment.reservations r ON r.hospital_id=a.hospital_id AND r.asset_id=a.id
      WHERE a.id=$1 ORDER BY r.id`,
        [legacyAsset],
      )
    ).rows;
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
    legacySnapshot = await equipmentSnapshot();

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
  }

  beforeAll(async () => {
    const began = performance.now();
    fixture = await startPostgres('hospitalflow_p021006_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('radiology');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    db = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    h = await hospital('PHARMACY-A');
    foreign = await hospital('PHARMACY-B');
    ward = await dept(h);
    department = await dept(h);
    elsewhere = await dept(h);
    radiologyDepartment = await dept(h);
    foreignDepartment = await dept(foreign);
    admin = await actor(h, 'HOSPITAL_ADMIN');
    departmentAdmin = await actor(h, 'DEPARTMENT_ADMIN', department);
    foreignAdmin = await actor(foreign, 'HOSPITAL_ADMIN');
    doctor = await actor(h, 'DOCTOR', ward);
    nurse = await actor(h, 'NURSE', ward);
    anotherNurse = await actor(h, 'HEAD_NURSE', ward);
    unrelated = await actor(h, 'DOCTOR', ward);
    manager = await actor(h, 'PHARMACIST', department);
    worker = await actor(h, 'PHARMACIST', department);
    reviewer = await actor(h, 'PHARMACIST', department);
    noSpecialization = await actor(h, 'PHARMACIST', department);
    outsideDepartment = await actor(h, 'PHARMACIST', elsewhere);
    foreignPharmacist = await actor(foreign, 'PHARMACIST', foreignDepartment);
    cleaner = await actor(h, 'CLEANER', department);
    porter = await actor(h, 'TRANSPORT_STAFF', department);
    maintainer = await actor(h, 'MAINTENANCE_STAFF', department);
    specialization = await key(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,'SYNTHETIC_SCOPE','Synthetic authority fixture') RETURNING id",
      [h],
    );
    for (const who of [worker, reviewer, manager, outsideDepartment])
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
        [h, who.staff, specialization],
      );
    await seedPreviousDomains();
    staged = await history();
    const started = performance.now();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    const incremental = Math.round(performance.now() - started);
    deployed = await history();
    unit = await command(
      admin,
      'configure_unit',
      h,
      'SYNTHETIC_UNIT',
      'Synthetic count unit',
      0,
      retry(),
    );
    packageUnit = await command(
      admin,
      'configure_unit',
      h,
      'SYNTHETIC_PACKAGE',
      'Synthetic inventory package',
      0,
      retry(),
    );
    fractionalUnit = await command(
      admin,
      'configure_unit',
      h,
      'SYNTHETIC_FRACTION',
      'Synthetic fractional unit',
      6,
      retry(),
    );
    dispenseUnit = await command(
      admin,
      'configure_unit',
      h,
      'SYNTHETIC_DISPENSE',
      'Synthetic dispensing unit',
      3,
      retry(),
    );
    incompatibleUnit = await command(
      admin,
      'configure_unit',
      h,
      'SYNTHETIC_OTHER',
      'Synthetic incompatible unit',
      0,
      retry(),
    );
    foreignLocation = await location(
      'ORDINARY',
      foreignDepartment,
      foreignAdmin,
      foreign,
    );
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'P02.10.06 fixture setup: %d ms (incremental deploy: %d ms)',
        Math.round(performance.now() - began),
        incremental,
      );
  });
  beforeEach(async () => {
    ordinary = await location();
    alternative = await location();
    quarantine = await location('QUARANTINE');
    product = await newProduct();
  });
  afterAll(async () => {
    try {
      if (!fixtureClosed) await db?.onApplicationShutdown();
    } finally {
      if (!fixtureClosed) await fixture?.stop();
    }
  });

  it('preserves fourteen historical checksums and prior temporal, asset and clinical records on incremental and repeat deployment', async () => {
    expect(staged).toHaveLength(14);
    expect(staged.at(-1)?.migration_name).toBe(radiologyMigration);
    expect(deployed).toHaveLength(42);
    expect(deployed.slice(0, 14)).toEqual(staged);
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
    for (const row of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + row.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        row.checksum,
      );
    }
    expect(legacySnapshot).toHaveLength(2);
    expect(await equipmentSnapshot()).toEqual(legacySnapshot);
    expect(
      await first(
        'SELECT purpose,planned_start,confirmed_at,released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
        [legacySlot],
      ),
    ).toMatchObject({
      purpose: 'RADIOLOGY',
      planned_start: expect.any(Date),
      confirmed_at: expect.any(Date),
      released_at: null,
    });
    expect(
      await first(
        'SELECT request_id FROM hospitalflow_radiology.request_items WHERE id=$1',
        [legacyStudy.item],
      ),
    ).toEqual({ request_id: legacyStudy.request });
    expect(
      await first(
        'SELECT order_id FROM hospitalflow_laboratory.order_items WHERE id=$1',
        [legacyLab.item],
      ),
    ).toEqual({ order_id: legacyLab.request });
    expect(
      (await runPrisma(fixture, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await history()).toEqual(deployed);
    expect(await equipmentSnapshot()).toEqual(legacySnapshot);
  });

  it('P02.12 keeps a human-authorized Pharmacy recall traceable without disclosing inventory or creating a notification', async () => {
    const lot = await batch();
    const restriction = await restrict(lot, 'RECALL');
    const lookup = await owner.query<{ id: string }>(
      `SELECT e.id FROM hospitalflow_workflow.workflow_events e
      JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
      WHERE e.event_type='pharmacy.inventory.batch_restricted' AND e.resource_id=$1 AND e.hospital_id=$2`,
      [restriction, h],
    );
    expect(lookup.rows).toHaveLength(1);
    const workerConnection = await fixture.connect(roles.notificationWorker);
    await db.transactionAs(
      admin,
      (tx) =>
        tx.$queryRaw`SELECT hospitalflow_communication.configure_worker(${h}::uuid,true,0,${retry()}::uuid)`,
    );
    const source = lookup.rows[0].id;
    const handoff = await workerConnection.query(
      'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
      [h, source],
    );
    expect(handoff.rows).toMatchObject([
      { event_id: source, outcome: 'NO_POLICY', recipient_count: 0 },
    ]);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_communication.notifications WHERE event_id=$1',
          [source],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await owner.query(
          'SELECT published_at FROM hospitalflow_workflow.outbox WHERE event_id=$1',
          [source],
        )
      ).rows,
    ).toEqual([{ published_at: null }]);
  });

  it('PH-01 scopes the catalog and keeps immutable product identity and historical revisions', async () => {
    await expect(
      command(nurse, 'configure_unit', h, code(), 'Synthetic unit', 0, retry()),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        admin,
        'configure_unit',
        h,
        code(),
        'Synthetic invalid precision',
        7,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    expect(await read(doctor, 'read_units', h)).toContainEqual(
      expect.objectContaining({ unit_id: unit, decimal_places: 0 }),
    );
    expect(
      await read(doctor, 'read_conversions', h, product.revision),
    ).toMatchObject([
      { input_unit_id: packageUnit, kind: 'PACKAGE', factor: '3.000000' },
    ]);
    const previous = await order([ordered(product, '2', packageUnit)]);
    for (const [form, strength] of [
      ['SYNTHETIC_DIFFERENT', 'Synthetic strength A'],
      ['SYNTHETIC_FORM', 'Synthetic strength B'],
    ])
      await expect(
        command(
          admin,
          'publish_product',
          h,
          product.id,
          'Synthetic changed identity',
          form,
          strength,
          null,
          'FIXTURE',
          null,
          specialization,
          '[]',
          1,
          retry(),
        ),
      ).rejects.toMatchObject(pgError(invalid));
    const different = await newProduct(
      unit,
      'Synthetic strength B',
      'SYNTHETIC_OTHER_FORM',
    );
    expect(different.id).not.toBe(product.id);
    const rev = await command(
      admin,
      'publish_product',
      h,
      product.id,
      'Synthetic revision B',
      'SYNTHETIC_FORM',
      'Synthetic strength A',
      null,
      'FIXTURE',
      null,
      specialization,
      JSON.stringify([{ unitId: packageUnit, kind: 'PACKAGE', factor: '5' }]),
      1,
      retry(),
    );
    const current = await order([ordered(product, '2', packageUnit)]);
    expect(await read(doctor, 'read_items', h, previous.request)).toMatchObject(
      [
        {
          revision_id: product.revision,
          ordered_quantity: '2.000000',
          base_quantity: '6.000000',
        },
      ],
    );
    expect(await read(doctor, 'read_items', h, current.request)).toMatchObject([
      { revision_id: rev, base_quantity: '10.000000' },
    ]);
    await command(
      admin,
      'configure_product',
      h,
      product.code,
      unit,
      false,
      2,
      retry(),
    );
    await expect(order()).rejects.toMatchObject(pgError(invalid));
    expect(await read(doctor, 'read_catalog', h, 100, 0)).not.toContainEqual(
      expect.objectContaining({ product_id: product.id }),
    );
    await expect(
      owner.query(
        'UPDATE hospitalflow_pharmacy.product_revisions SET display_name=$2 WHERE id=$1',
        [product.revision, 'Synthetic rewrite'],
      ),
    ).rejects.toMatchObject({ code: invalid });
  });

  it('PH-10 receives exact units, protects lot identity and projects only the append-only ledger', async () => {
    const p = await newProduct(
      fractionalUnit,
      'Synthetic strength A',
      'SYNTHETIC_FORM',
      [{ unitId: dispenseUnit, kind: 'DISPENSING', factor: '0.125' }],
    );
    const lot = code();
    const stock = await batch(p, day(80), lot);
    await expect(batch(p, day(90), lot)).rejects.toMatchObject(
      pgError(duplicate),
    );
    await expect(
      command(
        foreignPharmacist,
        'register_batch',
        foreign,
        foreignDepartment,
        p.revision,
        code(),
        new Date(day(80) + 'T00:00:00Z'),
        null,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    const tx = await receive(stock, '2.016', ordinary, dispenseUnit);
    await receive(stock, '0.000001', ordinary, fractionalUnit);
    expect(await balance(stock)).toMatchObject({
      on_hand: '0.252001',
      reserved: '0.000000',
    });
    expect(
      await read(worker, 'read_ledger', h, ordinary, stock, 10, 0),
    ).toContainEqual(
      expect.objectContaining({
        transaction_id: tx,
        kind: 'RECEIPT',
        input_unit_id: dispenseUnit,
        input_quantity: '2.016000',
        signed_quantity: '0.252000',
        conversion_id: expect.any(String),
      }),
    );
    for (const value of ['0', '-1', 'NaN', 'Infinity', '1e2', '0.0000001'])
      await expect(
        receive(stock, value, ordinary, fractionalUnit),
      ).rejects.toMatchObject(pgError(invalid));
    await expect(
      receive(stock, '1', ordinary, incompatibleUnit),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(receive(await batch(), '1.0')).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(
      owner.query(
        'UPDATE hospitalflow_pharmacy.stock_balances SET on_hand=9 WHERE batch_id=$1',
        [stock],
      ),
    ).rejects.toMatchObject({ code: invalid });
    await expect(
      owner.query(
        'UPDATE hospitalflow_pharmacy.stock_entries SET signed_quantity=9 WHERE transaction_id=$1',
        [tx],
      ),
    ).rejects.toMatchObject({ code: invalid });
    await expect(
      owner.query(
        'INSERT INTO hospitalflow_pharmacy.stock_entries(hospital_id,transaction_id,line_number,batch_id,location_id,product_id,product_revision_id,base_unit_id,input_unit_id,conversion_id,input_quantity,signed_quantity) SELECT hospital_id,transaction_id,99,batch_id,location_id,product_id,product_revision_id,base_unit_id,input_unit_id,conversion_id,input_quantity,signed_quantity FROM hospitalflow_pharmacy.stock_entries WHERE transaction_id=$1',
        [tx],
      ),
    ).rejects.toMatchObject({ code: invalid });
    expect(
      await read(worker, 'verify_inventory', h, ordinary, stock, 20, 0),
    ).toMatchObject([
      {
        recorded_quantity: '0.252001',
        ledger_quantity: '0.252001',
        consistent: true,
      },
    ]);
  });

  it('serializes duplicate receipt retries and protects duplicate external references', async () => {
    const stock = await batch();
    const idempotency = retry();
    const ref = code();
    const [firstId, secondId] = await Promise.all([
      receive(stock, '2', ordinary, packageUnit, worker, ref, idempotency),
      receive(stock, '2', ordinary, packageUnit, worker, ref, idempotency),
    ]);
    expect(secondId).toBe(firstId);
    expect(await balance(stock)).toMatchObject({ on_hand: '6.000000' });
    await expect(
      receive(stock, '3', ordinary, packageUnit, worker, ref, idempotency),
    ).rejects.toMatchObject(pgError(duplicate));
    await expect(
      receive(stock, '2', ordinary, packageUnit, reviewer, ref),
    ).rejects.toMatchObject(pgError(duplicate));
    expect(
      await read(worker, 'read_ledger', h, ordinary, stock, 10, 0),
    ).toHaveLength(1);
  });

  it('balances both legs of a transfer and prevents movement of reserved or foreign stock', async () => {
    const stock = await stocked('9');
    const w = await ready('6');
    await reserve(w);
    await expect(transfer(stock, '4')).rejects.toMatchObject(pgError(invalid));
    expect(await balance(stock)).toMatchObject({
      on_hand: '9.000000',
      reserved: '6.000000',
    });
    expect(await balance(stock, alternative)).toBeUndefined();
    await expect(
      transfer(stock, '1', ordinary, foreignLocation),
    ).rejects.toMatchObject(pgError(denied));
    const tx = await transfer(stock, '1', ordinary, alternative, packageUnit);
    expect(await balance(stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '6.000000',
    });
    expect(await balance(stock, alternative)).toMatchObject({
      on_hand: '3.000000',
      reserved: '0.000000',
    });
    const { rows } = await owner.query(
      'SELECT location_id,signed_quantity::text FROM hospitalflow_pharmacy.stock_entries WHERE transaction_id=$1 ORDER BY line_number',
      [tx],
    );
    expect(rows).toEqual([
      { location_id: ordinary, signed_quantity: '-3.000000' },
      { location_id: alternative, signed_quantity: '3.000000' },
    ]);
    await expect(transfer(stock, '1')).rejects.toMatchObject(pgError(invalid));
  });

  it('serializes a transfer racing a reservation without overbooking or a negative balance', async () => {
    const stock = await stocked('6');
    const w = await ready('5');
    const [allocation, move] = await Promise.allSettled([
      reserve(w),
      transfer(stock, '4'),
    ]);
    expect(
      [allocation, move].filter((a) => a.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      [allocation, move].find((a) => a.status === 'rejected')?.reason,
    ).toMatchObject(pgError(invalid));
    expect(await balance(stock)).toMatchObject(
      allocation.status === 'fulfilled'
        ? { on_hand: '6.000000', reserved: '5.000000' }
        : { on_hand: '2.000000', reserved: '0.000000' },
    );
    expect(
      await read(worker, 'verify_inventory', h, ordinary, stock, 10, 0),
    ).toMatchObject([{ consistent: true }]);
  });

  it('PH-02 and PH-03 validate patient context, separate review and preserve explicit clarification and correction', async () => {
    const p = await person();
    const another = await person();
    const second = await newProduct();
    const idempotency = retry();
    const intended = [ordered(product, '6'), ordered(second, '2')];
    const o = await order(intended, p, doctor, idempotency, 'HIGH');
    expect(
      (await order(intended, p, doctor, idempotency, 'HIGH')).request,
    ).toBe(o.request);
    await expect(
      order([ordered(product, '7')], p, doctor, idempotency),
    ).rejects.toMatchObject(pgError(duplicate));
    await expect(order(intended, p, nurse)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(order(intended, p, unrelated)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(
      command(
        doctor,
        'create_request',
        h,
        another.patient,
        p.encounter,
        ward,
        department,
        JSON.stringify(intended),
        'NORMAL',
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        foreignPharmacist,
        'create_request',
        h,
        p.patient,
        p.encounter,
        ward,
        department,
        JSON.stringify(intended),
        'NORMAL',
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    expect(await read(doctor, 'read_request', h, o.request)).toMatchObject([
      {
        status: 'OPEN',
        priority: 'HIGH',
        version: 0,
        total_items: 2n,
        resolved_items: 0n,
      },
    ]);
    await expect(
      review(o, o.items[0], 'APPROVED', null, noSpecialization),
    ).rejects.toMatchObject(pgError(denied));
    await expect(review(o, o.items[0], 'CLARIFICATION')).rejects.toMatchObject(
      pgError(invalid),
    );
    await review(o, o.items[0], 'CLARIFICATION', 'CONTEXT_UNRESOLVED');
    const replacement = await command(
      doctor,
      'correct_item',
      h,
      o.items[0],
      unit,
      '4',
      await reqVersion(o.request),
      retry(),
    );
    expect(await read(nurse, 'read_items', h, o.request)).toMatchObject([
      {
        item_id: o.items[0],
        review_decision: 'CLARIFICATION',
        disposition_reason: 'QUANTITY_CORRECTION',
        task_status: 'CANCELLED',
      },
      { item_id: o.items[1], review_decision: null, task_status: 'PENDING' },
      {
        item_id: replacement,
        replaces_id: o.items[0],
        product_id: product.id,
        revision_id: product.revision,
        base_quantity: '4.000000',
      },
    ]);
    await review(o, o.items[1], 'REJECTED', 'ORDERING_REVIEW');
    await expect(close(o)).rejects.toMatchObject(pgError(invalid));
    await command(
      doctor,
      'cancel_item',
      h,
      replacement,
      'ORDERING_REVIEW',
      await reqVersion(o.request),
      retry(),
    );
    await close(o);
    expect(await read(doctor, 'read_request', h, o.request)).toMatchObject([
      { status: 'CANCELLED', resolved_items: 3n },
    ]);
  });

  it('PH-04 through PH-06 select FEFO deterministically without substitution or physical debit', async () => {
    const early = await stocked('2', product, day(20));
    const next = await stocked('2', product, day(25));
    const tie = await stocked('2', product, day(25));
    const other = await newProduct(unit, 'Synthetic strength B');
    await stocked('100', other, day(12));
    const w = await ready('4');
    await reserve(w);
    const selected = await allocations(w);
    expect(selected.map((a) => a.batch_id)).toEqual([
      early,
      [next, tie].sort((left, right) => left.localeCompare(right))[0],
    ]);
    expect(selected.map((a) => a.quantity)).toEqual(['2.000000', '2.000000']);
    expect(await balance(early)).toMatchObject({
      on_hand: '2.000000',
      reserved: '2.000000',
    });
    expect(
      await read(worker, 'read_ledger', h, ordinary, early, 10, 0),
    ).toMatchObject([{ kind: 'RECEIPT' }]);
    await expect(reserve(w)).rejects.toMatchObject(pgError(invalid));
    const old = await ready('8');
    await expect(reserve(old)).rejects.toMatchObject(pgError(invalid));
    expect(await allocations(old)).toEqual([]);
  });

  it('records an explicit partial allocation and completes it with independent immutable batch lines', async () => {
    const early = await stocked('3');
    const w = await ready('7');
    await expect(reserve(w)).rejects.toMatchObject(pgError(invalid));
    expect(await balance(early)).toMatchObject({ reserved: '0.000000' });
    expect(await allocations(w)).toEqual([]);
    await reserve(w, true);
    expect(await read(doctor, 'read_items', h, w.request)).toMatchObject([
      {
        allocation_status: 'PARTIALLY_RESERVED',
        reserved_quantity: '3.000000',
      },
    ]);
    await expect(prepare(w, '7')).rejects.toMatchObject(pgError(invalid));
    const later = await stocked('5', product, day(70));
    await reserve(w);
    expect(await allocations(w)).toMatchObject([
      { batch_id: early, quantity: '3.000000', status: 'RESERVED' },
      { batch_id: later, quantity: '4.000000', status: 'RESERVED' },
    ]);
    expect(await balance(later)).toMatchObject({ reserved: '4.000000' });
    await expect(release(w, nurse)).rejects.toMatchObject(pgError(denied));
  });

  it('does not over-reserve when two multi-batch transactions compete for the same stock', async () => {
    const firstStock = await stocked('3', product, day(25));
    const secondStock = await stocked('3', product, day(30));
    const firstRequest = await ready('5');
    const secondRequest = await ready('5');
    const decisions = await Promise.allSettled([
      reserve(firstRequest),
      reserve(secondRequest),
    ]);
    expect(decisions.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect(
      decisions.find((a) => a.status === 'rejected')?.reason,
    ).toMatchObject(pgError(invalid));
    expect(await balance(firstStock)).toMatchObject({
      on_hand: '3.000000',
      reserved: '3.000000',
    });
    expect(await balance(secondStock)).toMatchObject({
      on_hand: '3.000000',
      reserved: '2.000000',
    });
    expect(
      await allocations(
        decisions[0].status === 'rejected' ? firstRequest : secondRequest,
      ),
    ).toEqual([]);
  });

  it('excludes expired, unknown, quarantined and recalled stock, with hospital-local expiry at the start of the date', async () => {
    const expired = await batch(product, day(-4));
    const unknown = await batch(product, null);
    const active = await stocked('3');
    const q = await stocked('5');
    await expect(receive(expired, '3')).rejects.toMatchObject(pgError(invalid));
    await expect(receive(unknown, '3')).rejects.toMatchObject(pgError(invalid));
    await receive(expired, '3', quarantine);
    await receive(unknown, '3', quarantine);
    await restrict(active);
    await restrict(q, 'QUARANTINE');
    const candidates = await read(
      worker,
      'read_availability',
      h,
      ordinary,
      product.id,
      20,
      0,
    );
    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          batch_id: active,
          classification: 'RECALLED',
          available_quantity: '0',
        }),
        expect.objectContaining({
          batch_id: q,
          classification: 'QUARANTINED',
          available_quantity: '0',
        }),
      ]),
    );
    const restricted = await read(
      worker,
      'read_availability',
      h,
      quarantine,
      product.id,
      20,
      0,
    );
    expect(restricted).toContainEqual(
      expect.objectContaining({
        batch_id: unknown,
        expires_on: null,
        available_quantity: '0',
      }),
    );
    const w = await ready('1');
    await expect(reserve(w)).rejects.toMatchObject(pgError(invalid));
    await expect(transfer(q, '1', ordinary, alternative)).rejects.toMatchObject(
      pgError(invalid),
    );

    await owner.query(
      "UPDATE hospitalflow.hospitals SET timezone='Pacific/Pago_Pago' WHERE id=$1",
      [h],
    );
    try {
      const { expiry } = await first<{ expiry: string }>(
        "SELECT to_char((clock_timestamp() AT TIME ZONE 'Pacific/Kiritimati')::date,'YYYY-MM-DD') AS expiry",
      );
      const midnight = await stocked('1', product, expiry);
      await reserve(w);
      await owner.query(
        "UPDATE hospitalflow.hospitals SET timezone='Pacific/Kiritimati' WHERE id=$1",
        [h],
      );
      expect(
        await read(worker, 'read_availability', h, ordinary, product.id, 20, 0),
      ).toContainEqual(
        expect.objectContaining({
          batch_id: midnight,
          classification: 'EXPIRED',
          reserved_quantity: '1.000000',
          available_quantity: '0',
        }),
      );
      await expect(prepare(w, '1')).rejects.toMatchObject(pgError(invalid));
      await release(w);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET timezone='Europe/Berlin' WHERE id=$1",
        [h],
      );
    }
  });

  it('serializes a restriction racing an allocation and preserves the restricted balance', async () => {
    const stock = await stocked('8');
    const w = await ready('6');
    const gate = await generation(stock);
    const [allocated, restricted] = await Promise.allSettled([
      reserve(w),
      restrict(stock, 'QUALITY', gate),
    ]);
    expect(restricted.status).toBe('fulfilled');
    if (allocated.status === 'rejected')
      expect(allocated.reason).toMatchObject(pgError(invalid));
    const available = await read(
      worker,
      'read_availability',
      h,
      ordinary,
      product.id,
      20,
      0,
    );
    expect(available).toMatchObject([
      {
        batch_id: stock,
        classification: 'RESTRICTED',
        physical_quantity: '8.000000',
        available_quantity: '0',
        reserved_quantity:
          allocated.status === 'fulfilled' ? '6.000000' : '0.000000',
      },
    ]);
    if (allocated.status === 'fulfilled') {
      expect(await allocations(w)).toMatchObject([
        { status: 'ATTENTION_REQUIRED' },
      ]);
      await expect(prepare(w)).rejects.toMatchObject(pgError(invalid));
      await release(w);
      expect(await balance(stock)).toMatchObject({
        on_hand: '8.000000',
        reserved: '0.000000',
      });
    }
    await expect(reserve(await ready())).rejects.toMatchObject(
      pgError(invalid),
    );
  });

  it('PH-07 and PH-08 require the exact allocation set and a separately verified corrective preparation', async () => {
    const stock = await stocked('12');
    const w = await ready('6');
    await expect(prepare(w)).rejects.toMatchObject(pgError(invalid));
    await reserve(w);
    const other = await ready('2');
    await reserve(other);
    const wrong = (await allocations(other))[0].reservation_id;
    await expect(prepare(w, '6', [wrong])).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(prepare(w, '7')).rejects.toMatchObject(pgError(invalid));
    await expect(prepare(w, '6', undefined, reviewer)).rejects.toMatchObject(
      pgError(denied),
    );
    const p1 = await prepare(w);
    await expect(verify(w, p1, true, worker)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(verify(w, p1, true, noSpecialization)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(issue(w, p1)).rejects.toMatchObject(pgError(invalid));
    await verify(w, p1, false);
    await expect(issue(w, p1)).rejects.toMatchObject(pgError(invalid));
    const p2 = await prepare(w);
    expect(p2).not.toBe(p1);
    await expect(verify(w, p1)).rejects.toMatchObject(pgError(invalid));
    await verify(w, p2);
    const { rows } = await owner.query(
      `SELECT p.id,p.revision,v.approved,v.rejection_reason,x.status
      FROM hospitalflow_pharmacy.preparations p JOIN hospitalflow_pharmacy.preparation_verifications v ON v.preparation_id=p.id
      JOIN hospitalflow_workflow.task_verifications x ON x.id=p.workflow_verification_id WHERE p.item_id=$1 ORDER BY p.revision`,
      [w.item],
    );
    expect(rows).toEqual([
      {
        id: p1,
        revision: 1,
        approved: false,
        rejection_reason: 'ALLOCATION_REVIEW',
        status: 'REJECTED',
      },
      {
        id: p2,
        revision: 2,
        approved: true,
        rejection_reason: null,
        status: 'APPROVED',
      },
    ]);
    expect(await balance(stock)).toMatchObject({
      on_hand: '12.000000',
      reserved: '8.000000',
    });
  });

  it('preserves an active preparation after recall and keeps its old authorization invalid after independent clearance', async () => {
    const w = await prepared();
    await verify(w, w.prep);
    const restriction = await restrict(w.stock, 'RECALL');
    await expect(issue(w, w.prep)).rejects.toMatchObject(pgError(invalid));
    await expect(release(w)).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        doctor,
        'cancel_item',
        h,
        w.item,
        'PRODUCT_UNAVAILABLE',
        await reqVersion(w.request),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        reviewer,
        'clear_restriction',
        h,
        restriction,
        code(),
        await generation(w.stock),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      command(
        outsideDepartment,
        'clear_restriction',
        h,
        restriction,
        code(),
        await generation(w.stock),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await command(
      manager,
      'clear_restriction',
      h,
      restriction,
      code(),
      await generation(w.stock),
      retry(),
    );
    expect(
      await read(worker, 'read_restrictions', h, w.stock, 20, 0),
    ).toMatchObject([
      {
        restriction_id: restriction,
        reason: 'RECALL',
        cleared_at: expect.any(String),
      },
    ]);
    expect(await allocations(w)).toMatchObject([
      { status: 'ATTENTION_REQUIRED', end_reason: null },
    ]);
    expect(await read(doctor, 'read_items', h, w.request)).toMatchObject([
      {
        preparation_id: w.prep,
        allocation_status: 'ATTENTION_REQUIRED',
        handover_id: null,
      },
    ]);
    await expect(issue(w, w.prep)).rejects.toMatchObject(pgError(invalid));
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '12.000000',
      reserved: '6.000000',
    });
  });

  it('serializes verification against a preparation amendment', async () => {
    const w = await prepared();
    const expected = await reqVersion(w.request);
    const ids = (await allocations(w)).map((a) => a.reservation_id);
    const [verified, amended] = await Promise.allSettled([
      verify(w, w.prep, true, reviewer, expected),
      command(
        worker,
        'prepare_item',
        h,
        w.item,
        ids,
        w.quantity,
        expected,
        retry(),
      ),
    ]);
    expect(verified.status).toBe('fulfilled');
    expect(amended).toMatchObject({
      status: 'rejected',
      reason: pgError(/^(23514|40001)$/),
    });
    expect(await read(worker, 'read_items', h, w.request)).toMatchObject([
      { preparation_id: w.prep, verified: true },
    ]);
  });

  it('PH-09 debits at issue exactly once, binds the named receiver and confirms custody without another debit', async () => {
    const w = await prepared();
    await verify(w, w.prep);
    await expect(
      issue(w, w.prep, nurse, undefined, retry(), reviewer),
    ).rejects.toMatchObject(pgError(denied));
    await expect(issue(w, w.prep, unrelated)).rejects.toMatchObject(
      pgError(denied),
    );
    const expected = await reqVersion(w.request);
    const idempotency = retry();
    const [left, right] = await Promise.all([
      issue(w, w.prep, nurse, expected, idempotency),
      issue(w, w.prep, nurse, expected, idempotency),
    ]);
    expect(left).toBe(right);
    await expect(issue(w, w.prep)).rejects.toMatchObject(pgError(invalid));
    const lines = await read<Issued['lines'][number]>(
      worker,
      'read_handover',
      h,
      left,
      20,
      0,
    );
    const evidence = { ...w, handover: left, lines };
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
    expect(await allocations(w)).toMatchObject([
      { status: 'ISSUED', end_reason: 'ISSUED' },
    ]);
    await expect(
      confirm(evidence, '6', true, anotherNurse),
    ).rejects.toMatchObject(pgError(denied));
    await expect(confirm(evidence, '5')).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(close(w)).rejects.toMatchObject(pgError(invalid));
    const current = await reqVersion(w.request);
    const receiptKey = retry();
    expect(await confirm(evidence, '6', true, nurse, current, receiptKey)).toBe(
      left,
    );
    expect(await confirm(evidence, '6', true, nurse, current, receiptKey)).toBe(
      left,
    );
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
    const journal = await read(
      worker,
      'read_ledger',
      h,
      ordinary,
      w.stock,
      20,
      0,
    );
    expect(journal.filter((x) => x.kind === 'ISSUE')).toMatchObject([
      { signed_quantity: '-6.000000' },
    ]);
    await close(w);
    expect(await read(doctor, 'read_items', h, w.request)).toMatchObject([
      { custody_status: 'RECEIVED', task_status: 'COMPLETED' },
    ]);
    const event = await first(
      `SELECT m.payload,m.published_at FROM hospitalflow_workflow.workflow_events e
      JOIN hospitalflow_workflow.outbox m ON m.event_id=e.id WHERE e.resource_id=$1 AND e.event_type='pharmacy.handover.issued'`,
      [left],
    );
    expect(event).toEqual({
      payload: { requestId: w.request, resourceId: left },
      published_at: null,
    });
  });

  it('records a custody discrepancy and prevents ordinary closure or a second receipt', async () => {
    const w = await issued();
    await confirm(w, '4', false);
    expect(await read(doctor, 'read_items', h, w.request)).toMatchObject([
      { allocation_status: 'ISSUED', custody_status: 'DISCREPANCY' },
    ]);
    expect(
      await read(worker, 'read_handover', h, w.handover, 20, 0),
    ).toMatchObject([
      { receipt_status: 'DISCREPANCY', discrepancy: 'QUANTITY' },
    ]);
    await expect(confirm(w)).rejects.toMatchObject(pgError(duplicate));
    await expect(close(w)).rejects.toMatchObject(pgError(invalid));
    await expect(closeEncounter(w.person)).rejects.toMatchObject(
      pgError(invalid),
    );
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
  });

  it('serializes recall and issue so either an exact historical issue survives or reserved custody stays unresolved', async () => {
    const w = await prepared();
    await verify(w, w.prep);
    const expected = await reqVersion(w.request);
    const [issuedResult, restricted] = await Promise.allSettled([
      issue(w, w.prep, nurse, expected),
      restrict(w.stock),
    ]);
    expect(restricted.status).toBe('fulfilled');
    if (issuedResult.status === 'fulfilled') {
      expect(
        await read(worker, 'read_handover', h, issuedResult.value, 20, 0),
      ).toMatchObject([{ issued_quantity: '6.000000' }]);
      expect(await balance(w.stock)).toMatchObject({
        on_hand: '6.000000',
        reserved: '0.000000',
      });
    } else {
      expect(issuedResult.reason).toMatchObject(pgError(invalid));
      expect(await balance(w.stock)).toMatchObject({
        on_hand: '12.000000',
        reserved: '6.000000',
      });
    }
    expect(
      await read(worker, 'read_availability', h, ordinary, w.product.id, 20, 0),
    ).toMatchObject([{ classification: 'RECALLED', available_quantity: '0' }]);
  });

  it('serializes pre-preparation cancellation with dispensing and protects the winning custody change', async () => {
    const w = await prepared();
    await verify(w, w.prep);
    const expected = await reqVersion(w.request);
    const [issuedResult, voided] = await Promise.allSettled([
      issue(w, w.prep, nurse, expected),
      command(
        doctor,
        'cancel_item',
        h,
        w.item,
        'ORDERING_REVIEW',
        expected,
        retry(),
      ),
    ]);
    expect(issuedResult.status).toBe('fulfilled');
    expect(voided).toMatchObject({
      status: 'rejected',
      reason: pgError(/^(23514|40001)$/),
    });
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
  });

  it('PH-11 records each return once after encounter closure and keeps the exact issue immutable', async () => {
    const w = await issued();
    await confirm(w);
    await close(w);
    await closeEncounter(w.person);
    const ref = code();
    const attempt = retry();
    const [a, b] = await Promise.all([
      returnStock(w, '2', ref, attempt),
      returnStock(w, '2', ref, attempt),
    ]);
    expect(a).toBe(b);
    await expect(returnStock(w, '2', ref)).rejects.toMatchObject(
      pgError(duplicate),
    );
    await expect(returnStock(w, '3', ref, attempt)).rejects.toMatchObject(
      pgError(duplicate),
    );
    await expect(
      returnStock(w, '1', code(), retry(), await batch()),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      returnStock(w, '1', code(), retry(), w.stock, ordinary),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        worker,
        'record_return',
        h,
        w.lines[0].line_id,
        (await newProduct()).id,
        w.stock,
        quarantine,
        unit,
        '1',
        'UNRESOLVED',
        code(),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    const credits = await Promise.allSettled([
      returnStock(w, '3'),
      returnStock(w, '3'),
    ]);
    expect(credits.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(credits.find((x) => x.status === 'rejected')).toMatchObject({
      reason: pgError(invalid),
    });
    await returnStock(w, '1');
    await expect(returnStock(w, '1')).rejects.toMatchObject(pgError(invalid));
    expect(await balance(w.stock, quarantine)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
    expect(
      await read(
        worker,
        'read_availability',
        h,
        quarantine,
        w.product.id,
        20,
        0,
      ),
    ).toMatchObject([
      { classification: 'QUARANTINED', available_quantity: '0' },
    ]);
    await expect(
      transfer(w.stock, '1', quarantine, ordinary),
    ).rejects.toMatchObject(pgError(invalid));
    await expect(
      command(
        worker,
        'record_disposal',
        h,
        w.stock,
        quarantine,
        unit,
        '7',
        code(),
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await command(
      worker,
      'record_disposal',
      h,
      w.stock,
      quarantine,
      unit,
      '2',
      code(),
      retry(),
    );
    expect(await balance(w.stock, quarantine)).toMatchObject({
      on_hand: '4.000000',
      reserved: '0.000000',
    });
    expect(
      await read(worker, 'read_handover', h, w.handover, 20, 0),
    ).toMatchObject([
      {
        batch_id: w.stock,
        issued_quantity: '6.000000',
        returned_quantity: '6.000000',
        receipt_status: 'RECEIVED',
      },
    ]);
    expect(
      await read(worker, 'verify_inventory', h, quarantine, w.stock, 20, 0),
    ).toMatchObject([{ consistent: true }]);
    expect(
      await read(worker, 'read_history', h, w.request, 100, 0),
    ).toContainEqual(
      expect.objectContaining({
        event_type: 'pharmacy.return.quarantined',
        resource_id: a,
      }),
    );
  });

  it('serializes a return with receiving confirmation without treating missing stock as accepted', async () => {
    const w = await issued();
    const current = await reqVersion(w.request);
    const [returned, receipt] = await Promise.allSettled([
      returnStock(w, '2'),
      confirm(w, '6', true, nurse, current),
    ]);
    expect(returned.status).toBe('fulfilled');
    if (receipt.status === 'rejected') {
      expect(receipt.reason).toMatchObject(pgError(invalid));
      await expect(close(w)).rejects.toMatchObject(pgError(invalid));
      await confirm(w, '4', false);
    } else {
      expect(receipt.value).toBe(w.handover);
    }
    expect(
      await read(worker, 'read_handover', h, w.handover, 20, 0),
    ).toMatchObject([
      {
        issued_quantity: '6.000000',
        returned_quantity: '2.000000',
        receipt_status:
          receipt.status === 'fulfilled' ? 'RECEIVED' : 'DISCREPANCY',
      },
    ]);
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
    expect(await balance(w.stock, quarantine)).toMatchObject({
      on_hand: '2.000000',
    });
  });

  it('records a shortage below held stock and requires independent attributable compensation', async () => {
    const stock = await stocked('12');
    const w = await ready();
    await reserve(w);
    const evidence = await count(stock, '4');
    expect(
      await read(worker, 'read_counts', h, ordinary, stock, 20, 0),
    ).toMatchObject([
      {
        count_id: evidence,
        recorded_quantity: '12.000000',
        counted_quantity: '4.000000',
        reserved_at_count: '6.000000',
        disposition: null,
      },
    ]);
    expect(
      await read(worker, 'read_availability', h, ordinary, product.id, 20, 0),
    ).toMatchObject([
      {
        classification: 'COUNT_PENDING',
        physical_quantity: '12.000000',
        reserved_quantity: '6.000000',
        available_quantity: '0',
      },
    ]);
    await expect(approve(stock, evidence, worker)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(approve(stock, evidence, nurse)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(approve(stock, evidence)).rejects.toMatchObject(
      pgError(invalid),
    );
    await expect(prepare(w)).rejects.toMatchObject(pgError(invalid));
    await expect(transfer(stock, '1')).rejects.toMatchObject(pgError(invalid));
    const releaseKey = retry();
    const expected = await reqVersion(w.request);
    await expect(
      release(w, reviewer, expected, releaseKey),
    ).rejects.toMatchObject(pgError(denied));
    expect(await release(w, worker, expected, releaseKey)).toBe(w.item);
    expect(await release(w, worker, expected, releaseKey)).toBe(w.item);
    await approve(stock, evidence);
    expect(await balance(stock)).toMatchObject({
      on_hand: '4.000000',
      reserved: '0.000000',
    });
    expect(
      await read(worker, 'read_ledger', h, ordinary, stock, 20, 0),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'RECEIPT',
          signed_quantity: '12.000000',
        }),
        expect.objectContaining({
          kind: 'ADJUSTMENT',
          signed_quantity: '-8.000000',
        }),
      ]),
    );
    expect(
      await read(worker, 'verify_inventory', h, ordinary, stock, 20, 0),
    ).toMatchObject([
      {
        recorded_quantity: '4.000000',
        ledger_quantity: '4.000000',
        consistent: true,
      },
    ]);
    expect(
      await read(worker, 'read_counts', h, ordinary, stock, 20, 0),
    ).toMatchObject([
      {
        count_id: evidence,
        disposition: 'ADJUSTED',
        transaction_id: expect.any(String),
      },
    ]);
  });

  it('serializes reconciliation and allocation and retains the prior count after an independent recount', async () => {
    const stock = await stocked('5');
    const w = await ready('4');
    await expect(count(stock, '-1')).rejects.toMatchObject(pgError(invalid));
    const snapshot = await balance(stock);
    const [attempt, hold] = await Promise.allSettled([
      count(stock, '3', null, worker, snapshot.version),
      reserve(w),
    ]);
    if (attempt.status === 'fulfilled') {
      expect(hold).toMatchObject({
        status: 'rejected',
        reason: pgError(invalid),
      });
      await approve(stock, attempt.value);
      expect(await balance(stock)).toMatchObject({
        on_hand: '3.000000',
        reserved: '0.000000',
      });
    } else {
      expect(attempt.reason).toMatchObject(pgError(stale));
      expect(hold.status).toBe('fulfilled');
      const evidence = await count(stock, '3');
      await expect(approve(stock, evidence)).rejects.toMatchObject(
        pgError(invalid),
      );
      await release(w);
      await approve(stock, evidence);
    }
    const firstCount = await count(stock, '1');
    await expect(count(stock, '3', firstCount)).rejects.toMatchObject(
      pgError(denied),
    );
    const replaced = await count(stock, '3', firstCount, reviewer);
    await expect(approve(stock, firstCount)).rejects.toMatchObject(
      pgError(invalid),
    );
    await approve(stock, replaced, manager);
    const records = await read(
      worker,
      'read_counts',
      h,
      ordinary,
      stock,
      20,
      0,
    );
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          count_id: firstCount,
          counted_quantity: '1.000000',
          disposition: 'SUPERSEDED',
          transaction_id: null,
        }),
        expect.objectContaining({
          count_id: replaced,
          prior_id: firstCount,
          counted_quantity: '3.000000',
          disposition: 'CONFIRMED',
          transaction_id: null,
        }),
      ]),
    );
    expect(
      await read(worker, 'verify_inventory', h, ordinary, stock, 20, 0),
    ).toMatchObject([{ consistent: true }]);
  });

  it('PH-12 and PH-13 retain cancellation and dependency evidence while closing genuinely resolved work', async () => {
    const other = await newProduct();
    const stock = await stocked('12');
    const o = await order([ordered(product, '6'), ordered(other, '3')]);
    const dependency = await command(
      reviewer,
      'add_dependency',
      h,
      o.items[1],
      o.items[0],
      'FINISH_TO_START',
      0,
      retry(),
    );
    await expect(
      command(
        reviewer,
        'add_dependency',
        h,
        o.items[0],
        o.items[1],
        'FINISH_TO_START',
        1,
        retry(),
      ),
    ).rejects.toMatchObject(pgError(invalid));
    await review(o);
    const w = await assign(o);
    await reserve(w);
    const cancel = async (item: string, who = doctor) =>
      command(
        who,
        'cancel_item',
        h,
        item,
        'ORDERING_REVIEW',
        await reqVersion(o.request),
        retry(),
      );
    await expect(cancel(w.item)).rejects.toMatchObject(pgError(invalid));
    await expect(cancel(o.items[1], unrelated)).rejects.toMatchObject(
      pgError(denied),
    );
    await release(w);
    await expect(cancel(w.item)).rejects.toMatchObject(pgError(invalid));
    await review(o, o.items[1], 'REJECTED', 'PRODUCT_UNAVAILABLE');
    const expected = await reqVersion(o.request);
    const retryCancel = retry();
    expect(
      await command(
        doctor,
        'cancel_item',
        h,
        w.item,
        'ORDERING_REVIEW',
        expected,
        retryCancel,
      ),
    ).toBe(w.item);
    expect(
      await command(
        doctor,
        'cancel_item',
        h,
        w.item,
        'ORDERING_REVIEW',
        expected,
        retryCancel,
      ),
    ).toBe(w.item);
    expect(await close(o)).toBe(o.request);
    expect(await read(nurse, 'read_request', h, o.request)).toMatchObject([
      { status: 'CANCELLED', total_items: 2n, resolved_items: 2n },
    ]);
    expect(await read(doctor, 'read_history', h, o.request, 100, 0)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          resource_id: dependency,
          event_type: 'pharmacy.request.dependency_added',
        }),
        expect.objectContaining({
          resource_id: w.item,
          event_type: 'pharmacy.request.item_cancelled',
        }),
      ]),
    );
    expect(await balance(stock)).toMatchObject({
      on_hand: '12.000000',
      reserved: '0.000000',
    });
    await closeEncounter(o.person);
  });

  it('checks verified active identities, effective patient care and department scope for every protected view', async () => {
    const w = await ready();
    const readOrder = (who: Actor, hospitalKey = h, requestKey = w.request) =>
      read(who, 'read_request', hospitalKey, requestKey);
    const labRead = (who: Actor, op: string) =>
      db.transactionAs(who, (tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${
            op === 'read_released'
              ? expression(
                  'hospitalflow_laboratory',
                  op,
                  'uuid,uuid,boolean,integer,integer',
                  [h, legacyLab.request, true, 20, 0],
                )
              : expression(
                  'hospitalflow_laboratory',
                  op,
                  'uuid,uuid,integer,integer',
                  [h, legacyLab.item, 20, 0],
                )
          }`,
        ),
      );
    const radiologyRead = (who: Actor, op: string) =>
      db.transactionAs(who, (tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${
            op === 'read_released'
              ? expression(
                  'hospitalflow_radiology',
                  op,
                  'uuid,uuid,boolean,integer,integer',
                  [h, legacyStudy.request, true, 20, 0],
                )
              : expression(
                  'hospitalflow_radiology',
                  op,
                  'uuid,uuid,integer,integer',
                  [h, legacyStudy.item, 20, 0],
                )
          }`,
        ),
      );
    expect(await readOrder(nurse)).toMatchObject([{ request_id: w.request }]);
    expect(await readOrder(worker)).toMatchObject([{ request_id: w.request }]);
    for (const who of [
      unrelated,
      admin,
      departmentAdmin,
      cleaner,
      porter,
      maintainer,
      outsideDepartment,
      foreignPharmacist,
    ])
      await expect(readOrder(who)).rejects.toMatchObject(pgError(denied));
    await expect(readOrder(foreignPharmacist, foreign)).rejects.toMatchObject(
      pgError(denied),
    );
    await expect(
      db.transaction((tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${call('read_request', [h, w.request])}`,
        ),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      read(outsideDepartment, 'read_availability', h, ordinary, null, 20, 0),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      read(worker, 'read_availability', h, foreignLocation, null, 20, 0),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      read(
        foreignPharmacist,
        'read_availability',
        foreign,
        ordinary,
        null,
        20,
        0,
      ),
    ).rejects.toMatchObject(pgError(denied));
    for (const lookup of [labRead, radiologyRead])
      for (const op of ['read_released', 'review_versions'])
        await expect(lookup(worker, op)).rejects.toMatchObject(pgError(denied));
    const task = await key(
      'SELECT task_id AS id FROM hospitalflow_pharmacy.request_items WHERE id=$1',
      [w.item],
    );
    await expect(
      scalar(
        worker,
        expression(
          'hospitalflow_workflow',
          'advance_task',
          'uuid,uuid,text,integer,uuid',
          [h, task, 'START', 2, retry()],
        ),
      ),
    ).rejects.toMatchObject(pgError(denied));
    await expect(
      scalar(
        manager,
        expression(
          'hospitalflow_workflow',
          'finish_request',
          'uuid,uuid,boolean,integer,uuid',
          [h, w.request, true, 0, retry()],
        ),
      ),
    ).rejects.toMatchObject(pgError(denied));
    expect(
      await scalar(
        cleaner,
        expression('hospitalflow_workflow', 'read_request', 'uuid,uuid', [
          h,
          w.request,
        ]),
      ),
    ).toBe(false);
    expect(
      await scalar(
        nurse,
        expression('hospitalflow_workflow', 'read_request', 'uuid,uuid', [
          h,
          w.request,
        ]),
      ),
    ).toBe(false);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [worker.profile],
    );
    try {
      await expect(readOrder(worker)).rejects.toMatchObject(pgError(denied));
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
      await expect(readOrder(worker)).rejects.toMatchObject(pgError(denied));
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [h],
      );
    }
    for (const status of ['SUSPENDED', 'REVOKED']) {
      const former = await actor(h, 'PHARMACIST', department);
      await owner.query(
        'UPDATE hospitalflow_iam.hospital_memberships SET status=$2 WHERE id=$1',
        [former.membership, status],
      );
      await expect(readOrder(former)).rejects.toMatchObject(pgError(denied));
      await expect(
        receive(await batch(), '1', ordinary, unit, former),
      ).rejects.toMatchObject(pgError(denied));
    }
  });

  it('verifies PostgreSQL catalog, composite tenant keys, restricted grants, RLS and append-only constraints', async () => {
    expect(
      await first(`SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind='r' AND n.nspname ~ '^hospitalflow($|_)' AND n.nspname<>'hospitalflow_meta') AS tables,
      (SELECT count(*)::int FROM hospitalflow_iam.roles) AS roles,
      (SELECT count(*)::int FROM hospitalflow_iam.permissions) AS permissions,
      (SELECT count(*)::int FROM hospitalflow_iam.role_permissions) AS grants`),
    ).toEqual({ tables: 249, roles: 23, permissions: 340, grants: 778 });
    const tables =
      await owner.query(`SELECT c.relname,c.relrowsecurity,p.polpermissive,
      pg_get_expr(p.polqual,c.oid) AS reads,pg_get_expr(p.polwithcheck,c.oid) AS writes
      FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid
      WHERE c.relnamespace='hospitalflow_pharmacy'::regnamespace AND p.polname='pharmacy_runtime_deny'`);
    expect(tables.rows).toHaveLength(22);
    for (const table of tables.rows)
      expect(table).toMatchObject({
        relrowsecurity: true,
        polpermissive: false,
        reads: 'false',
        writes: 'false',
      });
    const functions = await owner.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[];
      sync: boolean;
      anonymous: boolean;
      standard: boolean;
    }>(`
      SELECT p.proname,p.prosecdef,p.proconfig,has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE') AS sync,
        has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous,has_function_privilege('authenticated',p.oid,'EXECUTE') AS standard
      FROM pg_proc p WHERE p.pronamespace='hospitalflow_pharmacy'::regnamespace
        AND has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE')
      ORDER BY p.proname`);
    expect(functions.rows.map((fn) => fn.proname)).toEqual(
      Object.keys(signatures).sort(),
    );
    for (const fn of functions.rows)
      expect(fn).toMatchObject({
        prosecdef: true,
        proconfig: ['search_path=pg_catalog, pg_temp'],
        sync: false,
        anonymous: false,
        standard: false,
      });
    expect(
      await first(`SELECT count(*)::int AS deferred FROM pg_trigger t
      WHERE t.tgname IN ('pharmacy_stock_transaction_shape','pharmacy_preparation_snapshot') AND t.tgdeferrable AND t.tginitdeferred`),
    ).toEqual({ deferred: 2 });
    expect(
      await first(`SELECT count(*)::int AS partial_indexes FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid
      WHERE i.relnamespace='hospitalflow_pharmacy'::regnamespace AND x.indpred IS NOT NULL`),
    ).toEqual({ partial_indexes: 4 });
    const batchLinks = await owner.query<{ relname: string }>(
      `SELECT r.relname FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid
      WHERE c.confrelid='hospitalflow_pharmacy.batches'::regclass AND c.contype='f'
        AND array_length(c.conkey,1)>=2 ORDER BY r.relname`,
    );
    expect(batchLinks.rows.map(({ relname }) => relname)).toEqual([
      'batch_restrictions',
      'stock_balances',
      'stock_entries',
      'stock_reservations',
    ]);
    const stock = await stocked();
    const unresolved = await order();
    const rawRuntime = await fixture.connect(roles.runtime);
    const rawAnon = await fixture.connect(roles.anon);
    const rawSync = await fixture.connect(roles.sync);
    const rawOutsider = await fixture.connect(roles.outsider);
    for (const client of [rawAnon, rawSync, rawOutsider])
      await expect(
        client.query('SELECT hospitalflow_pharmacy.read_units($1)', [h]),
      ).rejects.toMatchObject({ code: denied });
    await expect(
      rawRuntime.query('SELECT hospitalflow_pharmacy.read_units($1)', [h]),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      rawRuntime.query(
        'UPDATE hospitalflow_pharmacy.stock_balances SET on_hand=0',
      ),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      rawRuntime.query(
        "DELETE FROM hospitalflow_workflow.workflow_events WHERE event_type LIKE 'pharmacy.%'",
      ),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      rawRuntime.query(
        "UPDATE hospitalflow_workflow.outbox SET published_at=clock_timestamp() WHERE event_type LIKE 'pharmacy.%'",
      ),
    ).rejects.toMatchObject({ code: denied });
    await expect(
      rawRuntime.query('SELECT hospitalflow_pharmacy.lock_batch($1,$2)', [
        h,
        stock,
      ]),
    ).rejects.toMatchObject({ code: denied });
    await owner.query(
      'GRANT SELECT, UPDATE ON hospitalflow_pharmacy.requests TO hospitalflow_runtime',
    );
    try {
      expect(
        (
          await rawRuntime.query(
            'SELECT id FROM hospitalflow_pharmacy.requests WHERE id=$1',
            [unresolved.request],
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await rawRuntime.query(
            'UPDATE hospitalflow_pharmacy.requests SET version=version+1 WHERE id=$1',
            [unresolved.request],
          )
        ).rowCount,
      ).toBe(0);
    } finally {
      await owner.query(
        'REVOKE SELECT, UPDATE ON hospitalflow_pharmacy.requests FROM hospitalflow_runtime',
      );
    }
    await owner.query('BEGIN');
    try {
      await owner.query(
        "INSERT INTO hospitalflow_pharmacy.stock_transactions(hospital_id,kind,operated_by_staff_id) VALUES($1,'TRANSFER',$2)",
        [h, worker.staff],
      );
      await expect(owner.query('COMMIT')).rejects.toMatchObject({
        code: invalid,
      });
    } finally {
      await owner.query('ROLLBACK');
    }
    await expect(
      owner.query('TRUNCATE hospitalflow_pharmacy.stock_entries CASCADE'),
    ).rejects.toMatchObject({ code: invalid });
    expect(
      await read(worker, 'verify_inventory', h, ordinary, stock, 20, 0),
    ).toMatchObject([{ consistent: true }]);
  });

  it('rolls back workflow, balances, ledger, reservations, audit, outbox and idempotency together', async () => {
    const w = await prepared();
    await verify(w, w.prep);
    const expected = await reqVersion(w.request);
    const attempt = retry();
    const issueCall = call('issue_item', [
      h,
      w.prep,
      nurse.staff,
      expected,
      attempt,
    ]);
    let pending = '';
    await expect(
      db.transactionAs(worker, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${issueCall} AS id`,
        );
        pending = row.id;
        throw new Error('Synthetic transactional failure');
      }),
    ).rejects.toThrow('Synthetic transactional failure');
    expect(pending).toMatch(/^[0-9a-f-]{36}$/);
    expect(await reqVersion(w.request)).toBe(expected);
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '12.000000',
      reserved: '6.000000',
    });
    expect(await allocations(w)).toMatchObject([
      { status: 'RESERVED', end_reason: null },
    ]);
    expect(
      await read(worker, 'read_ledger', h, ordinary, w.stock, 20, 0),
    ).toMatchObject([{ kind: 'RECEIPT' }]);
    expect(await read(worker, 'read_items', h, w.request)).toMatchObject([
      { task_status: 'VERIFIED', handover_id: null },
    ]);
    expect(
      await first(
        `SELECT (SELECT count(*)::int FROM hospitalflow_pharmacy.handovers WHERE id=$1) AS handovers,
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events e WHERE e.resource_id=$1) AS audit,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox o WHERE o.payload->>'resourceId'=$1::text) AS outbox,
      (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS idempotency`,
        [pending, attempt],
      ),
    ).toEqual({ handovers: 0, audit: 0, outbox: 0, idempotency: 0 });
    const committed = await issue(w, w.prep, nurse, expected, attempt);
    expect(committed).not.toBe(pending);
    expect(await balance(w.stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
    expect(
      await read(worker, 'verify_inventory', h, ordinary, w.stock, 20, 0),
    ).toMatchObject([{ consistent: true }]);
  });

  it('serializes new pharmacy responsibility against encounter closure', async () => {
    const context = await person();
    const [created, ended] = await Promise.allSettled([
      order(undefined, context),
      closeEncounter(context),
    ]);
    expect(
      [created, ended].filter((x) => x.status === 'fulfilled'),
    ).toHaveLength(1);
    if (created.status === 'fulfilled') {
      expect(ended).toMatchObject({
        status: 'rejected',
        reason: pgError(invalid),
      });
      const request = created.value;
      await command(
        doctor,
        'cancel_item',
        h,
        request.items[0],
        'ORDERING_REVIEW',
        0,
        retry(),
      );
      await close(request);
      await closeEncounter(context);
      expect(
        await read(worker, 'read_request', h, request.request),
      ).toMatchObject([{ status: 'CANCELLED' }]);
    } else {
      expect(created.reason).toMatchObject(pgError(/^(23514|42501)$/));
      expect(
        await first(
          'SELECT count(*)::int AS count FROM hospitalflow_pharmacy.requests WHERE encounter_id=$1',
          [context.encounter],
        ),
      ).toEqual({ count: 0 });
    }
    expect(
      await first(
        'SELECT status FROM hospitalflow_care.encounters WHERE id=$1',
        [context.encounter],
      ),
    ).toEqual({ status: 'COMPLETED' });
  });

  it('isolates pool identity after concurrent work and rollback', async () => {
    const w = await ready();
    await expect(
      db.transactionAs(worker, async (tx) => {
        const rows = await tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${call('read_request', [h, w.request])}`,
        );
        expect(rows).toMatchObject([{ request_id: w.request }]);
        throw new Error('Synthetic identity rollback');
      }),
    ).rejects.toThrow('Synthetic identity rollback');
    const identityReads = await Promise.allSettled([
      read(nurse, 'read_request', h, w.request),
      read(outsideDepartment, 'read_request', h, w.request),
      db.transaction((tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${call('read_request', [h, w.request])}`,
        ),
      ),
    ]);
    expect(identityReads[0].status).toBe('fulfilled');
    for (const result of identityReads.slice(1))
      expect(result).toMatchObject({
        status: 'rejected',
        reason: pgError(denied),
      });
  });

  it('closes a partially fulfilled request only after each issued and unissued item has an explicit outcome', async () => {
    const other = await newProduct();
    const stock = await stocked('12');
    const o = await order([ordered(product, '6'), ordered(other, '3')]);
    await review(o);
    const w = await assign(o);
    await reserve(w);
    const prep = await prepare(w);
    const delivery = await issued({
      ...w,
      prep,
      stock,
      product,
      quantity: '6',
    });
    const receiptVersion = await reqVersion(o.request);
    const receiptAttempt = retry();
    const [first, second] = await Promise.all([
      confirm(delivery, '6', true, nurse, receiptVersion, receiptAttempt),
      confirm(delivery, '6', true, nurse, receiptVersion, receiptAttempt),
    ]);
    expect(first).toBe(delivery.handover);
    expect(second).toBe(first);
    await expect(close(o)).rejects.toMatchObject(pgError(invalid));
    await expect(closeEncounter(o.person)).rejects.toMatchObject(
      pgError(invalid),
    );
    await command(
      doctor,
      'cancel_item',
      h,
      o.items[1],
      'PRODUCT_UNAVAILABLE',
      await reqVersion(o.request),
      retry(),
    );
    await close(o);
    expect(await read(nurse, 'read_request', h, o.request)).toMatchObject([
      { status: 'COMPLETED', total_items: 2n, resolved_items: 2n },
    ]);
    expect(await read(worker, 'read_items', h, o.request)).toMatchObject([
      { item_id: w.item, task_status: 'COMPLETED', custody_status: 'RECEIVED' },
      {
        item_id: o.items[1],
        task_status: 'CANCELLED',
        custody_status: null,
        disposition_reason: 'PRODUCT_UNAVAILABLE',
      },
    ]);
    await closeEncounter(o.person);
    expect(await balance(stock)).toMatchObject({
      on_hand: '6.000000',
      reserved: '0.000000',
    });
  });

  it('serializes a shortage count against a verified issue without cancelling prepared custody', async () => {
    const w = await prepared();
    await verify(w, w.prep);
    const expected = await reqVersion(w.request);
    const balanceVersion = (await balance(w.stock)).version;
    const [recorded, dispensed] = await Promise.allSettled([
      count(w.stock, '5', null, worker, balanceVersion),
      issue(w, w.prep, nurse, expected),
    ]);
    if (recorded.status === 'fulfilled') {
      expect(dispensed).toMatchObject({
        status: 'rejected',
        reason: pgError(invalid),
      });
      await expect(approve(w.stock, recorded.value)).rejects.toMatchObject(
        pgError(invalid),
      );
      await expect(release(w)).rejects.toMatchObject(pgError(invalid));
      expect(await read(worker, 'read_items', h, w.request)).toMatchObject([
        {
          allocation_status: 'ATTENTION_REQUIRED',
          preparation_id: w.prep,
          verified: true,
          handover_id: null,
        },
      ]);
      expect(await balance(w.stock)).toMatchObject({
        on_hand: '12.000000',
        reserved: '6.000000',
      });
    } else {
      expect(recorded.reason).toMatchObject(pgError(stale));
      expect(dispensed.status).toBe('fulfilled');
      expect(await balance(w.stock)).toMatchObject({
        on_hand: '6.000000',
        reserved: '0.000000',
      });
    }
    expect(
      await read(worker, 'verify_inventory', h, ordinary, w.stock, 20, 0),
    ).toMatchObject([{ consistent: true }]);
  });
  describe('P14.05 Pharmacy Management HTTP', () => {
    const prefix = '/api/v1/hospitals/pharmacy';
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
      const artifact = process.env.HOSPITALFLOW_P1405_RUNTIME_ARTIFACT;
      if (artifact) {
        production = await startCompiledApiRuntime(
          'p1405',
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
      who: Actor,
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
    const get = (route: string, who: Actor, options: Options = {}) =>
      call('get', route, who, options);
    const post = (
      route: string,
      who: Actor,
      body: object,
      options: Options = {},
    ) => call('post', route, who, options).send(body);
    const data = <T>(response: Response) => (response.body as { data: T }).data;
    const id = (response: Response, field: string) =>
      data<Record<string, string>>(response)[field];
    const cursor = (response: Response) =>
      (response.body as { meta: { pagination: { nextCursor: string } } }).meta
        .pagination.nextCursor;
    const itemPath = '/items/{itemId}';
    const handoverPath = '/handovers/{handoverId}';
    const prepPath = '/preparations/{preparationId}';
    const requestPath = '/requests/{requestId}';
    const lotPath = '/lots/{batchId}';
    const locationPath = '/locations/{locationId}';
    const orderPayload = (
      context: Person,
      p: Product = product,
      quantity = '6',
    ) => ({
      patientId: context.patient,
      encounterId: context.encounter,
      sourceDepartmentId: ward,
      departmentId: department,
      priority: 'HIGH',
      items: [ordered(p, quantity)],
    });
    const at = async (
      route: string,
      who: Actor,
      o: Order,
      ids: string[],
      fields: object = {},
      status = 200,
    ) =>
      post(
        route,
        who,
        { ...fields, version: await reqVersion(o.request) },
        { ids, status },
      );

    it('P14.05 A/C — publishes exact catalog revisions and projects eligible lot quantities as strings', async () => {
      const unitId = id(
        await post('/units', admin, {
          code: code(),
          label: 'Synthetic fractional unit',
          decimalPlaces: 6,
        }),
        'unitId',
      );
      const productId = id(
        await post('/products', admin, {
          code: code(),
          baseUnitId: unitId,
          active: true,
          version: 0,
        }),
        'productId',
      );
      const revisionId = id(
        await post(
          '/products/{productId}/revisions',
          admin,
          {
            displayName: 'Synthetic fractional product',
            formCode: 'FIXTURE_FORM',
            strengthLabel: 'Fixture label',
            sourceCode: 'FIXTURE',
            specializationId: specialization,
            conversions: [
              { unitId: packageUnit, kind: 'PACKAGE', factor: '1.234567' },
            ],
            version: 0,
          },
          { ids: [productId] },
        ),
        'revisionId',
      );
      const locationId = id(
        await post(
          '/departments/{departmentId}/locations',
          departmentAdmin,
          {
            code: code(),
            label: 'Synthetic location',
            kind: 'ORDINARY',
            active: true,
            version: 0,
          },
          { ids: [department] },
        ),
        'locationId',
      );
      const batchId = id(
        await post(
          '/departments/{departmentId}/lots',
          worker,
          { revisionId, lotCode: code(), expiresOn: day(60) },
          { ids: [department] },
        ),
        'batchId',
      );
      await post(
        lotPath + '/receipts',
        worker,
        { locationId, unitId: packageUnit, quantity: '3' },
        { ids: [batchId] },
      );
      await post(
        lotPath + '/receipts',
        worker,
        { locationId, unitId: incompatibleUnit, quantity: '1' },
        { ids: [batchId], status: 409 },
      );
      await post(
        lotPath + '/receipts',
        worker,
        { locationId, unitId, quantity: 0.1 },
        { ids: [batchId], status: 400 },
      );
      expect(
        data(
          await get(locationPath + '/availability', worker, {
            ids: [locationId],
            query: { productId },
          }),
        ),
      ).toMatchObject([
        {
          batchId,
          revisionId,
          physicalQuantity: '3.703701',
          availableQuantity: '3.703701',
        },
      ]);
      expect(
        data(
          await get('/revisions/{revisionId}', doctor, { ids: [revisionId] }),
        ),
      ).toMatchObject({ productId, baseUnitId: unitId });
      expect(
        data(
          await get('/revisions/{revisionId}/conversions', doctor, {
            ids: [revisionId],
          }),
        ),
      ).toMatchObject({ items: [{ factor: '1.234567' }] });
      await get('/units', doctor);
      await get('/products', doctor);
      await get('/departments/{departmentId}/locations', departmentAdmin, {
        ids: [department],
      });
      await get('/revisions/{revisionId}', foreignAdmin, {
        ids: [revisionId],
        status: 404,
        hospital: foreign,
      });
    });

    it('P14.05 B/L — creates, reviews, corrects, assigns, cancels and closes within actual Care context', async () => {
      const context = await person();
      const payload = orderPayload(context);
      await post(
        '/requests',
        doctor,
        { ...payload, patientId: retry() },
        { status: 409 },
      );
      await post('/requests', unrelated, payload, { status: 404 });
      const key = retry();
      const requestId = id(
        await post('/requests', doctor, payload, { key }),
        'requestId',
      );
      expect(
        id(await post('/requests', doctor, payload, { key }), 'requestId'),
      ).toBe(requestId);
      await post(
        '/requests',
        doctor,
        { ...payload, priority: 'NORMAL' },
        { key, status: 409 },
      );
      expect(
        data(await get(requestPath, doctor, { ids: [requestId] })),
      ).toMatchObject({
        patientId: context.patient,
        encounterId: context.encounter,
        orderedByStaffId: doctor.staff,
        priority: 'HIGH',
      });
      await get(requestPath, unrelated, { ids: [requestId], status: 404 });
      const listed = await get('/requests', doctor, {
        query: { encounterId: context.encounter },
      });
      expect(data(listed)).toMatchObject([{ requestId }]);
      const getItems = async () =>
        data<{ items: { itemId: string }[] }>(
          await get(requestPath + '/items', doctor, { ids: [requestId] }),
        ).items;
      const [{ itemId }] = await getItems();
      const o: Order = { request: requestId, person: context, items: [itemId] };
      await at(requestPath + '/completion', manager, o, [requestId], {}, 409);
      await at(itemPath + '/review', reviewer, o, [itemId], {
        decision: 'CLARIFICATION',
        reason: 'ORDERING_REVIEW',
      });
      const replacement = id(
        await at(itemPath + '/correction', doctor, o, [itemId], {
          unitId: unit,
          quantity: '3',
        }),
        'itemId',
      );
      await at(itemPath + '/review', reviewer, o, [replacement], {
        decision: 'APPROVED',
      });
      const assignment = id(
        await at(itemPath + '/assignments', manager, o, [replacement], {
          staffId: worker.staff,
          replaceActive: false,
        }),
        'assignmentId',
      );
      await at(
        itemPath + '/assignments/{assignmentId}/response',
        worker,
        o,
        [replacement, assignment],
        { accepted: true },
      );
      await at(itemPath + '/cancellation', doctor, o, [replacement], {
        reason: 'ORDERING_REVIEW',
      });
      await at(requestPath + '/completion', manager, o, [requestId]);
      await get(requestPath + '/history', doctor, { ids: [requestId] });
    });

    it('P14.05 D/E/F — reserves deterministic FEFO stock, rejects competing demand and releases atomically', async () => {
      const sooner = await batch(product, day(25));
      const later = await batch(product, day(45));
      await receive(later, '4');
      await receive(sooner, '4');
      const one = await ready('6');
      const two = await ready('6');
      const responses = await Promise.all(
        [one, two].map(async (w) =>
          post(
            itemPath + '/reservations',
            worker,
            {
              locationId: ordinary,
              allowPartial: false,
              version: await reqVersion(w.request),
            },
            { ids: [w.item], status: 'race' },
          ),
        ),
      );
      expect(
        responses.map((r) => r.status).sort((left, right) => left - right),
      ).toEqual([200, 409]);
      const winner = responses[0].status === 200 ? one : two;
      expect(
        data(
          await get(itemPath + '/allocations', doctor, { ids: [winner.item] }),
        ),
      ).toMatchObject([
        { batchId: sooner, quantity: '4.000000' },
        { batchId: later, quantity: '2.000000' },
      ]);
      await at(
        itemPath + '/cancellation',
        doctor,
        winner,
        [winner.item],
        { reason: 'ORDERING_REVIEW' },
        409,
      );
      await at(itemPath + '/reservation-release', worker, winner, [
        winner.item,
      ]);
      expect(await balance(sooner)).toMatchObject({
        on_hand: '4.000000',
        reserved: '0.000000',
      });
      expect(await balance(later)).toMatchObject({
        on_hand: '4.000000',
        reserved: '0.000000',
      });
      await at(itemPath + '/cancellation', doctor, winner, [winner.item], {
        reason: 'ORDERING_REVIEW',
      });
    });

    it('P14.05 G/H/I/J — verifies an exact preparation, confirms separate receipt and limits quarantined returns', async () => {
      const stock = await stocked('12');
      const w = await ready();
      await reserve(w);
      const reservationIds = (await allocations(w)).map(
        (a) => a.reservation_id,
      );
      const firstPrep = id(
        await at(itemPath + '/preparations', worker, w, [w.item], {
          reservationIds,
          quantity: '6',
        }),
        'preparationId',
      );
      await at(
        prepPath + '/issue',
        worker,
        w,
        [firstPrep],
        { receiverStaffId: nurse.staff },
        409,
      );
      await at(
        prepPath + '/verification',
        worker,
        w,
        [firstPrep],
        { approved: true },
        404,
      );
      await at(prepPath + '/verification', reviewer, w, [firstPrep], {
        approved: false,
        reason: 'DOCUMENTATION_REVIEW',
      });
      const prep = id(
        await at(itemPath + '/preparations', worker, w, [w.item], {
          reservationIds,
          quantity: '6',
        }),
        'preparationId',
      );
      await at(
        prepPath + '/verification',
        reviewer,
        w,
        [firstPrep],
        { approved: true },
        409,
      );
      await post(
        prepPath + '/verification',
        reviewer,
        { approved: true, version: (await reqVersion(w.request)) - 1 },
        { ids: [prep], status: 409 },
      );
      await at(prepPath + '/verification', reviewer, w, [prep], {
        approved: true,
      });
      expect(
        data(await get(itemPath + '/preparations', doctor, { ids: [w.item] })),
      ).toMatchObject([
        { preparationId: prep, approved: true, quantity: '6.000000' },
        {
          preparationId: firstPrep,
          approved: false,
          rejectionReason: 'DOCUMENTATION_REVIEW',
        },
      ]);
      const handoverId = id(
        await at(prepPath + '/issue', worker, w, [prep], {
          receiverStaffId: nurse.staff,
        }),
        'handoverId',
      );
      expect(
        data(await get(handoverPath, nurse, { ids: [handoverId] })),
      ).toMatchObject({
        preparationId: prep,
        issuedByStaffId: worker.staff,
        receiverStaffId: nurse.staff,
        accepted: null,
      });
      await at(requestPath + '/completion', manager, w, [w.request], {}, 409);
      await at(
        handoverPath + '/receipt',
        anotherNurse,
        w,
        [handoverId],
        { accepted: true, quantity: '6' },
        404,
      );
      await at(handoverPath + '/receipt', nurse, w, [handoverId], {
        accepted: true,
        quantity: '6',
      });
      expect(
        data(await get(handoverPath, nurse, { ids: [handoverId] })),
      ).toMatchObject({
        accepted: true,
        receivedByStaffId: nurse.staff,
        receivedQuantity: '6.000000',
      });
      const [{ lineId }] = data<{ lineId: string }[]>(
        await get(handoverPath + '/lines', doctor, { ids: [handoverId] }),
      );
      const returned = {
        batchId: stock,
        productId: product.id,
        quarantineLocationId: quarantine,
        unitId: unit,
        quantity: '2',
        condition: 'UNRESOLVED',
        reference: code(),
      };
      await post(
        '/handover-lines/{lineId}/returns',
        worker,
        { ...returned, quantity: '7' },
        { ids: [lineId], status: 409 },
      );
      await post('/handover-lines/{lineId}/returns', worker, returned, {
        ids: [lineId],
      });
      expect(await balance(stock, quarantine)).toMatchObject({
        on_hand: '2.000000',
      });
      expect(
        data(await get(handoverPath + '/lines', doctor, { ids: [handoverId] })),
      ).toMatchObject([{ returnedQuantity: '2.000000' }]);
      await at(requestPath + '/completion', manager, w, [w.request]);
    });

    it('P14.05 J/K — preserves restriction, reconciliation and immutable ledger evidence', async () => {
      const stock = await stocked('12');
      await post(
        lotPath + '/transfers',
        worker,
        {
          sourceLocationId: ordinary,
          destinationLocationId: alternative,
          unitId: unit,
          quantity: '2',
        },
        { ids: [stock] },
      );
      const restriction = id(
        await post(
          lotPath + '/restrictions',
          reviewer,
          { reason: 'RECALL', evidenceReference: code(), safetyGeneration: 0 },
          { ids: [stock] },
        ),
        'restrictionId',
      );
      const w = await ready();
      await at(
        itemPath + '/reservations',
        worker,
        w,
        [w.item],
        { locationId: ordinary, allowPartial: false },
        409,
      );
      expect(
        data(await get(lotPath + '/restrictions', worker, { ids: [stock] })),
      ).toMatchObject([
        { restrictionId: restriction, reason: 'RECALL', clearedAt: null },
      ]);
      await post(
        '/restrictions/{restrictionId}/clearance',
        manager,
        {
          clearanceReference: code(),
          safetyGeneration: await generation(stock),
        },
        { ids: [restriction] },
      );
      const countId = id(
        await post(
          lotPath + '/counts',
          worker,
          {
            locationId: ordinary,
            quantity: '9',
            reason: 'COUNT_VARIANCE',
            balanceVersion: (await balance(stock)).version,
          },
          { ids: [stock] },
        ),
        'countId',
      );
      await post(
        '/counts/{countId}/approval',
        worker,
        { balanceVersion: (await balance(stock)).version },
        { ids: [countId], status: 404 },
      );
      await post(
        '/counts/{countId}/approval',
        reviewer,
        { balanceVersion: (await balance(stock)).version },
        { ids: [countId] },
      );
      expect(
        data(
          await get(locationPath + '/counts', worker, {
            ids: [ordinary],
            query: { batchId: stock },
          }),
        ),
      ).toMatchObject([{ countId, disposition: 'ADJUSTED' }]);
      expect(
        data(
          await get(locationPath + '/reconciliation', worker, {
            ids: [ordinary],
            query: { batchId: stock },
          }),
        ),
      ).toMatchObject([{ consistent: true, ledgerQuantity: '9.000000' }]);
      expect(
        data(
          await get(locationPath + '/ledger', worker, {
            ids: [ordinary],
            query: { batchId: stock },
          }),
        ),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'ADJUSTMENT',
            signedQuantity: '-1.000000',
          }),
          expect.objectContaining({
            kind: 'RECEIPT',
            signedQuantity: '12.000000',
          }),
        ]),
      );
      const w2 = await issued();
      const issuedBatch = w2.lines[0].batch_id;
      await returnStock(w2, '1', code(), retry(), issuedBatch);
      await post(
        lotPath + '/disposals',
        worker,
        {
          locationId: quarantine,
          unitId: unit,
          quantity: '1',
          reference: code(),
        },
        { ids: [issuedBatch] },
      );
    });

    it('P14.05 M/N — scopes typed cursors and replays and preserves domain dependencies', async () => {
      const other = await newProduct();
      const o = await order([ordered(product, '1'), ordered(other, '1')]);
      await at(itemPath + '/dependencies', reviewer, o, o.items.slice(1), {
        predecessorId: o.items[0],
        rule: 'FINISH_TO_START',
      });
      const page = await get('/products', doctor, { query: { limit: '1' } });
      const next = cursor(page);
      expect(next).toBeTruthy();
      await get('/products', doctor, { query: { limit: '1', cursor: next } });
      await get('/products', nurse, {
        query: { limit: '1', cursor: next },
        status: 400,
      });
      await get('/requests', doctor, {
        query: { limit: '1', cursor: next },
        status: 400,
      });
      await get(requestPath, foreignPharmacist, {
        hospital: foreign,
        ids: [o.request],
        status: 404,
      });
      const context = await person();
      const replay = { key: retry() };
      await post('/requests', doctor, orderPayload(context), replay);
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
        [doctor.membership],
      );
      try {
        await post('/requests', doctor, orderPayload(context), {
          ...replay,
          status: 403,
        });
      } finally {
        await owner.query(
          "UPDATE hospitalflow_iam.hospital_memberships SET status='ACTIVE' WHERE id=$1",
          [doctor.membership],
        );
      }
    });

    it('P14.05 M — rolls back reservation, balance, audit, outbox and idempotency together', async () => {
      const stock = await stocked('12');
      const w = await ready();
      const version = await reqVersion(w.request);
      const requestKey = retry();
      const args = { locationId: ordinary, allowPartial: false, version };
      const options = { ids: [w.item], key: requestKey };
      const inventory = () =>
        first(
          `SELECT
          (SELECT count(*)::int FROM hospitalflow_pharmacy.stock_reservations WHERE item_id=$1) AS reservations,
          (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$2) AS audit,
          (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$2::text) AS outbox,
          (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$3) AS claims`,
          [w.item, w.request, requestKey],
        );
      const before = await inventory();
      await owner.query(`
        CREATE FUNCTION hospitalflow_pharmacy.p1405_test_fail_outbox() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
        BEGIN
          IF NEW.event_type='pharmacy.stock.reserved' AND NEW.payload->>'requestId'=TG_ARGV[0] THEN
            RAISE EXCEPTION 'Synthetic outbox write failure' USING ERRCODE='23514';
          END IF;
          RETURN NEW;
        END;
        $$`);
      await owner.query(`CREATE TRIGGER p1405_test_fail_outbox BEFORE INSERT ON hospitalflow_workflow.outbox
        FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.p1405_test_fail_outbox('${w.request}')`);
      try {
        await post(itemPath + '/reservations', worker, args, {
          ...options,
          status: 409,
        });
        expect(await inventory()).toEqual(before);
        expect(await reqVersion(w.request)).toBe(version);
        expect(await balance(stock)).toMatchObject({
          on_hand: '12.000000',
          reserved: '0.000000',
        });
      } finally {
        await owner.query(
          'DROP TRIGGER p1405_test_fail_outbox ON hospitalflow_workflow.outbox',
        );
        await owner.query(
          'DROP FUNCTION hospitalflow_pharmacy.p1405_test_fail_outbox()',
        );
      }
      const reserved = await post(
        itemPath + '/reservations',
        worker,
        args,
        options,
      );
      expect(
        data(await post(itemPath + '/reservations', worker, args, options)),
      ).toEqual(data(reserved));
      expect(await inventory()).toMatchObject({ reservations: 1, claims: 1 });
      expect(await balance(stock)).toMatchObject({
        on_hand: '12.000000',
        reserved: '6.000000',
      });
    });

    it('P14.05 — exercises every production operation and excludes public and test surfaces', async () => {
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
