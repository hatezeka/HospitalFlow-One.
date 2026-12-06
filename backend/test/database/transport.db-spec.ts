import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  ambulanceMigration,
  appointmentMigration,
  careMigration,
  cleaningMigration,
  coordinationMigration,
  emergencyMigration,
  foundationMigration,
  identityMigration,
  organizationMigration,
  roles,
  runPrisma,
  startPostgres,
  transportMigration,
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
  workflowMigration,
} from './postgres-fixture.js';

const namespace = 'hospitalflow_transport';
const signatures = {
  configure_mode: 'uuid,hospitalflow_transport.mode_code,boolean,integer,uuid',
  configure_equipment:
    'uuid,text,hospitalflow_transport.equipment_kind,boolean,boolean,integer,uuid',
  configure_destination: 'uuid,uuid,uuid,integer,integer,uuid',
  create_request:
    'uuid,uuid,uuid,uuid,uuid,uuid,uuid,hospitalflow_transport.transport_kind,hospitalflow_transport.purpose,timestamptz,uuid',
  reschedule: 'uuid,uuid,uuid,uuid,timestamptz,integer,uuid',
  create_return: 'uuid,uuid,uuid,timestamptz,integer,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,uuid,boolean,integer,uuid',
  reserve_equipment: 'uuid,uuid,uuid,integer,uuid',
  release_equipment: 'uuid,uuid,integer,uuid',
  evaluate_destination: 'uuid,uuid,integer,uuid',
  confirm_pickup: 'uuid,uuid,uuid,integer,uuid',
  start_transport: 'uuid,uuid,integer,uuid',
  confirm_arrival: 'uuid,uuid,uuid,uuid,integer,uuid',
  submit_handover: 'uuid,uuid,uuid,integer,uuid',
  confirm_handover: 'uuid,uuid,uuid,integer,uuid',
  apply_transfer: 'uuid,uuid,uuid,integer,uuid',
  finish_transport: 'uuid,uuid,boolean,integer,uuid',
  escalate: 'uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid',
  resolve_escalation: 'uuid,uuid,uuid,integer,uuid',
  work_queue: 'uuid,uuid,integer',
  history: 'uuid,uuid,integer',
  equipment: 'uuid,integer',
  plan_history: 'uuid,uuid,integer',
  mode_catalog: 'uuid',
} as const;
const retry = randomUUID;
const code = () => retry().slice(0, 8).toUpperCase();
function pgError(originalCode: unknown) {
  return { meta: { driverAdapterError: { cause: { originalCode } } } };
}

const denied = pgError('42501');
const invalid = pgError('23514');
const stale = pgError('40001');
const duplicateKey = pgError('23505');
type Actor = {
  id: string;
  email: null;
  profile: string;
  membership: string;
  staff: string;
};
type Site = {
  hospital: string;
  source: string;
  target: string;
  floor: string;
  admin: Actor;
};
type Subject = {
  patient: string;
  encounter: string;
  location: string;
  bed: string;
};
type Transport = {
  request: string;
  task: string;
  plan: string;
  journey: string;
  destination: string;
  worker: string | null;
  version: number;
  phase: string;
  task_status: string;
  request_status: string;
  return_of_id: string | null;
  applied_location_id: string | null;
};
type Migration = { migration_name: string; checksum: string };

function sqlCall(
  schema: string,
  operation: string,
  signature: string,
  args: unknown[],
) {
  const types = signature.split(',');
  if (args.length !== types.length)
    throw new Error('Wrong test argument count.');
  return Prisma.sql`${Prisma.raw(schema + '.' + operation)}(${Prisma.join(
    args.map((value, i) => Prisma.sql`${value}::${Prisma.raw(types[i])}`),
  )})`;
}

describe('Internal transport with PostgreSQL 18 in loopback', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let db: DatabaseService;
  let owner: Client;
  let home: Site;
  let foreign: Site;
  let h: string;
  let nurse: Actor;
  let doctor: Actor;
  let recipient: Actor;
  let unrelated: Actor;
  let coordinator: Actor;
  let returnCoordinator: Actor;
  let worker: Actor;
  let otherWorker: Actor;
  let returnWorker: Actor;
  let cleaner: Actor;
  let technician: Actor;
  let supervisor: Actor;
  let sourceRoom: string;
  let examRoom: string;
  let alternativeRoom: string;
  let foreignRoom: string;
  let inactiveRoom: string;
  let walkMode: string;
  let chairMode: string;
  let category: string;
  let template: string;
  let oldCleaning: string;
  let previous: Migration[];
  let deployed: Migration[];
  let priorRows: Record<string, unknown>[];
  let transportBaselineConfig: string;

  async function key(sql: string, values: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, values)).rows[0].id;
  }

  function as<T>(actor: Actor, sql: Prisma.Sql) {
    return db.transactionAs(actor, (tx) => tx.$queryRaw<T[]>(sql));
  }

  async function invoke(
    actor: Actor,
    schema: string,
    operation: string,
    signature: string,
    ...args: unknown[]
  ) {
    const [row] = await as<{ id: string }>(
      actor,
      Prisma.sql`SELECT ${sqlCall(schema, operation, signature, args)} AS id`,
    );
    return row.id;
  }

  function op(
    actor: Actor,
    operation: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return invoke(actor, namespace, operation, signatures[operation], ...args);
  }

  function read<T>(
    actor: Actor,
    operation: keyof typeof signatures,
    ...args: unknown[]
  ) {
    return as<T>(
      actor,
      Prisma.sql`SELECT * FROM ${sqlCall(namespace, operation, signatures[operation], args)}`,
    );
  }

  async function actor(
    hospital: string,
    role: string,
    department?: string,
  ): Promise<Actor> {
    const id = retry();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic user') RETURNING id",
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
    return { id, email: null, profile, membership, staff };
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
    const source = await department();
    const target = await department();
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [hospital, code()],
    );
    const floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [hospital, building],
    );
    return {
      hospital,
      source,
      target,
      floor,
      admin: await actor(hospital, 'HOSPITAL_ADMIN'),
    };
  }

  async function room(at: Site, department: string, type: string) {
    const id = await key(
      'INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,$4) RETURNING id',
      [at.hospital, at.floor, code(), type],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(room_id,hospital_id,department_id) VALUES($1,$2,$3)',
      [id, at.hospital, department],
    );
    return id;
  }

  function bed(roomId: string) {
    return key(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [h, roomId, code()],
    );
  }

  async function subject({
    patientId,
    staff = nurse,
    roomId = sourceRoom,
    department = home.source,
    bedId,
    careAtTarget = false,
  }: {
    patientId?: string;
    staff?: Actor;
    roomId?: string;
    department?: string;
    bedId?: string;
    careAtTarget?: boolean;
  } = {}): Promise<Subject> {
    const patient =
      patientId ??
      (await key(
        "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',CURRENT_TIMESTAMP) RETURNING id",
        [h, code()],
      ));
    const encounter = await key(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [h, patient, staff.staff, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounter],
    );
    const allocatedBed = bedId ?? (await bed(roomId));
    const location = await key(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [h, encounter, department, roomId, allocatedBed],
    );
    for (const assigned of careAtTarget ? [staff, recipient] : [staff])
      await owner.query(
        'INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,$4)',
        [
          h,
          encounter,
          assigned.staff,
          assigned.id === doctor.id ? 'PHYSICIAN' : 'NURSE',
        ],
      );
    return { patient, encounter, location, bed: allocatedBed };
  }

  function migrationHistory() {
    return owner
      .query<Migration>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
      .then(({ rows }) => rows);
  }

  const checkItems = [
    { code: 'REQUIRED', label: 'Synthetic check', mandatory: true },
  ];

  function cleaning(
    actor: Actor,
    operation: string,
    signature: string,
    ...values: unknown[]
  ) {
    return invoke(
      actor,
      'hospitalflow_cleaning',
      operation,
      signature,
      ...values,
    );
  }

  async function cleaningCatalog(at: Site, categoryCode = 'ROOM_CLEANING') {
    const id = await cleaning(
      at.admin,
      'configure_category',
      'uuid,hospitalflow_cleaning.category_code,text,hospitalflow_cleaning.location_kind,uuid',
      at.hospital,
      categoryCode,
      'Synthetic cleaning',
      'ROOM',
      retry(),
    );
    const checklist = await cleaning(
      at.admin,
      'configure_checklist',
      'uuid,uuid,text,text,uuid',
      at.hospital,
      id,
      code(),
      'Synthetic checklist',
      retry(),
    );
    await cleaning(
      at.admin,
      'publish_checklist',
      'uuid,uuid,jsonb,integer,uuid',
      at.hospital,
      checklist,
      JSON.stringify(checkItems),
      0,
      retry(),
    );
    return { id, checklist };
  }

  async function cleaningEvidence(
    at: Site,
    roomId: string,
    cat: string,
    cleanerActor: Actor,
    supervisorActor: Actor,
    approved = true,
  ) {
    const hospital = at.hospital;
    const { rows: locations } = await owner.query<{ id: string }>(
      "SELECT id FROM hospitalflow_cleaning.locations WHERE hospital_id=$1 AND room_id=$2 AND kind='ROOM'",
      [hospital, roomId],
    );
    const place =
      locations[0]?.id ??
      (await cleaning(
        at.admin,
        'configure_location',
        'uuid,uuid,hospitalflow_cleaning.location_kind,text,uuid',
        hospital,
        roomId,
        'ROOM',
        code(),
        retry(),
      ));
    const request = await cleaning(
      supervisorActor,
      'create_request',
      'uuid,uuid,uuid,hospitalflow_cleaning.request_source,uuid,uuid',
      hospital,
      cat,
      place,
      'OPERATIONAL',
      null,
      retry(),
    );
    const task = await key(
      'SELECT task_id id FROM hospitalflow_cleaning.request_details WHERE request_id=$1',
      [request],
    );
    const assignment = await cleaning(
      supervisorActor,
      'assign_task',
      signatures.assign_task,
      hospital,
      task,
      cleanerActor.staff,
      false,
      0,
      retry(),
    );
    await cleaning(
      cleanerActor,
      'respond_assignment',
      'uuid,uuid,boolean,integer,uuid',
      hospital,
      assignment,
      true,
      1,
      retry(),
    );
    const attempt = await cleaning(
      cleanerActor,
      'start_task',
      'uuid,uuid,integer,uuid',
      hospital,
      task,
      2,
      retry(),
    );
    const item = await key(
      `SELECT i.id FROM hospitalflow_cleaning.request_details d
      JOIN hospitalflow_cleaning.checklist_items i ON i.hospital_id=d.hospital_id AND i.revision_id=d.revision_id
      WHERE d.request_id=$1`,
      [request],
    );
    await cleaning(
      cleanerActor,
      'record_check',
      'uuid,uuid,uuid,uuid,hospitalflow_cleaning.check_outcome,integer,uuid',
      hospital,
      task,
      attempt,
      item,
      'PASS',
      3,
      retry(),
    );
    await cleaning(
      cleanerActor,
      'submit_completion',
      'uuid,uuid,integer,uuid',
      hospital,
      task,
      4,
      retry(),
    );
    await cleaning(
      supervisorActor,
      'verify_completion',
      'uuid,uuid,boolean,hospitalflow_cleaning.rejection_reason,integer,uuid',
      hospital,
      task,
      approved,
      approved ? null : 'WORK_INCOMPLETE',
      5,
      retry(),
    );
    if (approved) {
      const {
        rows: [state],
      } = await owner.query<{ request_version: number; task_version: number }>(
        'SELECT r.version request_version,t.version task_version FROM hospitalflow_workflow.service_requests r JOIN hospitalflow_workflow.tasks t ON t.hospital_id=r.hospital_id AND t.request_id=r.id WHERE r.id=$1 AND t.id=$2',
        [request, task],
      );
      await cleaning(
        supervisorActor,
        'finish_request',
        'uuid,uuid,boolean,integer,integer,uuid',
        hospital,
        request,
        false,
        state.request_version,
        state.task_version,
        retry(),
      );
    }
    return request;
  }

  function legacySnapshot() {
    return owner
      .query(
        `SELECT to_jsonb(d) cleaning,to_jsonb(r) request,to_jsonb(t) task
       FROM hospitalflow_cleaning.request_details d
       JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=d.hospital_id AND r.id=d.request_id
       JOIN hospitalflow_workflow.tasks t ON t.hospital_id=d.hospital_id AND t.id=d.task_id
       WHERE d.request_id=$1`,
        [oldCleaning],
      )
      .then(({ rows }) => rows);
  }

  async function work(request: string): Promise<Transport> {
    return (
      await owner.query<Transport>(
        `SELECT d.request_id request,d.task_id task,d.journey_id journey,d.worker_staff_id worker,
        d.phase,d.version,d.return_of_id,d.applied_location_id,p.id plan,p.destination_room_id destination,
        t.status task_status,r.status request_status FROM hospitalflow_transport.requests d
      JOIN hospitalflow_transport.plans p ON p.hospital_id=d.hospital_id AND p.request_id=d.request_id AND p.revision=d.plan_revision
      JOIN hospitalflow_workflow.tasks t ON t.hospital_id=d.hospital_id AND t.id=d.task_id
      JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=d.hospital_id AND r.id=d.request_id
      WHERE d.request_id=$1`,
        [request],
      )
    ).rows[0];
  }

  function create(
    person: Subject,
    {
      by = nurse,
      mode = walkMode,
      destination = examRoom,
      targetBed = null,
      versionKey = retry(),
      hospital = h,
      permanent = false,
      scheduled = null,
    }: {
      by?: Actor;
      mode?: string;
      destination?: string;
      targetBed?: string | null;
      versionKey?: string;
      hospital?: string;
      permanent?: boolean;
      scheduled?: string | null;
    } = {},
  ) {
    return op(
      by,
      'create_request',
      hospital,
      person.patient,
      person.encounter,
      person.location,
      destination,
      targetBed,
      mode,
      permanent ? 'PERMANENT' : 'TEMPORARY',
      permanent ? 'CARE_RELOCATION' : 'EXAMINATION',
      scheduled,
      versionKey,
    );
  }

  const reserve = (d: Transport, equipment: string) =>
    op(
      coordinator,
      'reserve_equipment',
      h,
      d.request,
      equipment,
      d.version,
      retry(),
    );
  const assign = (
    d: Transport,
    to = worker,
    by = coordinator,
    replace = false,
  ) =>
    op(by, 'assign_task', h, d.request, to.staff, replace, d.version, retry());
  const accept = (
    d: Transport,
    assignment: string,
    by = worker,
    retryKey = retry(),
  ) =>
    op(
      by,
      'respond_assignment',
      h,
      d.request,
      assignment,
      true,
      d.version,
      retryKey,
    );
  async function offer(request: string, to = worker, by = coordinator) {
    const assignment = await assign(await work(request), to, by);
    await accept(await work(request), assignment, to);
    return work(request);
  }
  const pickup = (d: Transport, by = nurse, plan = d.plan) =>
    op(by, 'confirm_pickup', h, d.request, plan, d.version, retry());
  const start = (d: Transport, by = worker) =>
    op(by, 'start_transport', h, d.request, d.version, retry());
  const arrive = (d: Transport, by = worker, destination = d.destination) =>
    op(
      by,
      'confirm_arrival',
      h,
      d.request,
      d.plan,
      destination,
      d.version,
      retry(),
    );
  const submit = (d: Transport, to = recipient, by = worker) =>
    op(by, 'submit_handover', h, d.request, to.staff, d.version, retry());
  const acknowledge = (
    d: Transport,
    submission: string,
    by = recipient,
    versionKey = retry(),
  ) =>
    op(by, 'confirm_handover', h, d.request, submission, d.version, versionKey);
  const finish = (d: Transport, cancel = false, by = coordinator) =>
    op(by, 'finish_transport', h, d.request, cancel, d.version, retry());
  const close = (person: Subject, by = doctor) =>
    invoke(
      by,
      'hospitalflow_care',
      'transition_encounter',
      'uuid,uuid,hospitalflow_care.encounter_status',
      h,
      person.encounter,
      'COMPLETED',
    );

  async function arriveAtDestination(
    request: string,
    from = nurse,
    porter = worker,
  ) {
    await pickup(await work(request), from);
    await start(await work(request), porter);
    await arrive(await work(request), porter);
    return work(request);
  }

  async function receive(request: string, to = recipient, porter = worker) {
    const submission = await submit(await work(request), to, porter);
    await acknowledge(await work(request), submission, to);
    return work(request);
  }

  async function temporaryOutbound(person: Subject) {
    const request = await create(person);
    await offer(request);
    await arriveAtDestination(request);
    await finish(await receive(request));
    return work(request);
  }

  async function configureEquipment(
    kind = 'WHEELCHAIR',
    ref = code(),
    available = true,
  ) {
    const id = await op(
      home.admin,
      'configure_equipment',
      h,
      ref,
      kind,
      true,
      available,
      0,
      retry(),
    );
    if (!available) return id;

    // Equipment is registered as UNKNOWN. Commission each synthetic fixture through the current gates.
    const categoryKey = await key(
      'SELECT category_id id FROM hospitalflow_equipment.assets WHERE id=$1',
      [id],
    );
    const revisions = await owner.query<{ id: string }>(
      'SELECT id FROM hospitalflow_equipment.inspection_revisions WHERE hospital_id=$1 AND category_id=$2 ORDER BY revision DESC LIMIT 1',
      [h, categoryKey],
    );
    const equipment = (
      who: Actor,
      operation: string,
      signature: string,
      ...args: unknown[]
    ) => invoke(who, 'hospitalflow_equipment', operation, signature, ...args);
    const revision =
      revisions.rows[0]?.id ??
      (await equipment(
        home.admin,
        'publish_checklist',
        'uuid,uuid,jsonb,integer,uuid',
        h,
        categoryKey,
        JSON.stringify([
          {
            code: 'SYNTHETIC_CHECK',
            label: 'Synthetic transport fixture check',
            mandatory: true,
          },
        ]),
        0,
        retry(),
      ));
    await equipment(
      home.admin,
      'assign_steward',
      'uuid,uuid,uuid,integer,uuid',
      h,
      id,
      home.source,
      0,
      retry(),
    );
    const reservation = await equipment(
      technician,
      'reserve',
      'uuid,uuid,hospitalflow_equipment.reservation_purpose,integer,uuid',
      h,
      id,
      'INSPECTION',
      1,
      retry(),
    );
    const inspected = await equipment(
      technician,
      'record_inspection',
      'uuid,uuid,uuid,uuid,jsonb,integer,uuid',
      h,
      id,
      reservation,
      revision,
      JSON.stringify({ SYNTHETIC_CHECK: 'PASS' }),
      2,
      retry(),
    );
    await equipment(
      technician,
      'release',
      'uuid,uuid,uuid,integer,uuid',
      h,
      id,
      reservation,
      3,
      retry(),
    );
    await equipment(
      home.admin,
      'restore_service',
      'uuid,uuid,uuid,integer,uuid',
      h,
      id,
      inspected,
      4,
      retry(),
    );
    return id;
  }

  function activeLocation(person: Subject) {
    return key(
      'SELECT id FROM hospitalflow_care.encounter_locations WHERE encounter_id=$1 AND ended_at IS NULL',
      [person.encounter],
    );
  }

  async function oneWins(first: Promise<unknown>, second: Promise<unknown>) {
    const outcomes = await Promise.allSettled([first, second]);
    expect(outcomes.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      outcomes.find((result) => result.status === 'rejected'),
    ).toMatchObject({
      reason: pgError(expect.stringMatching(/^(23505|23514|40001)$/)),
    });
    return outcomes[0].status === 'fulfilled';
  }

  beforeAll(async () => {
    const began = performance.now();
    fixture = await startPostgres('hospitalflow_p021002_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('cleaning');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    db = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    home = await site('TRANSPORT-A');
    foreign = await site('TRANSPORT-B');
    h = home.hospital;
    sourceRoom = await room(home, home.source, 'INPATIENT');
    examRoom = await room(home, home.target, 'RADIOLOGY');
    alternativeRoom = await room(home, home.target, 'INPATIENT');
    inactiveRoom = await room(home, home.target, 'EXAMINATION');
    await owner.query(
      "UPDATE hospitalflow_org.rooms SET status='INACTIVE' WHERE id=$1",
      [inactiveRoom],
    );
    foreignRoom = await room(foreign, foreign.target, 'INPATIENT');
    nurse = await actor(h, 'NURSE', home.source);
    doctor = await actor(h, 'DOCTOR', home.source);
    recipient = await actor(h, 'NURSE', home.target);
    unrelated = await actor(h, 'NURSE', home.target);
    coordinator = await actor(h, 'TRANSPORT_COORDINATOR', home.source);
    returnCoordinator = await actor(h, 'TRANSPORT_COORDINATOR', home.target);
    cleaner = await actor(h, 'CLEANER', home.target);
    supervisor = await actor(h, 'CLEANING_SUPERVISOR', home.target);
    technician = await actor(h, 'MAINTENANCE_STAFF', home.source);
    ({ id: category, checklist: template } = await cleaningCatalog(home));
    const oldRoom = await room(home, home.target, 'INPATIENT');
    oldCleaning = await cleaningEvidence(
      home,
      oldRoom,
      category,
      cleaner,
      supervisor,
    );
    previous = await migrationHistory();
    priorRows = await legacySnapshot();
    // This suite includes the legacy contention at placement time, before reservation existed.
    transportBaselineConfig = await fixture.stageMigrations('internal-transport-contracts');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', transportBaselineConfig]);
    deployed = await migrationHistory();
    walkMode = await op(
      home.admin,
      'configure_mode',
      h,
      'WALKING_ASSISTANCE',
      true,
      0,
      retry(),
    );
    chairMode = await op(
      home.admin,
      'configure_mode',
      h,
      'WHEELCHAIR',
      true,
      0,
      retry(),
    );
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'Transport fixture prepared in %d ms',
        Math.round(performance.now() - began),
      );
  });

  beforeEach(async () => {
    worker = await actor(h, 'TRANSPORT_STAFF', home.source);
    otherWorker = await actor(h, 'TRANSPORT_STAFF', home.source);
    returnWorker = await actor(h, 'TRANSPORT_STAFF', home.target);
  });

  afterAll(async () => {
    try {
      await db?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('deploys after all ten existing migrations and retains their hashes and cleaning history on repeat', async () => {
    expect(previous.map((m) => m.migration_name)).toEqual([
      foundationMigration,
      identityMigration,
      organizationMigration,
      careMigration,
      workflowMigration,
      coordinationMigration,
      appointmentMigration,
      ambulanceMigration,
      emergencyMigration,
      cleaningMigration,
    ]);
    expect(deployed.slice(0, 10)).toEqual(previous);
    expect(deployed[10]?.migration_name).toBe(transportMigration);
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
    for (const migration of deployed) {
      const source = await readFile(
        `prisma/migrations/${migration.migration_name}/migration.sql`,
      );
      expect(createHash('sha256').update(source).digest('hex')).toBe(
        migration.checksum,
      );
    }
    const begin = performance.now();
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', transportBaselineConfig]);
    expect(await migrationHistory()).toEqual(deployed);
    expect(await legacySnapshot()).toEqual(priorRows);
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'Transport repeat deploy executed in %d ms',
        Math.round(performance.now() - begin),
      );
  });

  it('creates exactly one patient workflow task and returns the same request on authorized retry', async () => {
    const person = await subject();
    const versionKey = retry();
    const request = await create(person, { versionKey });
    expect(await create(person, { versionKey })).toBe(request);
    const row = await work(request);
    expect(row).toMatchObject({
      phase: 'REQUESTED',
      version: 0,
      task_status: 'PENDING',
      request_status: 'OPEN',
    });
    await expect(
      create(person, { versionKey, destination: alternativeRoom }),
    ).rejects.toMatchObject(duplicateKey);
    const { rows } = await owner.query(
      `SELECT d.patient_id,d.encounter_id,r.room_id,t.code FROM hospitalflow_transport.requests d
       JOIN hospitalflow_workflow.service_requests r ON r.id=d.request_id
       JOIN hospitalflow_workflow.tasks t ON t.request_id=r.id WHERE d.request_id=$1`,
      [request],
    );
    expect(rows).toEqual([
      {
        patient_id: person.patient,
        encounter_id: person.encounter,
        room_id: sourceRoom,
        code: 'INTERNAL_MOVE',
      },
    ]);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [nurse.profile],
    );
    try {
      await expect(create(person, { versionKey })).rejects.toMatchObject(
        denied,
      );
    } finally {
      await owner.query(
        "UPDATE hospitalflow_iam.application_profiles SET status='ACTIVE' WHERE id=$1",
        [nurse.profile],
      );
    }
    await finish(row, true);
  });

  it('validates clinical relationship, pickup and destination within the hospital, and destination ancestors', async () => {
    const person = await subject();
    const different = await subject();
    await expect(
      create({ ...person, patient: different.patient }),
    ).rejects.toMatchObject(denied);
    await expect(
      create({ ...person, location: different.location }),
    ).rejects.toMatchObject(denied);
    await expect(
      create(person, { destination: foreignRoom }),
    ).rejects.toMatchObject(invalid);
    await expect(
      create(person, { hospital: foreign.hospital }),
    ).rejects.toMatchObject(denied);
    await expect(
      create(person, { destination: inactiveRoom }),
    ).rejects.toMatchObject(invalid);
    await expect(create(person, { by: home.admin })).rejects.toMatchObject(
      denied,
    );
    await expect(create(person, { by: unrelated })).rejects.toMatchObject(
      denied,
    );
    const newDepartment = await key(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Inactive synthetic department') RETURNING id",
      [h, code()],
    );
    const mapped = await room(home, newDepartment, 'LABORATORY');
    await owner.query(
      "UPDATE hospitalflow_org.departments SET status='INACTIVE' WHERE id=$1",
      [newDepartment],
    );
    await expect(create(person, { destination: mapped })).rejects.toMatchObject(
      invalid,
    );
    await expect(
      create(person, { permanent: true, destination: alternativeRoom }),
    ).rejects.toMatchObject(invalid);
  });

  it('requires a current authorized scoped assignment and serializes offers and acceptance', async () => {
    const d = await work(await create(await subject()));
    const disabled = await actor(h, 'TRANSPORT_STAFF', home.source);
    const revoked = await actor(h, 'TRANSPORT_STAFF', home.source);
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [disabled.staff],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [revoked.membership],
    );
    await expect(assign(d, disabled)).rejects.toMatchObject(invalid);
    await expect(assign(d, revoked)).rejects.toMatchObject(invalid);
    await expect(assign(d, nurse)).rejects.toMatchObject(invalid);
    await expect(assign(d, returnWorker)).rejects.toMatchObject(invalid);
    await expect(assign(d, worker, returnCoordinator)).rejects.toMatchObject(
      denied,
    );
    await expect(assign(d, worker, worker)).rejects.toMatchObject(denied);
    await expect(pickup(d)).rejects.toMatchObject(invalid);
    const workerWon = await oneWins(assign(d), assign(d, otherWorker));
    const winner = workerWon ? worker : otherWorker;
    const offered = await work(d.request);
    const assignment = await key(
      "SELECT id FROM hospitalflow_workflow.task_assignments WHERE task_id=$1 AND status='OFFERED'",
      [d.task],
    );
    await expect(pickup(offered)).rejects.toMatchObject(invalid);
    await expect(
      accept(offered, assignment, workerWon ? otherWorker : worker),
    ).rejects.toMatchObject(denied);
    await oneWins(
      accept(offered, assignment, winner),
      accept(offered, assignment, winner),
    );
    const accepted = await work(d.request);
    expect(accepted).toMatchObject({
      worker: winner.staff,
      phase: 'REQUESTED',
      task_status: 'ACCEPTED',
    });
    await expect(start(accepted, winner)).rejects.toMatchObject(invalid);
    await finish(accepted, true);
  });

  it('creates one effective assignment per worker and records replacement and declination', async () => {
    const first = await work(await create(await subject()));
    const second = await work(await create(await subject()));
    const offered = await assign(first);
    await expect(assign(second)).rejects.toMatchObject(duplicateKey);
    const replacement = await assign(
      await work(first.request),
      otherWorker,
      coordinator,
      true,
    );
    await expect(
      accept(await work(first.request), offered),
    ).rejects.toMatchObject(denied);
    await op(
      otherWorker,
      'respond_assignment',
      h,
      first.request,
      replacement,
      false,
      2,
      retry(),
    );
    expect(await work(first.request)).toMatchObject({
      worker: null,
      task_status: 'PENDING',
    });
    expect(
      (
        await owner.query<{ status: string }>(
          'SELECT status FROM hospitalflow_workflow.task_assignments WHERE task_id=$1 ORDER BY created_at,id',
          [first.task],
        )
      ).rows
        .map((row) => row.status)
        .sort(),
    ).toEqual(['REJECTED', 'REVOKED']);
    await finish(await work(first.request), true);
    await finish(second, true);
  });

  it('reserves only eligible equipment and enforces exclusivity across concurrent transactions', async () => {
    const first = await work(
      await create(await subject(), { mode: chairMode }),
    );
    const second = await work(
      await create(await subject(), { mode: chairMode }),
    );
    const equipment = await configureEquipment();
    await expect(
      reserve(first, await configureEquipment('STRETCHER')),
    ).rejects.toMatchObject(invalid);
    await expect(
      reserve(first, await configureEquipment('WHEELCHAIR', code(), false)),
    ).rejects.toMatchObject(invalid);
    const foreignEquipment = await op(
      foreign.admin,
      'configure_equipment',
      foreign.hospital,
      code(),
      'WHEELCHAIR',
      true,
      true,
      0,
      retry(),
    );
    await expect(reserve(first, foreignEquipment)).rejects.toMatchObject(
      invalid,
    );
    await expect(
      op(
        worker,
        'reserve_equipment',
        h,
        first.request,
        equipment,
        first.version,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    const firstWon = await oneWins(
      reserve(first, equipment),
      reserve(second, equipment),
    );
    const winning = await work(firstWon ? first.request : second.request);
    const waiting = await work(firstWon ? second.request : first.request);
    const row = await owner.query<{ id: string }>(
      'SELECT id FROM hospitalflow_transport.equipment_reservations WHERE equipment_id=$1 AND released_at IS NULL',
      [equipment],
    );
    expect(row.rows).toHaveLength(1);
    await expect(reserve(waiting, equipment)).rejects.toMatchObject(
      duplicateKey,
    );
    await expect(
      reserve(winning, await configureEquipment()),
    ).rejects.toMatchObject(duplicateKey);
    expect(
      await op(
        coordinator,
        'release_equipment',
        h,
        winning.request,
        winning.version,
        retry(),
      ),
    ).toBe(row.rows[0].id);
    await reserve(waiting, equipment);
    await finish(await work(waiting.request), true);
    await finish(await work(winning.request), true);
    expect(
      (
        await owner.query<{ reason: string }>(
          'SELECT reason FROM hospitalflow_transport.equipment_reservations WHERE equipment_id=$1 ORDER BY reserved_at,id',
          [equipment],
        )
      ).rows
        .map((r) => r.reason)
        .sort(),
    ).toEqual(['CANCELLED', 'RELEASED']);
  });

  it('keeps required equipment and staff after physical pickup and blocks unsafe cancellation', async () => {
    const person = await subject();
    const request = await create(person, { mode: chairMode });
    const accepted = await offer(request);
    await expect(pickup(accepted)).rejects.toMatchObject(invalid);
    const reference = code();
    const equipment = await configureEquipment('WHEELCHAIR', reference);
    const reservation = await reserve(accepted, equipment);
    const beforePickup = await work(request);
    await expect(
      op(
        home.admin,
        'configure_equipment',
        h,
        reference,
        'WHEELCHAIR',
        true,
        false,
        1,
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    await expect(pickup(beforePickup, worker)).rejects.toMatchObject(denied);
    await pickup(beforePickup);
    const taken = await work(request);
    expect(taken).toMatchObject({
      phase: 'PICKUP_CONFIRMED',
      task_status: 'ACCEPTED',
    });
    await expect(finish(taken, true)).rejects.toMatchObject(invalid);
    await expect(
      assign(taken, otherWorker, coordinator, true),
    ).rejects.toMatchObject(invalid);
    await expect(
      op(coordinator, 'release_equipment', h, request, taken.version, retry()),
    ).rejects.toMatchObject(invalid);
    await expect(
      op(home.admin, 'configure_mode', h, 'WHEELCHAIR', false, 0, retry()),
    ).rejects.toMatchObject(invalid);
    await expect(arrive(taken)).rejects.toMatchObject(invalid);
    await start(taken);
    await expect(
      arrive(await work(request), worker, alternativeRoom),
    ).rejects.toMatchObject(invalid);
    await arrive(await work(request));
    await finish(await receive(request));
    expect(
      (
        await owner.query(
          'SELECT reason FROM hospitalflow_transport.equipment_reservations WHERE id=$1',
          [reservation],
        )
      ).rows,
    ).toEqual([{ reason: 'COMPLETED' }]);
    expect(await activeLocation(person)).toBe(person.location);
  });

  it('rejects generic workflow and unauthorized direct lifecycle writes', async () => {
    const person = await subject();
    const request = await create(person);
    const d = await offer(request);
    await expect(
      invoke(
        coordinator,
        'hospitalflow_workflow',
        'assign_task',
        signatures.assign_task,
        h,
        d.task,
        otherWorker.staff,
        true,
        2,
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
        d.task,
        'START',
        2,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      invoke(
        coordinator,
        'hospitalflow_workflow',
        'finish_request',
        signatures.finish_transport,
        h,
        request,
        true,
        0,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      invoke(
        nurse,
        'hospitalflow_workflow',
        'create_request',
        'uuid,text,uuid,uuid,uuid,uuid,uuid,uuid',
        h,
        'INTERNAL_TRANSPORT',
        person.patient,
        person.encounter,
        home.source,
        null,
        sourceRoom,
        retry(),
      ),
    ).rejects.toMatchObject(invalid);
    const genericRead = await as(
      coordinator,
      Prisma.sql`SELECT id FROM hospitalflow_workflow.service_requests WHERE id=${request}::uuid`,
    );
    expect(genericRead).toEqual([]);
    await expect(
      as(
        coordinator,
        Prisma.sql`UPDATE hospitalflow_transport.requests SET phase='COMPLETED' WHERE request_id=${request}::uuid`,
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      owner.query(
        "UPDATE hospitalflow_workflow.tasks SET status='IN_PROGRESS',version=version+1 WHERE id=$1",
        [d.task],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(
        "UPDATE hospitalflow_transport.requests SET phase='ARRIVED',version=version+1 WHERE request_id=$1",
        [request],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await finish(d, true);
    await expect(
      owner.query(
        'UPDATE hospitalflow_transport.requests SET version=version+1 WHERE request_id=$1',
        [request],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(
        'DELETE FROM hospitalflow_transport.steps WHERE request_id=$1',
        [request],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('separates arrival, explicit receiving handover and task completion while limiting both actors to operational data', async () => {
    const person = await subject();
    const provider = await key(
      "INSERT INTO hospitalflow_appointments.providers(hospital_id,staff_id,public_name) VALUES($1,$2,'Synthetic provider') RETURNING id",
      [h, doctor.staff],
    );
    const exam = await key(
      "INSERT INTO hospitalflow_appointments.appointment_types(hospital_id,department_id,code,name,duration_minutes) VALUES($1,$2,$3,'Synthetic exam',30) RETURNING id",
      [h, home.target, code()],
    );
    const screening = await key(
      "INSERT INTO hospitalflow_appointments.appointments(hospital_id,patient_id,provider_id,department_id,appointment_type_id,originator_membership_id,starts_at,ends_at,duration_minutes,time_zone,status) VALUES($1,$2,$3,$4,$5,$6,current_timestamp+interval '1 hour',current_timestamp+interval '90 minutes',30,'Europe/Berlin','CONFIRMED') RETURNING id",
      [h, person.patient, provider, home.target, exam, nurse.membership],
    );
    const request = await create(person);
    await offer(request);
    const inQueue = await read(worker, 'work_queue', h, request, 10);
    expect(inQueue).toEqual([
      expect.objectContaining({
        request_id: request,
        patient_reference: expect.any(String),
      }),
    ]);
    expect(inQueue[0]).not.toHaveProperty('patient_id');
    expect(inQueue[0]).not.toHaveProperty('encounter_id');
    await expect(
      read(otherWorker, 'work_queue', h, request, 10),
    ).resolves.toEqual([]);
    await expect(
      read(recipient, 'work_queue', h, request, 10),
    ).resolves.toEqual([]);
    await expect(
      as(
        worker,
        Prisma.sql`SELECT id FROM hospitalflow_care.patients WHERE id=${person.patient}::uuid`,
      ),
    ).resolves.toEqual([]);
    const arrived = await arriveAtDestination(request);
    expect(arrived).toMatchObject({
      phase: 'ARRIVED',
      task_status: 'IN_PROGRESS',
    });
    expect(await activeLocation(person)).toBe(person.location);
    await expect(finish(arrived)).rejects.toMatchObject(invalid);
    await expect(submit(arrived, nurse)).rejects.toMatchObject(denied);
    const submission = await submit(arrived);
    const pending = await work(request);
    await expect(
      acknowledge(pending, submission, unrelated),
    ).rejects.toMatchObject(denied);
    await expect(acknowledge(pending, submission, nurse)).rejects.toMatchObject(
      denied,
    );
    await expect(acknowledge(pending, retry())).rejects.toMatchObject(denied);
    expect(await work(request)).toMatchObject({
      phase: 'HANDOVER_PENDING',
      version: pending.version,
    });
    await expect(
      read(recipient, 'work_queue', h, request, 10),
    ).resolves.toMatchObject([
      { handover_submission_id: submission, patient_reference: null },
    ]);
    const versionKey = retry();
    const [confirmed, replay] = await Promise.all([
      acknowledge(pending, submission, recipient, versionKey),
      acknowledge(pending, submission, recipient, versionKey),
    ]);
    expect(replay).toBe(confirmed);
    await expect(acknowledge(pending, submission)).rejects.toMatchObject(stale);
    await expect(
      as(
        recipient,
        Prisma.sql`SELECT id FROM hospitalflow_care.patients WHERE id=${person.patient}::uuid`,
      ),
    ).resolves.toEqual([]);
    await finish(await work(request));
    expect(await work(request)).toMatchObject({
      phase: 'COMPLETED',
      task_status: 'COMPLETED',
      request_status: 'COMPLETED',
    });
    await expect(
      read(worker, 'work_queue', h, request, 10),
    ).resolves.toMatchObject([
      { patient_reference: null, awaiting_return: true },
    ]);
    expect(await activeLocation(person)).toBe(person.location);
    expect(
      (
        await owner.query(
          'SELECT status,finished_at FROM hospitalflow_appointments.appointments WHERE id=$1',
          [screening],
        )
      ).rows,
    ).toEqual([{ status: 'CONFIRMED', finished_at: null }]);
  });

  it('preserves bed and Care team through outbound travel and requires evidence for each return milestone', async () => {
    const person = await subject();
    const outbound = await temporaryOutbound(person);
    const teamBefore = await owner.query(
      'SELECT id,ended_at FROM hospitalflow_care.care_team_assignments WHERE encounter_id=$1',
      [person.encounter],
    );
    const makeReturn = (by = recipient, versionKey = retry()) =>
      op(
        by,
        'create_return',
        h,
        outbound.request,
        walkMode,
        null,
        outbound.version,
        versionKey,
      );

    const move = () =>
      invoke(
        nurse,
        'hospitalflow_care',
        'move_encounter',
        'uuid,uuid,uuid,uuid,uuid,uuid,uuid',
        h,
        person.encounter,
        null,
        null,
        null,
        null,
        person.location,
      );
    await expect(move()).rejects.toThrow(/active internal transport/i);
    await owner.query('BEGIN');
    try {
      await owner.query(
        'UPDATE hospitalflow_care.encounter_locations SET ended_at=clock_timestamp() WHERE id=$1',
        [person.location],
      );
      await owner.query(
        'UPDATE hospitalflow_care.care_team_assignments SET ended_at=clock_timestamp() WHERE encounter_id=$1',
        [person.encounter],
      );
      await expect(
        owner.query(
          "UPDATE hospitalflow_care.encounters SET status='COMPLETED',closed_at=clock_timestamp() WHERE id=$1",
          [person.encounter],
        ),
      ).rejects.toThrow(/outstanding internal transport/i);
    } finally {
      await owner.query('ROLLBACK');
    }
    await expect(makeReturn(unrelated)).rejects.toMatchObject(denied);
    const results = await Promise.allSettled([makeReturn(), makeReturn()]);
    const returned = results.find((outcome) => outcome.status === 'fulfilled');
    const duplicate = results.find((outcome) => outcome.status === 'rejected');
    expect(duplicate).toMatchObject({ reason: duplicateKey });
    if (returned?.status !== 'fulfilled')
      throw new Error('No authorized return was created.');
    const request = returned.value;
    const d = await offer(request, returnWorker, returnCoordinator);
    expect(d).toMatchObject({
      journey: outbound.journey,
      return_of_id: outbound.request,
      destination: sourceRoom,
    });
    await expect(pickup(d, unrelated)).rejects.toMatchObject(denied);
    await expect(finish(d, false, returnCoordinator)).rejects.toMatchObject(
      invalid,
    );
    await arriveAtDestination(request, recipient, returnWorker);
    await finish(
      await receive(request, nurse, returnWorker),
      false,
      returnCoordinator,
    );
    expect(await activeLocation(person)).toBe(person.location);
    expect(
      (
        await owner.query(
          'SELECT id,ended_at FROM hospitalflow_care.care_team_assignments WHERE encounter_id=$1',
          [person.encounter],
        )
      ).rows,
    ).toEqual(teamBefore.rows);
    expect(
      (
        await owner.query(
          'SELECT taken_at,released_at FROM hospitalflow_transport.journeys WHERE id=$1',
          [outbound.journey],
        )
      ).rows,
    ).toMatchObject([
      { taken_at: expect.any(Date), released_at: expect.any(Date) },
    ]);
    await expect(move()).resolves.toBeNull();
    await expect(makeReturn()).rejects.toMatchObject(invalid);
  });

  it('allows replacing a cancelled return without releasing the physical journey', async () => {
    const person = await subject();
    const outbound = await temporaryOutbound(person);
    const open = (versionKey: string) =>
      op(
        recipient,
        'create_return',
        h,
        outbound.request,
        walkMode,
        null,
        outbound.version,
        versionKey,
      );
    const versionKey = retry();
    const first = await open(versionKey);
    await expect(open(versionKey)).resolves.toBe(first);
    await finish(await work(first), true, returnCoordinator);
    const second = await open(retry());
    expect(second).not.toBe(first);
    expect(await work(second)).toMatchObject({
      return_of_id: outbound.request,
      journey: outbound.journey,
    });
    expect(
      (
        await owner.query(
          'SELECT released_at FROM hospitalflow_transport.journeys WHERE id=$1',
          [outbound.journey],
        )
      ).rows,
    ).toEqual([{ released_at: null }]);
    await finish(await work(second), true, returnCoordinator);
  });

  it('serializes conflicting pickup for the same patient across separate encounters', async () => {
    const first = await subject();
    const second = await subject({ patientId: first.patient });
    const a = await offer(await create(first));
    const b = await offer(await create(second), otherWorker);
    const aWon = await oneWins(pickup(a), pickup(b));
    const picked = aWon ? a : b;
    const rejected = aWon ? b : a;
    const porter = aWon ? worker : otherWorker;
    expect(await work(rejected.request)).toMatchObject({
      phase: 'REQUESTED',
      task_status: 'ACCEPTED',
    });
    const { rows } = await owner.query(
      'SELECT id FROM hospitalflow_transport.journeys WHERE hospital_id=$1 AND patient_id=$2 AND taken_at IS NOT NULL AND released_at IS NULL',
      [h, first.patient],
    );
    expect(rows).toEqual([{ id: picked.journey }]);
    await start(await work(picked.request), porter);
    await arrive(await work(picked.request), porter);
    await finish(await receive(picked.request, recipient, porter));
    await expect(pickup(await work(rejected.request))).rejects.toMatchObject(
      duplicateKey,
    );
    await finish(await work(rejected.request), true);
  });

  it('serializes pickup versus early cancellation and records arrival separately from handover', async () => {
    let request = await create(await subject());
    const d = await offer(request);
    const pickupWon = await oneWins(pickup(d), finish(d, true));
    if (!pickupWon) {
      expect(await work(request)).toMatchObject({
        phase: 'CANCELLED',
        task_status: 'CANCELLED',
      });
      request = await create(await subject());
      await pickup(await offer(request));
    }
    await start(await work(request));
    const moving = await work(request);
    const results = await Promise.allSettled([
      arrive(moving),
      submit(moving),
      finish(moving, true),
    ]);
    expect(results[0].status).toBe('fulfilled');
    for (const result of results.slice(1)) {
      expect(result).toMatchObject({
        status: 'rejected',
        reason: pgError(expect.stringMatching(/^(23514|40001)$/)),
      });
    }
    await finish(await receive(request));
  });

  it('keeps the accepted worker until a concurrent reassignment succeeds before pickup', async () => {
    const request = await create(await subject());
    const accepted = await offer(request);
    if (
      await oneWins(
        pickup(accepted),
        assign(accepted, otherWorker, coordinator, true),
      )
    ) {
      expect(await work(request)).toMatchObject({
        phase: 'PICKUP_CONFIRMED',
        worker: worker.staff,
      });
      await start(await work(request));
      await arrive(await work(request));
      await finish(await receive(request));
    } else {
      expect(await work(request)).toMatchObject({
        phase: 'REQUESTED',
        task_status: 'ASSIGNED',
        worker: otherWorker.staff,
      });
      await finish(await work(request), true);
    }
  });

  it('keeps prior plans and reservations and rejects stale rescheduling and pre-schedule pickup', async () => {
    const d = await work(await create(await subject(), { mode: chairMode }));
    const reservation = await reserve(d, await configureEquipment());
    const planned = await work(d.request);
    const change = (
      roomKey: string,
      newTime: string | null,
      expected = planned.version,
    ) =>
      op(
        coordinator,
        'reschedule',
        h,
        d.request,
        roomKey,
        null,
        newTime,
        expected,
        retry(),
      );
    const future = new Date(Date.now() + 3_600_000).toISOString();
    await expect(change(foreignRoom, future)).rejects.toMatchObject(invalid);
    expect(await work(d.request)).toMatchObject({
      plan: d.plan,
      destination: d.destination,
      version: planned.version,
    });
    const firstChangeWon = await oneWins(
      change(alternativeRoom, future),
      change(examRoom, future),
    );
    const revised = await work(d.request);
    expect(revised.destination).toBe(
      firstChangeWon ? alternativeRoom : examRoom,
    );
    expect(revised.plan).not.toBe(d.plan);
    await expect(change(examRoom, null)).rejects.toMatchObject(stale);
    const plans = await read(coordinator, 'plan_history', h, d.request, 10);
    expect(plans).toMatchObject([
      { revision: 2, plan_id: revised.plan },
      { revision: 1, plan_id: d.plan },
    ]);
    expect(
      (
        await owner.query(
          'SELECT released_at FROM hospitalflow_transport.equipment_reservations WHERE id=$1',
          [reservation],
        )
      ).rows,
    ).toEqual([{ released_at: null }]);
    const accepted = await offer(d.request);
    await expect(pickup(accepted)).rejects.toMatchObject(invalid);
    await change(alternativeRoom, null, accepted.version);
    const current = await work(d.request);
    await expect(pickup(current, nurse, d.plan)).rejects.toMatchObject(invalid);
    await finish(current, true);
  });

  const transfer = (
    d: Transport,
    person: Subject,
    by = recipient,
    expectedLocation = person.location,
  ) =>
    op(
      by,
      'apply_transfer',
      h,
      d.request,
      expectedLocation,
      d.version,
      retry(),
    );

  it('moves a permanent allocation only after both handover and independently authorized Care transfer', async () => {
    const person = await subject({ careAtTarget: true });
    const targetBed = await bed(alternativeRoom);
    const request = await create(person, {
      permanent: true,
      destination: alternativeRoom,
      targetBed,
    });
    const accepted = await offer(request);
    await expect(transfer(accepted, person)).rejects.toMatchObject(invalid);
    await arriveAtDestination(request);
    const d = await receive(request);
    await expect(finish(d)).rejects.toMatchObject(invalid);
    await expect(transfer(d, person, home.admin)).rejects.toMatchObject(denied);
    await expect(transfer(d, person, recipient, retry())).rejects.toMatchObject(
      invalid,
    );
    const teamBefore = await owner.query(
      'SELECT id,ended_at FROM hospitalflow_care.care_team_assignments WHERE encounter_id=$1 ORDER BY id',
      [person.encounter],
    );
    expect(await activeLocation(person)).toBe(person.location);
    const target = await transfer(d, person);
    expect(await activeLocation(person)).toBe(target);
    expect(
      (
        await owner.query(
          'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [person.location],
        )
      ).rows,
    ).toMatchObject([{ bed_id: person.bed, ended_at: expect.any(Date) }]);
    expect(
      (
        await owner.query(
          'SELECT bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [target],
        )
      ).rows,
    ).toEqual([{ bed_id: targetBed, ended_at: null }]);
    await finish(await work(request));
    expect(await work(request)).toMatchObject({
      phase: 'COMPLETED',
      applied_location_id: target,
    });
    expect(
      (
        await owner.query(
          'SELECT id,ended_at FROM hospitalflow_care.care_team_assignments WHERE encounter_id=$1 ORDER BY id',
          [person.encounter],
        )
      ).rows,
    ).toEqual(teamBefore.rows);
  });

  it('keeps the original bed when concurrent permanent transfers contend for the same destination bed', async () => {
    const first = await subject({ careAtTarget: true });
    const second = await subject({ careAtTarget: true });
    const targetBed = await bed(alternativeRoom);
    const route = { permanent: true, destination: alternativeRoom, targetBed };
    const a = await create(first, route);
    const b = await create(second, route);
    await offer(a);
    await offer(b, otherWorker);
    await arriveAtDestination(a);
    await arriveAtDestination(b, nurse, otherWorker);
    const firstMove = await receive(a);
    const secondMove = await receive(b, recipient, otherWorker);
    const aWon = await oneWins(
      transfer(firstMove, first),
      transfer(secondMove, second),
    );
    const winner = aWon ? a : b;
    const blocked = aWon ? second : first;
    const blockedRequest = aWon ? b : a;
    expect(await activeLocation(blocked)).toBe(blocked.location);
    expect(await work(blockedRequest)).toMatchObject({
      phase: 'HANDED_OVER',
      applied_location_id: null,
    });
    await expect(
      transfer(await work(blockedRequest), blocked),
    ).rejects.toMatchObject(invalid);
    const { rows } = await owner.query(
      'SELECT id FROM hospitalflow_care.encounter_locations WHERE bed_id=$1 AND ended_at IS NULL',
      [targetBed],
    );
    expect(rows).toEqual([{ id: (await work(winner)).applied_location_id }]);
    await finish(await work(winner));
    await expect(
      finish(await work(blockedRequest), true),
    ).rejects.toMatchObject(invalid);
    await op(
      coordinator,
      'escalate',
      h,
      blockedRequest,
      'BLOCKED',
      (await work(blockedRequest)).version,
      retry(),
    );
  });

  it('cannot use receiving confirmation as permanent transfer permission or complete unresolved escalated work', async () => {
    const person = await subject();
    const targetBed = await bed(alternativeRoom);
    const request = await create(person, {
      permanent: true,
      destination: alternativeRoom,
      targetBed,
    });
    await offer(request);
    await arriveAtDestination(request);
    const d = await receive(request);
    await expect(transfer(d, person)).rejects.toMatchObject(denied);
    expect(await activeLocation(person)).toBe(person.location);

    const temporary = await create(await subject());
    await offer(temporary, otherWorker);
    await arriveAtDestination(temporary, nurse, otherWorker);
    const next = await receive(temporary, recipient, otherWorker);
    const escalation = await op(
      otherWorker,
      'escalate',
      h,
      temporary,
      'BLOCKED',
      next.version,
      retry(),
    );
    const escalated = await work(temporary);
    await expect(finish(escalated)).rejects.toMatchObject(invalid);
    expect(await work(temporary)).toEqual(escalated);
    await op(
      coordinator,
      'resolve_escalation',
      h,
      temporary,
      escalation,
      escalated.version,
      retry(),
    );
    await finish(await work(temporary));
  });

  async function policy(
    roomId: string,
    cat = category,
    expected = 0,
    seconds = 3600,
  ) {
    return op(
      home.admin,
      'configure_destination',
      h,
      roomId,
      cat,
      seconds,
      expected,
      retry(),
    );
  }

  async function evidence(d: Transport) {
    const id = await op(
      coordinator,
      'evaluate_destination',
      h,
      d.request,
      d.version,
      retry(),
    );
    const { rows } = await owner.query(
      'SELECT satisfied,cleaning_request_id,policy_version FROM hospitalflow_transport.prerequisite_checks WHERE id=$1',
      [id],
    );
    return rows[0];
  }

  it('requires the active policy category, identical location, current checklist and approved cleaning evidence', async () => {
    const target = await room(home, home.target, 'EXAMINATION');
    const correctCategory = await cleaningCatalog(foreign);
    const foreignCleaner = await actor(
      foreign.hospital,
      'CLEANER',
      foreign.target,
    );
    const foreignSupervisor = await actor(
      foreign.hospital,
      'CLEANING_SUPERVISOR',
      foreign.target,
    );
    const wrongCategory = await cleaningCatalog(home, 'LINEN_REPLACEMENT');
    const person = await subject();
    const request = await create(person, { destination: target });
    const d = await offer(request);
    expect(await evidence(d)).toEqual({
      satisfied: true,
      cleaning_request_id: null,
      policy_version: null,
    });
    await expect(policy(target, correctCategory.id)).rejects.toMatchObject(
      invalid,
    );
    await expect(policy(target, wrongCategory.id)).rejects.toMatchObject(
      invalid,
    );
    await policy(target);
    await cleaningEvidence(
      foreign,
      foreignRoom,
      correctCategory.id,
      foreignCleaner,
      foreignSupervisor,
    );
    const elsewhere = await room(home, home.target, 'EXAMINATION');
    await cleaningEvidence(home, elsewhere, category, cleaner, supervisor);
    await cleaningEvidence(home, target, wrongCategory.id, cleaner, supervisor);
    await cleaningEvidence(home, target, category, cleaner, supervisor, false);
    expect(await evidence(d)).toEqual({
      satisfied: false,
      cleaning_request_id: null,
      policy_version: 0,
    });
    await expect(pickup(d)).rejects.toMatchObject(invalid);
    const verified = await cleaningEvidence(
      home,
      target,
      category,
      cleaner,
      supervisor,
    );
    expect(await evidence(d)).toEqual({
      satisfied: true,
      cleaning_request_id: verified,
      policy_version: 0,
    });
    await cleaningEvidence(home, target, category, cleaner, supervisor, false);
    expect(await evidence(d)).toEqual({
      satisfied: false,
      cleaning_request_id: null,
      policy_version: 0,
    });
    const replacement = await cleaningEvidence(
      home,
      target,
      category,
      cleaner,
      supervisor,
    );
    expect(await evidence(d)).toMatchObject({
      satisfied: true,
      cleaning_request_id: replacement,
    });
    expect(await work(request)).toEqual(d);
    expect(await activeLocation(person)).toBe(person.location);
    await cleaning(
      home.admin,
      'publish_checklist',
      'uuid,uuid,jsonb,integer,uuid',
      h,
      template,
      JSON.stringify(checkItems),
      1,
      retry(),
    );
    expect(await evidence(d)).toEqual({
      satisfied: false,
      cleaning_request_id: null,
      policy_version: 0,
    });
    await expect(pickup(d)).rejects.toMatchObject(invalid);
    const fresh = await cleaningEvidence(
      home,
      target,
      category,
      cleaner,
      supervisor,
    );
    expect(await evidence(d)).toEqual({
      satisfied: true,
      cleaning_request_id: fresh,
      policy_version: 0,
    });
    await pickup(d);
    await start(await work(request));
    await policy(target, category, 0);
    const inTransit = await work(request);
    expect(await evidence(inTransit)).toEqual({
      satisfied: false,
      cleaning_request_id: null,
      policy_version: 1,
    });
    await arrive(inTransit);
    await finish(await receive(request));
    expect(await activeLocation(person)).toBe(person.location);
    expect(
      (
        await owner.query(
          'SELECT status FROM hospitalflow_workflow.service_requests WHERE id=$1',
          [fresh],
        )
      ).rows,
    ).toEqual([{ status: 'COMPLETED' }]);
  });

  it('fails closed when destination policy invalidation holds the current policy row', async () => {
    const target = await room(home, home.target, 'EXAMINATION');
    await policy(target);
    const d = await work(
      await create(await subject(), { destination: target }),
    );
    const verified = await cleaningEvidence(
      home,
      target,
      category,
      cleaner,
      supervisor,
    );
    expect(await evidence(d)).toMatchObject({
      satisfied: true,
      cleaning_request_id: verified,
    });
    let invalidating!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      invalidating = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const change = db.transactionAs(home.admin, async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT ${sqlCall(
          namespace,
          'configure_destination',
          signatures.configure_destination,
          [h, target, category, 3600, 0, retry()],
        )}`,
      );
      invalidating();
      await gate;
    });
    await Promise.race([started, change]);
    const evaluating = evidence(d);
    release();
    await change;
    expect(await evaluating).toEqual({
      satisfied: false,
      cleaning_request_id: null,
      policy_version: 1,
    });
    const recheck = await cleaningEvidence(
      home,
      target,
      category,
      cleaner,
      supervisor,
    );
    expect(await evidence(d)).toEqual({
      satisfied: true,
      cleaning_request_id: recheck,
      policy_version: 1,
    });
    await finish(d, true);
  });

  it('serializes opening transport against an encounter closure that releases the location', async () => {
    const person = await subject({ staff: doctor });
    const closure = db.transactionAs(doctor, async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT ${sqlCall(
          'hospitalflow_care',
          'move_encounter',
          'uuid,uuid,uuid,uuid,uuid,uuid,uuid',
          [h, person.encounter, null, null, null, null, person.location],
        )}`,
      );
      await tx.$executeRaw(
        Prisma.sql`SELECT ${sqlCall(
          'hospitalflow_care',
          'transition_encounter',
          'uuid,uuid,hospitalflow_care.encounter_status',
          [h, person.encounter, 'COMPLETED'],
        )}`,
      );
    });
    const [opened, closed] = await Promise.allSettled([
      create(person, { by: doctor }),
      closure,
    ]);
    expect([opened.status, closed.status].sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    if (opened.status === 'fulfilled') {
      expect(closed).toMatchObject({ reason: invalid });
      expect(await activeLocation(person)).toBe(person.location);
      await finish(await work(opened.value), true);
    } else {
      expect(opened).toMatchObject({ reason: denied });
      expect(
        (
          await owner.query(
            'SELECT request_id FROM hospitalflow_transport.requests WHERE encounter_id=$1',
            [person.encounter],
          )
        ).rows,
      ).toEqual([]);
    }
  });

  it('requires re-reading encounter state when an older transaction attempts closure after a new request', async () => {
    const person = await subject({ staff: doctor });
    await owner.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await owner.query(
        'SELECT status FROM hospitalflow_care.encounters WHERE id=$1',
        [person.encounter],
      );
      await create(person, { by: doctor });
      await expect(
        owner.query(
          "UPDATE hospitalflow_care.encounters SET status='COMPLETED',closed_at=clock_timestamp() WHERE id=$1",
          [person.encounter],
        ),
      ).rejects.toMatchObject({ code: '40001' });
    } finally {
      await owner.query('ROLLBACK');
    }
    const request = await key(
      'SELECT request_id id FROM hospitalflow_transport.requests WHERE encounter_id=$1',
      [person.encounter],
    );
    await expect(close(person)).rejects.toMatchObject(invalid);
    await finish(await work(request), true);
  });

  it('denies other tenants, inactive identities, suspended and revoked memberships and requests without verified identity', async () => {
    const d = await work(await create(await subject()));
    const foreignCoordinator = await actor(
      foreign.hospital,
      'TRANSPORT_COORDINATOR',
      foreign.source,
    );
    await expect(
      read(foreignCoordinator, 'work_queue', foreign.hospital, d.request, 10),
    ).resolves.toEqual([]);
    await expect(
      read(foreignCoordinator, 'work_queue', h, d.request, 10),
    ).rejects.toMatchObject(denied);
    await expect(
      op(
        foreignCoordinator,
        'finish_transport',
        foreign.hospital,
        d.request,
        true,
        d.version,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      op(
        foreignCoordinator,
        'finish_transport',
        h,
        d.request,
        true,
        d.version,
        retry(),
      ),
    ).rejects.toMatchObject(denied);
    await expect(
      read(otherWorker, 'history', h, d.request, 10),
    ).rejects.toMatchObject(denied);
    await expect(
      read(home.admin, 'history', h, d.request, 10),
    ).rejects.toMatchObject(denied);
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [foreign.hospital],
    );
    try {
      await expect(
        read(foreignCoordinator, 'work_queue', foreign.hospital, null, 10),
      ).rejects.toMatchObject(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [foreign.hospital],
      );
    }
    const suspended = await actor(h, 'TRANSPORT_COORDINATOR', home.source);
    for (const status of ['SUSPENDED', 'REVOKED']) {
      await owner.query(
        'UPDATE hospitalflow_iam.hospital_memberships SET status=$2 WHERE id=$1',
        [suspended.membership, status],
      );
      await expect(
        read(suspended, 'work_queue', h, d.request, 10),
      ).rejects.toMatchObject(denied);
    }
    await expect(
      db.transaction((tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT ${sqlCall(
            namespace,
            'work_queue',
            signatures.work_queue,
            [h, d.request, 10],
          )}`,
        ),
      ),
    ).rejects.toMatchObject(denied);
    await finish(d, true);
  });

  it('limits catalogue functions to the runtime privilege set and applies RLS even after a table grant', async () => {
    const d = await work(await create(await subject()));
    const { rows: tables } = await owner.query(
      `SELECT c.relname,c.relrowsecurity,p.polpermissive, pg_get_expr(p.polqual,c.oid) qual,
        has_table_privilege('hospitalflow_runtime',c.oid,'SELECT') runtime_read,
        has_table_privilege('hospitalflow_runtime',c.oid,'UPDATE') runtime_write
      FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid
      WHERE c.relnamespace='hospitalflow_transport'::regnamespace ORDER BY c.relname`,
    );
    expect(tables).toHaveLength(9);
    for (const t of tables)
      expect(t).toMatchObject({
        relrowsecurity: true,
        polpermissive: false,
        qual: 'false',
        runtime_read: false,
        runtime_write: false,
      });
    const { rows: indexes } = await owner.query<{ name: string }>(
      `SELECT idx.relname name FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
      WHERE idx.relnamespace='hospitalflow_transport'::regnamespace AND i.indisunique AND i.indpred IS NOT NULL ORDER BY idx.relname`,
    );
    expect(indexes.map(({ name }) => name)).toEqual([
      'transport_one_active_equipment',
      'transport_one_effective_return',
      'transport_one_equipment_holder',
      'transport_one_open_worker',
      'transport_one_physical_journey',
      'transport_one_root_leg',
    ]);
    const { rows: functions } = await owner.query<{
      name: string;
      config: string[];
      anon: boolean;
      sync: boolean;
      runtime: boolean;
    }>(
      `SELECT p.proname AS name,p.proconfig config,has_function_privilege('anon',p.oid,'EXECUTE') anon,
        has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE') sync,
        has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') runtime
      FROM pg_proc p WHERE p.pronamespace='hospitalflow_transport'::regnamespace AND p.prosecdef`,
    );
    expect(
      functions
        .filter((f) => f.runtime)
        .map((f) => f.name)
        .sort(),
    ).toEqual([
      ...Object.keys(signatures),
      'list_transport_requests',
      'read_transport_request',
      'read_transport_destination',
      'list_transport_workers',
      'list_transport_equipment',
      'list_transport_events',
      'list_transport_plans',
      'list_transport_assignments',
    ].sort());
    for (const f of functions)
      expect(f).toMatchObject({
        config: ['search_path=pg_catalog, pg_temp'],
        anon: false,
        sync: false,
      });
    const runtime = await fixture.connect(roles.runtime);
    const anon = await fixture.connect(roles.anon);
    await expect(
      anon.query('SELECT * FROM hospitalflow_transport.work_queue($1,$2,10)', [
        h,
        d.request,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT hospitalflow_transport.lock_request($1,$2)', [
        h,
        d.request,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_care.move_encounter_internal($1,$2,NULL,NULL,NULL,NULL,NULL)',
        [h, retry()],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await owner.query(
      'GRANT SELECT,UPDATE ON hospitalflow_transport.requests TO hospitalflow_runtime',
    );
    try {
      await expect(
        as(
          coordinator,
          Prisma.sql`SELECT request_id FROM hospitalflow_transport.requests WHERE request_id=${d.request}::uuid`,
        ),
      ).resolves.toEqual([]);
      await expect(
        db.transactionAs(
          coordinator,
          (tx) =>
            tx.$executeRaw`UPDATE hospitalflow_transport.requests SET phase='COMPLETED' WHERE request_id=${d.request}::uuid`,
        ),
      ).resolves.toBe(0);
    } finally {
      await owner.query(
        'REVOKE SELECT,UPDATE ON hospitalflow_transport.requests FROM hospitalflow_runtime',
      );
    }
    await finish(d, true);
  });

  it('rolls back request, task, assignment, audit, outbox and idempotency and isolates pooled identity', async () => {
    const person = await subject();
    const createKey = retry();
    let rolledBackRequest = '';
    await expect(
      db.transactionAs(nurse, async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${sqlCall(
            namespace,
            'create_request',
            signatures.create_request,
            [
              h,
              person.patient,
              person.encounter,
              person.location,
              examRoom,
              null,
              walkMode,
              'TEMPORARY',
              'EXAMINATION',
              null,
              createKey,
            ],
          )} AS id`,
        );
        rolledBackRequest = row.id;
        throw new Error('Transport outer rollback');
      }),
    ).rejects.toThrow('Transport outer rollback');
    const { rows: absence } = await owner.query(
      `SELECT
        EXISTS(SELECT 1 FROM hospitalflow_transport.requests WHERE request_id=$1) transport,
        EXISTS(SELECT 1 FROM hospitalflow_workflow.service_requests WHERE id=$1) workflow,
        EXISTS(SELECT 1 FROM hospitalflow_workflow.tasks WHERE request_id=$1) task,
        EXISTS(SELECT 1 FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) audit,
        EXISTS(SELECT 1 FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) outbox,
        EXISTS(SELECT 1 FROM hospitalflow_workflow.idempotency WHERE key=$2) retry`,
      [rolledBackRequest, createKey],
    );
    expect(absence).toEqual([
      {
        transport: false,
        workflow: false,
        task: false,
        audit: false,
        outbox: false,
        retry: false,
      },
    ]);
    const request = await create(person, { versionKey: createKey });
    const row = await work(request);
    let offered = '';
    const assignKey = retry();
    await expect(
      db.transactionAs(coordinator, async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT ${sqlCall(
            namespace,
            'assign_task',
            signatures.assign_task,
            [h, request, worker.staff, false, row.version, assignKey],
          )} AS id`,
        );
        offered = result.id;
        throw new Error('Assignment outer rollback');
      }),
    ).rejects.toThrow('Assignment outer rollback');
    expect(await work(request)).toEqual(row);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_workflow.task_assignments WHERE id=$1',
          [offered],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await owner.query(
          'SELECT key FROM hospitalflow_workflow.idempotency WHERE key=$1',
          [assignKey],
        )
      ).rows,
    ).toEqual([]);
    await expect(
      db.transaction((tx) =>
        tx.$queryRaw(
          Prisma.sql`SELECT ${sqlCall(
            namespace,
            'work_queue',
            signatures.work_queue,
            [h, request, 10],
          )}`,
        ),
      ),
    ).rejects.toMatchObject(denied);
    const [allowed, prohibited] = await Promise.all([
      read(coordinator, 'work_queue', h, request, 10),
      read(worker, 'work_queue', h, request, 10),
    ]);
    expect(allowed).toHaveLength(1);
    expect(prohibited).toEqual([]);
    await finish(row, true);
    const visible = await read(coordinator, 'history', h, request, 10);
    expect(visible).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event_type: 'transport.request.created',
          resource_id: request,
        }),
        expect.objectContaining({ event_type: 'transport.request.cancelled' }),
      ]),
    );
    const { rows: events } = await owner.query(
      `SELECT a.event_type,a.actor_auth_user_id,o.schema_version,o.payload,o.published_at
      FROM hospitalflow_workflow.workflow_events a JOIN hospitalflow_workflow.outbox o ON o.event_id=a.id AND o.hospital_id=a.hospital_id
      WHERE a.request_id=$1 AND a.event_type LIKE 'transport.%' ORDER BY a.event_type`,
      [request],
    );
    expect(events).toEqual([
      {
        event_type: 'transport.request.cancelled',
        actor_auth_user_id: coordinator.id,
        schema_version: 1,
        payload: { requestId: request, resourceId: expect.any(String) },
        published_at: null,
      },
      {
        event_type: 'transport.request.created',
        actor_auth_user_id: nurse.id,
        schema_version: 1,
        payload: { requestId: request, resourceId: request },
        published_at: null,
      },
    ]);
    const runtime = await fixture.connect(roles.runtime);
    for (const table of ['workflow_events', 'outbox', 'idempotency'])
      await expect(
        runtime.query(
          'UPDATE hospitalflow_workflow.' + table + ' SET hospital_id=$1',
          [h],
        ),
      ).rejects.toMatchObject({ code: '42501' });
  });
});
