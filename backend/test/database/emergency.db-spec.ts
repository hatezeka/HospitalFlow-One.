import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { withContextualHttp } from '../support/contextual-http.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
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
  nursingContractsMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const emergency = {
  register_case: 'uuid,text,hospitalflow_workflow.priority,uuid',
  record_location:
    'uuid,uuid,hospitalflow_emergency.location_source,numeric,numeric,integer,text,integer,uuid',
  manage_case: 'uuid,uuid,hospitalflow_workflow.priority,uuid,integer,uuid',
  record_classification:
    'uuid,uuid,hospitalflow_emergency.clinical_attestation,integer,uuid',
  available_ambulances: 'uuid,uuid,integer',
  link_mission: 'uuid,uuid,uuid,integer,integer,uuid',
  assign_mission: 'uuid,uuid,text,uuid,integer,uuid,uuid',
  reassign_mission: 'uuid,uuid,uuid,uuid,integer,integer,uuid,uuid',
  coordinate_support:
    'uuid,uuid,uuid,hospitalflow_ambulance.support_kind,boolean,integer,integer,uuid',
  close_case: 'uuid,uuid,hospitalflow_emergency.case_outcome,integer,uuid',
  configure_receiver: 'uuid,uuid,hospitalflow_org.room_type,boolean,uuid',
  offer_incoming: 'uuid,uuid,uuid,uuid,integer,integer,uuid',
  change_incoming: 'uuid,uuid,boolean,integer,uuid',
  revoke_sharing: 'uuid,uuid,integer,uuid',
  process_alert: 'uuid,uuid,uuid,boolean,integer,uuid',
  configure_team: 'uuid,text,uuid',
  configure_member:
    'uuid,uuid,uuid,hospitalflow_emergency.team_duty,boolean,boolean,uuid',
  declare_availability: 'uuid,timestamptz,uuid',
  assign_team: 'uuid,uuid,uuid,integer,uuid',
  acknowledge_team: 'uuid,uuid,integer,uuid',
  reserve_room: 'uuid,uuid,uuid,integer,uuid',
  release_resources: 'uuid,uuid,boolean,boolean,integer,uuid',
  configure_preparation:
    'uuid,text,hospitalflow_emergency.preparation_kind,boolean,uuid',
  assign_preparation: 'uuid,uuid,uuid,uuid,integer,uuid',
  record_preparation:
    'uuid,uuid,uuid,hospitalflow_emergency.preparation_result,integer,uuid',
  request_specialist: 'uuid,uuid,uuid,integer,uuid',
  change_specialist:
    'uuid,uuid,uuid,hospitalflow_emergency.support_status,uuid,integer,uuid',
  confirm_readiness: 'uuid,uuid,integer,uuid',
  observe_arrival: 'uuid,uuid,hospitalflow_emergency.arrival_kind,integer,uuid',
  review_handover:
    'uuid,uuid,hospitalflow_emergency.review_action,hospitalflow_emergency.review_reason,integer,integer,uuid',
  clarify_handover:
    'uuid,uuid,integer,hospitalflow_emergency.clarification_answer,integer,uuid',
  accept_handover: 'uuid,uuid,integer,integer,uuid',
  complete_transport: 'uuid,uuid,integer,uuid',
  send_message:
    'uuid,uuid,uuid,uuid,hospitalflow_emergency.message_audience,hospitalflow_emergency.message_audience,hospitalflow_emergency.message_kind,integer,uuid',
  acknowledge_message: 'uuid,uuid,uuid',
  read_messages:
    'uuid,uuid,uuid,uuid,hospitalflow_emergency.message_audience,integer',
  dispatch_cases: 'uuid,boolean,integer',
  read_incident: 'uuid,uuid',
  case_progress: 'uuid,uuid',
  case_timeline: 'uuid,uuid,integer',
  receiving_dashboard: 'uuid,boolean,integer',
  receiving_resources: 'uuid,integer',
  receiving_plan: 'uuid,uuid',
  incoming_progress: 'uuid,uuid',
  track_incoming: 'uuid,uuid',
  incoming_alerts: 'uuid,uuid',
  prehospital_projection: 'uuid,uuid',
  crew_coordination: 'uuid,uuid,uuid,uuid',
  receiving_transfer: 'uuid,uuid',
} as const;
const ambulance = {
  create_fleet_type: 'uuid,text,text,uuid',
  create_requirement: 'uuid,uuid,text,text,boolean,uuid',
  register_vehicle: 'uuid,uuid,text,text,uuid',
  register_crew: 'uuid,text,text,uuid',
  set_crew_member:
    'uuid,uuid,uuid,hospitalflow_ambulance.crew_duty,boolean,boolean,uuid',
  activate_shift: 'uuid,uuid,uuid,integer,uuid',
  complete_shift: 'uuid,uuid,integer,uuid',
  record_inspection: 'uuid,uuid,boolean,boolean,jsonb,integer,uuid',
  confirm_readiness: 'uuid,uuid,integer,uuid',
  assign_mission: 'uuid,text,uuid,uuid',
  advance_mission:
    'uuid,uuid,hospitalflow_ambulance.mission_status,hospitalflow_ambulance.mission_reason,uuid,integer,uuid',
  register_encounter: 'uuid,uuid,uuid,integer,uuid',
  set_destination: 'uuid,uuid,uuid,integer,uuid',
  publish_position:
    'uuid,uuid,double precision,double precision,double precision,timestamptz,uuid',
  set_eta: 'uuid,uuid,uuid,timestamptz,integer,integer,uuid',
  submit_prearrival:
    'uuid,uuid,uuid,hospitalflow_ambulance.notice_kind,integer,uuid',
  record_care:
    'uuid,uuid,hospitalflow_ambulance.care_record_kind,timestamptz,uuid,boolean,integer,uuid',
  prepare_handover: 'uuid,uuid,integer,uuid',
  submit_handover: 'uuid,uuid,uuid,integer,uuid',
} as const;

type Actor = {
  id: string;
  email: null;
  staff: string;
  membership: string;
  profile: string;
};
type Rig = { vehicle: string; shift: string; lead: Actor; driver: Actor };
type Trip = {
  mission: string;
  unit: Rig;
  destination: string;
  encounter: string;
};
type Receiver = {
  h: string;
  admin: Actor;
  doctor: Actor;
  nurse: Actor;
  unrelated: Actor;
  department: string;
  room: string;
  alternateRoom: string;
};
type Arrival = Trip & { caseId: string; incoming: string; receiver: Receiver };
const code = () => randomUUID().slice(0, 8).toUpperCase();
const time = (offset: number) => new Date(Date.now() + offset).toISOString();
const denied = /42501|permission denied|scope denied/i;
const invalid = /23514|invalid|is required|are required/i;
const conflict = /40001|version conflict|could not serialize/i;
const duplicate = /23505|duplicate key/i;

function sqlCall(
  namespace: string,
  name: string,
  types: string,
  values: unknown[],
) {
  const casts = types.split(',');
  if (
    namespace === 'hospitalflow_emergency' &&
    (name === 'assign_mission' || name === 'reassign_mission') &&
    casts.length === values.length + 1
  )
    values = [...values, null];
  if (casts.length !== values.length)
    throw new Error('Wrong test function arguments.');
  return Prisma.sql`${Prisma.raw(namespace + '.' + name)}(${Prisma.join(
    values.map((value, i) => Prisma.sql`${value}::${Prisma.raw(casts[i])}`),
  )})`;
}

describe('Emergency Dispatch and Team Connect on isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let service: DatabaseService;
  let sender: string;
  let admin: Actor;
  let dispatcher: Actor;
  let otherDispatch: Actor;
  let classifier: Actor;
  let receiver: Receiver;
  let alternate: Receiver;
  let type: string;
  let requiredItem: string;
  let prior: Trip;
  let historyBefore: Awaited<ReturnType<typeof history>>;
  let historyAfter: Awaited<ReturnType<typeof history>>;
  let legacyBefore: Awaited<ReturnType<typeof legacyRows>>;

  async function insert(sql: string, values: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, values)).rows[0].id;
  }

  function query<T>(actor: Actor, sql: Prisma.Sql) {
    return service.transactionAs(actor, (tx) => tx.$queryRaw<T[]>(sql));
  }

  async function em(
    actor: Actor,
    name: keyof typeof emergency,
    ...values: unknown[]
  ) {
    const [row] = await query<{ value: string }>(
      actor,
      Prisma.sql`SELECT ${sqlCall('hospitalflow_emergency', name, emergency[name], values)} AS value`,
    );
    return row.value;
  }

  function read<T = Record<string, unknown>>(
    actor: Actor,
    name: keyof typeof emergency,
    ...values: unknown[]
  ) {
    return query<T>(
      actor,
      Prisma.sql`SELECT * FROM ${sqlCall('hospitalflow_emergency', name, emergency[name], values)}`,
    );
  }

  async function amb(
    actor: Actor,
    name: keyof typeof ambulance,
    ...values: unknown[]
  ) {
    const [row] = await query<{ value: string }>(
      actor,
      Prisma.sql`SELECT ${sqlCall('hospitalflow_ambulance', name, ambulance[name], values)} AS value`,
    );
    return row.value;
  }

  function newHospital(name: string) {
    return insert(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic test hospital','UTC') RETURNING id",
      [name],
    );
  }

  async function actor(h: string, role: string): Promise<Actor> {
    const subject = randomUUID();
    const profile = await insert(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic professional') RETURNING id",
      [subject],
    );
    const membership = await insert(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL'",
      [membership, role],
    );
    const staff = await insert(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [h, membership, code()],
    );
    return { id: subject, email: null, profile, membership, staff };
  }

  function history() {
    return owner
      .query<{ migration_name: string; checksum: string }>(
        `SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`,
      )
      .then((result) => result.rows);
  }

  function legacyRows() {
    return owner
      .query(
        `SELECT to_jsonb(m) mission,to_jsonb(ho) handover,to_jsonb(a) assignment,to_jsonb(e) encounter,to_jsonb(p) patient
      FROM hospitalflow_ambulance.missions m
      JOIN hospitalflow_ambulance.handovers ho ON ho.hospital_id=m.hospital_id AND ho.mission_id=m.id
      JOIN hospitalflow_ambulance.mission_assignments a ON a.hospital_id=m.hospital_id AND a.mission_id=m.id
      JOIN hospitalflow_ambulance.prehospital_encounters e ON e.hospital_id=m.hospital_id AND e.id=ho.encounter_id
      JOIN hospitalflow_care.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
      WHERE m.id=$1`,
        [prior.mission],
      )
      .then((result) => result.rows);
  }

  async function version(
    table:
      | 'cases'
      | 'incoming_cases'
      | 'missions'
      | 'vehicles'
      | 'specialist_requests',
    key: string,
  ) {
    const schema =
      table === 'missions' || table === 'vehicles'
        ? 'hospitalflow_ambulance'
        : 'hospitalflow_emergency';
    const result = await owner.query<{ version: number }>(
      `SELECT version FROM ${schema}.${table} WHERE id=$1`,
      [key],
    );
    return result.rows[0].version;
  }

  async function inspect(unit: Rig) {
    await amb(
      unit.driver,
      'record_inspection',
      sender,
      unit.shift,
      true,
      true,
      JSON.stringify({ [requiredItem]: 'PASS' }),
      await version('vehicles', unit.vehicle),
      randomUUID(),
    );
  }

  async function rig(ready = true): Promise<Rig> {
    const lead = await actor(sender, 'PARAMEDIC');
    const driver = await actor(sender, 'AMBULANCE_DRIVER');
    const vehicle = await amb(
      admin,
      'register_vehicle',
      sender,
      type,
      code(),
      'Synthetic vehicle',
      randomUUID(),
    );
    const crew = await amb(
      admin,
      'register_crew',
      sender,
      code(),
      'Synthetic crew',
      randomUUID(),
    );
    await amb(
      admin,
      'set_crew_member',
      sender,
      crew,
      driver.staff,
      'DRIVER',
      false,
      true,
      randomUUID(),
    );
    await amb(
      admin,
      'set_crew_member',
      sender,
      crew,
      lead.staff,
      'CLINICIAN',
      true,
      true,
      randomUUID(),
    );
    const shift = await amb(
      lead,
      'activate_shift',
      sender,
      vehicle,
      crew,
      0,
      randomUUID(),
    );
    const unit = { vehicle, shift, lead, driver };
    if (ready) {
      await inspect(unit);
      await amb(
        lead,
        'confirm_readiness',
        sender,
        shift,
        await version('vehicles', vehicle),
        randomUUID(),
      );
    }
    return unit;
  }

  async function advance(
    who: Actor,
    mission: string,
    phase: string,
    destination: string | null = null,
    reason: string | null = null,
  ) {
    return amb(
      who,
      'advance_mission',
      sender,
      mission,
      phase,
      reason,
      destination,
      await version('missions', mission),
      randomUUID(),
    );
  }

  async function newCase(retry = randomUUID(), reference = code()) {
    return em(dispatcher, 'register_case', sender, reference, 'NORMAL', retry);
  }

  async function trip(to: string, caseId?: string): Promise<Trip> {
    const unit = await rig();
    const mission = caseId
      ? await em(
          dispatcher,
          'assign_mission',
          sender,
          caseId,
          code(),
          unit.shift,
          await version('cases', caseId),
          randomUUID(),
        )
      : await amb(
          dispatcher,
          'assign_mission',
          sender,
          code(),
          unit.shift,
          randomUUID(),
        );
    await advance(unit.lead, mission, 'ACCEPTED');
    await advance(unit.driver, mission, 'EN_ROUTE_TO_SCENE');
    await advance(unit.driver, mission, 'AT_SCENE');
    const encounter = await amb(
      unit.lead,
      'register_encounter',
      sender,
      mission,
      null,
      await version('missions', mission),
      randomUUID(),
    );
    await amb(
      unit.lead,
      'record_care',
      sender,
      mission,
      'ASSESSMENT',
      (
        await owner.query<{ occurred: string }>(
          'SELECT hospitalflow_ambulance.utc_text(created_at) AS occurred FROM hospitalflow_ambulance.prehospital_encounters WHERE id=$1',
          [encounter],
        )
      ).rows[0].occurred,
      null,
      false,
      await version('missions', mission),
      randomUUID(),
    );
    const destination = await amb(
      unit.lead,
      'set_destination',
      sender,
      mission,
      to,
      await version('missions', mission),
      randomUUID(),
    );
    await advance(unit.lead, mission, 'PICKED_UP');
    await advance(unit.driver, mission, 'TRANSPORTING');
    return { mission, unit, destination, encounter };
  }

  async function submit(t: Trip) {
    await advance(t.unit.driver, t.mission, 'AT_HOSPITAL', t.destination);
    const handover = await amb(
      t.unit.lead,
      'prepare_handover',
      sender,
      t.mission,
      await version('missions', t.mission),
      randomUUID(),
    );
    await amb(
      t.unit.lead,
      'submit_handover',
      sender,
      t.mission,
      handover,
      await version('missions', t.mission),
      randomUUID(),
    );
    return handover;
  }

  async function setupReceiver(
    h: string,
    roomRequired = true,
    specialistRequired = false,
  ): Promise<Receiver> {
    const department = await insert(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic reception') RETURNING id",
      [h, code()],
    );
    const receiverAdmin = await actor(h, 'HOSPITAL_ADMIN');
    const doctor = await actor(h, 'EMERGENCY_DOCTOR');
    const nurse = await actor(h, 'EMERGENCY_NURSE');
    const unrelated = await actor(h, 'EMERGENCY_DOCTOR');
    for (const person of [doctor, nurse]) {
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [h, person.staff, department],
      );
    }
    const building = await insert(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [h, code()],
    );
    const floor = await insert(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [h, building],
    );
    async function createRoom(kind: string) {
      const key = await insert(
        'INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,$4) RETURNING id',
        [h, floor, code(), kind],
      );
      await owner.query(
        'INSERT INTO hospitalflow_org.room_assignments(hospital_id,department_id,room_id) VALUES($1,$2,$3)',
        [h, department, key],
      );
      return key;
    }
    const room = await createRoom('EMERGENCY_TREATMENT');
    const alternateRoom = await createRoom('ADMINISTRATIVE');
    await em(
      receiverAdmin,
      'configure_receiver',
      h,
      department,
      roomRequired ? 'EMERGENCY_TREATMENT' : null,
      specialistRequired,
      randomUUID(),
    );
    return {
      h,
      admin: receiverAdmin,
      doctor,
      nurse,
      unrelated,
      department,
      room,
      alternateRoom,
    };
  }

  async function offer(t: Trip, caseId: string, to: Receiver) {
    const incoming = await em(
      dispatcher,
      'offer_incoming',
      sender,
      caseId,
      t.mission,
      t.destination,
      await version('cases', caseId),
      await version('missions', t.mission),
      randomUUID(),
    );
    return { ...t, caseId, incoming, receiver: to };
  }

  async function approach(to = receiver, acknowledged = true) {
    const caseId = await newCase();
    const row = await offer(await trip(to.h, caseId), caseId, to);
    if (acknowledged)
      await em(
        to.doctor,
        'change_incoming',
        to.h,
        row.incoming,
        true,
        0,
        randomUUID(),
      );
    return row;
  }

  async function configureTeam(to: Receiver, withNurse = false) {
    const team = await em(
      to.admin,
      'configure_team',
      to.h,
      code(),
      randomUUID(),
    );
    await em(
      to.admin,
      'configure_member',
      to.h,
      team,
      to.doctor.staff,
      'PHYSICIAN',
      true,
      true,
      randomUUID(),
    );
    await em(
      to.doctor,
      'declare_availability',
      to.h,
      time(10 * 60_000),
      randomUUID(),
    );
    if (withNurse) {
      await em(
        to.admin,
        'configure_member',
        to.h,
        team,
        to.nurse.staff,
        'NURSE',
        true,
        true,
        randomUUID(),
      );
      await em(
        to.nurse,
        'declare_availability',
        to.h,
        time(10 * 60_000),
        randomUUID(),
      );
    }
    return team;
  }

  async function assignTeam(row: Arrival, team: string) {
    const { receiver: to, incoming } = row;
    return em(
      to.doctor,
      'assign_team',
      to.h,
      incoming,
      team,
      await version('incoming_cases', incoming),
      randomUUID(),
    );
  }

  async function bindDoctor(row: Arrival) {
    const { receiver: to, incoming } = row;
    await assignTeam(row, await configureTeam(to));
    await em(
      to.doctor,
      'acknowledge_team',
      to.h,
      incoming,
      await version('incoming_cases', incoming),
      randomUUID(),
    );
  }

  async function observe(row: Arrival, observation = 'OBSERVED') {
    return em(
      row.receiver.doctor,
      'observe_arrival',
      row.receiver.h,
      row.incoming,
      observation,
      await version('incoming_cases', row.incoming),
      randomUUID(),
    );
  }

  async function review(
    row: Arrival,
    revision = 1,
    action = 'REVIEWED',
    reason: string | null = null,
  ) {
    return em(
      row.receiver.doctor,
      'review_handover',
      row.receiver.h,
      row.incoming,
      action,
      reason,
      revision,
      await version('incoming_cases', row.incoming),
      randomUUID(),
    );
  }

  async function release(row: Arrival, room = false, team = true) {
    return em(
      row.receiver.doctor,
      'release_resources',
      row.receiver.h,
      row.incoming,
      room,
      team,
      await version('incoming_cases', row.incoming),
      randomUUID(),
    );
  }

  async function reviewable(to = receiver) {
    const row = await approach(to);
    await bindDoctor(row);
    await observe(row);
    await submit(row);
    await review(row);
    return row;
  }

  async function transfer(
    row: Arrival,
    revision = 1,
    key = randomUUID(),
    expected?: number,
  ) {
    return em(
      row.receiver.doctor,
      'accept_handover',
      row.receiver.h,
      row.incoming,
      revision,
      expected ?? (await version('incoming_cases', row.incoming)),
      key,
    );
  }

  beforeAll(async () => {
    const startedAt = performance.now();
    fixture = await startPostgres('hospitalflow_p0209_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    const config = await fixture.stageMigrations('ambulance');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    historyBefore = await history();
    sender = await newHospital('ED-SENDER');
    const receiverHospital = await newHospital('ED-RECEIVER');
    const alternateHospital = await newHospital('ED-ALTERNATE');
    admin = await actor(sender, 'HOSPITAL_ADMIN');
    dispatcher = await actor(sender, 'EMERGENCY_DISPATCHER');
    otherDispatch = await actor(sender, 'EMERGENCY_DISPATCHER');
    classifier = await actor(sender, 'EMERGENCY_DOCTOR');
    type = await amb(
      admin,
      'create_fleet_type',
      sender,
      'SYNTHETIC',
      'Synthetic type',
      randomUUID(),
    );
    requiredItem = await amb(
      admin,
      'create_requirement',
      sender,
      type,
      'FIXTURE_CHECK',
      'Synthetic requirement',
      true,
      randomUUID(),
    );
    prior = await trip(receiverHospital);
    await submit(prior);
    legacyBefore = await legacyRows();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    historyAfter = await history();
    receiver = await setupReceiver(receiverHospital);
    alternate = await setupReceiver(alternateHospital, false, true);
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1') {
      console.info(
        'P02.09 fixture setup: ' +
          Math.round(performance.now() - startedAt) +
          ' ms',
      );
    }
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('retains eight checksums and a real P02.08 pending handover through incremental and repeated deployment', async () => {
    expect(historyBefore).toHaveLength(8);
    expect(historyAfter.slice(0, 8)).toEqual(historyBefore);
    expect(historyAfter[8]?.migration_name).toBe(emergencyMigration);
    expect(historyAfter[9]?.migration_name).toBe(cleaningMigration);
    expect(historyAfter[10]?.migration_name).toBe(transportMigration);
    expect(historyAfter[11]?.migration_name).toBe(equipmentMigration);
    expect(historyAfter[12]?.migration_name).toBe(laboratoryMigration);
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
    expect(historyAfter[30]?.migration_name).toBe(emergencyDispatchMigration);
    expect(historyAfter[31]?.migration_name).toBe(emergencyTeamMigration);
    expect(historyAfter[32]?.migration_name).toBe(emergencyHandoverMigration);
    expect(await legacyRows()).toEqual(legacyBefore);
    expect(legacyBefore[0].mission.status).toBe('HANDOVER_PENDING');
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(await history()).toEqual(historyAfter);
    expect(await legacyRows()).toEqual(legacyBefore);
  });

  it('matches the deployed Prisma schema and uses PostgreSQL constraints for protected resources', async () => {
    const diff = await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
    expect(diff.stdout).toMatch(/no difference/i);
    const catalog =
      await owner.query(`SELECT c.relname,c.relrowsecurity,p.polpermissive,pg_get_expr(p.polqual,p.polrelid) USING_EXPR,
        pg_get_expr(p.polwithcheck,p.polrelid) check_expr
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_policy p ON p.polrelid=c.oid
      WHERE n.nspname='hospitalflow_emergency' AND p.polname='emergency_runtime_deny'`);
    expect(catalog.rows).toHaveLength(25);
    expect(
      catalog.rows.every(
        (r) =>
          r.relrowsecurity &&
          !r.polpermissive &&
          r.using_expr === 'false' &&
          r.check_expr === 'false',
      ),
    ).toBe(true);
    const indexes = await owner.query<{
      indexname: string;
    }>(`SELECT indexname FROM pg_indexes
      WHERE schemaname='hospitalflow_emergency' AND indexdef LIKE 'CREATE UNIQUE INDEX% WHERE %'`);
    expect(indexes.rows.map((r) => r.indexname).sort()).toEqual([
      'assigned_members_exclusive_staff',
      'handover_reviews_one_clarification',
      'room_reservations_open_case',
      'room_reservations_open_room',
      'specialist_requests_open_kind',
      'team_assignments_open_case',
      'team_assignments_open_team',
      'team_members_active_staff',
    ]);
  });

  it('limits runtime to contextual definer entry points and denies raw rows, helpers, and audit tampering', async () => {
    const grants = await owner.query<{
      name: string;
      definer: boolean;
      config: string[];
    }>(
      `SELECT p.proname name,p.prosecdef definer,p.proconfig config
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_emergency' AND has_function_privilege($1,p.oid,'EXECUTE')`,
      [roles.runtime],
    );
    expect(grants.rows.map((r) => r.name).sort()).toEqual(
      [
        ...Object.keys(emergency),
        'acknowledge_dispatch_message',
        'available_dispatch_resources',
        'cancel_dispatch_mission',
        'dispatch_read_mission',
        'list_dispatch_cases',
        'list_dispatch_events',
        'list_dispatch_locations',
        'list_dispatch_missions',
        'read_dispatch_case',
        'read_dispatch_grant',
        'revoke_dispatch_grant',
        'acknowledge_receiving_message',
        'list_receiving_assignments',
        'list_receiving_cases',
        'list_receiving_history',
        'list_receiving_members',
        'list_receiving_personnel',
        'list_receiving_handovers',
        'read_receiving_handover',
        'list_receiving_handover_revisions',
        'list_receiving_handover_reviews',
        'list_receiving_reservations',
        'list_receiving_resources',
        'read_receiving_case',
        'release_receiving_resources',
        'reserve_receiving_room',
      ].sort(),
    );
    expect(
      grants.rows.every(
        (r) =>
          r.definer && r.config.includes('search_path=pg_catalog, pg_temp'),
      ),
    ).toBe(true);
    const catalog = await runtime.query(
      'SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
    );
    expect(catalog.rows[0]).toMatchObject({
      current_user: roles.runtime,
      rolsuper: false,
      rolbypassrls: false,
    });
    for (const stmt of [
      'SELECT * FROM hospitalflow_emergency.responsibility_transfers',
      'DELETE FROM hospitalflow_emergency.handover_reviews',
      "UPDATE hospitalflow_emergency.incoming_cases SET sharing_scope='ALL'",
      'SELECT hospitalflow_emergency.sender_gate(NULL,true)',
      'DELETE FROM hospitalflow_workflow.workflow_events',
      'UPDATE hospitalflow_workflow.outbox SET published_at=CURRENT_TIMESTAMP',
      'SELECT * FROM hospitalflow_ambulance.gps_samples',
    ])
      await expect(runtime.query(stmt)).rejects.toThrow(denied);
    await expect(
      runtime.query(
        'SELECT * FROM hospitalflow_emergency.dispatch_cases(NULL,true,10)',
      ),
    ).rejects.toThrow(denied);
    const anon = await fixture.connect(roles.anon);
    await expect(
      anon.query(
        'SELECT * FROM hospitalflow_emergency.dispatch_cases(NULL,true,10)',
      ),
    ).rejects.toThrow(denied);
  });

  it('registers unknown incidents, tolerates idempotent duplicates, and separates priority from clinician attestation', async () => {
    const retryKey = randomUUID();
    const reference = code();
    const [caseId, same] = await Promise.all([
      newCase(retryKey, reference),
      newCase(retryKey, reference),
    ]);
    expect(same).toBe(caseId);
    await expect(newCase(retryKey, code())).rejects.toThrow(duplicate);
    await expect(newCase(randomUUID(), reference)).rejects.toThrow(duplicate);
    expect(
      await read(dispatcher, 'read_incident', sender, caseId),
    ).toMatchObject([{ source: 'UNKNOWN', latitude: null, description: null }]);
    await expect(
      em(
        dispatcher,
        'record_location',
        sender,
        caseId,
        'REPORT',
        91,
        0,
        null,
        null,
        0,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await em(
      dispatcher,
      'record_location',
      sender,
      caseId,
      'REPORT',
      null,
      null,
      null,
      'Synthetic address',
      0,
      randomUUID(),
    );
    const verified = await em(
      dispatcher,
      'record_location',
      sender,
      caseId,
      'DISPATCH_VERIFICATION',
      42.1,
      20.7,
      12,
      null,
      1,
      randomUUID(),
    );
    expect(
      await read(dispatcher, 'read_incident', sender, caseId),
    ).toMatchObject([
      { location_id: verified, revision: 2, source: 'DISPATCH_VERIFICATION' },
    ]);
    await expect(
      em(
        dispatcher,
        'manage_case',
        sender,
        caseId,
        'URGENT',
        classifier.staff,
        1,
        randomUUID(),
      ),
    ).rejects.toThrow(conflict);
    await em(
      dispatcher,
      'manage_case',
      sender,
      caseId,
      'URGENT',
      classifier.staff,
      2,
      randomUUID(),
    );
    await expect(
      em(
        dispatcher,
        'record_classification',
        sender,
        caseId,
        'HUMAN_ASSESSMENT_RECORDED',
        3,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await em(
      classifier,
      'record_classification',
      sender,
      caseId,
      'HUMAN_ASSESSMENT_RECORDED',
      3,
      randomUUID(),
    );
    await em(
      classifier,
      'record_classification',
      sender,
      caseId,
      'UNKNOWN',
      4,
      randomUUID(),
    );
    expect(await read(dispatcher, 'dispatch_cases', sender, true, 20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          case_id: caseId,
          priority: 'URGENT',
          status: 'REPORTED',
          version: 5,
        }),
      ]),
    );
    await expect(
      read(otherDispatch, 'read_incident', sender, caseId),
    ).rejects.toThrow(denied);
    expect(await read(dispatcher, 'case_progress', sender, caseId)).toEqual([]);
  });

  it('revalidates available resources and serializes concurrent assignment of the same P02.08 shift', async () => {
    const unavailable = await rig(false);
    const available = await rig();
    const owned = await read(
      dispatcher,
      'available_ambulances',
      sender,
      null,
      100,
    );
    expect(owned).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ shift_id: available.shift }),
      ]),
    );
    expect(owned).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ shift_id: unavailable.shift }),
      ]),
    );
    await expect(
      read(dispatcher, 'available_ambulances', receiver.h, null, 100),
    ).rejects.toThrow(denied);
    const [a, b] = await Promise.all([newCase(), newCase()]);
    await expect(
      em(
        dispatcher,
        'assign_mission',
        sender,
        a,
        code(),
        unavailable.shift,
        0,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    const results = await Promise.allSettled(
      [a, b].map((caseId) =>
        em(
          dispatcher,
          'assign_mission',
          sender,
          caseId,
          code(),
          available.shift,
          0,
          randomUUID(),
        ),
      ),
    );
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const result = results.find((x) => x.status === 'rejected');
    expect(String(result?.reason)).toMatch(invalid);
    const reservations = await owner.query(
      'SELECT id FROM hospitalflow_ambulance.mission_assignments WHERE vehicle_id=$1 AND ended_at IS NULL',
      [available.vehicle],
    );
    expect(reservations.rowCount).toBe(1);
  });

  it('preserves assignment rejection, explicit reassignment and support without restarting active response', async () => {
    const caseId = await newCase();
    const original = await rig();
    const next = await rig();
    const m = await em(
      dispatcher,
      'assign_mission',
      sender,
      caseId,
      code(),
      original.shift,
      0,
      randomUUID(),
    );
    await advance(original.lead, m, 'DECLINED', null, 'CREW_UNAVAILABLE');
    expect(
      await read(dispatcher, 'case_progress', sender, caseId),
    ).toMatchObject([{ status: 'DECLINED' }]);
    await em(
      dispatcher,
      'reassign_mission',
      sender,
      caseId,
      m,
      next.shift,
      await version('missions', m),
      1,
      randomUUID(),
    );
    await advance(next.lead, m, 'ACCEPTED');
    await expect(
      em(
        dispatcher,
        'reassign_mission',
        sender,
        caseId,
        m,
        original.shift,
        await version('missions', m),
        2,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    const support = await em(
      dispatcher,
      'coordinate_support',
      sender,
      caseId,
      m,
      'AMBULANCE',
      false,
      2,
      await version('missions', m),
      randomUUID(),
    );
    await expect(
      em(
        dispatcher,
        'coordinate_support',
        sender,
        caseId,
        m,
        'AMBULANCE',
        false,
        3,
        await version('missions', m),
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    expect(
      await read(dispatcher, 'case_progress', sender, caseId),
    ).toMatchObject([{ status: 'ACCEPTED', open_support: 1 }]);
    expect(
      await em(
        dispatcher,
        'coordinate_support',
        sender,
        caseId,
        m,
        'AMBULANCE',
        true,
        3,
        await version('missions', m),
        randomUUID(),
      ),
    ).toBe(support);
    expect(await read(dispatcher, 'case_timeline', sender, caseId, 30)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event_type: 'ambulance.mission.declined' }),
        expect.objectContaining({ event_type: 'emergency.mission.reassigned' }),
      ]),
    );
  });

  it('protects offer and grant scope, removes access after revocation, and denies tenant-wide reads', async () => {
    const row = await approach(receiver, false);
    const { incoming, caseId, mission, destination } = row;
    await expect(
      read(receiver.doctor, 'track_incoming', receiver.h, incoming),
    ).rejects.toThrow(denied);
    await expect(
      read(alternate.doctor, 'receiving_dashboard', receiver.h, true, 20),
    ).rejects.toThrow(denied);
    await expect(
      em(
        otherDispatch,
        'offer_incoming',
        sender,
        caseId,
        mission,
        destination,
        2,
        await version('missions', mission),
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      em(
        dispatcher,
        'offer_incoming',
        sender,
        caseId,
        mission,
        randomUUID(),
        2,
        await version('missions', mission),
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      em(
        dispatcher,
        'offer_incoming',
        sender,
        caseId,
        mission,
        destination,
        2,
        await version('missions', mission),
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    await em(
      receiver.doctor,
      'change_incoming',
      receiver.h,
      incoming,
      true,
      0,
      randomUUID(),
    );
    await read(receiver.doctor, 'track_incoming', receiver.h, incoming);
    await expect(
      read(receiver.unrelated, 'track_incoming', receiver.h, incoming),
    ).rejects.toThrow(denied);
    await expect(
      read(receiver.doctor, 'prehospital_projection', receiver.h, incoming),
    ).rejects.toThrow(denied);
    await em(dispatcher, 'revoke_sharing', sender, incoming, 1, randomUUID());
    await expect(
      read(receiver.doctor, 'track_incoming', receiver.h, incoming),
    ).rejects.toThrow(denied);
    expect(
      await read(receiver.doctor, 'receiving_dashboard', receiver.h, false, 30),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ incoming_id: incoming, status: 'REVOKED' }),
      ]),
    );
  });

  it('serializes destination replacement against review and drops the old ETA and sharing scope', async () => {
    const row = await approach();
    await bindDoctor(row);
    const { mission, unit, caseId, destination, incoming } = row;
    await amb(
      unit.lead,
      'set_eta',
      sender,
      mission,
      destination,
      time(10 * 60_000),
      30,
      await version('missions', mission),
      randomUUID(),
    );
    expect(
      await read(receiver.doctor, 'track_incoming', receiver.h, incoming),
    ).toMatchObject([
      {
        estimated_arrival: expect.any(String),
        estimate_source: 'CREW_ESTIMATE',
        uncertainty_seconds: 30,
      },
    ]);
    const missionVersion = await version('missions', mission);
    const incomingVersion = await version('incoming_cases', incoming);
    const [change, reviewResult] = await Promise.allSettled([
      amb(
        unit.lead,
        'set_destination',
        sender,
        mission,
        alternate.h,
        missionVersion,
        randomUUID(),
      ),
      em(
        receiver.doctor,
        'review_handover',
        receiver.h,
        incoming,
        'REVIEWED',
        null,
        1,
        incomingVersion,
        randomUUID(),
      ),
    ]);
    expect(change.status).toBe('fulfilled');
    expect(reviewResult.status).toBe('rejected');
    if (change.status !== 'fulfilled')
      throw new Error('Destination change failed');
    await expect(
      read(receiver.doctor, 'track_incoming', receiver.h, incoming),
    ).rejects.toThrow(denied);
    const second = await offer(
      { ...row, destination: change.value },
      caseId,
      alternate,
    );
    await em(
      alternate.doctor,
      'change_incoming',
      alternate.h,
      second.incoming,
      true,
      0,
      randomUUID(),
    );
    expect(
      await read(
        alternate.doctor,
        'track_incoming',
        alternate.h,
        second.incoming,
      ),
    ).toMatchObject([{ estimated_arrival: null }]);
    expect(
      (
        await owner.query(
          'SELECT released_at FROM hospitalflow_emergency.team_assignments WHERE incoming_id=$1',
          [incoming],
        )
      ).rows[0].released_at,
    ).not.toBeNull();
  });

  it('rechecks revoked membership, including repeatable-read snapshots and pooled verified identities', async () => {
    const row = await approach(receiver, false);
    const person = await actor(receiver.h, 'EMERGENCY_DOCTOR');
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
      [receiver.h, person.staff, receiver.department],
    );
    await em(
      person,
      'change_incoming',
      receiver.h,
      row.incoming,
      true,
      0,
      randomUUID(),
    );
    await read(person, 'track_incoming', receiver.h, row.incoming);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [person.membership],
    );
    await expect(
      read(person, 'track_incoming', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
    await expect(
      read(otherDispatch, 'track_incoming', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
    const serial = await approach();
    await read(receiver.doctor, 'track_incoming', receiver.h, serial.incoming);
    await service
      .transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`;
        await tx.$queryRaw`SELECT set_config('hospitalflow.auth_user_id', ${receiver.doctor.id}, true)`;
        await em(
          dispatcher,
          'revoke_sharing',
          sender,
          serial.incoming,
          1,
          randomUUID(),
        );
        await tx.$queryRaw(
          Prisma.sql`SELECT * FROM ${sqlCall('hospitalflow_emergency', 'track_incoming', emergency.track_incoming, [receiver.h, serial.incoming])}`,
        );
      })
      .then(
        () => {
          throw new Error('Read after revocation was accepted');
        },
        (error) => {
          expect(String(error)).toMatch(conflict);
        },
      );
    await expect(
      read(receiver.doctor, 'track_incoming', receiver.h, serial.incoming),
    ).rejects.toThrow(denied);
  });

  it('projects stale and fresh position without distance and separates pre-alert creation, receipt, acknowledgment and arrival', async () => {
    const row = await approach();
    const { incoming, unit, mission, destination } = row;
    await amb(
      unit.driver,
      'publish_position',
      sender,
      mission,
      42,
      20,
      80,
      time(-120_000),
      randomUUID(),
    );
    expect(
      await read(receiver.doctor, 'track_incoming', receiver.h, incoming),
    ).toMatchObject([
      {
        stale: true,
        signal_source: 'CREW_DEVICE',
        accuracy_m: 80,
        estimated_arrival: null,
      },
    ]);
    const pre = await amb(
      unit.lead,
      'submit_prearrival',
      sender,
      mission,
      destination,
      'PRE_ARRIVAL',
      await version('missions', mission),
      randomUUID(),
    );
    await amb(
      unit.driver,
      'publish_position',
      sender,
      mission,
      42,
      20,
      80,
      time(-500),
      randomUUID(),
    );
    const near = await amb(
      unit.lead,
      'submit_prearrival',
      sender,
      mission,
      destination,
      'NEARBY',
      await version('missions', mission),
      randomUUID(),
    );
    expect(
      await read(receiver.doctor, 'incoming_alerts', receiver.h, incoming),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          report_id: pre,
          kind: 'PRE_ARRIVAL',
          received_at: null,
        }),
        expect.objectContaining({
          report_id: near,
          kind: 'NEARBY',
          acknowledged_at: null,
        }),
      ]),
    );
    const key = randomUUID();
    const receive = () =>
      em(
        receiver.doctor,
        'process_alert',
        receiver.h,
        incoming,
        near,
        false,
        1,
        key,
      );
    const receipt = await receive();
    expect(await receive()).toBe(receipt);
    expect(
      await em(
        receiver.doctor,
        'process_alert',
        receiver.h,
        incoming,
        near,
        true,
        2,
        randomUUID(),
      ),
    ).toBe(receipt);
    expect(
      await read(receiver.doctor, 'incoming_progress', receiver.h, incoming),
    ).toMatchObject([
      {
        mission_phase: 'TRANSPORTING',
        arrival: null,
        ready: false,
      },
    ]);
    const event = await owner.query(
      `SELECT published_at FROM hospitalflow_workflow.outbox WHERE payload->>'resourceId'=$1`,
      [near],
    );
    expect(event.rows.length).toBeGreaterThan(0);
    expect(event.rows.every((r) => r.published_at === null)).toBe(true);
  });

  it('requires configured and available members, explicit acknowledgment and per-case exclusivity', async () => {
    const [first, second] = await Promise.all([approach(), approach()]);
    const team = await em(
      receiver.admin,
      'configure_team',
      receiver.h,
      code(),
      randomUUID(),
    );
    await expect(
      em(
        receiver.admin,
        'configure_member',
        receiver.h,
        team,
        receiver.unrelated.staff,
        'PHYSICIAN',
        true,
        true,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      em(
        receiver.admin,
        'configure_member',
        receiver.h,
        team,
        receiver.nurse.staff,
        'PHYSICIAN',
        true,
        true,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await em(
      receiver.admin,
      'configure_member',
      receiver.h,
      team,
      receiver.doctor.staff,
      'PHYSICIAN',
      true,
      true,
      randomUUID(),
    );
    await em(
      receiver.doctor,
      'declare_availability',
      receiver.h,
      null,
      randomUUID(),
    );
    await expect(assignTeam(first, team)).rejects.toThrow(invalid);
    await em(
      receiver.doctor,
      'declare_availability',
      receiver.h,
      time(600_000),
      randomUUID(),
    );
    const foreign = await configureTeam(alternate);
    await expect(assignTeam(first, foreign)).rejects.toThrow(denied);
    const results = await Promise.allSettled([
      assignTeam(first, team),
      assignTeam(second, team),
    ]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(results.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(duplicate);
    const row = results[0].status === 'fulfilled' ? first : second;
    expect(
      await read(
        receiver.doctor,
        'incoming_progress',
        receiver.h,
        row.incoming,
      ),
    ).toMatchObject([{ ready: false }]);
    await expect(
      read(receiver.doctor, 'prehospital_projection', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
    await em(
      receiver.doctor,
      'acknowledge_team',
      receiver.h,
      row.incoming,
      2,
      randomUUID(),
    );
    expect(
      await read(
        receiver.doctor,
        'prehospital_projection',
        receiver.h,
        row.incoming,
      ),
    ).toMatchObject([
      {
        care_evidence: [{ kind: 'ASSESSMENT', occurredAt: expect.any(String) }],
        handover_revision: null,
      },
    ]);
    const ownMemberships = (target: string | null) => query(
      receiver.doctor,
      Prisma.sql`SELECT hospital_id, membership_id FROM hospitalflow_iam.own_active_hospital_memberships(${target}::uuid)`,
    );
    await expect(ownMemberships(null)).resolves.toEqual([
      { hospital_id: receiver.h, membership_id: receiver.doctor.membership },
    ]);
    await expect(ownMemberships(sender)).resolves.toEqual([]);
    const ordinaryPermission = (target: string) => query(
      receiver.doctor,
      Prisma.sql`SELECT hospitalflow_iam.has_hospital_permission(${target}::uuid,'emergency.incoming.read') AS allowed`,
    );
    await expect(ordinaryPermission(receiver.h)).resolves.toEqual([{ allowed: true }]);
    await expect(ordinaryPermission(sender)).resolves.toEqual([{ allowed: false }]);
    await expect(
      read(receiver.nurse, 'prehospital_projection', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
    await release(row);
    await expect(ownMemberships(receiver.h)).resolves.toEqual([
      { hospital_id: receiver.h, membership_id: receiver.doctor.membership },
    ]);
    await expect(ownMemberships(sender)).resolves.toEqual([]);
    await expect(
      read(receiver.doctor, 'prehospital_projection', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
  });

  it('reserves only eligible rooms, disallows concurrent conflicts, and releases without changing beds', async () => {
    const [first, second] = await Promise.all([approach(), approach()]);
    const reserve = (row: Arrival, room: string, expected = 1) =>
      em(
        receiver.doctor,
        'reserve_room',
        receiver.h,
        row.incoming,
        room,
        expected,
        randomUUID(),
      );
    const org = await owner.query<{ floor_id: string }>(
      'SELECT floor_id FROM hospitalflow_org.rooms WHERE id=$1',
      [receiver.room],
    );
    const inpatient = await insert(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'INPATIENT') RETURNING id",
      [receiver.h, org.rows[0].floor_id, code()],
    );
    const bed = await insert(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [receiver.h, inpatient, code()],
    );
    const patient = await insert(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [receiver.h, code()],
    );
    const episode = await insert(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [receiver.h, patient, receiver.doctor.staff, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [episode],
    );
    const location = await insert(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,room_id,bed_id) VALUES($1,$2,$3,$4) RETURNING id',
      [receiver.h, episode, inpatient, bed],
    );
    const occupants = () =>
      owner
        .query(
          'SELECT encounter_id,bed_id,ended_at FROM hospitalflow_care.encounter_locations WHERE id=$1',
          [location],
        )
        .then((r) => r.rows);
    const beds = await owner.query(
      'SELECT to_jsonb(b) FROM hospitalflow_org.beds b WHERE hospital_id=$1',
      [receiver.h],
    );
    await expect(reserve(first, alternate.room)).rejects.toThrow(invalid);
    await expect(reserve(first, receiver.alternateRoom)).rejects.toThrow(
      invalid,
    );
    const outcome = await Promise.allSettled([
      reserve(first, receiver.room),
      reserve(second, receiver.room),
    ]);
    expect(outcome.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(outcome.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(duplicate);
    const [winner, other] =
      outcome[0].status === 'fulfilled' ? [first, second] : [second, first];
    await release(winner, true, false);
    await reserve(other, receiver.room);
    expect(
      (
        await owner.query(
          'SELECT to_jsonb(b) FROM hospitalflow_org.beds b WHERE hospital_id=$1',
          [receiver.h],
        )
      ).rows,
    ).toEqual(beds.rows);
    await release(other, true, false);
    expect(await occupants()).toEqual([
      { encounter_id: episode, bed_id: bed, ended_at: null },
    ]);
  });

  it('blocks internal transport pickup while an independently authorized emergency room reservation is active', async () => {
    const to = await setupReceiver(await newHospital('TRANSPORT-EMERGENCY'));
    const row = await approach(to);
    const reservation = await em(
      to.doctor,
      'reserve_room',
      to.h,
      row.incoming,
      to.room,
      1,
      randomUUID(),
    );
    const source = await actor(to.h, 'NURSE');
    const coordinator = await actor(to.h, 'TRANSPORT_COORDINATOR');
    const worker = await actor(to.h, 'TRANSPORT_STAFF');
    for (const person of [source, coordinator, worker]) {
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [to.h, person.staff, to.department],
      );
    }
    const patient = await insert(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [to.h, code()],
    );
    const episode = await insert(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [to.h, patient, source.staff, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [episode],
    );
    const location = await insert(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id) VALUES($1,$2,$3,$4) RETURNING id',
      [to.h, episode, to.department, to.alternateRoom],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
      [to.h, episode, source.staff],
    );
    async function transport(
      person: Actor,
      operation: string,
      signature: string,
      ...args: unknown[]
    ) {
      const [answer] = await query<{ value: string }>(
        person,
        Prisma.sql`SELECT ${sqlCall('hospitalflow_transport', operation, signature, args)} AS value`,
      );
      return answer.value;
    }
    const mode = await transport(
      to.admin,
      'configure_mode',
      'uuid,hospitalflow_transport.mode_code,boolean,integer,uuid',
      to.h,
      'WALKING_ASSISTANCE',
      true,
      0,
      randomUUID(),
    );
    const request = await transport(
      source,
      'create_request',
      'uuid,uuid,uuid,uuid,uuid,uuid,uuid,hospitalflow_transport.transport_kind,hospitalflow_transport.purpose,timestamptz,uuid',
      to.h,
      patient,
      episode,
      location,
      to.room,
      null,
      mode,
      'TEMPORARY',
      'EXAMINATION',
      null,
      randomUUID(),
    );
    const assignment = await transport(
      coordinator,
      'assign_task',
      'uuid,uuid,uuid,boolean,integer,uuid',
      to.h,
      request,
      worker.staff,
      false,
      0,
      randomUUID(),
    );
    await transport(
      worker,
      'respond_assignment',
      'uuid,uuid,uuid,boolean,integer,uuid',
      to.h,
      request,
      assignment,
      true,
      1,
      randomUUID(),
    );
    const plan = await insert(
      'SELECT id FROM hospitalflow_transport.plans WHERE request_id=$1',
      [request],
    );
    const retryKey = randomUUID();
    const pickup = () =>
      transport(
        source,
        'confirm_pickup',
        'uuid,uuid,uuid,integer,uuid',
        to.h,
        request,
        plan,
        2,
        retryKey,
      );
    await expect(pickup()).rejects.toThrow(
      /destination is reserved by emergency coordination/i,
    );
    expect(
      (
        await owner.query(
          'SELECT released_at FROM hospitalflow_emergency.room_reservations WHERE id=$1',
          [reservation],
        )
      ).rows,
    ).toEqual([{ released_at: null }]);
    await release(row, true, false);
    await expect(pickup()).resolves.toEqual(expect.any(String));
    expect(
      (
        await owner.query(
          'SELECT phase FROM hospitalflow_transport.requests WHERE request_id=$1',
          [request],
        )
      ).rows,
    ).toEqual([{ phase: 'PICKUP_CONFIRMED' }]);
  });

  it('records failed and successful preparations separately and invalidates readiness when staff availability changes', async () => {
    const row = await approach();
    const { incoming } = row;
    await bindDoctor(row);
    const call = async (
      name: 'confirm_readiness' | 'observe_arrival',
      ...args: unknown[]
    ) =>
      em(
        receiver.doctor,
        name,
        receiver.h,
        incoming,
        ...args,
        await version('incoming_cases', incoming),
        randomUUID(),
      );
    await expect(call('confirm_readiness')).rejects.toThrow(invalid);
    const room = await em(
      receiver.admin,
      'configure_preparation',
      receiver.h,
      code(),
      'ROOM',
      true,
      randomUUID(),
    );
    const equipment = await em(
      receiver.admin,
      'configure_preparation',
      receiver.h,
      code(),
      'EQUIPMENT',
      true,
      randomUUID(),
    );
    await em(
      receiver.doctor,
      'reserve_room',
      receiver.h,
      incoming,
      receiver.room,
      await version('incoming_cases', incoming),
      randomUUID(),
    );
    const assign = async (definition: string) =>
      em(
        receiver.doctor,
        'assign_preparation',
        receiver.h,
        incoming,
        definition,
        receiver.doctor.staff,
        await version('incoming_cases', incoming),
        randomUUID(),
      );
    const result = async (
      paper: string,
      status: string,
      who = receiver.doctor,
    ) =>
      em(
        who,
        'record_preparation',
        receiver.h,
        incoming,
        paper,
        status,
        await version('incoming_cases', incoming),
        randomUUID(),
      );
    const roomCheck = await assign(room);
    await expect(result(roomCheck, 'PASS', receiver.nurse)).rejects.toThrow(
      denied,
    );
    await result(roomCheck, 'PASS');
    await result(await assign(equipment), 'FAILED');
    await expect(call('confirm_readiness')).rejects.toThrow(invalid);
    const arrival = await call('observe_arrival', 'OBSERVED');
    expect(
      (
        await owner.query(
          'SELECT declared_phase,ready_at_observation FROM hospitalflow_emergency.arrival_observations WHERE id=$1',
          [arrival],
        )
      ).rows,
    ).toEqual([
      { declared_phase: 'TRANSPORTING', ready_at_observation: false },
    ]);
    await result(await assign(equipment), 'PASS');
    const expected = await version('incoming_cases', incoming);
    const readiness = await Promise.allSettled([
      em(
        receiver.doctor,
        'confirm_readiness',
        receiver.h,
        incoming,
        expected,
        randomUUID(),
      ),
      em(
        receiver.doctor,
        'confirm_readiness',
        receiver.h,
        incoming,
        expected,
        randomUUID(),
      ),
    ]);
    expect(readiness.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(readiness.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(conflict);
    expect(
      await read(receiver.doctor, 'incoming_progress', receiver.h, incoming),
    ).toMatchObject([{ ready: true, arrival: 'OBSERVED' }]);
    await em(
      receiver.doctor,
      'declare_availability',
      receiver.h,
      null,
      randomUUID(),
    );
    expect(
      await read(receiver.doctor, 'incoming_progress', receiver.h, incoming),
    ).toMatchObject([{ ready: false, arrival: 'OBSERVED' }]);
    await release(row, true, true);
  });

  it('tracks specialist requests, qualification, assignment and confirmation independently of notification', async () => {
    const row = await approach(alternate);
    const { h, doctor, nurse, admin: localAdmin } = alternate;
    const { incoming } = row;
    await bindDoctor(row);
    const skill = await insert(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,$2,'Synthetic specialization') RETURNING id",
      [h, code()],
    );
    const ready = async () =>
      em(
        doctor,
        'confirm_readiness',
        h,
        incoming,
        await version('incoming_cases', incoming),
        randomUUID(),
      );
    await expect(ready()).rejects.toThrow(invalid);
    const request = await em(
      doctor,
      'request_specialist',
      h,
      incoming,
      skill,
      await version('incoming_cases', incoming),
      randomUUID(),
    );
    await expect(
      em(
        localAdmin,
        'request_specialist',
        h,
        incoming,
        skill,
        await version('incoming_cases', incoming),
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      em(
        doctor,
        'request_specialist',
        h,
        incoming,
        skill,
        await version('incoming_cases', incoming),
        randomUUID(),
      ),
    ).rejects.toThrow(duplicate);
    await expect(ready()).rejects.toThrow(invalid);
    await expect(
      em(
        doctor,
        'change_specialist',
        h,
        incoming,
        request,
        'ASSIGNED',
        nurse.staff,
        0,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
      [h, nurse.staff, skill],
    );
    await em(
      doctor,
      'change_specialist',
      h,
      incoming,
      request,
      'ASSIGNED',
      nurse.staff,
      0,
      randomUUID(),
    );
    await expect(ready()).rejects.toThrow(invalid);
    await expect(
      em(
        doctor,
        'change_specialist',
        h,
        incoming,
        request,
        'ACCEPTED',
        null,
        1,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await em(
      nurse,
      'change_specialist',
      h,
      incoming,
      request,
      'ACCEPTED',
      null,
      1,
      randomUUID(),
    );
    await ready();
    expect(await read(doctor, 'incoming_progress', h, incoming)).toMatchObject([
      { ready: true },
    ]);
    await em(
      nurse,
      'change_specialist',
      h,
      incoming,
      request,
      'RESOLVED',
      null,
      2,
      randomUUID(),
    );
    expect(await read(doctor, 'incoming_progress', h, incoming)).toMatchObject([
      { ready: false },
    ]);
    await ready();
    await release(row);
  });

  it('deduplicates protected coordination messages and records a human acknowledgment in the addressed context', async () => {
    const row = await approach();
    const { caseId, mission, incoming, unit } = row;
    await bindDoctor(row);
    const key = randomUUID(),
      v = await version('missions', mission);
    const post = () =>
      em(
        unit.lead,
        'send_message',
        sender,
        caseId,
        mission,
        incoming,
        'CREW',
        'RECEIVING',
        'STATUS_REQUESTED',
        v,
        key,
      );
    const message = await post();
    expect(await post()).toBe(message);
    await expect(
      em(otherDispatch, 'acknowledge_message', sender, message, randomUUID()),
    ).rejects.toThrow(denied);
    expect(
      await read(
        receiver.doctor,
        'read_messages',
        receiver.h,
        caseId,
        mission,
        incoming,
        'RECEIVING',
        10,
      ),
    ).toMatchObject([
      {
        message_id: message,
        kind: 'STATUS_REQUESTED',
        acknowledged_at: null,
      },
    ]);
    await em(
      receiver.doctor,
      'acknowledge_message',
      receiver.h,
      message,
      randomUUID(),
    );
    expect(
      await read(
        unit.lead,
        'read_messages',
        sender,
        caseId,
        mission,
        incoming,
        'CREW',
        10,
      ),
    ).toMatchObject([
      {
        message_id: message,
        acknowledged_at: expect.any(String),
      },
    ]);
    await release(row);
    await expect(
      read(
        receiver.doctor,
        'read_messages',
        receiver.h,
        caseId,
        mission,
        incoming,
        'RECEIVING',
        10,
      ),
    ).rejects.toThrow(denied);
  });

  it('P02.11 projects one emergency message into the receiving inbox only while the exact sharing grant is active', async () => {
    const grant = await approach();
    await bindDoctor(grant);
    const worker = await fixture.connect(roles.notificationWorker);
    const revoker = await fixture.connect(roles.runtime);
    try {
      await query(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_worker(${sender}::uuid,true,0,${randomUUID()}::uuid)`,
      );
      await query(
        receiver.admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_worker(${receiver.h}::uuid,true,0,${randomUUID()}::uuid)`,
      );
      const contract = await insert(
        "SELECT id FROM hospitalflow_communication.event_contracts WHERE event_type='emergency.communication.recorded'",
      );
      const [{ id: template }] = await query<{ id: string }>(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_template(
        ${sender}::uuid,'EMERGENCY_NOTICE','UPDATE_AVAILABLE','SQ',0,${randomUUID()}::uuid) AS id`,
      );
      const [{ id: policy }] = await query<{ id: string }>(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_policy(
        ${sender}::uuid,${contract}::uuid,${randomUUID()}::uuid) AS id`,
      );
      await expect(
        query(
          admin,
          Prisma.sql`SELECT hospitalflow_communication.publish_policy(${sender}::uuid,${policy}::uuid,${template}::uuid,
        true,'HIGH',false,NULL,false,ARRAY['IN_APP','PUSH']::hospitalflow_communication.notice_channel[],3,10,0,${randomUUID()}::uuid)`,
        ),
      ).rejects.toThrow(/reviewed event contract/i);
      await query(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.publish_policy(${sender}::uuid,${policy}::uuid,${template}::uuid,
        true,'HIGH',false,NULL,false,ARRAY['IN_APP']::hospitalflow_communication.notice_channel[],3,10,0,${randomUUID()}::uuid)`,
      );
      const post = async () =>
        em(
          grant.unit.lead,
          'send_message',
          sender,
          grant.caseId,
          grant.mission,
          grant.incoming,
          'CREW',
          'RECEIVING',
          'STATUS_REQUESTED',
          await version('missions', grant.mission),
          randomUUID(),
        );
      const message = await post();
      const event = (resource: string, type: string, hospital: string) =>
        insert(
          'SELECT id FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1 AND event_type=$2 AND hospital_id=$3',
          [resource, type, hospital],
        );
      const source = await event(
        message,
        'emergency.communication.recorded',
        sender,
      );
      const receiving = await event(
        message,
        'emergency.communication.available',
        receiver.h,
      );
      const evaluate = (hospital: string, id: string) =>
        worker.query(
          'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
          [hospital, id],
        );
      await expect(evaluate(receiver.h, source)).rejects.toThrow(/denied/i);
      expect((await evaluate(receiver.h, receiving)).rows).toMatchObject([
        { outcome: 'NO_POLICY', recipient_count: 0 },
      ]);
      expect((await evaluate(sender, source)).rows).toMatchObject([
        { outcome: 'MATERIALIZED', recipient_count: 1 },
      ]);
      const inbox = (who: Actor) =>
        query<{ value: Record<string, unknown> }>(
          who,
          Prisma.sql`
        SELECT hospitalflow_communication.list_inbox(${receiver.h}::uuid,'EMERGENCY',NULL,false,NULL,NULL,10) AS value`,
        );
      const [{ value: notice }] = await inbox(receiver.doctor);
      expect(notice).toMatchObject({
        resourceId: message,
        category: 'EMERGENCY',
        priority: 'HIGH',
      });
      for (const field of [
        'requestId',
        'sourceHospitalId',
        'caseId',
        'missionId',
        'payload',
        'kind',
      ])
        expect(notice).not.toHaveProperty(field);
      expect(typeof notice.recipientId).toBe('string');
      const noticeId = String(notice.recipientId);
      expect(await inbox(receiver.unrelated)).toEqual([]);
      expect(
        await query(
          receiver.doctor,
          Prisma.sql`SELECT hospitalflow_communication.trace_inbox(${receiver.h}::uuid,${noticeId}::uuid) AS value`,
        ),
      ).toEqual([
        {
          value: {
            resourceId: message,
            recipientId: noticeId,
            kind: 'emergency.communication.recorded',
            projection: 'RECEIVING',
          },
        },
      ]);
      expect(
        (
          await worker.query(
            'SELECT * FROM hospitalflow_communication.claim_jobs($1,$2,10,30)',
            [receiver.h, randomUUID()],
          )
        ).rows,
      ).toEqual([]);
      const laterMessage = await post();
      const later = await event(
        laterMessage,
        'emergency.communication.recorded',
        sender,
      );
      await revoker.query('BEGIN');
      await revoker.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [dispatcher.id],
      );
      await revoker.query(
        'SELECT hospitalflow_emergency.revoke_sharing($1,$2,$3,$4)',
        [
          sender,
          grant.incoming,
          await version('incoming_cases', grant.incoming),
          randomUUID(),
        ],
      );
      const readPending = expect(
        query(
          receiver.doctor,
          Prisma.sql`
        SELECT hospitalflow_communication.read_notification(${receiver.h}::uuid,${noticeId}::uuid)`,
        ),
      ).rejects.toThrow(/denied/i);
      await revoker.query('COMMIT');
      await readPending;
      expect((await evaluate(sender, later)).rows).toMatchObject([
        { outcome: 'NO_RECIPIENT', recipient_count: 0 },
      ]);
      expect(await inbox(receiver.doctor)).toEqual([]);
      expect(
        (
          await owner.query(
            'SELECT id FROM hospitalflow_emergency.messages WHERE id IN ($1,$2)',
            [message, laterMessage],
          )
        ).rowCount,
      ).toBe(2);
      expect(
        (
          await owner.query(
            'SELECT id FROM hospitalflow_communication.recipients WHERE id=$1',
            [noticeId],
          )
        ).rowCount,
      ).toBe(1);
    } finally {
      await revoker.end();
      await worker.end();
    }
  });

  it('P02.12 carries one classified case through destination revision, a protected prearrival and accountable transfer and recovery', async () => {
    const destinationSite = await setupReceiver(
      await newHospital('P0212-RECEIVING'),
      true,
      false,
    );
    const caseId = await newCase();
    await em(
      dispatcher,
      'manage_case',
      sender,
      caseId,
      'HIGH',
      classifier.staff,
      0,
      randomUUID(),
    );
    await em(
      classifier,
      'record_classification',
      sender,
      caseId,
      'HUMAN_ASSESSMENT_RECORDED',
      await version('cases', caseId),
      randomUUID(),
    );

    const firstTrip = await trip(alternate.h, caseId);
    const prior = await offer(firstTrip, caseId, alternate);
    await em(
      alternate.doctor,
      'change_incoming',
      alternate.h,
      prior.incoming,
      true,
      0,
      randomUUID(),
    );
    const destination = await amb(
      firstTrip.unit.lead,
      'set_destination',
      sender,
      firstTrip.mission,
      destinationSite.h,
      await version('missions', firstTrip.mission),
      randomUUID(),
    );
    expect(destination).not.toBe(firstTrip.destination);
    await expect(
      read(alternate.doctor, 'track_incoming', alternate.h, prior.incoming),
    ).rejects.toThrow(denied);

    const row = await offer(
      { ...firstTrip, destination },
      caseId,
      destinationSite,
    );
    await em(
      destinationSite.doctor,
      'change_incoming',
      destinationSite.h,
      row.incoming,
      true,
      0,
      randomUUID(),
    );
    await expect(
      read(
        destinationSite.unrelated,
        'track_incoming',
        destinationSite.h,
        row.incoming,
      ),
    ).rejects.toThrow(denied);
    const alert = await amb(
      row.unit.lead,
      'submit_prearrival',
      sender,
      row.mission,
      row.destination,
      'PRE_ARRIVAL',
      await version('missions', row.mission),
      randomUUID(),
    );
    const incomingVersion = () => version('incoming_cases', row.incoming);
    await em(
      destinationSite.doctor,
      'process_alert',
      destinationSite.h,
      row.incoming,
      alert,
      false,
      await incomingVersion(),
      randomUUID(),
    );
    await em(
      destinationSite.doctor,
      'process_alert',
      destinationSite.h,
      row.incoming,
      alert,
      true,
      await incomingVersion(),
      randomUUID(),
    );
    await bindDoctor(row);
    await em(
      destinationSite.doctor,
      'reserve_room',
      destinationSite.h,
      row.incoming,
      destinationSite.room,
      await incomingVersion(),
      randomUUID(),
    );
    await em(
      destinationSite.doctor,
      'confirm_readiness',
      destinationSite.h,
      row.incoming,
      await incomingVersion(),
      randomUUID(),
    );
    expect(
      await read(
        destinationSite.doctor,
        'incoming_progress',
        destinationSite.h,
        row.incoming,
      ),
    ).toMatchObject([
      { mission_phase: 'TRANSPORTING', arrival: null, ready: true },
    ]);

    const finish = async () =>
      em(
        row.unit.lead,
        'complete_transport',
        sender,
        row.mission,
        await version('missions', row.mission),
        randomUUID(),
      );
    await expect(finish()).rejects.toThrow(invalid);
    await submit(row);
    await observe(row);
    await review(row);
    await expect(finish()).rejects.toThrow(invalid);
    const transferKey = await transfer(row);
    expect(
      (
        await owner.query(
          `SELECT t.hospital_id,t.source_encounter_id,
      p.identity_status,e.status,t.source_patient_id<>t.patient_id AS local_identity
      FROM hospitalflow_emergency.responsibility_transfers t JOIN hospitalflow_care.encounters e ON e.id=t.encounter_id
      JOIN hospitalflow_care.patients p ON p.id=e.patient_id WHERE t.id=$1`,
          [transferKey],
        )
      ).rows,
    ).toEqual([
      {
        hospital_id: destinationSite.h,
        source_encounter_id: row.encounter,
        identity_status: 'TEMPORARY',
        status: 'REGISTERED',
        local_identity: true,
      },
    ]);
    await finish();
    expect(
      (
        await owner.query(
          'SELECT availability FROM hospitalflow_ambulance.vehicles WHERE id=$1',
          [row.unit.vehicle],
        )
      ).rows,
    ).toEqual([{ availability: 'RECOVERY_REQUIRED' }]);
    await inspect(row.unit);
    await amb(
      row.unit.lead,
      'confirm_readiness',
      sender,
      row.unit.shift,
      await version('vehicles', row.unit.vehicle),
      randomUUID(),
    );
    await em(
      dispatcher,
      'close_case',
      sender,
      caseId,
      'COORDINATION_FINISHED',
      await version('cases', caseId),
      randomUUID(),
    );
    expect(
      (
        await owner.query(
          'SELECT status,closed_at FROM hospitalflow_emergency.cases WHERE id=$1',
          [caseId],
        )
      ).rows,
    ).toMatchObject([{ status: 'CLOSED', closed_at: expect.any(Date) }]);
    await release(row, true, true);
  });

  it('keeps arrival and P02.08 submission separate from acceptance and carries the pre-upgrade mission to transfer', async () => {
    const caseId = await newCase();
    await em(
      dispatcher,
      'link_mission',
      sender,
      caseId,
      prior.mission,
      await version('missions', prior.mission),
      0,
      randomUUID(),
    );
    const row = await offer(prior, caseId, receiver);
    await em(
      receiver.doctor,
      'change_incoming',
      receiver.h,
      row.incoming,
      true,
      0,
      randomUUID(),
    );
    await bindDoctor(row);
    const mv = await version('missions', prior.mission);
    await expect(
      em(
        prior.unit.lead,
        'complete_transport',
        sender,
        prior.mission,
        mv,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await review(row);
    await expect(transfer(row)).rejects.toThrow(invalid);
    await observe(row, 'DISCREPANCY');
    await expect(transfer(row)).rejects.toThrow(invalid);
    await observe(row);
    expect(
      await read(
        receiver.doctor,
        'receiving_transfer',
        receiver.h,
        row.incoming,
      ),
    ).toEqual([]);
    const id = await transfer(row);
    const stored = await owner.query(
      `SELECT x.id,x.source_encounter_id,x.source_patient_id,x.receiving_staff_id,x.patient_id,e.encounter_type,e.status,p.identity_status
      FROM hospitalflow_emergency.responsibility_transfers x JOIN hospitalflow_care.encounters e ON e.id=x.encounter_id
      JOIN hospitalflow_care.patients p ON p.id=x.patient_id WHERE x.id=$1`,
      [id],
    );
    expect(stored.rows[0]).toMatchObject({
      id,
      source_encounter_id: prior.encounter,
      receiving_staff_id: receiver.doctor.staff,
      encounter_type: 'EMERGENCY',
      status: 'REGISTERED',
      identity_status: 'TEMPORARY',
    });
    expect(stored.rows[0].source_patient_id).not.toBe(
      stored.rows[0].patient_id,
    );
    await expect(
      read(receiver.doctor, 'prehospital_projection', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
    await expect(
      em(
        receiver.doctor,
        'revoke_sharing',
        receiver.h,
        row.incoming,
        await version('incoming_cases', row.incoming),
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    const completeKey = randomUUID();
    await expect(
      em(
        prior.unit.driver,
        'complete_transport',
        sender,
        prior.mission,
        mv,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      amb(
        prior.unit.lead,
        'complete_shift',
        sender,
        prior.unit.shift,
        await version('vehicles', prior.unit.vehicle),
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    expect(
      await em(
        prior.unit.lead,
        'complete_transport',
        sender,
        prior.mission,
        mv,
        completeKey,
      ),
    ).toBe(prior.mission);
    expect(
      await em(
        prior.unit.lead,
        'complete_transport',
        sender,
        prior.mission,
        mv,
        completeKey,
      ),
    ).toBe(prior.mission);
    expect(
      (
        await owner.query(
          'SELECT availability FROM hospitalflow_ambulance.vehicles WHERE id=$1',
          [prior.unit.vehicle],
        )
      ).rows,
    ).toEqual([{ availability: 'RECOVERY_REQUIRED' }]);
    await expect(
      amb(
        prior.unit.lead,
        'confirm_readiness',
        sender,
        prior.unit.shift,
        await version('vehicles', prior.unit.vehicle),
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await inspect(prior.unit);
    await amb(
      prior.unit.lead,
      'confirm_readiness',
      sender,
      prior.unit.shift,
      await version('vehicles', prior.unit.vehicle),
      randomUUID(),
    );
    expect(
      (
        await owner.query(
          'SELECT availability FROM hospitalflow_ambulance.vehicles WHERE id=$1',
          [prior.unit.vehicle],
        )
      ).rows,
    ).toEqual([{ availability: 'AVAILABLE' }]);
    await em(
      dispatcher,
      'close_case',
      sender,
      caseId,
      'COORDINATION_FINISHED',
      await version('cases', caseId),
      randomUUID(),
    );
    expect(
      (
        await owner.query(
          'SELECT status FROM hospitalflow_care.encounters WHERE patient_id=$1',
          [stored.rows[0].patient_id],
        )
      ).rows,
    ).toEqual([{ status: 'REGISTERED' }]);
    await release(row);
  });

  it('blocks stale handover acceptance, required clarification and nonassigned or nonclinical recipients', async () => {
    const row = await reviewable();
    const { incoming, unit } = row;
    await review(row, 1, 'CLARIFICATION_REQUIRED', 'INFORMATION_INCOMPLETE');
    await expect(transfer(row)).rejects.toThrow(invalid);
    await expect(
      em(
        receiver.admin,
        'accept_handover',
        receiver.h,
        incoming,
        1,
        await version('incoming_cases', incoming),
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      em(
        unit.driver,
        'accept_handover',
        receiver.h,
        incoming,
        1,
        await version('incoming_cases', incoming),
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      em(
        alternate.doctor,
        'review_handover',
        alternate.h,
        incoming,
        'REVIEWED',
        null,
        1,
        1,
        randomUUID(),
      ),
    ).rejects.toThrow(denied);
    const current = await version('incoming_cases', incoming);
    const result = await Promise.allSettled([
      em(
        unit.lead,
        'clarify_handover',
        sender,
        incoming,
        1,
        'EVIDENCE_REVIEWED',
        current,
        randomUUID(),
      ),
      transfer(row, 1, randomUUID(), current),
    ]);
    expect(result[0].status).toBe('fulfilled');
    expect(result[1].status).toBe('rejected');
    await expect(transfer(row, 1)).rejects.toThrow(conflict);
    await expect(transfer(row, 2)).rejects.toThrow(invalid);
    await review(row, 2);
    const v = await version('incoming_cases', incoming);
    const requests = await Promise.allSettled([
      transfer(row, 2, randomUUID(), v),
      transfer(row, 2, randomUUID(), v),
    ]);
    expect(requests.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(requests.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(conflict);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_emergency.responsibility_transfers WHERE incoming_id=$1',
          [incoming],
        )
      ).rowCount,
    ).toBe(1);
    await release(row);
  });

  it('rolls back transfer, encounter, audit, outbox and idempotency together and serializes retry against cancellation', async () => {
    const row = await reviewable();
    const { incoming, mission } = row;
    const ev = await version('incoming_cases', incoming);
    const key = randomUUID();
    await expect(
      service.transactionAs(receiver.doctor, async (tx) => {
        await tx.$queryRaw(
          Prisma.sql`SELECT ${sqlCall('hospitalflow_emergency', 'accept_handover', emergency.accept_handover, [receiver.h, incoming, 1, ev, key])}`,
        );
        throw new Error('test rollback');
      }),
    ).rejects.toThrow('test rollback');
    expect(
      await read(receiver.doctor, 'incoming_progress', receiver.h, incoming),
    ).toMatchObject([
      {
        status: 'ACKNOWLEDGED',
        mission_phase: 'HANDOVER_PENDING',
        version: ev,
      },
    ]);
    const checks = await owner.query(
      `SELECT
      (SELECT count(*)::int FROM hospitalflow_emergency.responsibility_transfers WHERE incoming_id=$1) transfers,
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE event_type='emergency.responsibility.transferred' AND details->>'missionId'=$2) events,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events w ON w.id=o.event_id
          WHERE o.event_type='emergency.responsibility.transferred' AND w.details->>'missionId'=$2) outbox,
      (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$3) retries`,
      [incoming, mission, key],
    );
    expect(checks.rows).toEqual([
      { transfers: 0, events: 0, outbox: 0, retries: 0 },
    ]);
    const [accept, cancel] = await Promise.allSettled([
      transfer(row, 1, key, ev),
      advance(dispatcher, mission, 'CANCELLED', null, 'DISPATCH_WITHDRAWN'),
    ]);
    expect(accept.status).toBe('fulfilled');
    expect(cancel.status).toBe('rejected');
    if (accept.status !== 'fulfilled')
      throw new Error('Test acceptance failed');
    expect(await transfer(row, 1, key, ev)).toBe(accept.value);
    expect(
      await read(receiver.doctor, 'receiving_transfer', receiver.h, incoming),
    ).toMatchObject([{ transfer_id: accept.value }]);
    expect(
      (
        await owner.query(
          "SELECT payload,published_at FROM hospitalflow_workflow.outbox WHERE hospital_id=$1 AND event_type=$2 AND payload->>'resourceId'=$3",
          [receiver.h, 'emergency.responsibility.transferred', accept.value],
        )
      ).rows,
    ).toEqual([
      { payload: { version: 1, resourceId: accept.value }, published_at: null },
    ]);
    await release(row);
  });

  it('prevents case closure while a linked mission or unresolved support remains and serializes closure against assignment', async () => {
    const caseId = await newCase();
    const a = await rig(),
      b = await rig();
    const first = await em(
      dispatcher,
      'assign_mission',
      sender,
      caseId,
      code(),
      a.shift,
      0,
      randomUUID(),
    );
    const second = await em(
      dispatcher,
      'assign_mission',
      sender,
      caseId,
      code(),
      b.shift,
      1,
      randomUUID(),
    );
    await advance(dispatcher, first, 'CANCELLED', null, 'DISPATCH_WITHDRAWN');
    await expect(
      em(
        dispatcher,
        'close_case',
        sender,
        caseId,
        'COORDINATION_FINISHED',
        2,
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    await advance(dispatcher, second, 'CANCELLED', null, 'DISPATCH_WITHDRAWN');
    await em(
      dispatcher,
      'close_case',
      sender,
      caseId,
      'REPORT_WITHDRAWN',
      2,
      randomUUID(),
    );
    expect(
      await read(dispatcher, 'case_progress', sender, caseId),
    ).toMatchObject([{ status: 'CANCELLED' }, { status: 'CANCELLED' }]);
    const racing = await newCase();
    const outcomes = await Promise.allSettled([
      em(
        dispatcher,
        'close_case',
        sender,
        racing,
        'REPORT_WITHDRAWN',
        0,
        randomUUID(),
      ),
      em(
        dispatcher,
        'assign_mission',
        sender,
        racing,
        code(),
        a.shift,
        0,
        randomUUID(),
      ),
    ]);
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(outcomes.find((r) => r.status === 'rejected')?.reason),
    ).toMatch(conflict);
  });

  it('rejects inactive profiles, suspended memberships, inactive hospitals and unrelated staff in the same department', async () => {
    const row = await approach();
    await expect(
      read(receiver.nurse, 'track_incoming', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
    const h = await newHospital('ED-INACTIVE');
    const disabled = await actor(h, 'EMERGENCY_DISPATCHER');
    const suspended = await actor(h, 'EMERGENCY_DISPATCHER');
    const active = await actor(h, 'EMERGENCY_DISPATCHER');
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [disabled.profile],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [suspended.membership],
    );
    for (const person of [disabled, suspended]) {
      await expect(
        em(person, 'register_case', h, code(), 'NORMAL', randomUUID()),
      ).rejects.toThrow(denied);
    }
    await em(active, 'register_case', h, code(), 'NORMAL', randomUUID());
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [h],
    );
    await expect(read(active, 'dispatch_cases', h, true, 10)).rejects.toThrow(
      denied,
    );
  });

  it('revalidates configured capability requirements inside the P02.08 reservation transaction', async () => {
    const unit = await rig(),
      caseId = await newCase();
    const skill = await insert(
      "INSERT INTO hospitalflow_ambulance.capabilities(hospital_id,code,label,kind) VALUES($1,$2,'Synthetic capability','TRANSPORT') RETURNING id",
      [sender, code()],
    );
    const assign = () =>
      em(
        dispatcher,
        'assign_mission',
        sender,
        caseId,
        code(),
        unit.shift,
        0,
        randomUUID(),
        skill,
      );
    expect(
      await read(dispatcher, 'available_ambulances', sender, skill, 10),
    ).toEqual([]);
    await expect(assign()).rejects.toThrow(invalid);
    await owner.query(
      'INSERT INTO hospitalflow_ambulance.type_capabilities(hospital_id,type_id,capability_id) VALUES($1,$2,$3)',
      [sender, type, skill],
    );
    expect(
      await read(dispatcher, 'available_ambulances', sender, skill, 100),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ shift_id: unit.shift }),
      ]),
    );
    const mission = await assign();
    expect(
      await read(dispatcher, 'case_progress', sender, caseId),
    ).toMatchObject([{ mission_id: mission, status: 'ASSIGNED' }]);
  });

  it('automatically revokes sender access grants on no-transport and preserves local preparation records', async () => {
    const unit = await rig(),
      caseId = await newCase();
    const mission = await em(
      dispatcher,
      'assign_mission',
      sender,
      caseId,
      code(),
      unit.shift,
      0,
      randomUUID(),
    );
    await advance(unit.lead, mission, 'ACCEPTED');
    await advance(unit.driver, mission, 'EN_ROUTE_TO_SCENE');
    await advance(unit.driver, mission, 'AT_SCENE');
    const destination = await amb(
      unit.lead,
      'set_destination',
      sender,
      mission,
      receiver.h,
      await version('missions', mission),
      randomUUID(),
    );
    const row = await offer(
      { unit, mission, destination, encounter: '' },
      caseId,
      receiver,
    );
    await em(
      receiver.doctor,
      'change_incoming',
      receiver.h,
      row.incoming,
      true,
      0,
      randomUUID(),
    );
    await bindDoctor(row);
    await advance(
      unit.lead,
      mission,
      'NO_TRANSPORT',
      null,
      'NO_PATIENT_ASSUMED',
    );
    await expect(
      read(receiver.doctor, 'track_incoming', receiver.h, row.incoming),
    ).rejects.toThrow(denied);
    expect(
      (
        await owner.query(
          `SELECT i.status,a.released_at FROM hospitalflow_emergency.incoming_cases i
      JOIN hospitalflow_emergency.team_assignments a ON a.incoming_id=i.id WHERE i.id=$1`,
          [row.incoming],
        )
      ).rows,
    ).toMatchObject([{ status: 'REVOKED', released_at: expect.any(Date) }]);
  });

  it('reuses a same-hospital patient and blocks mission completion until outstanding P02.08 support is resolved', async () => {
    const local = await setupReceiver(sender, false);
    const row = await approach(local);
    await bindDoctor(row);
    const support = await em(
      dispatcher,
      'coordinate_support',
      sender,
      row.caseId,
      row.mission,
      'RECEIVING_COORDINATION',
      false,
      await version('cases', row.caseId),
      await version('missions', row.mission),
      randomUUID(),
    );
    await observe(row);
    await submit(row);
    await review(row);
    const plan = await read(
      local.doctor,
      'receiving_plan',
      sender,
      row.incoming,
    );
    expect(plan).toMatchObject([
      { teams: [{ reserved: true }], rooms: [], preparations: [] },
    ]);
    const transferId = await transfer(row);
    expect(
      (
        await owner.query(
          'SELECT source_patient_id=patient_id same_patient FROM hospitalflow_emergency.responsibility_transfers WHERE id=$1',
          [transferId],
        )
      ).rows,
    ).toEqual([{ same_patient: true }]);
    const complete = async () =>
      em(
        row.unit.lead,
        'complete_transport',
        sender,
        row.mission,
        await version('missions', row.mission),
        randomUUID(),
      );
    await expect(complete()).rejects.toThrow(invalid);
    await expect(
      em(
        dispatcher,
        'close_case',
        sender,
        row.caseId,
        'COORDINATION_FINISHED',
        await version('cases', row.caseId),
        randomUUID(),
      ),
    ).rejects.toThrow(invalid);
    expect(
      await em(
        dispatcher,
        'coordinate_support',
        sender,
        row.caseId,
        row.mission,
        'RECEIVING_COORDINATION',
        true,
        await version('cases', row.caseId),
        await version('missions', row.mission),
        randomUUID(),
      ),
    ).toBe(support);
    await complete();
    await release(row);
  });

  it('requires the receiving assignment and current mission sharing grant in the HTTP projection', async () => {
    const row = await approach();
    const other = await approach();
    await bindDoctor(row);
    const path = `emergency/${row.incoming}`;
    const patient = await insert(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',clock_timestamp()) RETURNING id",
      [receiver.h, code()],
    );

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      const view = await http.get(path, receiver.doctor, receiver.h).expect(200);
      expect(view.body).toEqual({
        submittedAt: null, handoverRevision: null, clarificationRequired: false,
        careEvidence: expect.any(Array),
      });
      await http.get(`patients/${patient}`, receiver.doctor, receiver.h).expect(404);
      await http.get(`emergency/${other.incoming}`, receiver.doctor, receiver.h).expect(404);
      await http.get(path, receiver.nurse, receiver.h).expect(404);
      await http.get(path, receiver.doctor, sender).expect(403);
      await em(dispatcher, 'revoke_sharing', sender, row.incoming,
        await version('incoming_cases', row.incoming), randomUUID());
      await http.get(path, receiver.doctor, receiver.h).expect(404);
    });
  });
});
