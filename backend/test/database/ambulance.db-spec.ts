import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  ambulanceMigration,
  emergencyMigration,
  cleaningMigration,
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
  emergencyDispatchMigration,
  emergencyTeamMigration,
  emergencyHandoverMigration,
  internalTransportContractsMigration,
  transportDestinationReservationsMigration,
  sharedContextContractsMigration,
  equipmentManagementContractsMigration,
  laboratoryManagementContractsMigration,
  laboratoryAcknowledgementMigration,
  radiologyManagementMigration,
  pharmacyManagementMigration,
  nutritionManagementMigration,
  communicationNotificationsMigration,
  nursingContractsMigration,
  appointmentMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = {
  id: string;
  email: null;
  membership: string;
  profile: string;
  staff: string;
};
type Rig = {
  vehicle: string;
  crew: string;
  driver: Actor;
  lead: Actor;
  shift: string;
};
const invalid = /23514|requires|invalid|responsibility/i;
const denied = /42501|operation denied|permission denied/i;
const duplicate = /23505|duplicate key/i;
const conflict = /40001|version conflict|could not serialize/i;
const prefix = 'hospitalflow_ambulance.';
const signature = {
  create_fleet_type: 'uuid,text,text,uuid',
  create_capability:
    'uuid,text,text,hospitalflow_ambulance.capability_kind,uuid',
  map_capability: 'uuid,uuid,uuid,uuid',
  create_requirement: 'uuid,uuid,text,text,boolean,uuid',
  register_vehicle: 'uuid,uuid,text,text,uuid',
  register_crew: 'uuid,text,text,uuid',
  retire_catalog: 'uuid,text,uuid,uuid',
  retire_vehicle: 'uuid,uuid,integer,uuid',
  set_crew_member:
    'uuid,uuid,uuid,hospitalflow_ambulance.crew_duty,boolean,boolean,uuid',
  activate_shift: 'uuid,uuid,uuid,integer,uuid',
  complete_shift: 'uuid,uuid,integer,uuid',
  record_inspection: 'uuid,uuid,boolean,boolean,jsonb,integer,uuid',
  confirm_readiness: 'uuid,uuid,integer,uuid',
  set_vehicle_state:
    'uuid,uuid,hospitalflow_ambulance.availability,integer,uuid',
  assign_mission: 'uuid,text,uuid,uuid',
  reassign_mission: 'uuid,uuid,uuid,integer,uuid',
  advance_mission:
    'uuid,uuid,hospitalflow_ambulance.mission_status,hospitalflow_ambulance.mission_reason,uuid,integer,uuid',
  record_scene:
    'uuid,uuid,double precision,double precision,double precision,text,hospitalflow_ambulance.scene_source,integer,uuid',
  register_encounter: 'uuid,uuid,uuid,integer,uuid',
  record_care:
    'uuid,uuid,hospitalflow_ambulance.care_record_kind,timestamptz,uuid,boolean,integer,uuid',
  set_destination: 'uuid,uuid,uuid,integer,uuid',
  publish_position:
    'uuid,uuid,double precision,double precision,double precision,timestamptz,uuid',
  set_eta: 'uuid,uuid,uuid,timestamptz,integer,integer,uuid',
  submit_prearrival:
    'uuid,uuid,uuid,hospitalflow_ambulance.notice_kind,integer,uuid',
  request_support: 'uuid,uuid,hospitalflow_ambulance.support_kind,integer,uuid',
  withdraw_support: 'uuid,uuid,integer,uuid',
  prepare_handover: 'uuid,uuid,integer,uuid',
  submit_handover: 'uuid,uuid,uuid,integer,uuid',
  vehicle_status: 'uuid,uuid',
  equipment_checklist: 'uuid,uuid',
  vehicle_capabilities: 'uuid,uuid',
  read_scene: 'uuid,uuid',
  read_position: 'uuid,uuid',
  position_history: 'uuid,uuid,timestamptz,timestamptz,integer',
  read_transport: 'uuid,uuid',
  read_encounter: 'uuid,uuid',
  care_history: 'uuid,uuid,integer',
  read_handover: 'uuid,uuid',
  mission_history: 'uuid,uuid,integer',
} as const;
type Operation = keyof typeof signature;

function expression(operation: Operation, args: unknown[]) {
  const types = signature[operation].split(',');
  if (types.length !== args.length)
    throw new Error('Wrong fixture argument count.');
  return Prisma.sql`${Prisma.raw(prefix + operation)}(${Prisma.join(
    args.map(
      (value, index) => Prisma.sql`${value}::${Prisma.raw(types[index])}`,
    ),
  )})`;
}

const fixtureCode = () => randomUUID().slice(0, 8).toUpperCase();
const time = (offset = 0) => new Date(Date.now() + offset).toISOString();

describe('Ambulance foundation on isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let service: DatabaseService;
  let hospital: string;
  let receiving: string;
  let alternate: string;
  let admin: Actor;
  let dispatcher: Actor;
  let otherDispatch: Actor;
  let recipient: Actor;
  let foreignAdmin: Actor;
  let foreignPatient: string;
  let type: string;
  let requiredItem: string;
  let previous: Awaited<ReturnType<typeof history>>;
  let migrated: Awaited<ReturnType<typeof history>>;
  let beforeRecords: Awaited<ReturnType<typeof savedRecords>>;
  let baselineCatalog: Awaited<ReturnType<typeof catalog>>;
  let historical: Awaited<ReturnType<typeof priorDomainData>>;

  async function id(sql: string, parameters: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, parameters)).rows[0].id;
  }

  function query<T>(actor: Actor, sql: Prisma.Sql) {
    return service.transactionAs(actor, (tx) => tx.$queryRaw<T[]>(sql));
  }

  async function act(actor: Actor, operation: Operation, ...args: unknown[]) {
    const [row] = await query<{ value: string }>(
      actor,
      Prisma.sql`SELECT ${expression(operation, args)} AS value`,
    );
    return row.value;
  }

  function read<T = Record<string, unknown>>(
    actor: Actor,
    operation: Operation,
    ...args: unknown[]
  ) {
    return query<T>(
      actor,
      Prisma.sql`SELECT * FROM ${expression(operation, args)}`,
    );
  }

  async function actor(code: string, h = hospital): Promise<Actor> {
    const subject = randomUUID();
    const profile = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic actor') RETURNING id",
      [subject],
    );
    const membership = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE scope='HOSPITAL' AND code=$2",
      [membership, code],
    );
    const staff = await id(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [h, membership, fixtureCode()],
    );
    return { id: subject, email: null, membership, profile, staff };
  }

  function newHospital(code: string) {
    return id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Fixture','UTC') RETURNING id",
      [code],
    );
  }

  function newPatient(h: string) {
    return id(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [h, fixtureCode()],
    );
  }

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }

  async function catalog() {
    return (
      await owner.query(
        `SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE c.relkind='r' AND n.nspname LIKE 'hospitalflow%' AND n.nspname<>'hospitalflow_meta') AS tables,
            (SELECT count(*)::int FROM hospitalflow_iam.roles) AS roles,
            (SELECT count(*)::int FROM hospitalflow_iam.permissions) AS permissions,
            (SELECT count(*)::int FROM hospitalflow_iam.role_permissions) AS grants`,
      )
    ).rows[0];
  }

  async function priorDomainData() {
    const physician = await actor('DOCTOR');
    const patient = await newPatient(hospital);
    const department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'FIXTURE','Fixture') RETURNING id",
      [hospital],
    );
    const encounter = await id(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,'LEGACY','OUTPATIENT') RETURNING id",
      [hospital, patient, physician.staff],
    );
    const request = await id(
      `INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,patient_id,encounter_id)
       SELECT $1,id,$2,$3,$4 FROM hospitalflow_workflow.request_categories WHERE code='PATIENT_ASSISTANCE' RETURNING id`,
      [hospital, physician.membership, patient, encounter],
    );
    const task = (code: string) =>
      id(
        'INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code) VALUES($1,$2,$3) RETURNING id',
        [hospital, request, code],
      );
    const nursing = await task('NURSING');
    const reviewTask = await task('REVIEW');
    const escalation = await id(
      "INSERT INTO hospitalflow_workflow.task_escalations(hospital_id,task_id,destination_department_id,opened_by_membership_id,reason) VALUES($1,$2,$3,$4,'ASSISTANCE') RETURNING id",
      [hospital, nursing, department, physician.membership],
    );
    const review = await id(
      'INSERT INTO hospitalflow_coordination.reviews(hospital_id,request_id,nursing_task_id,doctor_task_id,escalation_id,staff_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
      [hospital, request, nursing, reviewTask, escalation, physician.staff],
    );
    const provider = await id(
      "INSERT INTO hospitalflow_appointments.providers(hospital_id,staff_id,public_name) VALUES($1,$2,'Fixture physician') RETURNING id",
      [hospital, physician.staff],
    );
    const bookingType = await id(
      "INSERT INTO hospitalflow_appointments.appointment_types(hospital_id,department_id,code,name,duration_minutes) VALUES($1,$2,'LEGACY','Fixture',30) RETURNING id",
      [hospital, department],
    );
    const appointment = await id(
      `INSERT INTO hospitalflow_appointments.appointments(hospital_id,patient_id,provider_id,department_id,appointment_type_id,
         originator_membership_id,starts_at,ends_at,duration_minutes,time_zone,status)
       VALUES($1,$2,$3,$4,$5,$6,'2099-01-01T08:00:00Z','2099-01-01T08:30:00Z',30,'UTC','CONFIRMED') RETURNING id`,
      [
        hospital,
        patient,
        provider,
        department,
        bookingType,
        physician.membership,
      ],
    );
    const event = await id(
      "INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,resource_id,event_type,details) VALUES($1,$2,'appointment.booking.created','{}') RETURNING id",
      [hospital, appointment],
    );
    await owner.query(
      "INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload) VALUES($1,$2,'appointment.booking.created',jsonb_build_object('appointmentId',$3::uuid))",
      [event, hospital, appointment],
    );
    return {
      physician,
      patient,
      department,
      encounter,
      request,
      review,
      appointment,
      event,
    };
  }

  async function savedRecords() {
    return (
      await owner.query(
        `SELECT to_jsonb(h) AS hospital,to_jsonb(d) AS department,to_jsonb(m) AS membership,to_jsonb(e) AS encounter,
        to_jsonb(r) AS request,to_jsonb(c) AS review,to_jsonb(a) AS appointment,to_jsonb(o) AS outbox
      FROM hospitalflow.hospitals h
      JOIN hospitalflow_org.departments d ON d.hospital_id=h.id AND d.id=$2
      JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=h.id AND m.id=$3
      JOIN hospitalflow_care.encounters e ON e.hospital_id=h.id AND e.id=$4
      JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=h.id AND r.id=$5
      JOIN hospitalflow_coordination.reviews c ON c.hospital_id=h.id AND c.id=$6
      JOIN hospitalflow_appointments.appointments a ON a.hospital_id=h.id AND a.id=$7
      JOIN hospitalflow_workflow.outbox o ON o.hospital_id=h.id AND o.event_id=$8 WHERE h.id=$1`,
        [
          hospital,
          historical.department,
          historical.physician.membership,
          historical.encounter,
          historical.request,
          historical.review,
          historical.appointment,
          historical.event,
        ],
      )
    ).rows;
  }

  async function state(
    idValue: string,
    table: 'vehicles' | 'missions' = 'missions',
  ) {
    const {
      rows: [row],
    } = await owner.query<{
      version: number;
      status?: string;
      availability?: string;
    }>(
      `SELECT version,${table === 'missions' ? 'status' : 'availability'} FROM hospitalflow_ambulance.${table} WHERE id=$1`,
      [idValue],
    );
    return row;
  }

  const join = (
    crew: string,
    person: Actor,
    duty: 'DRIVER' | 'CLINICIAN',
    leader = false,
    assign = true,
  ) =>
    act(
      admin,
      'set_crew_member',
      hospital,
      crew,
      person.staff,
      duty,
      leader,
      assign,
      randomUUID(),
    );

  async function rig(activate = true): Promise<Rig> {
    const vehicle = await act(
      admin,
      'register_vehicle',
      hospital,
      type,
      fixtureCode(),
      'Synthetic unit',
      randomUUID(),
    );
    const crew = await act(
      admin,
      'register_crew',
      hospital,
      fixtureCode(),
      'Synthetic crew',
      randomUUID(),
    );
    const driver = await actor('AMBULANCE_DRIVER');
    const lead = await actor('PARAMEDIC');
    await join(crew, driver, 'DRIVER');
    await join(crew, lead, 'CLINICIAN', true);
    const shift = activate
      ? await act(
          lead,
          'activate_shift',
          hospital,
          vehicle,
          crew,
          0,
          randomUUID(),
        )
      : '';
    return { vehicle, crew, driver, lead, shift };
  }

  async function inspect(
    unit: Rig,
    result: 'PASS' | 'FAILED' | 'MISSING' = 'PASS',
    clean = true,
    restock = true,
  ) {
    return act(
      unit.driver,
      'record_inspection',
      hospital,
      unit.shift,
      clean,
      restock,
      JSON.stringify({ [requiredItem]: result }),
      (await state(unit.vehicle, 'vehicles')).version,
      randomUUID(),
    );
  }

  async function ready(unit: Rig) {
    await inspect(unit);
    await act(
      unit.lead,
      'confirm_readiness',
      hospital,
      unit.shift,
      (await state(unit.vehicle, 'vehicles')).version,
      randomUUID(),
    );
    return unit;
  }

  async function assign(unit: Rig, key = randomUUID(), code = fixtureCode()) {
    return act(dispatcher, 'assign_mission', hospital, code, unit.shift, key);
  }

  async function advance(
    who: Actor,
    mission: string,
    desired: string,
    reason: string | null = null,
    destination: string | null = null,
    version?: number,
    key = randomUUID(),
  ) {
    return act(
      who,
      'advance_mission',
      hospital,
      mission,
      desired,
      reason,
      destination,
      version ?? (await state(mission)).version,
      key,
    );
  }

  async function arriveAtScene(unit?: Rig) {
    const selected = unit ?? (await ready(await rig()));
    const mission = await assign(selected);
    await advance(selected.lead, mission, 'ACCEPTED');
    await advance(selected.driver, mission, 'EN_ROUTE_TO_SCENE');
    await advance(selected.driver, mission, 'AT_SCENE');
    return { unit: selected, mission };
  }

  async function transport() {
    const { unit, mission } = await arriveAtScene();
    const encounter = await act(
      unit.lead,
      'register_encounter',
      hospital,
      mission,
      null,
      (await state(mission)).version,
      randomUUID(),
    );
    const destination = await act(
      unit.lead,
      'set_destination',
      hospital,
      mission,
      receiving,
      (await state(mission)).version,
      randomUUID(),
    );
    await advance(unit.lead, mission, 'PICKED_UP');
    await advance(unit.driver, mission, 'TRANSPORTING');
    return { unit, mission, encounter, destination };
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0208_test');
    owner = await fixture.connect(roles.migration);
    const priorConfig = await fixture.stageMigrations('appointment');
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      priorConfig,
    ]);
    previous = await history();
    baselineCatalog = await catalog();
    hospital = await newHospital('AMB-A');
    receiving = await newHospital('AMB-B');
    alternate = await newHospital('AMB-C');
    historical = await priorDomainData();
    beforeRecords = await savedRecords();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    migrated = await history();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    runtime = await fixture.connect(roles.runtime);
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    admin = await actor('HOSPITAL_ADMIN');
    dispatcher = await actor('EMERGENCY_DISPATCHER');
    otherDispatch = await actor('EMERGENCY_DISPATCHER');
    recipient = await actor('EMERGENCY_DOCTOR', receiving);
    foreignAdmin = await actor('HOSPITAL_ADMIN', receiving);
    foreignPatient = await newPatient(receiving);
    type = await act(
      admin,
      'create_fleet_type',
      hospital,
      'SYNTHETIC',
      'Fixture type',
      randomUUID(),
    );
    requiredItem = await act(
      admin,
      'create_requirement',
      hospital,
      type,
      'FIXTURE_CHECK',
      'Synthetic check',
      true,
      randomUUID(),
    );
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('upgrades P02.07, preserves all previous migration checksums and prior records, and redeploys unchanged', async () => {
    expect(previous).toHaveLength(7);
    expect(previous[6].migration_name).toBe(appointmentMigration);
    expect(migrated.slice(0, 7)).toEqual(previous);
    expect(migrated.slice(7).map((item) => item.migration_name)).toEqual([
      ambulanceMigration,
      emergencyMigration,
      cleaningMigration,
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
      nursingContractsMigration,
      doctorContractsMigration,
      appointmentManagementMigration,
      cleaningManagementMigration,
      ambulanceManagementMigration,
      ambulanceTransportMigration,
      emergencyDispatchMigration,
      emergencyTeamMigration,
      emergencyHandoverMigration,
      internalTransportContractsMigration,
      transportDestinationReservationsMigration,
      sharedContextContractsMigration,
      equipmentManagementContractsMigration,
      laboratoryManagementContractsMigration,
      laboratoryAcknowledgementMigration,
      radiologyManagementMigration,
      pharmacyManagementMigration,
      nutritionManagementMigration,
      communicationNotificationsMigration,
    ]);
    expect(await history()).toEqual(migrated);
    expect(beforeRecords).toHaveLength(1);
    expect(await savedRecords()).toEqual(beforeRecords);
    expect(baselineCatalog).toEqual({
      tables: 48,
      roles: 23,
      permissions: 86,
      grants: 235,
    });
    expect(await catalog()).toEqual({
      tables: 249,
      roles: 23,
      permissions: 340,
      grants: 778,
    });
    const { stdout } = await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
    expect(stdout).toMatch(/No difference/i);
  });

  it('enables default-deny RLS and partial uniqueness with a non-owner non-BYPASSRLS runtime', async () => {
    const {
      rows: [evidence],
    } = await owner.query(
      `SELECT (SELECT count(*)::int FROM pg_class WHERE relnamespace='hospitalflow_ambulance'::regnamespace AND relkind='r' AND relrowsecurity) AS rls,
             (SELECT count(*)::int FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace='hospitalflow_ambulance'::regnamespace) AS policies,
             (SELECT count(*)::int FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid WHERE c.relnamespace='hospitalflow_ambulance'::regnamespace
               AND i.indpred IS NOT NULL AND i.indisunique AND i.indisvalid) AS partial_uniques,
             (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='hospitalflow_runtime') AS bypass,
             has_table_privilege('hospitalflow_runtime','hospitalflow_ambulance.missions','INSERT, UPDATE, DELETE, TRUNCATE') AS direct_writes`,
    );
    expect(evidence).toEqual({
      rls: 22,
      policies: 2,
      partial_uniques: 7,
      bypass: false,
      direct_writes: false,
    });
  });

  it('maintains tenant-scoped fleet types, configured capabilities and immutable vehicle ownership', async () => {
    const unit = await rig(false);
    const capability = await act(
      admin,
      'create_capability',
      hospital,
      'SYNTHETIC_TRANSPORT',
      'Synthetic capability',
      'TRANSPORT',
      randomUUID(),
    );
    await act(
      admin,
      'map_capability',
      hospital,
      type,
      capability,
      randomUUID(),
    );
    expect(
      await read(admin, 'vehicle_capabilities', hospital, unit.vehicle),
    ).toEqual([
      {
        code: 'SYNTHETIC_TRANSPORT',
        label: 'Synthetic capability',
        kind: 'TRANSPORT',
      },
    ]);
    await expect(
      act(admin, 'map_capability', hospital, type, capability, randomUUID()),
    ).rejects.toThrow(duplicate);
    await act(
      admin,
      'retire_catalog',
      hospital,
      'CAPABILITY',
      capability,
      randomUUID(),
    );
    expect(
      await read(admin, 'vehicle_capabilities', hospital, unit.vehicle),
    ).toEqual([]);
    await expect(
      act(admin, 'retire_catalog', hospital, 'TYPE', type, randomUUID()),
    ).rejects.toThrow(invalid);
    const key = randomUUID();
    const registered = await act(
      admin,
      'register_vehicle',
      hospital,
      type,
      'DUPLICATE_TEST',
      'Synthetic unit',
      key,
    );
    expect(
      await act(
        admin,
        'register_vehicle',
        hospital,
        type,
        'DUPLICATE_TEST',
        'Synthetic unit',
        key,
      ),
    ).toBe(registered);
    await expect(
      act(
        admin,
        'register_vehicle',
        hospital,
        type,
        'DUPLICATE_TEST',
        'Synthetic unit',
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    await expect(
      act(
        foreignAdmin,
        'register_vehicle',
        receiving,
        type,
        'FOREIGN_TYPE',
        'Synthetic unit',
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      owner.query(
        'UPDATE hospitalflow_ambulance.vehicles SET hospital_id=$2,version=1 WHERE id=$1',
        [unit.vehicle, receiving],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query('DELETE FROM hospitalflow_ambulance.vehicles WHERE id=$1', [
        unit.vehicle,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('checks crew duty, active staff and membership and prevents simultaneous crew membership', async () => {
    const first = await rig(false);
    const second = await act(
      admin,
      'register_crew',
      hospital,
      fixtureCode(),
      'Alternate crew',
      randomUUID(),
    );
    await expect(join(second, first.driver, 'DRIVER')).rejects.toThrow(
      duplicate,
    );
    await expect(join(second, first.driver, 'CLINICIAN', true)).rejects.toThrow(
      denied,
    );
    await expect(join(second, recipient, 'CLINICIAN', true)).rejects.toThrow(
      denied,
    );
    const inactive = await actor('AMBULANCE_DRIVER');
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [inactive.staff],
    );
    await expect(join(second, inactive, 'DRIVER')).rejects.toThrow(denied);
    const revoked = await actor('PARAMEDIC');
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [revoked.membership],
    );
    await expect(join(second, revoked, 'CLINICIAN', true)).rejects.toThrow(
      denied,
    );
    await join(first.crew, first.driver, 'DRIVER', false, false);
    expect(await join(second, first.driver, 'DRIVER')).toEqual(
      expect.any(String),
    );
    const { rows } = await owner.query(
      'SELECT ended_at IS NOT NULL AS ended FROM hospitalflow_ambulance.crew_members WHERE staff_id=$1 ORDER BY joined_at',
      [first.driver.staff],
    );
    expect(rows).toEqual([{ ended: true }, { ended: false }]);
  });

  it('serializes concurrent shift activation and preserves crew history during an active shift', async () => {
    const first = await rig(false);
    const second = await rig(false);
    const results = await Promise.allSettled([
      act(
        first.lead,
        'activate_shift',
        hospital,
        first.vehicle,
        first.crew,
        0,
        randomUUID(),
      ),
      act(
        second.lead,
        'activate_shift',
        hospital,
        first.vehicle,
        second.crew,
        0,
        randomUUID(),
      ),
    ]);
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      String(results.find((item) => item.status === 'rejected')?.reason),
    ).toMatch(conflict);
    const selected = results[0].status === 'fulfilled' ? first : second;
    const winner = results.find((item) => item.status === 'fulfilled');
    if (!winner) throw new Error('No shift activated.');
    await expect(
      act(
        selected.lead,
        'activate_shift',
        hospital,
        second.vehicle,
        selected.crew,
        0,
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    await expect(
      join(selected.crew, selected.driver, 'DRIVER', false, false),
    ).rejects.toThrow(invalid);
    await act(admin, 'complete_shift', hospital, winner.value, 1, randomUUID());
    expect(await state(first.vehicle, 'vehicles')).toMatchObject({
      availability: 'OFF_DUTY',
      version: 2,
    });
  });

  it('blocks readiness after a failed mandatory check and prevents fleet state overrides', async () => {
    const unit = await rig();
    expect(
      await read(unit.driver, 'equipment_checklist', hospital, unit.shift),
    ).toEqual([
      {
        requirement_id: requiredItem,
        code: 'FIXTURE_CHECK',
        label: 'Synthetic check',
        mandatory: true,
      },
    ]);
    await inspect(unit, 'FAILED');
    await expect(
      act(
        unit.lead,
        'confirm_readiness',
        hospital,
        unit.shift,
        2,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await inspect(unit, 'PASS', true, false);
    await expect(
      act(
        unit.lead,
        'confirm_readiness',
        hospital,
        unit.shift,
        3,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await expect(
      act(
        admin,
        'set_vehicle_state',
        hospital,
        unit.vehicle,
        'AVAILABLE',
        3,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await expect(assign(unit)).rejects.toThrow(invalid);
    await inspect(unit);
    const key = randomUUID();
    const confirmation = await act(
      unit.lead,
      'confirm_readiness',
      hospital,
      unit.shift,
      4,
      key,
    );
    expect(
      await act(unit.lead, 'confirm_readiness', hospital, unit.shift, 4, key),
    ).toBe(confirmation);
    await expect(
      act(
        unit.lead,
        'confirm_readiness',
        hospital,
        unit.shift,
        5,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    expect(
      await read(dispatcher, 'vehicle_status', hospital, unit.vehicle),
    ).toEqual([
      {
        availability: 'AVAILABLE',
        shift_id: unit.shift,
        mission_id: null,
        retired: false,
        version: 5,
      },
    ]);
    await act(
      unit.lead,
      'set_vehicle_state',
      hospital,
      unit.vehicle,
      'UNAVAILABLE',
      5,
      randomUUID(),
    );
    await act(
      unit.lead,
      'set_vehicle_state',
      hospital,
      unit.vehicle,
      'INSPECTION_REQUIRED',
      6,
      randomUUID(),
    );
    await expect(
      act(
        unit.lead,
        'confirm_readiness',
        hospital,
        unit.shift,
        7,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
  });

  it('guards maintenance and retirement independently from shift readiness', async () => {
    const unit = await rig(false);
    await act(
      admin,
      'set_vehicle_state',
      hospital,
      unit.vehicle,
      'MAINTENANCE',
      0,
      randomUUID(),
    );
    await expect(
      act(
        unit.lead,
        'activate_shift',
        hospital,
        unit.vehicle,
        unit.crew,
        1,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await expect(
      act(admin, 'retire_vehicle', hospital, unit.vehicle, 1, randomUUID()),
    ).rejects.toThrow(invalid);
    await act(
      admin,
      'set_vehicle_state',
      hospital,
      unit.vehicle,
      'OFF_DUTY',
      1,
      randomUUID(),
    );
    await act(admin, 'retire_vehicle', hospital, unit.vehicle, 2, randomUUID());
    await expect(
      act(
        unit.lead,
        'activate_shift',
        hospital,
        unit.vehicle,
        unit.crew,
        3,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
  });

  it('reserves the ambulance atomically and serializes mission assignment and acceptance', async () => {
    const unit = await ready(await rig());
    const choices = await Promise.allSettled([assign(unit), assign(unit)]);
    expect(choices.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      String(choices.find((item) => item.status === 'rejected')?.reason),
    ).toMatch(invalid);
    const reservation = choices.find((item) => item.status === 'fulfilled');
    if (!reservation) throw new Error('No mission reserved.');
    const mission = reservation.value;
    const before = await state(unit.vehicle, 'vehicles');
    expect(before.availability).toBe('RESERVED');

    await owner.query('BEGIN');
    try {
      const competing = await id(
        'INSERT INTO hospitalflow_ambulance.missions(hospital_id,reference,created_by_staff_id) VALUES($1,$2,$3) RETURNING id',
        [hospital, fixtureCode(), dispatcher.staff],
      );
      await expect(
        owner.query(
          'INSERT INTO hospitalflow_ambulance.mission_assignments(hospital_id,mission_id,vehicle_id,shift_id,assigned_by_staff_id) VALUES($1,$2,$3,$4,$5)',
          [hospital, competing, unit.vehicle, unit.shift, dispatcher.staff],
        ),
      ).rejects.toMatchObject({ code: '23505' });
    } finally {
      await owner.query('ROLLBACK');
    }
    await expect(
      act(
        admin,
        'complete_shift',
        hospital,
        unit.shift,
        before.version,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await expect(inspect(unit)).rejects.toThrow(invalid);
    await expect(
      advance(unit.driver, mission, 'EN_ROUTE_TO_SCENE'),
    ).rejects.toThrow(invalid);
    await expect(advance(unit.driver, mission, 'ACCEPTED')).rejects.toThrow(
      denied,
    );
    await expect(
      advance(otherDispatch, mission, 'CANCELLED', 'DISPATCH_WITHDRAWN'),
    ).rejects.toThrow(denied);
    const attempts = await Promise.allSettled([
      advance(unit.lead, mission, 'ACCEPTED', null, null, 0),
      advance(unit.lead, mission, 'ACCEPTED', null, null, 0),
    ]);
    expect(attempts.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      String(attempts.find((item) => item.status === 'rejected')?.reason),
    ).toMatch(conflict);
    expect(await state(unit.vehicle, 'vehicles')).toEqual(before);
    await advance(unit.driver, mission, 'EN_ROUTE_TO_SCENE');
    expect((await state(unit.vehicle, 'vehicles')).availability).toBe(
      'ON_MISSION',
    );
  });

  it('preserves declining and reassignment history and denies the previous crew', async () => {
    const first = await ready(await rig());
    const second = await ready(await rig());
    const mission = await assign(first);
    const key = randomUUID();
    await advance(
      first.lead,
      mission,
      'DECLINED',
      'CREW_UNAVAILABLE',
      null,
      0,
      key,
    );
    expect(
      await advance(
        first.lead,
        mission,
        'DECLINED',
        'CREW_UNAVAILABLE',
        null,
        0,
        key,
      ),
    ).toBe(mission);
    expect((await state(first.vehicle, 'vehicles')).availability).toBe(
      'AVAILABLE',
    );
    await act(
      dispatcher,
      'reassign_mission',
      hospital,
      mission,
      second.shift,
      1,
      randomUUID(),
    );
    await expect(advance(first.lead, mission, 'ACCEPTED')).rejects.toThrow(
      denied,
    );
    const { rows } = await owner.query(
      'SELECT vehicle_id,disposition,reason FROM hospitalflow_ambulance.mission_assignments WHERE mission_id=$1 ORDER BY assigned_at',
      [mission],
    );
    expect(rows).toEqual([
      {
        vehicle_id: first.vehicle,
        disposition: 'DECLINED',
        reason: 'CREW_UNAVAILABLE',
      },
      { vehicle_id: second.vehicle, disposition: null, reason: null },
    ]);
    await advance(second.lead, mission, 'ACCEPTED');
    await expect(
      act(
        dispatcher,
        'reassign_mission',
        hospital,
        mission,
        first.shift,
        3,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
  });

  it('keeps cancellation and departure mutually exclusive and protects terminal states', async () => {
    const unit = await ready(await rig());
    const mission = await assign(unit);
    await advance(unit.lead, mission, 'ACCEPTED');
    const outcomes = await Promise.allSettled([
      advance(dispatcher, mission, 'CANCELLED', 'DISPATCH_WITHDRAWN', null, 1),
      advance(unit.driver, mission, 'EN_ROUTE_TO_SCENE', null, null, 1),
    ]);
    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    const current = await state(mission);
    if (current.status === 'CANCELLED') {
      await expect(
        advance(unit.driver, mission, 'EN_ROUTE_TO_SCENE'),
      ).rejects.toThrow(denied);
      await expect(
        owner.query(
          "UPDATE hospitalflow_ambulance.missions SET status='ASSIGNED',version=version+1,closed_at=NULL,reason=NULL WHERE id=$1",
          [mission],
        ),
      ).rejects.toMatchObject({ code: '23514' });
    } else {
      expect(current.status).toBe('EN_ROUTE_TO_SCENE');
      await expect(
        advance(dispatcher, mission, 'CANCELLED', 'DISPATCH_WITHDRAWN'),
      ).rejects.toThrow(invalid);
    }
  });

  it('prevents shift closure racing a reservation and checks readiness afresh after revocation', async () => {
    const unit = await ready(await rig());
    const version = (await state(unit.vehicle, 'vehicles')).version;
    const outcomes = await Promise.allSettled([
      assign(unit),
      act(admin, 'complete_shift', hospital, unit.shift, version, randomUUID()),
    ]);
    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    const spare = await ready(await rig());
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [spare.driver.membership],
    );
    expect(
      await read(dispatcher, 'vehicle_status', hospital, spare.vehicle),
    ).toEqual([
      {
        availability: 'INSPECTION_REQUIRED',
        shift_id: spare.shift,
        mission_id: null,
        retired: false,
        version: 3,
      },
    ]);
    await expect(assign(spare)).rejects.toThrow(invalid);
  });

  it('separates scene evidence from arrival and records a temporary patient once under concurrent retry', async () => {
    const unit = await ready(await rig());
    const mission = await assign(unit);
    expect(await read(unit.driver, 'read_scene', hospital, mission)).toEqual(
      [],
    );
    const reported = await act(
      dispatcher,
      'record_scene',
      hospital,
      mission,
      42,
      20,
      15,
      'Synthetic location',
      'DISPATCH_REPORT',
      0,
      randomUUID(),
    );
    await expect(
      act(
        unit.driver,
        'record_scene',
        hospital,
        mission,
        42,
        20,
        15,
        null,
        'CREW_CONFIRMED',
        1,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    expect(await state(mission)).toMatchObject({ status: 'ASSIGNED' });
    await advance(unit.lead, mission, 'ACCEPTED');
    await advance(unit.driver, mission, 'EN_ROUTE_TO_SCENE');
    await advance(unit.driver, mission, 'AT_SCENE');
    const checked = await act(
      unit.driver,
      'record_scene',
      hospital,
      mission,
      42,
      20,
      10,
      null,
      'CREW_CONFIRMED',
      (await state(mission)).version,
      randomUUID(),
    );
    expect(checked).not.toBe(reported);
    expect(
      await read(unit.driver, 'read_scene', hospital, mission),
    ).toMatchObject([{ location_id: checked, source: 'CREW_CONFIRMED' }]);
    await expect(
      act(
        unit.driver,
        'register_encounter',
        hospital,
        mission,
        null,
        (await state(mission)).version,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      act(
        unit.lead,
        'register_encounter',
        hospital,
        mission,
        foreignPatient,
        (await state(mission)).version,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      act(
        unit.lead,
        'register_encounter',
        hospital,
        mission,
        historical.patient,
        (await state(mission)).version,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    const version = (await state(mission)).version;
    const key = randomUUID();
    const results = await Promise.all([
      act(
        unit.lead,
        'register_encounter',
        hospital,
        mission,
        null,
        version,
        key,
      ),
      act(
        unit.lead,
        'register_encounter',
        hospital,
        mission,
        null,
        version,
        key,
      ),
    ]);
    expect(results[0]).toBe(results[1]);
    const [context] = await read<{ encounter_id: string; patient_id: string }>(
      unit.lead,
      'read_encounter',
      hospital,
      mission,
    );
    expect(context.encounter_id).toBe(results[0]);
    const {
      rows: [patient],
    } = await owner.query(
      `SELECT identity_status,
        EXISTS (SELECT 1 FROM hospitalflow_care.patient_account_links WHERE patient_id=p.id) AS linked,
        EXISTS (SELECT 1 FROM hospitalflow_care.encounters WHERE patient_id=p.id) AS admitted
       FROM hospitalflow_care.patients p WHERE p.id=$1`,
      [context.patient_id],
    );
    expect(patient).toEqual({
      identity_status: 'TEMPORARY',
      linked: false,
      admitted: false,
    });
    await expect(
      advance(unit.lead, mission, 'NO_TRANSPORT', 'NO_PATIENT_ASSUMED'),
    ).rejects.toThrow(invalid);
  });

  it('protects append-only assessments and interventions with clinical mission authorization', async () => {
    const { unit, mission, encounter } = await transport();
    const occurred = time();
    const version = (await state(mission)).version;
    await expect(
      act(
        unit.driver,
        'record_care',
        hospital,
        mission,
        'ASSESSMENT',
        occurred,
        null,
        false,
        version,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      act(
        unit.driver,
        'record_care',
        hospital,
        mission,
        'INTERVENTION',
        occurred,
        null,
        false,
        version,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      act(
        admin,
        'record_care',
        hospital,
        mission,
        'ASSESSMENT',
        occurred,
        null,
        false,
        version,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      act(
        unit.lead,
        'record_care',
        hospital,
        mission,
        'ASSESSMENT',
        time(60_000),
        null,
        false,
        version,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    const assessment = await act(
      unit.lead,
      'record_care',
      hospital,
      mission,
      'ASSESSMENT',
      occurred,
      null,
      false,
      version,
      randomUUID(),
    );
    const intervention = await act(
      unit.lead,
      'record_care',
      hospital,
      mission,
      'INTERVENTION',
      time(),
      null,
      false,
      version + 1,
      randomUUID(),
    );
    const corrected = await act(
      unit.lead,
      'record_care',
      hospital,
      mission,
      'ASSESSMENT',
      occurred,
      assessment,
      true,
      version + 2,
      randomUUID(),
    );
    await expect(
      act(
        unit.lead,
        'record_care',
        hospital,
        mission,
        'INTERVENTION',
        occurred,
        assessment,
        true,
        version + 3,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      act(
        unit.lead,
        'record_care',
        hospital,
        mission,
        'ASSESSMENT',
        occurred,
        assessment,
        true,
        version + 3,
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    const history = await read(
      unit.lead,
      'care_history',
      hospital,
      mission,
      10,
    );
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          record_id: assessment,
          kind: 'ASSESSMENT',
          retracted: false,
        }),
        expect.objectContaining({
          record_id: corrected,
          kind: 'ASSESSMENT',
          supersedes_id: assessment,
          retracted: true,
        }),
        expect.objectContaining({
          record_id: intervention,
          kind: 'INTERVENTION',
        }),
      ]),
    );
    await expect(
      read(unit.driver, 'care_history', hospital, mission, 10),
    ).rejects.toThrow(denied);
    await expect(
      read(recipient, 'read_encounter', hospital, mission),
    ).rejects.toThrow(denied);
    await expect(
      read(admin, 'read_encounter', hospital, mission),
    ).rejects.toThrow(denied);
    await expect(
      read(dispatcher, 'read_encounter', hospital, mission),
    ).rejects.toThrow(denied);
    await expect(
      owner.query(
        'UPDATE hospitalflow_ambulance.care_records SET retracted=true WHERE encounter_id=$1',
        [encounter],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('validates telemetry, detects stale data and retains out-of-order samples without replacing the effective position', async () => {
    const { unit, mission } = await arriveAtScene();
    expect(await read(unit.driver, 'read_position', hospital, mission)).toEqual(
      [],
    );
    const staleAt = time(-78_000);
    const staleKey = randomUUID();
    const position = (
      who: Actor,
      lat: number,
      lon: number,
      accuracy: number,
      at: string,
      key = randomUUID(),
    ) =>
      act(
        who,
        'publish_position',
        hospital,
        mission,
        lat,
        lon,
        accuracy,
        at,
        key,
      );
    const stale = await position(unit.driver, 42, 20, 10, staleAt, staleKey);
    expect(await position(unit.driver, 42, 20, 10, staleAt, staleKey)).toBe(
      stale,
    );
    expect(
      await read(unit.driver, 'read_position', hospital, mission),
    ).toMatchObject([{ sample_id: stale, stale: true, source: 'CREW_DEVICE' }]);
    await expect(position(unit.driver, 91, 20, 10, time(-100))).rejects.toThrow(
      invalid,
    );
    await expect(
      position(unit.driver, 42, 181, 10, time(-100)),
    ).rejects.toThrow(invalid);
    await expect(position(unit.driver, 42, 20, 0, time(-100))).rejects.toThrow(
      invalid,
    );
    await expect(
      position(unit.driver, 42, 20, 10, time(181_000)),
    ).rejects.toThrow(invalid);
    await expect(
      position(unit.driver, 42, 20, 10, time(-240_000)),
    ).rejects.toThrow(invalid);
    await expect(position(dispatcher, 42, 20, 10, time(-100))).rejects.toThrow(
      denied,
    );
    const latestAt = time(-300);
    const latest = await position(unit.driver, 41, 21, 11, latestAt);
    await position(unit.driver, 40, 22, 12, time(-1_500));
    await position(unit.driver, 39, 23, 12, time(60_000));
    expect(
      await read(unit.lead, 'read_position', hospital, mission),
    ).toMatchObject([
      {
        sample_id: latest,
        latitude: 41,
        longitude: 21,
        stale: false,
        measured_at: latestAt,
      },
    ]);
    const history = await read(
      unit.driver,
      'position_history',
      hospital,
      mission,
      time(-120_000),
      time(1_000),
      2,
    );
    expect(history).toHaveLength(2);
    expect(history[0].sample_id).toBe(latest);
    await expect(
      read(
        unit.driver,
        'position_history',
        hospital,
        mission,
        time(-90_000_000),
        time(),
        2,
      ),
    ).rejects.toThrow(invalid);
    await expect(
      read(recipient, 'read_position', hospital, mission),
    ).rejects.toThrow(denied);
    await expect(
      read(otherDispatch, 'read_position', hospital, mission),
    ).rejects.toThrow(denied);
    expect((await state(mission)).status).toBe('AT_SCENE');
  });

  it('separates destination, sourced ETA, proximity declaration, and explicit arrival', async () => {
    const { unit, mission, destination } = await transport();
    const [unavailable] = await read(
      unit.lead,
      'read_transport',
      hospital,
      mission,
    );
    expect(unavailable).toMatchObject({
      eta_status: 'UNAVAILABLE',
      arrival_estimate: null,
      arrived: false,
      destination_id: receiving,
    });
    const version = (await state(mission)).version;
    await expect(
      act(
        unit.driver,
        'set_destination',
        hospital,
        mission,
        alternate,
        version,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    const estimated = time(480_000);
    await act(
      unit.lead,
      'set_eta',
      hospital,
      mission,
      destination,
      estimated,
      120,
      version,
      randomUUID(),
    );
    expect(
      await read(unit.driver, 'read_transport', hospital, mission),
    ).toMatchObject([
      {
        eta_status: 'CURRENT',
        arrival_estimate: estimated,
        arrived: false,
        estimate_source: 'CREW_ESTIMATE',
        uncertainty_seconds: 120,
      },
    ]);
    const reportVersion = (await state(mission)).version;
    const report = await act(
      unit.lead,
      'submit_prearrival',
      hospital,
      mission,
      destination,
      'PRE_ARRIVAL',
      reportVersion,
      randomUUID(),
    );
    await expect(
      act(
        unit.lead,
        'submit_prearrival',
        hospital,
        mission,
        destination,
        'NEARBY',
        reportVersion + 1,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await act(
      unit.driver,
      'publish_position',
      hospital,
      mission,
      42,
      20,
      150,
      time(-2_000),
      randomUUID(),
    );
    await expect(
      act(
        unit.lead,
        'submit_prearrival',
        hospital,
        mission,
        destination,
        'NEARBY',
        reportVersion + 1,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await act(
      unit.driver,
      'publish_position',
      hospital,
      mission,
      42,
      20,
      25,
      time(-1_000),
      randomUUID(),
    );
    const key = randomUUID();
    const nearby = await act(
      unit.lead,
      'submit_prearrival',
      hospital,
      mission,
      destination,
      'NEARBY',
      reportVersion + 1,
      key,
    );
    expect(
      await act(
        unit.lead,
        'submit_prearrival',
        hospital,
        mission,
        destination,
        'NEARBY',
        reportVersion + 1,
        key,
      ),
    ).toBe(nearby);
    await expect(
      act(
        unit.lead,
        'submit_prearrival',
        hospital,
        mission,
        destination,
        'NEARBY',
        reportVersion + 2,
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    expect(await state(mission)).toMatchObject({ status: 'TRANSPORTING' });
    await expect(
      advance(unit.driver, mission, 'AT_HOSPITAL', null, randomUUID()),
    ).rejects.toThrow(invalid);
    const { rows: notices } = await owner.query(
      "SELECT event_type,payload,published_at FROM hospitalflow_workflow.outbox WHERE payload->>'missionId'=$1 AND event_type IN ('ambulance.transport.pre_arrival','ambulance.transport.nearby') ORDER BY event_type",
      [mission],
    );
    expect(notices).toEqual([
      {
        event_type: 'ambulance.transport.nearby',
        payload: { missionId: mission, resourceId: nearby },
        published_at: null,
      },
      {
        event_type: 'ambulance.transport.pre_arrival',
        payload: { missionId: mission, resourceId: report },
        published_at: null,
      },
    ]);
    await advance(unit.driver, mission, 'AT_HOSPITAL', null, destination);
    expect(
      await read(unit.lead, 'read_transport', hospital, mission),
    ).toMatchObject([
      { eta_status: 'STALE', arrival_estimate: null, arrived: true },
    ]);
    expect(await read(unit.lead, 'read_handover', hospital, mission)).toEqual(
      [],
    );
  });

  it('versions destination changes and invalidates the earlier destination estimate', async () => {
    const { unit, mission, destination } = await transport();
    const v = (await state(mission)).version;
    await act(
      unit.lead,
      'set_eta',
      hospital,
      mission,
      destination,
      time(600_000),
      null,
      v,
      randomUUID(),
    );
    const targets = [hospital, alternate];
    const outcomes = await Promise.allSettled(
      targets.map((target) =>
        act(
          unit.lead,
          'set_destination',
          hospital,
          mission,
          target,
          v + 1,
          randomUUID(),
        ),
      ),
    );
    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      String(outcomes.find((item) => item.status === 'rejected')?.reason),
    ).toMatch(conflict);
    const { rows } = await owner.query(
      'SELECT id,receiving_hospital_id FROM hospitalflow_ambulance.destinations WHERE mission_id=$1 ORDER BY mission_version',
      [mission],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      id: destination,
      receiving_hospital_id: receiving,
    });
    expect(
      await read(unit.lead, 'read_transport', hospital, mission),
    ).toMatchObject([
      { selection_id: rows[1].id, eta_status: 'UNAVAILABLE', arrived: false },
    ]);
    await expect(
      advance(unit.driver, mission, 'AT_HOSPITAL', null, destination),
    ).rejects.toThrow(invalid);
  });

  it('requires a valid destination and explicit pickup before transport', async () => {
    const { unit, mission } = await arriveAtScene();
    await expect(advance(unit.driver, mission, 'TRANSPORTING')).rejects.toThrow(
      invalid,
    );
    await act(
      unit.lead,
      'register_encounter',
      hospital,
      mission,
      null,
      (await state(mission)).version,
      randomUUID(),
    );
    await expect(advance(unit.lead, mission, 'PICKED_UP')).rejects.toThrow(
      invalid,
    );
    const destination = await act(
      unit.lead,
      'set_destination',
      hospital,
      mission,
      receiving,
      (await state(mission)).version,
      randomUUID(),
    );
    await expect(advance(unit.driver, mission, 'PICKED_UP')).rejects.toThrow(
      denied,
    );
    await expect(advance(unit.driver, mission, 'TRANSPORTING')).rejects.toThrow(
      invalid,
    );
    await advance(unit.lead, mission, 'PICKED_UP');
    expect(await state(mission)).toMatchObject({ status: 'PICKED_UP' });
    await advance(unit.driver, mission, 'TRANSPORTING');
    await advance(unit.driver, mission, 'AT_HOSPITAL', null, destination);
    expect(await state(mission)).toMatchObject({ status: 'AT_HOSPITAL' });
  });

  it('preserves pending patient responsibility and never treats handover submission as acceptance', async () => {
    const { unit, mission, destination } = await transport();
    await expect(
      act(
        unit.lead,
        'prepare_handover',
        hospital,
        mission,
        (await state(mission)).version,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await advance(unit.driver, mission, 'AT_HOSPITAL', null, destination);
    const arrivalVersion = (await state(mission)).version;
    await expect(
      act(
        unit.driver,
        'prepare_handover',
        hospital,
        mission,
        arrivalVersion,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    const handover = await act(
      unit.lead,
      'prepare_handover',
      hospital,
      mission,
      arrivalVersion,
      randomUUID(),
    );
    expect(
      await read(unit.lead, 'read_handover', hospital, mission),
    ).toMatchObject([{ handover_id: handover, submitted_at: null }]);
    await expect(
      act(
        unit.lead,
        'prepare_handover',
        hospital,
        mission,
        arrivalVersion + 1,
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    await expect(
      act(
        recipient,
        'submit_handover',
        hospital,
        mission,
        handover,
        arrivalVersion + 1,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    const key = randomUUID();
    const [first, replay] = await Promise.all([
      act(
        unit.lead,
        'submit_handover',
        hospital,
        mission,
        handover,
        arrivalVersion + 1,
        key,
      ),
      act(
        unit.lead,
        'submit_handover',
        hospital,
        mission,
        handover,
        arrivalVersion + 1,
        key,
      ),
    ]);
    expect(first).toBe(handover);
    expect(replay).toBe(first);
    expect(await state(mission)).toMatchObject({ status: 'HANDOVER_PENDING' });
    await expect(
      read(recipient, 'read_handover', hospital, mission),
    ).rejects.toThrow(denied);
    await expect(
      advance(unit.lead, mission, 'NO_TRANSPORT', 'NO_PATIENT_ASSUMED'),
    ).rejects.toThrow(invalid);
    await expect(
      advance(dispatcher, mission, 'CANCELLED', 'DISPATCH_WITHDRAWN'),
    ).rejects.toThrow(invalid);
    await expect(
      act(
        admin,
        'complete_shift',
        hospital,
        unit.shift,
        (await state(unit.vehicle, 'vehicles')).version,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    expect((await state(unit.vehicle, 'vehicles')).availability).toBe(
      'ON_MISSION',
    );
    const {
      rows: [approval],
    } = await owner.query(
      "SELECT to_regprocedure('hospitalflow_ambulance.accept_handover(uuid,uuid)') IS NULL AS unavailable",
    );
    expect(approval.unavailable).toBe(true);
  });

  it('requires support resolution and separate recovery evidence for a no-patient mission', async () => {
    const { unit, mission } = await arriveAtScene();
    const v = (await state(mission)).version;
    const key = randomUUID();
    const support = await act(
      unit.driver,
      'request_support',
      hospital,
      mission,
      'EQUIPMENT',
      v,
      key,
    );
    expect(
      await act(
        unit.driver,
        'request_support',
        hospital,
        mission,
        'EQUIPMENT',
        v,
        key,
      ),
    ).toBe(support);
    await expect(
      act(
        unit.lead,
        'request_support',
        hospital,
        mission,
        'EQUIPMENT',
        v + 1,
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    await expect(
      advance(unit.lead, mission, 'NO_TRANSPORT', 'NO_PATIENT_ASSUMED'),
    ).rejects.toThrow(invalid);
    await act(
      unit.lead,
      'withdraw_support',
      hospital,
      support,
      v + 1,
      randomUUID(),
    );
    const terminalKey = randomUUID();
    await advance(
      unit.lead,
      mission,
      'NO_TRANSPORT',
      'NO_PATIENT_ASSUMED',
      null,
      v + 2,
      terminalKey,
    );
    expect(
      await advance(
        unit.lead,
        mission,
        'NO_TRANSPORT',
        'NO_PATIENT_ASSUMED',
        null,
        v + 2,
        terminalKey,
      ),
    ).toBe(mission);
    expect(await state(unit.vehicle, 'vehicles')).toMatchObject({
      availability: 'RECOVERY_REQUIRED',
    });
    await expect(assign(unit)).rejects.toThrow(invalid);
    await expect(
      act(
        unit.lead,
        'confirm_readiness',
        hospital,
        unit.shift,
        (await state(unit.vehicle, 'vehicles')).version,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await inspect(unit, 'PASS', false, true);
    await expect(
      act(
        unit.lead,
        'confirm_readiness',
        hospital,
        unit.shift,
        (await state(unit.vehicle, 'vehicles')).version,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await ready(unit);
    expect(await state(unit.vehicle, 'vehicles')).toMatchObject({
      availability: 'AVAILABLE',
    });
    const timeline = await read(
      unit.lead,
      'mission_history',
      hospital,
      mission,
      30,
    );
    expect(timeline.map((event) => event.event_type)).toEqual(
      expect.arrayContaining([
        'ambulance.mission.assigned',
        'ambulance.support.requested',
        'ambulance.support.withdrawn',
        'ambulance.mission.no_transport',
      ]),
    );
  });

  it('enforces mission and fleet isolation for restricted PostgreSQL roles and verified identities', async () => {
    const unit = await ready(await rig());
    const mission = await assign(unit);
    const visible = (who: Actor) =>
      query<{ id: string }>(
        who,
        Prisma.sql`SELECT id FROM hospitalflow_ambulance.missions WHERE id=${mission}::uuid`,
      );
    expect(await visible(unit.driver)).toEqual([{ id: mission }]);
    expect(await visible(dispatcher)).toEqual([{ id: mission }]);
    for (const who of [admin, otherDispatch, foreignAdmin, recipient])
      expect(await visible(who)).toEqual([]);
    const projection = (who: Actor) =>
      query<{ id: string }>(
        who,
        Prisma.sql`SELECT id FROM hospitalflow_ambulance.vehicles WHERE id=${unit.vehicle}::uuid`,
      );
    expect(await projection(unit.driver)).toEqual([{ id: unit.vehicle }]);
    expect(await projection(foreignAdmin)).toEqual([]);
    expect(
      await service.transaction(
        (tx) =>
          tx.$queryRaw`SELECT id FROM hospitalflow_ambulance.missions WHERE id=${mission}::uuid`,
      ),
    ).toEqual([]);
    await expect(
      runtime.query('SELECT * FROM hospitalflow_ambulance.read_scene($1,$2)', [
        hospital,
        mission,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "UPDATE hospitalflow_ambulance.missions SET status='ACCEPTED' WHERE id=$1",
        [mission],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT * FROM hospitalflow_ambulance.gps_samples'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT * FROM hospitalflow_ambulance.care_records'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "SELECT hospitalflow_ambulance.enter_mutation($1,'ambulance.mission.assign')",
        [hospital],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "UPDATE hospitalflow_workflow.workflow_events SET details='{}' WHERE resource_id=$1",
        [mission],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'UPDATE hospitalflow_workflow.outbox SET published_at=clock_timestamp()',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const anon = await fixture.connect(roles.anon);
    await expect(
      anon.query('SELECT id FROM hospitalflow_ambulance.missions'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      anon.query('SELECT * FROM hospitalflow_ambulance.read_scene($1,$2)', [
        hospital,
        mission,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('rechecks profile, membership, role and hospital state before replaying a successful operation', async () => {
    const unit = await ready(await rig());
    const key = randomUUID();
    const mission = await assign(unit);
    await advance(unit.lead, mission, 'ACCEPTED', null, null, 0, key);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [unit.lead.profile],
    );
    await expect(
      advance(unit.lead, mission, 'ACCEPTED', null, null, 0, key),
    ).rejects.toThrow(denied);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='ACTIVE' WHERE id=$1",
      [unit.lead.profile],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [unit.lead.membership],
    );
    await expect(
      advance(unit.lead, mission, 'ACCEPTED', null, null, 0, key),
    ).rejects.toThrow(denied);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='ACTIVE' WHERE id=$1",
      [unit.lead.membership],
    );
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [hospital],
    );
    try {
      await expect(
        advance(unit.lead, mission, 'ACCEPTED', null, null, 0, key),
      ).rejects.toThrow(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [hospital],
      );
    }
    expect(
      await advance(unit.lead, mission, 'ACCEPTED', null, null, 0, key),
    ).toBe(mission);
    await owner.query(
      'UPDATE hospitalflow_iam.membership_roles SET revoked_at=GREATEST(created_at,clock_timestamp()) WHERE membership_id=$1',
      [unit.lead.membership],
    );
    await expect(
      advance(unit.lead, mission, 'ACCEPTED', null, null, 0, key),
    ).rejects.toThrow(denied);
  });

  it('rolls back mission responsibility, audit, outbox and idempotency evidence atomically', async () => {
    const unit = await ready(await rig());
    const key = randomUUID();
    const code = fixtureCode();
    const vehicleBefore = await state(unit.vehicle, 'vehicles');
    let proposed: string | undefined;
    const sql = Prisma.sql`SELECT ${expression('assign_mission', [hospital, code, unit.shift, key])} AS value`;
    await expect(
      service.transactionAs(dispatcher, async (tx) => {
        const [row] = await tx.$queryRaw<{ value: string }[]>(sql);
        proposed = row.value;
        throw new Error('deliberate rollback');
      }),
    ).rejects.toThrow('deliberate rollback');
    const {
      rows: [result],
    } = await owner.query(
      `SELECT (SELECT count(*)::int FROM hospitalflow_ambulance.missions WHERE id=$1) AS missions,
        (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1 OR details->>'missionId'=$1::text) AS events,
        (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'missionId'=$1::text) AS outbox,
        (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS keys`,
      [proposed, key],
    );
    expect(result).toEqual({ missions: 0, events: 0, outbox: 0, keys: 0 });
    expect(await state(unit.vehicle, 'vehicles')).toEqual(vehicleBefore);
    const committed = await assign(unit, key, code);
    expect(await assign(unit, key, code)).toBe(committed);
    const {
      rows: [publication],
    } = await owner.query(
      `SELECT e.actor_auth_user_id AS actor,o.payload,o.schema_version,o.published_at
       FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id
       WHERE o.event_type='ambulance.mission.assigned' AND o.payload->>'missionId'=$1`,
      [committed],
    );
    expect(publication).toEqual({
      actor: dispatcher.id,
      payload: { missionId: committed, resourceId: expect.any(String) },
      schema_version: 1,
      published_at: null,
    });
  });

  it('rejects an obsolete repeatable-read snapshot after a competing ambulance reservation', async () => {
    const unit = await ready(await rig());
    await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [dispatcher.id],
      );
      await runtime.query(
        'SELECT count(id) FROM hospitalflow_ambulance.vehicles',
      );
      await assign(unit);
      await expect(
        runtime.query(
          'SELECT hospitalflow_ambulance.assign_mission($1,$2,$3,$4)',
          [hospital, fixtureCode(), unit.shift, randomUUID()],
        ),
      ).rejects.toMatchObject({ code: '40001' });
    } finally {
      await runtime.query('ROLLBACK');
    }
  });
});
