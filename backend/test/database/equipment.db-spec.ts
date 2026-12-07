import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';
import requestHttp from 'supertest';
import { withApiHttp } from '../support/api-http.js';
import { documentedJsonResponse } from '../support/openapi-http.js';
import { equipmentTransactionPath, EquipmentTransactionProbeController } from '../support/transaction-http.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  equipmentMigration,
  laboratoryMigration,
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
  transportMigration,
} from './postgres-fixture.js';

const namespace = 'hospitalflow_equipment';
const signatures = {
  configure_category:
    'uuid,hospitalflow_equipment.category_code,text,boolean,integer,uuid',
  register_asset: 'uuid,uuid,text,text,text,text,text,uuid,uuid',
  assign_steward: 'uuid,uuid,uuid,integer,uuid',
  relocate: 'uuid,uuid,uuid,uuid,uuid,uuid,uuid,integer,uuid',
  set_activation: 'uuid,uuid,boolean,integer,uuid',
  retire: 'uuid,uuid,integer,uuid',
  reserve: 'uuid,uuid,hospitalflow_equipment.reservation_purpose,integer,uuid',
  release: 'uuid,uuid,uuid,integer,uuid',
  report_defect:
    'uuid,uuid,hospitalflow_equipment.defect_severity,text,integer,uuid',
  restrict_asset:
    'uuid,uuid,hospitalflow_equipment.restriction_reason,integer,uuid',
  create_maintenance:
    'uuid,uuid,uuid,hospitalflow_equipment.work_kind,uuid,integer,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  set_priority: 'uuid,uuid,hospitalflow_workflow.priority,integer,uuid',
  start_maintenance: 'uuid,uuid,integer,uuid',
  record_work: 'uuid,uuid,text,integer,uuid',
  publish_checklist: 'uuid,uuid,jsonb,integer,uuid',
  record_inspection: 'uuid,uuid,uuid,uuid,jsonb,integer,uuid',
  submit_maintenance: 'uuid,uuid,uuid,integer,uuid',
  verify_repair:
    'uuid,uuid,uuid,boolean,hospitalflow_equipment.rejection_reason,integer,uuid',
  finish_maintenance: 'uuid,uuid,boolean,integer,uuid',
  restore_service: 'uuid,uuid,uuid,integer,uuid',
  configure_schedule: 'uuid,uuid,uuid,boolean,date,date,integer,integer,uuid',
  generate_due: 'uuid,uuid,date,integer,uuid',
  discover: 'uuid,hospitalflow_equipment.category_code,boolean,integer',
  category_catalog: 'uuid',
  checklist: 'uuid,uuid',
  maintenance_queue: 'uuid,uuid,integer',
  history: 'uuid,uuid,integer',
  plan_maintenance_slot: 'uuid,uuid,text,text,integer,uuid',
  change_maintenance_slot: 'uuid,uuid,uuid,text,integer,uuid',
  read_reservation_schedule: 'uuid,uuid,integer',
  read_management_assets: 'uuid,uuid,hospitalflow_equipment.category_code,uuid,boolean,uuid,integer',
  read_management_reservations: 'uuid,uuid,timestamptz,uuid,integer',
  read_management_asset_history: 'uuid,uuid,text,timestamptz,uuid,integer',
  read_management_work: 'uuid,uuid,uuid,uuid,timestamptz,uuid,integer',
  read_management_work_history: 'uuid,uuid,text,timestamptz,uuid,integer',
  read_management_preventive: 'uuid,uuid,uuid,text,timestamptz,uuid,integer',
  read_management_workers: 'uuid,uuid,uuid,integer',
} as const;
const transportSignatures = {
  configure_mode: 'uuid,hospitalflow_transport.mode_code,boolean,integer,uuid',
  configure_equipment:
    'uuid,text,hospitalflow_transport.equipment_kind,boolean,boolean,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,uuid,uuid,hospitalflow_transport.transport_kind,hospitalflow_transport.purpose,timestamptz,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  reserve_equipment: 'uuid,uuid,uuid,integer,uuid',
  release_equipment: 'uuid,uuid,integer,uuid',
  confirm_pickup: 'uuid,uuid,uuid,integer,uuid',
  start_transport: 'uuid,uuid,integer,uuid',
  confirm_arrival: 'uuid,uuid,uuid,uuid,integer,uuid',
  submit_handover: 'uuid,uuid,uuid,integer,uuid',
  confirm_handover: 'uuid,uuid,uuid,integer,uuid',
  finish_transport: 'uuid,uuid,boolean,integer,uuid',
} as const;

const retry = randomUUID;
const code = () => retry().slice(0, 8).toUpperCase();
const requiredItems = [
  {
    code: 'SYNTHETIC_REQUIRED',
    label: 'Synthetic mandatory check',
    mandatory: true,
  },
  {
    code: 'SYNTHETIC_OPTIONAL',
    label: 'Synthetic optional check',
    mandatory: false,
  },
];
const passing = { SYNTHETIC_REQUIRED: 'PASS' };
function pgError(originalCode: unknown) {
  return { meta: { driverAdapterError: { cause: { originalCode } } } };
}
const denied = pgError('42501');
const invalid = pgError('23514');
const stale = pgError('40001');
const duplicate = pgError('23505');

type Actor = {
  id: string;
  email: null;
  membership: string;
  profile: string;
  staff: string;
};
type Site = {
  hospital: string;
  department: string;
  otherDepartment: string;
  building: string;
  floor: string;
  room: string;
  target: string;
  admin: Actor;
};
type Person = {
  patient: string;
  encounter: string;
  location: string;
  bed: string;
};
type Asset = {
  id: string;
  category_id: string;
  asset_code: string;
  condition: string;
  lifecycle: string;
  steward_department_id: string | null;
  version: number;
  safety_generation: number;
  serial_number: string | null;
};
type Job = {
  request_id: string;
  asset_id: string;
  task_id: string;
  task_status: string;
  request_status: string;
  attempt: number;
  version: number;
};
type Transport = {
  request_id: string;
  plan: string;
  destination: string;
  version: number;
  phase: string;
};
type Migration = { migration_name: string; checksum: string };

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
    args.map((x, i) => Prisma.sql`${x}::${Prisma.raw(types[i])}`),
  )})`;
}

describe('Shared equipment and maintenance in PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let db: DatabaseService;
  let owner: Client;
  let home: Site;
  let foreign: Site;
  let h: string;
  let nurse: Actor;
  let receivingNurse: Actor;
  let manager: Actor;
  let foreignManager: Actor;
  let coordinator: Actor;
  let worker: Actor;
  let verifier: Actor;
  let otherTechnician: Actor;
  let originator: Actor;
  let homeCategory: string;
  let homeRevision: string;
  let foreignCategory: string;
  let mode: string;
  let legacyAsset: string;
  let legacyOpen: string;
  let legacyClosed: string;
  let legacyTrip: string;
  let legacyPatient: Person;
  let legacyTransporter: Actor;
  let legacyBefore: Record<string, unknown>[];
  let staged: Migration[];
  let deployed: Migration[];

  const query = <T>(actor: Actor, sql: Prisma.Sql) =>
    db.transactionAs(actor, (tx) => tx.$queryRaw<T[]>(sql));

  async function invoke(
    actor: Actor,
    schema: string,
    op: string,
    signature: string,
    ...args: unknown[]
  ) {
    const [row] = await query<{ id: string }>(
      actor,
      Prisma.sql`SELECT ${expression(schema, op, signature, args)} AS id`,
    );
    return row.id;
  }

  function equipment(
    actor: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return invoke(actor, namespace, op, signatures[op], ...args);
  }

  function read<T = Record<string, unknown>>(
    actor: Actor,
    op: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return query<T>(
      actor,
      Prisma.sql`SELECT * FROM ${expression(namespace, op, signatures[op], args)}`,
    );
  }

  function transport(
    actor: Actor,
    op: keyof typeof transportSignatures,
    ...args: unknown[]
  ) {
    return invoke(
      actor,
      'hospitalflow_transport',
      op,
      transportSignatures[op],
      ...args,
    );
  }

  async function key(sql: string, values: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, values)).rows[0].id;
  }

  async function actor(
    hospital: string,
    role: string,
    department?: string,
  ): Promise<Actor> {
    const id = retry();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic equipment participant') RETURNING id",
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
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic site','Europe/Berlin') RETURNING id",
      [siteCode],
    );
    const departmentKey = () =>
      key(
        "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id",
        [hospital, code()],
      );
    const department = await departmentKey();
    const otherDepartment = await departmentKey();
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [hospital, code()],
    );
    const floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [hospital, building],
    );
    async function createRoom(dept: string) {
      const room = await key(
        "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'INPATIENT') RETURNING id",
        [hospital, floor, code()],
      );
      await owner.query(
        'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
        [hospital, room, dept],
      );
      return room;
    }
    return {
      hospital,
      department,
      otherDepartment,
      building,
      floor,
      room: await createRoom(department),
      target: await createRoom(otherDepartment),
      admin: await actor(hospital, 'HOSPITAL_ADMIN'),
    };
  }

  async function patient(): Promise<Person> {
    const patient = await key(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [h, code()],
    );
    const encounter = await key(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [h, patient, nurse.staff, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounter],
    );
    const bed = await key(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [h, home.room, code()],
    );
    const location = await key(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [h, encounter, home.department, home.room, bed],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
      [h, encounter, nurse.staff],
    );
    return { patient, encounter, location, bed };
  }

  function createTransport(person: Person) {
    return transport(
      nurse,
      'create_request',
      h,
      person.patient,
      person.encounter,
      person.location,
      home.target,
      null,
      mode,
      'TEMPORARY',
      'EXAMINATION',
      null,
      retry(),
    );
  }

  async function trip(request: string): Promise<Transport> {
    return (
      await owner.query<Transport>(
        `SELECT d.request_id,d.phase,d.version,p.id plan,p.destination_room_id destination
      FROM hospitalflow_transport.requests d JOIN hospitalflow_transport.plans p
      ON p.hospital_id=d.hospital_id AND p.request_id=d.request_id AND p.revision=d.plan_revision WHERE d.request_id=$1`,
        [request],
      )
    ).rows[0];
  }

  async function reserveTransport(request: string, asset: string) {
    return transport(
      coordinator,
      'reserve_equipment',
      h,
      request,
      asset,
      (await trip(request)).version,
      retry(),
    );
  }

  async function acceptTransport(request: string, porter: Actor) {
    const assignment = await transport(
      coordinator,
      'assign_task',
      h,
      request,
      porter.staff,
      false,
      (await trip(request)).version,
      retry(),
    );
    await transport(
      porter,
      'respond_assignment',
      h,
      request,
      assignment,
      true,
      (await trip(request)).version,
      retry(),
    );
  }

  async function pickupTransport(request: string) {
    const plan = await trip(request);
    return transport(
      nurse,
      'confirm_pickup',
      h,
      request,
      plan.plan,
      plan.version,
      retry(),
    );
  }
  async function finishTransport(request: string, porter: Actor) {
    const route = await trip(request);
    await transport(
      porter,
      'confirm_arrival',
      h,
      request,
      route.plan,
      route.destination,
      route.version,
      retry(),
    );
    const offer = await transport(
      porter,
      'submit_handover',
      h,
      request,
      receivingNurse.staff,
      (await trip(request)).version,
      retry(),
    );
    await transport(
      receivingNurse,
      'confirm_handover',
      h,
      request,
      offer,
      (await trip(request)).version,
      retry(),
    );
    await transport(
      coordinator,
      'finish_transport',
      h,
      request,
      false,
      (await trip(request)).version,
      retry(),
    );
  }

  function migrationHistory() {
    return owner
      .query<Migration>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
      .then(({ rows }) => rows);
  }

  function legacyRows() {
    return owner
      .query(
        `SELECT to_jsonb(e) equipment,to_jsonb(r) reservation,to_jsonb(d) request,to_jsonb(l) location
      FROM hospitalflow_transport.equipment_refs e
      JOIN hospitalflow_transport.equipment_reservations r ON r.hospital_id=e.hospital_id AND r.equipment_id=e.id
      JOIN hospitalflow_transport.requests d ON d.hospital_id=r.hospital_id AND d.request_id=r.request_id
      JOIN hospitalflow_care.encounter_locations l ON l.hospital_id=d.hospital_id AND l.id=$2
      WHERE e.id=$1 ORDER BY r.id`,
        [legacyAsset, legacyPatient.location],
      )
      .then(({ rows }) => rows);
  }

  async function asset(id: string): Promise<Asset> {
    return (
      await owner.query<Asset>(
        'SELECT * FROM hospitalflow_equipment.assets WHERE id=$1',
        [id],
      )
    ).rows[0];
  }

  async function job(id: string): Promise<Job> {
    return (
      await owner.query<Job>(
        `SELECT d.request_id,d.asset_id,d.task_id,d.attempt,d.version,t.status task_status,r.status request_status
      FROM hospitalflow_equipment.maintenance_requests d JOIN hospitalflow_workflow.tasks t ON t.id=d.task_id
      JOIN hospitalflow_workflow.service_requests r ON r.id=d.request_id WHERE d.request_id=$1`,
        [id],
      )
    ).rows[0];
  }

  function register({
    category = homeCategory,
    ref = code(),
    serial = null,
    manufacturer = null,
    model = null,
    by = home.admin,
    department = home.department,
    retryKey = retry(),
  }: {
    category?: string;
    ref?: string;
    serial?: string | null;
    manufacturer?: string | null;
    model?: string | null;
    by?: Actor;
    department?: string | null;
    retryKey?: string;
  } = {}) {
    return equipment(
      by,
      'register_asset',
      h,
      category,
      ref,
      'Synthetic equipment',
      manufacturer,
      model,
      serial,
      department,
      retryKey,
    );
  }

  async function reserve(
    id: string,
    purpose = 'OPERATIONS',
    by = home.admin,
    version?: number,
  ) {
    return equipment(
      by,
      'reserve',
      h,
      id,
      purpose,
      version ?? (await asset(id)).version,
      retry(),
    );
  }
  async function release(id: string, reservation: string, by = home.admin) {
    return equipment(
      by,
      'release',
      h,
      id,
      reservation,
      (await asset(id)).version,
      retry(),
    );
  }
  async function inspect(
    id: string,
    reservation: string,
    outcome: Record<string, string> = passing,
    revision = homeRevision,
    by = worker,
  ) {
    return equipment(
      by,
      'record_inspection',
      h,
      id,
      reservation,
      revision,
      JSON.stringify(outcome),
      (await asset(id)).version,
      retry(),
    );
  }
  async function restore(
    id: string,
    inspection: string,
    by = home.admin,
    version?: number,
  ) {
    return equipment(
      by,
      'restore_service',
      h,
      id,
      inspection,
      version ?? (await asset(id)).version,
      retry(),
    );
  }
  async function commissioning(id: string, revision = homeRevision) {
    const hold = await reserve(id, 'INSPECTION', worker);
    const proof = await inspect(id, hold, passing, revision);
    await release(id, hold, worker);
    await restore(id, proof);
    return { id, proof };
  }
  async function bindTransport(id: string) {
    const row = await asset(id);
    return transport(
      home.admin,
      'configure_equipment',
      h,
      row.asset_code,
      'WHEELCHAIR',
      true,
      true,
      0,
      retry(),
    );
  }
  async function defect(
    id: string,
    by = nurse,
    version?: number,
    retryKey = retry(),
  ) {
    return equipment(
      by,
      'report_defect',
      h,
      id,
      'URGENT',
      'Synthetic equipment concern',
      version ?? (await asset(id)).version,
      retryKey,
    );
  }
  async function restrict(id: string, by = home.admin, version?: number) {
    return equipment(
      by,
      'restrict_asset',
      h,
      id,
      'SAFETY_CONCERN',
      version ?? (await asset(id)).version,
      retry(),
    );
  }
  async function work(id: string, defectId: string | null = null) {
    return equipment(
      manager,
      'create_maintenance',
      h,
      id,
      home.department,
      defectId ? 'CORRECTIVE' : 'INSPECTION',
      defectId,
      (await asset(id)).version,
      retry(),
    );
  }
  async function assign(request: string, to = worker, by = manager) {
    return equipment(
      by,
      'assign_task',
      h,
      request,
      to.staff,
      false,
      (await job(request)).version,
      retry(),
    );
  }
  async function accept(request: string, assignment: string, by = worker) {
    return equipment(
      by,
      'respond_assignment',
      h,
      request,
      assignment,
      true,
      (await job(request)).version,
      retry(),
    );
  }
  async function start(request: string, by = worker) {
    return equipment(
      by,
      'start_maintenance',
      h,
      request,
      (await job(request)).version,
      retry(),
    );
  }
  async function record(request: string, by = worker) {
    return equipment(
      by,
      'record_work',
      h,
      request,
      'Synthetic technical work',
      (await job(request)).version,
      retry(),
    );
  }
  async function submit(request: string, proof: string, by = worker) {
    return equipment(
      by,
      'submit_maintenance',
      h,
      request,
      proof,
      (await job(request)).version,
      retry(),
    );
  }
  async function verify(
    request: string,
    submission: string,
    approve: boolean,
    by = verifier,
    version?: number,
    retryKey = retry(),
  ) {
    return equipment(
      by,
      'verify_repair',
      h,
      request,
      submission,
      approve,
      approve ? null : 'FAILED_INSPECTION',
      version ?? (await job(request)).version,
      retryKey,
    );
  }
  async function finish(request: string, cancel = false) {
    return equipment(
      manager,
      'finish_maintenance',
      h,
      request,
      cancel,
      (await job(request)).version,
      retry(),
    );
  }
  async function proceed(request: string) {
    await accept(request, await assign(request));
    const held = await start(request);
    await record(request);
    return held;
  }

  beforeAll(async () => {
    const began = performance.now();
    fixture = await startPostgres('hospitalflow_p021003_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('transport');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    db = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    home = await site('EQUIPMENT-A');
    foreign = await site('EQUIPMENT-B');
    h = home.hospital;
    nurse = await actor(h, 'NURSE', home.department);
    receivingNurse = await actor(h, 'NURSE', home.otherDepartment);
    originator = await actor(h, 'NURSE', home.otherDepartment);
    coordinator = await actor(h, 'TRANSPORT_COORDINATOR', home.department);
    legacyTransporter = await actor(h, 'TRANSPORT_STAFF', home.department);
    manager = await actor(h, 'DEPARTMENT_ADMIN', home.department);
    foreignManager = await actor(
      foreign.hospital,
      'DEPARTMENT_ADMIN',
      foreign.department,
    );
    worker = await actor(h, 'MAINTENANCE_STAFF', home.department);
    verifier = await actor(h, 'MAINTENANCE_STAFF', home.department);
    otherTechnician = await actor(h, 'MAINTENANCE_STAFF', home.otherDepartment);

    mode = await transport(
      home.admin,
      'configure_mode',
      h,
      'WHEELCHAIR',
      true,
      0,
      retry(),
    );
    legacyAsset = await transport(
      home.admin,
      'configure_equipment',
      h,
      'LEGACY-CHAIR',
      'WHEELCHAIR',
      true,
      true,
      0,
      retry(),
    );
    legacyPatient = await patient();
    const earlier = await createTransport(legacyPatient);
    legacyClosed = await reserveTransport(earlier, legacyAsset);
    await transport(
      coordinator,
      'finish_transport',
      h,
      earlier,
      true,
      (await trip(earlier)).version,
      retry(),
    );
    legacyTrip = await createTransport(legacyPatient);
    legacyOpen = await reserveTransport(legacyTrip, legacyAsset);
    await acceptTransport(legacyTrip, legacyTransporter);
    await pickupTransport(legacyTrip);
    await transport(
      legacyTransporter,
      'start_transport',
      h,
      legacyTrip,
      (await trip(legacyTrip)).version,
      retry(),
    );
    legacyBefore = await legacyRows();
    staged = await migrationHistory();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    deployed = await migrationHistory();
    homeCategory = await key(
      "SELECT id FROM hospitalflow_equipment.categories WHERE hospital_id=$1 AND code='WHEELCHAIR'",
      [h],
    );
    homeRevision = await equipment(
      home.admin,
      'publish_checklist',
      h,
      homeCategory,
      JSON.stringify(requiredItems),
      0,
      retry(),
    );
    foreignCategory = await equipment(
      foreign.admin,
      'configure_category',
      foreign.hospital,
      'WHEELCHAIR',
      'Synthetic foreign category',
      true,
      0,
      retry(),
    );
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'P02.10.03 fixture setup: %d ms',
        Math.round(performance.now() - began),
      );
  });

  afterAll(async () => {
    try {
      await db?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('preserves the eleven deployed checksums and the exact identities and timestamps of transport assets and reservations', async () => {
    expect(staged).toHaveLength(11);
    expect(staged.at(-1)?.migration_name).toBe(transportMigration);
    expect(deployed.slice(0, 11)).toEqual(staged);
    expect(deployed[11]?.migration_name).toBe(equipmentMigration);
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
    for (const migration of deployed)
      expect(
        createHash('sha256')
          .update(
            await readFile(
              `prisma/migrations/${migration.migration_name}/migration.sql`,
            ),
          )
          .digest('hex'),
      ).toBe(migration.checksum);
    expect(await legacyRows()).toEqual(legacyBefore);
    const mapped = await asset(legacyAsset);
    expect(mapped).toMatchObject({
      id: legacyAsset,
      asset_code: 'LEGACY-CHAIR',
      condition: 'UNKNOWN',
      serial_number: null,
    });
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_equipment.inspections WHERE asset_id=$1',
          [legacyAsset],
        )
      ).rows,
    ).toEqual([]);
    const { rows } = await owner.query(
      `SELECT x.id,x.asset_id,x.purpose,x.started_at,
      x.reserved_at=l.reserved_at same_start, x.released_at IS NOT DISTINCT FROM l.released_at same_release,x.end_reason
      FROM hospitalflow_equipment.reservations x JOIN hospitalflow_transport.equipment_reservations l ON l.id=x.id
      WHERE x.asset_id=$1`,
      [legacyAsset],
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          id: legacyOpen,
          asset_id: legacyAsset,
          purpose: 'TRANSPORT',
          started_at: expect.any(Date),
          same_start: true,
          same_release: true,
          end_reason: null,
        },
        {
          id: legacyClosed,
          asset_id: legacyAsset,
          purpose: 'TRANSPORT',
          started_at: null,
          same_start: true,
          same_release: true,
          end_reason: 'CANCELLED',
        },
      ]),
    );
    expect(rows).toHaveLength(2);
    const timing = performance.now();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(await migrationHistory()).toEqual(deployed);
    expect(await legacyRows()).toEqual(legacyBefore);
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'P02.10.03 repeat deploy: %d ms',
        Math.round(performance.now() - timing),
      );
  });

  it('retains an in-flight migrated transport and its bed while restriction and maintenance honor the existing hold', async () => {
    const before = await trip(legacyTrip);
    expect(before.phase).toBe('IN_TRANSIT');
    const d = await defect(legacyAsset, coordinator);
    const workId = await work(legacyAsset, d);
    await accept(workId, await assign(workId));
    await expect(start(workId)).rejects.toMatchObject(duplicate);
    await expect(reserve(legacyAsset)).rejects.toMatchObject(invalid);
    await expect(
      transport(
        coordinator,
        'finish_transport',
        h,
        legacyTrip,
        true,
        before.version,
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    expect(await trip(legacyTrip)).toEqual(before);
    const hold = await owner.query(
      'SELECT released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
      [legacyOpen],
    );
    expect(hold.rows).toEqual([{ released_at: null }]);
    const history = await read(home.admin, 'history', h, legacyAsset, 30);
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event_type: 'equipment.restriction.recorded',
          facts: expect.objectContaining({
            activeReservationId: legacyOpen,
            reservationState: 'IN_USE',
            attentionRequired: true,
          }),
        }),
      ]),
    );
    const notice = await owner.query(
      "SELECT published_at,payload FROM hospitalflow_workflow.outbox WHERE event_type='equipment.transport.attention_required' AND payload->>'resourceId'=$1",
      [legacyOpen],
    );
    expect(notice.rows).toEqual([
      { published_at: null, payload: { resourceId: legacyOpen } },
    ]);
    await finishTransport(legacyTrip, legacyTransporter);
    expect(
      (
        await owner.query(
          'SELECT released_at,end_reason FROM hospitalflow_equipment.reservations WHERE id=$1',
          [legacyOpen],
        )
      ).rows,
    ).toEqual([{ released_at: expect.any(Date), end_reason: 'COMPLETED' }]);
    expect(
      (
        await owner.query(
          'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [legacyPatient.location],
        )
      ).rows,
    ).toEqual([{ bed_id: legacyPatient.bed, ended_at: null }]);
    await expect(start(workId)).resolves.toEqual(expect.any(String));
  });

  it('enforces immutable asset identity, nullable serials, tenant categories and retry payloads', async () => {
    const ref = code();
    const retryKey = retry();
    const id = await register({ ref, retryKey });
    expect(await register({ ref, retryKey })).toBe(id);
    expect(await asset(id)).toMatchObject({
      asset_code: ref,
      lifecycle: 'ACTIVE',
      condition: 'UNKNOWN',
      serial_number: null,
    });
    await expect(register({ ref: code(), retryKey })).rejects.toMatchObject(
      duplicate,
    );
    await expect(register({ ref })).rejects.toMatchObject(duplicate);
    await expect(register({ ref: ' invalid ' })).rejects.toMatchObject(invalid);
    await expect(register({ category: foreignCategory })).rejects.toMatchObject(
      invalid,
    );
    await expect(register({ category: retry() })).rejects.toMatchObject(
      invalid,
    );
    await expect(
      register({ department: foreign.department }),
    ).rejects.toMatchObject(invalid);
    const foreignId = await equipment(
      foreign.admin,
      'register_asset',
      foreign.hospital,
      foreignCategory,
      ref,
      'Synthetic neighbor fixture',
      null,
      null,
      null,
      foreign.department,
      retry(),
    );
    expect(foreignId).not.toBe(id);
    await expect(
      owner.query(
        'UPDATE hospitalflow_equipment.assets SET hospital_id=$2,version=version+1 WHERE id=$1',
        [id, foreign.hospital],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query('DELETE FROM hospitalflow_equipment.assets WHERE id=$1', [
        id,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    const manufacturer = 'Synthetic Fixture';
    const serial = code();
    await register({ manufacturer, model: 'Fixture Type A', serial });
    await expect(
      register({
        manufacturer: manufacturer.toLowerCase(),
        model: 'fixture type a',
        serial: serial.toLowerCase(),
      }),
    ).rejects.toMatchObject(duplicate);
    await expect(
      register({ manufacturer, model: 'Fixture Type B', serial }),
    ).resolves.toEqual(expect.any(String));
    await expect(register({ manufacturer, serial })).resolves.toEqual(
      expect.any(String),
    );
  });

  it('links an explicit exact compatible transport code to a single asset and blocks use until an independent release', async () => {
    const id = await register();
    expect(await bindTransport(id)).toBe(id);
    const ref = (await asset(id)).asset_code;
    await expect(
      transport(
        home.admin,
        'configure_equipment',
        h,
        ref,
        'STRETCHER',
        true,
        true,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    const request = await createTransport(await patient());
    await expect(reserveTransport(request, id)).rejects.toMatchObject(invalid);
    await expect(reserve(id)).rejects.toMatchObject(invalid);
    const { proof } = await commissioning(id);
    expect(await asset(id)).toMatchObject({ condition: 'SERVICEABLE' });
    await expect(restore(id, proof)).rejects.toMatchObject(duplicate);
    const reservation = await reserveTransport(request, id);
    expect(
      (
        await owner.query(
          'SELECT asset_id,request_id,purpose FROM hospitalflow_equipment.reservations WHERE id=$1',
          [reservation],
        )
      ).rows,
    ).toEqual([{ asset_id: id, request_id: request, purpose: 'TRANSPORT' }]);
    await expect(release(id, reservation)).rejects.toMatchObject(denied);
    await transport(
      coordinator,
      'release_equipment',
      h,
      request,
      (await trip(request)).version,
      retry(),
    );
    const rows = await read(home.admin, 'discover', h, 'WHEELCHAIR', true, 100);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          asset_id: id,
          available: true,
          capabilities: ['PATIENT_MOVEMENT'],
        }),
      ]),
    );
  });

  it('serializes cross-module reservation and retains the losing request and release history', async () => {
    const { id } = await commissioning(await register());
    await bindTransport(id);
    const request = await createTransport(await patient());
    const results = await Promise.allSettled([
      reserveTransport(request, id),
      reserve(id),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: pgError(expect.stringMatching(/^(23505|40001)$/)),
    });
    const { rows } = await owner.query<{ id: string; purpose: string }>(
      'SELECT id,purpose FROM hospitalflow_equipment.reservations WHERE asset_id=$1 AND released_at IS NULL',
      [id],
    );
    expect(rows).toHaveLength(1);
    if (rows[0].purpose === 'TRANSPORT') {
      await expect(reserve(id)).rejects.toMatchObject(duplicate);
      await transport(
        coordinator,
        'release_equipment',
        h,
        request,
        (await trip(request)).version,
        retry(),
      );
      await release(id, await reserve(id));
    } else {
      await expect(reserveTransport(request, id)).rejects.toMatchObject(
        duplicate,
      );
      await expect(release(id, rows[0].id, manager)).rejects.toMatchObject(
        denied,
      );
      await release(id, rows[0].id);
      await reserveTransport(request, id);
      await transport(
        coordinator,
        'release_equipment',
        h,
        request,
        (await trip(request)).version,
        retry(),
      );
    }
    expect(
      (
        await owner.query(
          "SELECT purpose,end_reason FROM hospitalflow_equipment.reservations WHERE asset_id=$1 AND purpose<>'INSPECTION' ORDER BY purpose",
          [id],
        )
      ).rows,
    ).toEqual([
      { purpose: 'TRANSPORT', end_reason: 'RELEASED' },
      { purpose: 'OPERATIONS', end_reason: 'RELEASED' },
    ]);
  });

  it('versions asset locations and denies cross-tenant topology and relocation while held', async () => {
    const { id } = await commissioning(await register());
    const move = async (
      room: string | null,
      floor: string | null = null,
      dept: string | null = null,
      by = manager,
    ) =>
      equipment(
        by,
        'relocate',
        h,
        id,
        room,
        floor,
        null,
        dept,
        null,
        (await asset(id)).version,
        retry(),
      );
    await expect(move(foreign.room)).rejects.toMatchObject(invalid);
    await expect(move(home.room, foreign.floor)).rejects.toMatchObject(invalid);
    await expect(move(home.target)).rejects.toMatchObject(denied);
    const first = await move(home.room);
    const held = await reserve(id);
    await expect(
      move(home.target, null, null, home.admin),
    ).rejects.toMatchObject(invalid);
    await release(id, held);
    const second = await move(home.target, null, null, home.admin);
    const { rows } = await owner.query(
      'SELECT id,room_id,building_id,floor_id,department_id,ended_at FROM hospitalflow_equipment.asset_locations WHERE asset_id=$1 ORDER BY ended_at NULLS LAST',
      [id],
    );
    expect(rows).toEqual([
      {
        id: first,
        room_id: home.room,
        building_id: home.building,
        floor_id: home.floor,
        department_id: home.department,
        ended_at: expect.any(Date),
      },
      {
        id: second,
        room_id: home.target,
        building_id: home.building,
        floor_id: home.floor,
        department_id: home.otherDepartment,
        ended_at: null,
      },
    ]);
    await move(null);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_equipment.asset_locations WHERE asset_id=$1 AND ended_at IS NULL',
          [id],
        )
      ).rows,
    ).toEqual([]);
  });

  it('reserves operational equipment through the HTTP header contract and retains one canonical result', async () => {
    const { id } = await commissioning(await register());
    const expected = (await asset(id)).version;
    const key = retry();

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const token = provider.token(home.admin.id);
      const checkContract = documentedJsonResponse(
        app, 'POST', equipmentTransactionPath + '/assets/{assetId}/reserve',
      );
      const reserveOverHttp = (idem: string, version: number, assetId = id) =>
        requestHttp(app.getHttpServer())
          .post(`${equipmentTransactionPath}/assets/${assetId}/reserve`)
          .auth(token, { type: 'bearer' })
          .set('X-Hospital-Id', h).set('Idempotency-Key', idem)
          .send({ version }).expect('Cache-Control', 'no-store').expect(checkContract);

      await reserveOverHttp(retry(), expected, randomUUID()).expect(404);
      const results = await Promise.all([
        reserveOverHttp(key, expected).expect(200),
        reserveOverHttp(key, expected).expect(200),
      ]);
      const reservationId: string = results[0].body.data.reservationId;
      expect(reservationId).toMatch(/^[a-f0-9-]{36}$/);
      expect(results[1].body.data).toEqual({ reservationId });
      expect(await asset(id)).toMatchObject({ version: expected + 1 });
      await reserveOverHttp(key, expected + 1).expect(409).expect(({ body }) =>
        expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT'),
      );
      const staleKey = retry();
      await reserveOverHttp(staleKey, expected).expect(409).expect(({ body }) =>
        expect(body.error.code).toBe('EXPECTED_VERSION_CONFLICT'),
      );
      await reserveOverHttp(retry(), expected + 1).expect(409).expect(({ body }) =>
        expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT'),
      );

      const { rows: holds } = await owner.query(
        'SELECT id,purpose,reserved_by_staff_id FROM hospitalflow_equipment.reservations WHERE asset_id=$1 AND released_at IS NULL',
        [id],
      );
      expect(holds).toEqual([{ id: reservationId, purpose: 'OPERATIONS', reserved_by_staff_id: home.admin.staff }]);
      const { rows: events } = await owner.query(`SELECT e.id,e.actor_auth_user_id,e.hospital_id,e.event_type,o.event_id
        FROM hospitalflow_workflow.workflow_events e
        JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id WHERE e.resource_id=$1`, [reservationId]);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actor_auth_user_id: home.admin.id, hospital_id: h, event_type: 'equipment.reservation.created',
        event_id: events[0].id,
      });
      const { rows: claims } = await owner.query(
        'SELECT operation,result_id FROM hospitalflow_workflow.idempotency WHERE key IN ($1,$2) ORDER BY operation',
        [key, staleKey],
      );
      expect(claims).toEqual([{ operation: 'equipment_reserve', result_id: reservationId }]);
    }, EquipmentTransactionProbeController);
  });

  it('serializes ordinary reserve with restriction and protects the winning slot through operational release', async () => {
    const { id } = await commissioning(await register());
    const expected = (await asset(id)).version;
    const results = await Promise.allSettled([
      reserve(id, 'OPERATIONS', home.admin, expected),
      restrict(id, home.admin, expected),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: stale,
    });
    if (results[0].status === 'fulfilled') {
      await restrict(id);
      expect(
        (
          await owner.query(
            'SELECT released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
            [results[0].value],
          )
        ).rows,
      ).toEqual([{ released_at: null }]);
      await release(id, results[0].value);
    }
    expect(await asset(id)).toMatchObject({ condition: 'OUT_OF_SERVICE' });
    await expect(reserve(id)).rejects.toMatchObject(invalid);
    await expect(restrict(id, otherTechnician)).rejects.toMatchObject(denied);
    await expect(reserve(id, 'MAINTENANCE')).rejects.toMatchObject(invalid);
  });

  it('validates transport pickup and technical restriction against the same locked asset', async () => {
    const person = await patient();
    const { id } = await commissioning(await register());
    await bindTransport(id);
    const request = await createTransport(person);
    const porter = await actor(h, 'TRANSPORT_STAFF', home.department);
    const reservation = await reserveTransport(request, id);
    await acceptTransport(request, porter);
    const expected = (await asset(id)).version;
    const [picked, restricted] = await Promise.allSettled([
      pickupTransport(request),
      restrict(id, home.admin, expected),
    ]);
    expect([picked.status, restricted.status].sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    if (picked.status === 'fulfilled') {
      expect(restricted).toMatchObject({ reason: stale });
      await restrict(id);
      await expect(
        transport(
          porter,
          'start_transport',
          h,
          request,
          (await trip(request)).version,
          retry(),
        ),
      ).rejects.toMatchObject(invalid);
      await expect(
        transport(
          coordinator,
          'release_equipment',
          h,
          request,
          (await trip(request)).version,
          retry(),
        ),
      ).rejects.toMatchObject(invalid);
    } else {
      expect(picked).toMatchObject({ reason: invalid });
      expect(await trip(request)).toMatchObject({ phase: 'REQUESTED' });
      await expect(pickupTransport(request)).rejects.toMatchObject(invalid);
    }
    const { rows } = await owner.query(
      'SELECT released_at,started_at FROM hospitalflow_equipment.reservations WHERE id=$1',
      [reservation],
    );
    expect(rows).toEqual([
      {
        released_at: null,
        started_at: picked.status === 'fulfilled' ? expect.any(Date) : null,
      },
    ]);
    expect(
      (
        await owner.query(
          'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [person.location],
        )
      ).rows,
    ).toEqual([{ bed_id: person.bed, ended_at: null }]);
    const history = await read(home.admin, 'history', h, id, 20);
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event_type: 'equipment.restriction.recorded',
          facts: expect.objectContaining({
            reservationState: picked.status === 'fulfilled' ? 'IN_USE' : 'HELD',
          }),
        }),
      ]),
    );
  });

  it('attributes retry-safe defects and cannot use another asset or hospital when opening corrective work', async () => {
    const id = await register();
    const second = await register();
    const expected = (await asset(id)).version;
    const retryKey = retry();
    const issue = await defect(id, nurse, expected, retryKey);
    expect(await defect(id, nurse, expected, retryKey)).toBe(issue);
    await expect(defect(id, originator)).rejects.toMatchObject(denied);
    await expect(defect(id, foreignManager)).rejects.toMatchObject(denied);
    await expect(work(second, issue)).rejects.toMatchObject(invalid);
    expect(await asset(id)).toMatchObject({ condition: 'DEFECT_REPORTED' });
    const request = await work(id, issue);
    await expect(work(id, issue)).rejects.toMatchObject(duplicate);
    expect(
      (
        await owner.query(
          `SELECT b.id,b.reported_by_staff_id,b.resolved_at,d.defect_id
      FROM hospitalflow_equipment.defects b JOIN hospitalflow_equipment.maintenance_requests d ON d.defect_id=b.id WHERE d.request_id=$1`,
          [request],
        )
      ).rows,
    ).toEqual([
      {
        id: issue,
        reported_by_staff_id: nurse.staff,
        resolved_at: null,
        defect_id: issue,
      },
    ]);
    const history = await read(home.admin, 'history', h, id, 30);
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event_type: 'equipment.defect.reported' }),
        expect.objectContaining({ event_type: 'maintenance.request.created' }),
      ]),
    );
  });

  it('uses compartmentalized workflow permissions and keeps reservation exclusion even during accepted maintenance', async () => {
    const { id } = await commissioning(await register());
    const request = await work(id);
    const deactivated = await actor(h, 'MAINTENANCE_STAFF', home.department);
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [deactivated.staff],
    );
    await expect(assign(request, deactivated)).rejects.toMatchObject(invalid);
    await expect(assign(request, otherTechnician)).rejects.toMatchObject(
      invalid,
    );
    await expect(assign(request, worker, nurse)).rejects.toMatchObject(denied);
    const assignment = await assign(request);
    await expect(accept(request, assignment, verifier)).rejects.toMatchObject(
      denied,
    );
    await accept(request, assignment);
    await expect(start(request, verifier)).rejects.toMatchObject(denied);
    await expect(start(request)).rejects.toMatchObject(invalid);
    const version = (await job(request)).version;
    await expect(
      equipment(worker, 'set_priority', h, request, 'URGENT', version, retry()),
    ).rejects.toMatchObject(denied);
    await equipment(
      manager,
      'set_priority',
      h,
      request,
      'URGENT',
      version,
      retry(),
    );
    await expect(
      equipment(manager, 'set_priority', h, request, 'LOW', version, retry()),
    ).rejects.toMatchObject(stale);
    const task = await job(request);
    await expect(
      invoke(
        manager,
        'hospitalflow_workflow',
        'finish_request',
        'uuid,uuid,boolean,integer,uuid',
        h,
        request,
        false,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      invoke(
        worker,
        'hospitalflow_workflow',
        'advance_task',
        'uuid,uuid,text,integer,uuid',
        h,
        task.task_id,
        'START',
        0,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    expect(
      await read(manager, 'maintenance_queue', h, request, 20),
    ).toMatchObject([
      { request_id: request, priority: 'URGENT', task_status: 'ACCEPTED' },
    ]);
    expect(
      await read(otherTechnician, 'maintenance_queue', h, request, 20),
    ).toEqual([]);
    const hold = await reserve(id);
    const issue = await defect(id, nurse);
    await expect(start(request)).rejects.toMatchObject(duplicate);
    await release(id, hold);
    const result = await start(request);
    expect(
      (
        await owner.query(
          'SELECT purpose FROM hospitalflow_equipment.reservations WHERE id=$1',
          [result],
        )
      ).rows,
    ).toEqual([{ purpose: 'MAINTENANCE' }]);
    await expect(finish(request, true)).rejects.toMatchObject(invalid);
    await expect(restore(id, retry())).rejects.toMatchObject(invalid);
    expect(
      (
        await owner.query(
          'SELECT resolved_at FROM hospitalflow_equipment.defects WHERE id=$1',
          [issue],
        )
      ).rows,
    ).toEqual([{ resolved_at: null }]);
  });

  it('requires positive mandatory evidence and independent repair verification before a distinct return to service', async () => {
    const id = await register();
    const issue = await defect(id);
    const request = await work(id, issue);
    const hold = await proceed(request);
    await expect(submit(request, retry())).rejects.toMatchObject(invalid);
    await expect(
      inspect(id, hold, passing, homeRevision, verifier),
    ).rejects.toMatchObject(denied);
    const missing = await inspect(id, hold, {});
    expect(
      (
        await owner.query(
          'SELECT passed FROM hospitalflow_equipment.inspections WHERE id=$1',
          [missing],
        )
      ).rows,
    ).toEqual([{ passed: false }]);
    expect(
      (
        await owner.query(
          `SELECT i.code,r.outcome FROM hospitalflow_equipment.inspection_results r
      JOIN hospitalflow_equipment.inspection_items i ON i.id=r.item_id WHERE r.inspection_id=$1 ORDER BY i.code`,
          [missing],
        )
      ).rows,
    ).toEqual([
      { code: 'SYNTHETIC_OPTIONAL', outcome: 'NOT_TESTED' },
      { code: 'SYNTHETIC_REQUIRED', outcome: 'NOT_TESTED' },
    ]);
    const failed = await inspect(id, hold, { SYNTHETIC_REQUIRED: 'FAILED' });
    const submission = await submit(request, failed);
    await expect(verify(request, submission, true)).rejects.toMatchObject(
      invalid,
    );
    await expect(
      verify(request, submission, false, worker),
    ).rejects.toMatchObject(denied);
    await expect(
      verify(request, submission, false, otherTechnician),
    ).rejects.toMatchObject(denied);
    await expect(
      verify(request, submission, false, home.admin),
    ).rejects.toMatchObject(denied);
    await verify(request, submission, false);
    expect(await job(request)).toMatchObject({
      attempt: 2,
      task_status: 'IN_PROGRESS',
    });
    expect(
      (
        await owner.query(
          'SELECT rejection_reason FROM hospitalflow_equipment.maintenance_submissions WHERE verification_id=$1',
          [submission],
        )
      ).rows,
    ).toEqual([{ rejection_reason: 'FAILED_INSPECTION' }]);
    expect(
      (
        await owner.query(
          'SELECT released_at FROM hospitalflow_equipment.reservations WHERE id=$1',
          [hold],
        )
      ).rows,
    ).toEqual([{ released_at: null }]);
    const current = await inspect(id, hold);
    await expect(submit(request, current)).rejects.toMatchObject(invalid);
    await record(request);
    const corrected = await submit(request, current);
    const version = (await job(request)).version;
    const retryKey = retry();
    const approvals = await Promise.all([
      verify(request, corrected, true, verifier, version, retryKey),
      verify(request, corrected, true, verifier, version, retryKey),
    ]);
    expect(approvals).toEqual([corrected, corrected]);
    await expect(
      verify(request, corrected, true, verifier, version),
    ).rejects.toMatchObject(stale);
    await expect(restore(id, current)).rejects.toMatchObject(invalid);
    await finish(request);
    expect(await job(request)).toMatchObject({
      task_status: 'COMPLETED',
      request_status: 'COMPLETED',
    });
    expect(await asset(id)).toMatchObject({ condition: 'VERIFIED' });
    await expect(reserve(id)).rejects.toMatchObject(invalid);
    await expect(restore(id, current, worker)).rejects.toMatchObject(denied);
    await restore(id, current);
    expect(await asset(id)).toMatchObject({ condition: 'SERVICEABLE' });
    expect(
      (
        await owner.query(
          'SELECT resolved_by_staff_id,resolved_at FROM hospitalflow_equipment.defects WHERE id=$1',
          [issue],
        )
      ).rows,
    ).toEqual([
      { resolved_by_staff_id: verifier.staff, resolved_at: expect.any(Date) },
    ]);
    await expect(
      owner.query(
        'UPDATE hospitalflow_equipment.work_records SET description=$2 WHERE request_id=$1',
        [request, 'Changed'],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('resolves only the associated defect and makes a new defect race invalidate operational eligibility', async () => {
    const id = await register();
    const defectA = await defect(id);
    const defectB = await defect(id);
    const request = await work(id, defectA);
    const hold = await proceed(request);
    const proof = await inspect(id, hold);
    await verify(request, await submit(request, proof), true);
    await finish(request);
    await expect(restore(id, proof)).rejects.toMatchObject(invalid);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_equipment.defects WHERE asset_id=$1 AND resolved_at IS NULL',
          [id],
        )
      ).rows,
    ).toEqual([{ id: defectB }]);

    const second = await register();
    const inspectionSlot = await reserve(second, 'INSPECTION', worker);
    const freshProof = await inspect(second, inspectionSlot);
    await release(second, inspectionSlot, worker);
    const version = (await asset(second)).version;
    const [restored, reported] = await Promise.allSettled([
      restore(second, freshProof, home.admin, version),
      defect(second, nurse, version),
    ]);
    expect([restored.status, reported.status].sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    if (restored.status === 'fulfilled') {
      expect(reported).toMatchObject({ reason: stale });
      await defect(second);
    } else {
      expect(restored).toMatchObject({ reason: stale });
    }
    await expect(reserve(second)).rejects.toMatchObject(invalid);
    await expect(restore(second, freshProof)).rejects.toMatchObject(invalid);
  });

  it('uses the current checklist revision during approval while preserving prior proof and its result rows', async () => {
    const comfortable = await commissioning(await register());
    const id = await register();
    const request = await work(id);
    const hold = await proceed(request);
    const prior = homeRevision;
    const proof = await inspect(id, hold);
    const submission = await submit(request, proof);
    const version = (
      await owner.query<{ revision: number }>(
        'SELECT revision FROM hospitalflow_equipment.inspection_revisions WHERE id=$1',
        [prior],
      )
    ).rows[0].revision;
    homeRevision = await equipment(
      home.admin,
      'publish_checklist',
      h,
      homeCategory,
      JSON.stringify(requiredItems),
      version,
      retry(),
    );
    expect(homeRevision).not.toBe(prior);
    await expect(reserve(comfortable.id)).rejects.toMatchObject(invalid);
    await expect(verify(request, submission, true)).rejects.toMatchObject(
      invalid,
    );
    const expected = (await job(request)).version;
    await equipment(
      verifier,
      'verify_repair',
      h,
      request,
      submission,
      false,
      'STALE_EVIDENCE',
      expected,
      retry(),
    );
    await expect(inspect(id, hold, passing, prior)).rejects.toMatchObject(
      invalid,
    );
    await expect(
      inspect(id, hold, { UNKNOWN_ITEM: 'PASS' }),
    ).rejects.toMatchObject(invalid);
    expect(
      (
        await owner.query(
          'SELECT revision_id,passed FROM hospitalflow_equipment.inspections WHERE id=$1',
          [proof],
        )
      ).rows,
    ).toEqual([{ revision_id: prior, passed: true }]);
    expect(await read(worker, 'checklist', h, homeCategory)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          revision_id: homeRevision,
          revision: version + 1,
          item_code: 'SYNTHETIC_REQUIRED',
          mandatory: true,
        }),
      ]),
    );
    const corrected = await inspect(id, hold);
    await record(request);
    await verify(request, await submit(request, corrected), true);
    await finish(request);
    await restore(id, corrected);
  });

  it('serializes retirement against operational release and reserve, retaining identity and all history', async () => {
    const { id } = await commissioning(await register());
    const expected = (await asset(id)).version;
    const retire = async (version?: number) =>
      equipment(
        manager,
        'retire',
        h,
        id,
        version ?? (await asset(id)).version,
        retry(),
      );
    const [reserved, retired] = await Promise.allSettled([
      reserve(id, 'OPERATIONS', home.admin, expected),
      retire(expected),
    ]);
    expect([reserved.status, retired.status].sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    if (reserved.status === 'fulfilled') {
      expect(retired).toMatchObject({ reason: stale });
      await expect(retire()).rejects.toMatchObject(invalid);
      await release(id, reserved.value);
      await retire();
    } else {
      expect(reserved).toMatchObject({ reason: stale });
    }
    expect(await asset(id)).toMatchObject({ lifecycle: 'RETIRED' });
    await expect(reserve(id)).rejects.toMatchObject(invalid);
    await expect(
      register({ ref: (await asset(id)).asset_code }),
    ).rejects.toMatchObject(duplicate);
    await expect(
      equipment(
        manager,
        'set_activation',
        h,
        id,
        true,
        (await asset(id)).version,
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    await expect(
      owner.query(
        'UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=$1',
        [id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      (
        await owner.query(
          'SELECT released_at FROM hospitalflow_equipment.reservations WHERE asset_id=$1',
          [id],
        )
      ).rows,
    ).toEqual(expect.arrayContaining([{ released_at: expect.any(Date) }]));
    const available = await read(
      home.admin,
      'discover',
      h,
      'WHEELCHAIR',
      true,
      100,
    );
    expect(available).not.toContainEqual(
      expect.objectContaining({ asset_id: id }),
    );

    const spare = await register();
    await equipment(manager, 'set_activation', h, spare, false, 0, retry());
    await expect(reserve(spare, 'INSPECTION', worker)).rejects.toMatchObject(
      invalid,
    );
    await equipment(manager, 'set_activation', h, spare, true, 1, retry());
    expect(await asset(spare)).toMatchObject({
      lifecycle: 'ACTIVE',
      condition: 'UNKNOWN',
    });
  });

  it('generates one preventive request for the local date across concurrent calls and stores immutable revisions', async () => {
    const id = await register();
    const {
      rows: [date],
    } = await owner.query<{
      today: string;
      begin: string;
      until: string;
      off_cycle: string;
      future: string;
    }>(`
      SELECT d::text today,(d-2)::text begin,(d+7)::text until,(d-1)::text off_cycle,(d+2)::text future
      FROM (SELECT timezone('Europe/Berlin',current_timestamp)::date d) x`);
    const configure = (active: boolean, interval: number, expected: number) =>
      equipment(
        manager,
        'configure_schedule',
        h,
        id,
        home.department,
        active,
        date.begin,
        date.until,
        interval,
        expected,
        retry(),
      );
    await expect(configure(true, 0, 0)).rejects.toMatchObject(invalid);
    const schedule = await configure(true, 2, 0);
    const generate = (day: string, expected = 1) =>
      equipment(manager, 'generate_due', h, schedule, day, expected, retry());
    await expect(generate(date.off_cycle)).rejects.toMatchObject(invalid);
    await expect(generate(date.future)).rejects.toMatchObject(invalid);
    const [first, second] = await Promise.all([
      generate(date.today),
      generate(date.today),
    ]);
    expect(first).toBe(second);
    expect(await job(first)).toMatchObject({
      asset_id: id,
      task_status: 'PENDING',
      request_status: 'OPEN',
    });
    const { rows } = await owner.query(
      'SELECT request_id,due_date::text FROM hospitalflow_equipment.preventive_occurrences WHERE schedule_id=$1',
      [schedule],
    );
    expect(rows).toEqual([{ request_id: first, due_date: date.today }]);
    await finish(first, true);
    expect(await configure(false, 2, 1)).toBe(schedule);
    await expect(generate(date.begin, 2)).rejects.toMatchObject(invalid);
    await expect(generate(date.begin, 1)).rejects.toMatchObject(stale);
    expect(
      (
        await owner.query(
          'SELECT revision,active,time_zone FROM hospitalflow_equipment.schedule_revisions WHERE schedule_id=$1 ORDER BY revision',
          [schedule],
        )
      ).rows,
    ).toEqual([
      { revision: 1, active: true, time_zone: 'Europe/Berlin' },
      { revision: 2, active: false, time_zone: 'Europe/Berlin' },
    ]);
    expect(await asset(id)).toMatchObject({ condition: 'UNKNOWN' });
  });

  it('keeps care records private and validates current membership, profile and hospital on replay and reads', async () => {
    const id = await register();
    await expect(
      read(foreignManager, 'discover', h, null, false, 20),
    ).rejects.toMatchObject(denied);
    await expect(
      read(foreignManager, 'history', foreign.hospital, id, 20),
    ).rejects.toMatchObject(denied);
    expect(
      await read(otherTechnician, 'discover', h, 'WHEELCHAIR', false, 100),
    ).not.toContainEqual(expect.objectContaining({ asset_id: id }));
    await expect(
      query(
        worker,
        Prisma.sql`SELECT id FROM hospitalflow_care.patients WHERE id=${legacyPatient.patient}::uuid`,
      ),
    ).resolves.toEqual([]);
    const reporter = await actor(h, 'NURSE', home.department);
    const version = (await asset(id)).version;
    const retryKey = retry();
    await defect(id, reporter, version, retryKey);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [reporter.profile],
    );
    await expect(defect(id, reporter, version, retryKey)).rejects.toMatchObject(
      denied,
    );
    const managerTest = await actor(h, 'DEPARTMENT_ADMIN', home.department);
    for (const status of ['SUSPENDED', 'REVOKED']) {
      await owner.query(
        'UPDATE hospitalflow_iam.hospital_memberships SET status=$2 WHERE id=$1',
        [managerTest.membership, status],
      );
      await expect(
        read(managerTest, 'discover', h, null, false, 20),
      ).rejects.toMatchObject(denied);
    }
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [foreign.hospital],
    );
    try {
      await expect(
        read(foreignManager, 'discover', foreign.hospital, null, false, 20),
      ).rejects.toMatchObject(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [foreign.hospital],
      );
    }
    await expect(
      db.transaction(
        (tx) =>
          tx.$queryRaw`SELECT * FROM hospitalflow_equipment.discover(${h}::uuid,NULL,false,20)`,
      ),
    ).rejects.toMatchObject(denied);
    const visible = await Promise.all([
      read(manager, 'history', h, id, 20),
      read(otherTechnician, 'discover', h, 'WHEELCHAIR', false, 100),
    ]);
    expect(visible[0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event_type: 'equipment.defect.reported' }),
      ]),
    );
    expect(visible[1]).not.toContainEqual(
      expect.objectContaining({ asset_id: id }),
    );
  });

  it('protects all equipment tables with RLS, restricts helpers and blocks audit tampering', async () => {
    const runtime = await fixture.connect(roles.runtime);
    const anon = await fixture.connect(roles.anon);
    await expect(
      anon.query(
        'SELECT * FROM hospitalflow_equipment.discover($1,NULL,false,20)',
        [h],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT hospitalflow_equipment.lock_asset($1,$2)', [
        h,
        legacyAsset,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT id FROM hospitalflow_equipment.assets'),
    ).rejects.toMatchObject({ code: '42501' });
    for (const table of ['workflow_events', 'outbox', 'idempotency'])
      await expect(
        runtime.query('DELETE FROM hospitalflow_workflow.' + table),
      ).rejects.toMatchObject({ code: '42501' });
    const { rows: policies } =
      await owner.query(`SELECT c.relname,c.relrowsecurity,p.polpermissive,pg_get_expr(p.polqual,c.oid) AS predicate
      FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid WHERE c.relnamespace='hospitalflow_equipment'::regnamespace`);
    expect(policies).toHaveLength(17);
    for (const row of policies)
      expect(row).toMatchObject({
        relrowsecurity: true,
        polpermissive: false,
        predicate: 'false',
      });
    expect(
      (
        await owner.query(`SELECT p.proname,p.proconfig,has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') AS runtime,
      has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous
      FROM pg_proc p WHERE p.pronamespace='hospitalflow_equipment'::regnamespace AND p.prosecdef ORDER BY p.proname`)
      ).rows,
    ).toEqual(
      Object.keys(signatures)
        .sort()
        .map((name) => ({
          proname: name,
          proconfig: ['search_path=pg_catalog, pg_temp'],
          runtime: true,
          anonymous: false,
        })),
    );
    await owner.query(
      'GRANT SELECT,DELETE ON hospitalflow_equipment.assets TO hospitalflow_runtime',
    );
    try {
      expect(
        (await runtime.query('SELECT id FROM hospitalflow_equipment.assets'))
          .rows,
      ).toEqual([]);
      expect(
        (await runtime.query('DELETE FROM hospitalflow_equipment.assets'))
          .rowCount,
      ).toBe(0);
    } finally {
      await owner.query(
        'REVOKE SELECT,DELETE ON hospitalflow_equipment.assets FROM hospitalflow_runtime',
      );
    }
    const indexes = await owner.query<{
      name: string;
    }>(`SELECT i.relname AS name FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid
      WHERE i.relnamespace='hospitalflow_equipment'::regnamespace AND x.indisunique AND x.indpred IS NOT NULL ORDER BY i.relname`);
    expect(indexes.rows.map((r) => r.name)).toEqual([
      'equipment_one_active_reservation',
      'equipment_one_current_location',
      'equipment_one_open_maintenance',
      'equipment_one_planned_maintenance',
      'equipment_serial_identity',
    ]);
  });

  it('rolls back maintenance, reservation, versions, events, outbox and retry keys together', async () => {
    const id = await register();
    const issue = await defect(id);
    const version = (await asset(id)).version;
    const retryKey = retry();
    let requestId = '';
    await expect(
      db.transactionAs(manager, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${expression(
            namespace,
            'create_maintenance',
            signatures.create_maintenance,
            [h, id, home.department, 'CORRECTIVE', issue, version, retryKey],
          )} AS id`,
        );
        requestId = row.id;
        throw new Error('Synthetic maintenance rollback');
      }),
    ).rejects.toThrow('Synthetic maintenance rollback');
    expect((await asset(id)).version).toBe(version);
    const { rows: absent } = await owner.query(
      `SELECT
      EXISTS(SELECT 1 FROM hospitalflow_equipment.maintenance_requests WHERE request_id=$1) maintenance,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.service_requests WHERE id=$1) request,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.tasks WHERE request_id=$1) task,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) audit,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) outbox,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$2) retry`,
      [requestId, retryKey],
    );
    expect(absent).toEqual([
      {
        maintenance: false,
        request: false,
        task: false,
        audit: false,
        outbox: false,
        retry: false,
      },
    ]);
    const request = await equipment(
      manager,
      'create_maintenance',
      h,
      id,
      home.department,
      'CORRECTIVE',
      issue,
      version,
      retryKey,
    );
    await accept(request, await assign(request));
    const startKey = retry();
    const before = await asset(id);
    let reservation = '';
    await expect(
      db.transactionAs(worker, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${expression(
            namespace,
            'start_maintenance',
            signatures.start_maintenance,
            [h, request, 2, startKey],
          )} AS id`,
        );
        reservation = row.id;
        throw new Error('Synthetic reservation rollback');
      }),
    ).rejects.toThrow('Synthetic reservation rollback');
    expect(await asset(id)).toEqual(before);
    expect(await job(request)).toMatchObject({
      task_status: 'ACCEPTED',
      version: 2,
    });
    expect(
      (
        await owner.query(
          `SELECT
      EXISTS(SELECT 1 FROM hospitalflow_equipment.reservations WHERE id=$1) reservation,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1) audit,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.outbox WHERE payload->>'resourceId'=$1::text) outbox,
      EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$2) retry`,
          [reservation, startKey],
        )
      ).rows,
    ).toEqual([
      { reservation: false, audit: false, outbox: false, retry: false },
    ]);
    const committed = await equipment(
      worker,
      'start_maintenance',
      h,
      request,
      2,
      startKey,
    );
    expect(
      (
        await owner.query(
          `SELECT e.actor_auth_user_id,m.schema_version,m.published_at,m.payload
      FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox m ON m.event_id=e.id AND m.hospital_id=e.hospital_id
      WHERE e.resource_id=$1 AND e.event_type='maintenance.work.started'`,
          [committed],
        )
      ).rows,
    ).toEqual([
      {
        actor_auth_user_id: worker.id,
        schema_version: 1,
        published_at: null,
        payload: { requestId: request, resourceId: committed },
      },
    ]);
  });

  it('keeps a located asset restricted after the room receives independently verified cleaning', async () => {
    const { id } = await commissioning(await register());
    await equipment(
      manager,
      'relocate',
      h,
      id,
      home.room,
      null,
      null,
      null,
      null,
      (await asset(id)).version,
      retry(),
    );
    const reported = await defect(id);
    const cleaner = await actor(h, 'CLEANER', home.department);
    const supervisor = await actor(h, 'CLEANING_SUPERVISOR', home.department);
    const clean = (
      by: Actor,
      op: string,
      signature: string,
      ...args: unknown[]
    ) => invoke(by, 'hospitalflow_cleaning', op, signature, h, ...args);
    const place = await clean(
      home.admin,
      'configure_location',
      'uuid,uuid,hospitalflow_cleaning.location_kind,text,uuid',
      home.room,
      'ROOM',
      code(),
      retry(),
    );
    const category = await clean(
      home.admin,
      'configure_category',
      'uuid,hospitalflow_cleaning.category_code,text,hospitalflow_cleaning.location_kind,uuid',
      'ROOM_CLEANING',
      'Synthetic room cleaning',
      'ROOM',
      retry(),
    );
    const template = await clean(
      home.admin,
      'configure_checklist',
      'uuid,uuid,text,text,uuid',
      category,
      code(),
      'Synthetic checklist',
      retry(),
    );
    await clean(
      home.admin,
      'publish_checklist',
      'uuid,uuid,jsonb,integer,uuid',
      template,
      JSON.stringify([requiredItems[0]]),
      0,
      retry(),
    );
    const request = await clean(
      supervisor,
      'create_request',
      'uuid,uuid,uuid,hospitalflow_cleaning.request_source,uuid,uuid',
      category,
      place,
      'OPERATIONAL',
      null,
      retry(),
    );
    const task = await key(
      'SELECT task_id id FROM hospitalflow_cleaning.request_details WHERE request_id=$1',
      [request],
    );
    const assignment = await clean(
      supervisor,
      'assign_task',
      'uuid,uuid,uuid,boolean,integer,uuid',
      task,
      cleaner.staff,
      false,
      0,
      retry(),
    );
    await clean(
      cleaner,
      'respond_assignment',
      'uuid,uuid,boolean,integer,uuid',
      assignment,
      true,
      1,
      retry(),
    );
    const attempt = await clean(
      cleaner,
      'start_task',
      'uuid,uuid,integer,uuid',
      task,
      2,
      retry(),
    );
    const item = await key(
      `SELECT i.id FROM hospitalflow_cleaning.checklist_items i
      JOIN hospitalflow_cleaning.request_details d ON d.revision_id=i.revision_id WHERE d.request_id=$1`,
      [request],
    );
    await clean(
      cleaner,
      'record_check',
      'uuid,uuid,uuid,uuid,hospitalflow_cleaning.check_outcome,integer,uuid',
      task,
      attempt,
      item,
      'PASS',
      3,
      retry(),
    );
    await clean(
      cleaner,
      'submit_completion',
      'uuid,uuid,integer,uuid',
      task,
      4,
      retry(),
    );
    await clean(
      supervisor,
      'verify_completion',
      'uuid,uuid,boolean,hospitalflow_cleaning.rejection_reason,integer,uuid',
      task,
      true,
      null,
      5,
      retry(),
    );
    const {
      rows: [version],
    } = await owner.query<{ request_version: number; task_version: number }>(
      `SELECT r.version AS request_version,t.version AS task_version
      FROM hospitalflow_workflow.service_requests r JOIN hospitalflow_workflow.tasks t ON t.request_id=r.id WHERE r.id=$1`,
      [request],
    );
    await clean(
      supervisor,
      'finish_request',
      'uuid,uuid,boolean,integer,integer,uuid',
      request,
      false,
      version.request_version,
      version.task_version,
      retry(),
    );
    expect(
      (
        await owner.query(
          'SELECT status FROM hospitalflow_workflow.service_requests WHERE id=$1',
          [request],
        )
      ).rows,
    ).toEqual([{ status: 'COMPLETED' }]);
    expect(await asset(id)).toMatchObject({ condition: 'DEFECT_REPORTED' });
    expect(
      (
        await owner.query(
          'SELECT resolved_at FROM hospitalflow_equipment.defects WHERE id=$1',
          [reported],
        )
      ).rows,
    ).toEqual([{ resolved_at: null }]);
    await expect(reserve(id)).rejects.toMatchObject(invalid);
  });
});
