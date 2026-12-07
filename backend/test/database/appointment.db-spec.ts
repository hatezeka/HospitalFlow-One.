import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  appointmentMigration,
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
  coordinationMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = {
  id: string;
  email: null;
  profile: string;
  membership: string;
  staff: string;
};
type Calendar = { hospital: string; department: string };
type Status =
  | 'REQUESTED'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'NO_SHOW'
  | 'RESCHEDULED'
  | 'EXPIRED';
type Reservation = {
  id: string;
  patient_id: string;
  status: Status;
  version: number;
  starts_at: Date;
  ends_at: Date;
  duration_minutes: number;
  time_zone: string;
  hold_until: Date | null;
  checked_in_at: Date | null;
  started_at: Date | null;
  finished_at: Date | null;
  rescheduled_from_id: string | null;
  originator_membership_id: string;
};
const denied = /42501|operation denied|permission denied/i;
const invalid = /23514|invalid|ineligible|unavailable|requires/i;
const conflict = /40001|version conflict|could not serialize/i;
const overlap = /23P01|exclusion constraint/i;
const duplicate = /23505|duplicate key/i;
const badTime = /22007|ISO timestamp|wall time/i;
const minute = 60_000;

describe('Appointment scheduling in isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let service: DatabaseService;
  let a: Calendar;
  let b: Calendar;
  let outsideDepartment: string;
  let admin: Actor;
  let doctor: Actor;
  let alternative: Actor;
  let receptionist: Actor;
  let outsideReception: Actor;
  let patient: Actor;
  let anotherPatient: Actor;
  let foreignReception: Actor;
  let patientId: string;
  let anotherId: string;
  let temporaryId: string;
  let foreignId: string;
  let provider: string;
  let otherProvider: string;
  let type: string;
  let shortType: string;
  let holdType: string;
  let specialization: string;
  let today: Date;
  let legacy: {
    encounter: string;
    request: string;
    task: string;
    review: string;
  };
  let oldHistory: Awaited<ReturnType<typeof history>>;
  let oldCatalog: Awaited<ReturnType<typeof catalog>>;
  let oldRecords: Awaited<ReturnType<typeof baseline>>;

  function query<T>(actor: Actor, sql: Prisma.Sql): Promise<T[]> {
    return service.transactionAs(actor, (tx) => tx.$queryRaw<T[]>(sql));
  }

  async function call(actor: Actor, sql: Prisma.Sql) {
    const [row] = await query<{ value: string }>(actor, sql);
    return row.value;
  }

  async function id(sql: string, params: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, params)).rows[0].id;
  }

  async function scope(code: string, zone: string): Promise<Calendar> {
    const hospital = await id(
      'INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,$1,$2) RETURNING id',
      [code, zone],
    );
    const department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'D','Fixture') RETURNING id",
      [hospital],
    );
    return { hospital, department };
  }

  async function actor(
    role: string,
    where = a,
    staffDepartment: string | null = where.department,
  ): Promise<Actor> {
    const subject = randomUUID();
    const profile = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Private fixture label') RETURNING id",
      [subject],
    );
    const membership = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [where.hospital, profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL'",
      [membership, role],
    );
    const staff =
      staffDepartment === null
        ? ''
        : await id(
            'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
            [where.hospital, membership, subject.slice(0, 8).toUpperCase()],
          );
    if (staffDepartment !== null) {
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [where.hospital, staff, staffDepartment],
      );
    }
    return { id: subject, email: null, profile, membership, staff };
  }

  async function patientRecord(where = a, who?: Actor) {
    const code = randomUUID().slice(0, 8).toUpperCase();
    if (!who) {
      return id(
        'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
        [where.hospital, code],
      );
    }
    const result = await id(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',CURRENT_TIMESTAMP) RETURNING id",
      [where.hospital, code],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.patient_account_links(hospital_id,patient_id,profile_id) VALUES($1,$2,$3)',
      [where.hospital, result, who.profile],
    );
    return result;
  }

  function day(offset: number) {
    return new Date(today.getTime() + offset * 24 * 60 * minute)
      .toISOString()
      .slice(0, 10);
  }

  function at(offset: number, time = '08:00') {
    return day(offset) + 'T' + time + ':00Z';
  }

  const plus = (instant: string, minutes: number) =>
    new Date(Date.parse(instant) + minutes * minute).toISOString();
  const isoDay = (date: string) =>
    new Date(date + 'T00:00:00Z').getUTCDay() || 7;

  function saveSpecialization(
    code: string,
    enabled = true,
    key: string | null = null,
    version: number | null = null,
  ) {
    return call(
      admin,
      Prisma.sql`SELECT hospitalflow_appointments.save_specialization(
      ${a.hospital}::uuid,${key}::uuid,${code},'Fixture specialty',${enabled},${version}::integer,${randomUUID()}::uuid) AS value`,
    );
  }

  function assignSpecialization(
    to: Actor,
    spec = specialization,
    active = true,
  ) {
    return call(
      admin,
      Prisma.sql`SELECT hospitalflow_appointments.set_staff_specialization(
      ${a.hospital}::uuid,${to.staff}::uuid,${spec}::uuid,${active},${randomUUID()}::uuid) AS value`,
    );
  }

  function setProvider(
    who: Actor,
    name: string,
    enabled = true,
    version: number | null = null,
  ) {
    return call(
      admin,
      Prisma.sql`SELECT hospitalflow_appointments.set_provider(
      ${a.hospital}::uuid,${who.staff}::uuid,${name},${enabled},${version}::integer,${randomUUID()}::uuid) AS value`,
    );
  }

  function saveType(
    code: string,
    duration: number,
    pending = false,
    spec: string | null = null,
    key: string | null = null,
    version: number | null = null,
    active = true,
  ) {
    return call(
      admin,
      Prisma.sql`SELECT hospitalflow_appointments.save_type(
      ${a.hospital}::uuid,${key}::uuid,${a.department}::uuid,${spec}::uuid,${code},'Fixture type',
      ${duration},${pending},${active},${version}::integer,${randomUUID()}::uuid) AS value`,
    );
  }

  function schedule(
    who: Actor,
    providerKey: string,
    first: string,
    last: string,
    starts = 0,
    ends = 1440,
    weekday = isoDay(first),
    where = a,
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_appointments.create_schedule(
      ${where.hospital}::uuid,${providerKey}::uuid,${where.department}::uuid,${weekday},
      ${starts},${ends},${first}::date,${last}::date,${randomUUID()}::uuid) AS value`,
    );
  }

  function retireSchedule(who: Actor, scheduleKey: string) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_appointments.retire_schedule(
      ${a.hospital}::uuid,${scheduleKey}::uuid,${randomUUID()}::uuid) AS value`,
    );
  }

  function exception(
    who: Actor,
    providerKey: string | null,
    start: string,
    end: string,
    kind: 'UNAVAILABLE' | 'ADDITIONAL' = 'UNAVAILABLE',
  ) {
    const department = kind === 'ADDITIONAL' ? a.department : null;
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_appointments.create_exception(
      ${a.hospital}::uuid,${providerKey}::uuid,${department}::uuid,${kind}::hospitalflow_appointments.exception_kind,
      ${start},${end},${randomUUID()}::uuid) AS value`,
    );
  }

  function retireException(who: Actor, key: string) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_appointments.retire_exception(
      ${a.hospital}::uuid,${key}::uuid,${randomUUID()}::uuid) AS value`,
    );
  }

  function availability(
    who: Actor,
    start: string,
    end: string,
    providerKey = provider,
    typeKey = shortType,
  ) {
    return query<{ starts_at: string; ends_at: string }>(
      who,
      Prisma.sql`SELECT * FROM hospitalflow_appointments.availability(
      ${a.hospital}::uuid,${providerKey}::uuid,${typeKey}::uuid,${start},${end})`,
    );
  }

  function directory(who: Actor, code: string | null = null, where = a) {
    return query<{
      provider_id: string;
      professional_name: string;
      department_id: string;
      specializations: string[];
    }>(
      who,
      Prisma.sql`SELECT * FROM hospitalflow_appointments.directory(${where.hospital}::uuid,${where.department}::uuid,${code})`,
    );
  }

  function bookSql(
    start: string,
    options: {
      patient?: string;
      provider?: string;
      type?: string;
      key?: string;
      hospital?: string;
    } = {},
  ) {
    return Prisma.sql`SELECT hospitalflow_appointments.book(
      ${options.hospital ?? a.hospital}::uuid,${options.patient ?? patientId}::uuid,${options.provider ?? provider}::uuid,
      ${options.type ?? shortType}::uuid,${start},${options.key ?? randomUUID()}::uuid) AS value`;
  }

  function transition(
    who: Actor,
    booking: string,
    state: Status,
    version: number,
    reason: string | null = null,
    key = randomUUID(),
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_appointments.transition(
      ${a.hospital}::uuid,${booking}::uuid,${state}::hospitalflow_appointments.appointment_status,
      ${reason}::hospitalflow_appointments.change_reason,${version},${key}::uuid) AS value`,
    );
  }

  function reschedule(
    who: Actor,
    appointment: string,
    start: string,
    expected = 0,
    key = randomUUID(),
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_appointments.reschedule(
      ${a.hospital}::uuid,${appointment}::uuid,${provider}::uuid,${start},'PATIENT_REQUEST',${expected},${key}::uuid) AS value`,
    );
  }

  async function reservation(key: string) {
    const {
      rows: [row],
    } = await owner.query<Reservation>(
      'SELECT * FROM hospitalflow_appointments.appointments WHERE id=$1',
      [key],
    );
    return row;
  }

  async function seedReservation(
    start: string,
    duration = 30,
    status: 'CONFIRMED' | 'REQUESTED' = 'CONFIRMED',
    providerKey = provider,
  ) {
    const expires =
      status === 'REQUESTED'
        ? "clock_timestamp()-interval '45 minutes'"
        : 'NULL';
    return id(
      `INSERT INTO hospitalflow_appointments.appointments(
      hospital_id,patient_id,provider_id,department_id,appointment_type_id,originator_membership_id,
      starts_at,ends_at,duration_minutes,time_zone,status,hold_until,created_at
    ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'Europe/Berlin',$10,${expires},clock_timestamp()-interval '1 hour') RETURNING id`,
      [
        a.hospital,
        patientId,
        providerKey,
        a.department,
        status === 'REQUESTED' ? holdType : shortType,
        receptionist.membership,
        start,
        plus(start, duration),
        duration,
        status,
      ],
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
      await owner.query<{
        tables: number;
        roles: number;
        permissions: number;
        mappings: number;
      }>(
        `SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE c.relkind='r' AND n.nspname IN ('hospitalflow','hospitalflow_iam','hospitalflow_org',
          'hospitalflow_care','hospitalflow_workflow','hospitalflow_coordination','hospitalflow_appointments','hospitalflow_ambulance','hospitalflow_emergency','hospitalflow_cleaning','hospitalflow_transport','hospitalflow_equipment','hospitalflow_laboratory','hospitalflow_radiology','hospitalflow_pharmacy','hospitalflow_nutrition','hospitalflow_communication')) AS tables,
        (SELECT count(*)::int FROM hospitalflow_iam.roles) AS roles,
        (SELECT count(*)::int FROM hospitalflow_iam.permissions) AS permissions,
        (SELECT count(*)::int FROM hospitalflow_iam.role_permissions) AS mappings`,
      )
    ).rows[0];
  }

  async function baseline() {
    return (
      await owner.query(
        `SELECT to_jsonb(h) AS hospital,to_jsonb(m) AS membership,to_jsonb(d) AS department,to_jsonb(s) AS staff,
        to_jsonb(e) AS encounter,to_jsonb(p) AS patient,to_jsonb(r) AS request,to_jsonb(t) AS task,to_jsonb(c) AS review,
        (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=r.id) AS events,
        (SELECT count(*)::int FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events w ON w.id=o.event_id WHERE w.request_id=r.id) AS outbox
       FROM hospitalflow_coordination.reviews c JOIN hospitalflow_workflow.tasks t ON t.id=c.nursing_task_id
       JOIN hospitalflow_workflow.service_requests r ON r.id=t.request_id JOIN hospitalflow.hospitals h ON h.id=r.hospital_id
       JOIN hospitalflow_iam.hospital_memberships m ON m.id=r.originator_membership_id
       JOIN hospitalflow_care.staff s ON s.id=c.staff_id JOIN hospitalflow_org.departments d ON d.hospital_id=h.id
       JOIN hospitalflow_care.encounters e ON e.id=r.encounter_id JOIN hospitalflow_care.patients p ON p.id=r.patient_id
       WHERE c.id=$1 AND d.id=$2`,
        [legacy.review, a.department],
      )
    ).rows;
  }

  async function historicalWorkflow() {
    const lead = await actor('HEAD_NURSE');
    const nurse = await actor('NURSE');
    const encounter = await id(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,'HISTORIC','OUTPATIENT') RETURNING id",
      [a.hospital, patientId, doctor.staff],
    );
    await owner.query(
      `INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind)
      VALUES($1,$2,$3,'PHYSICIAN'),($1,$2,$4,'NURSE'),($1,$2,$5,'NURSE')`,
      [a.hospital, encounter, doctor.staff, lead.staff, nurse.staff],
    );
    const request = await call(
      lead,
      Prisma.sql`SELECT hospitalflow_workflow.create_request(
      ${a.hospital}::uuid,'PATIENT_ASSISTANCE',${patientId}::uuid,${encounter}::uuid,NULL,NULL,NULL,${randomUUID()}::uuid) AS value`,
    );
    const task = await call(
      lead,
      Prisma.sql`SELECT hospitalflow_workflow.create_task(
      ${a.hospital}::uuid,${request}::uuid,'NURSING',NULL,true,false,0,${randomUUID()}::uuid) AS value`,
    );
    const offer = await call(
      lead,
      Prisma.sql`SELECT hospitalflow_workflow.assign_task(
      ${a.hospital}::uuid,${task}::uuid,${nurse.staff}::uuid,false,0,${randomUUID()}::uuid) AS value`,
    );
    await call(
      nurse,
      Prisma.sql`SELECT hospitalflow_workflow.respond_assignment(
      ${a.hospital}::uuid,${offer}::uuid,true,1,${randomUUID()}::uuid) AS value`,
    );
    await call(
      nurse,
      Prisma.sql`SELECT hospitalflow_workflow.advance_task(
      ${a.hospital}::uuid,${task}::uuid,'START',2,${randomUUID()}::uuid) AS value`,
    );
    const review = await call(
      nurse,
      Prisma.sql`SELECT hospitalflow_coordination.escalate_to_doctor(
      ${a.hospital}::uuid,${task}::uuid,${doctor.staff}::uuid,${a.department}::uuid,'ASSISTANCE',3,${randomUUID()}::uuid) AS value`,
    );
    return { encounter, request, task, review };
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0207_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('coordination');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    oldHistory = await history();
    oldCatalog = await catalog();
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    runtime = await fixture.connect(roles.runtime);
    a = await scope('APPT-A', 'Europe/Berlin');
    b = await scope('APPT-B', 'UTC');
    outsideDepartment = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'OTHER','Fixture') RETURNING id",
      [a.hospital],
    );
    admin = await actor('HOSPITAL_ADMIN');
    doctor = await actor('DOCTOR');
    alternative = await actor('DOCTOR');
    receptionist = await actor('RECEPTIONIST');
    outsideReception = await actor('RECEPTIONIST', a, outsideDepartment);
    foreignReception = await actor('RECEPTIONIST', b);
    patient = await actor('PATIENT', a, null);
    anotherPatient = await actor('PATIENT', a, null);
    patientId = await patientRecord(a, patient);
    anotherId = await patientRecord(a, anotherPatient);
    temporaryId = await patientRecord();
    foreignId = await patientRecord(b);
    legacy = await historicalWorkflow();
    oldRecords = await baseline();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    const {
      rows: [clock],
    } = await owner.query<{ date: string }>(
      "SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date::text AS date",
    );
    today = new Date(clock.date + 'T00:00:00Z');
    provider = await setProvider(doctor, 'Dr. Fixture');
    otherProvider = await setProvider(alternative, 'Dr. Other');
    specialization = await saveSpecialization('CARDIOLOGY');
    await assignSpecialization(doctor);
    type = await saveType('LONG', 45, false, specialization);
    shortType = await saveType('SHORT', 30);
    holdType = await saveType('REVIEW', 30, true);
    for (let weekday = 1; weekday <= 7; weekday++) {
      await schedule(doctor, provider, day(0), day(730), 0, 1440, weekday);
    }
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('applies the seventh migration incrementally and preserves the existing records, checksums and outbox', async () => {
    expect(oldCatalog).toEqual({
      tables: 39,
      roles: 23,
      permissions: 66,
      mappings: 212,
    });
    expect(oldHistory).toHaveLength(6);
    expect(oldHistory[5].migration_name).toBe(coordinationMigration);
    const applied = await history();
    expect(applied.slice(0, 6)).toEqual(oldHistory);
    expect(applied.slice(6).map((item) => item.migration_name)).toEqual([
      appointmentMigration,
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
    expect(oldRecords).toHaveLength(1);
    expect(await baseline()).toEqual(oldRecords);
    expect(await catalog()).toEqual({
      tables: 249,
      roles: 23,
      permissions: 340,
      mappings: 778,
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

  it('installs the GiST constraints, trusted extension and default-deny privileges on real PostgreSQL', async () => {
    const {
      rows: [row],
    } = await owner.query(
      `SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE c.relrowsecurity AND c.relkind='r' AND
          (n.nspname='hospitalflow_appointments' OR (n.nspname='hospitalflow_care' AND c.relname IN ('professional_specializations','staff_specializations')))) AS rls,
        ARRAY(SELECT conname::text FROM pg_constraint WHERE connamespace='hospitalflow_appointments'::regnamespace AND contype='x' ORDER BY conname) AS exclusions,
        (SELECT e.extnamespace::regnamespace::text FROM pg_extension e WHERE extname='btree_gist') AS extension,
        has_table_privilege('hospitalflow_runtime','hospitalflow_appointments.appointments','INSERT,UPDATE,DELETE,TRUNCATE') AS writes,
        has_column_privilege('hospitalflow_runtime','hospitalflow_appointments.appointments','originator_membership_id','SELECT') AS membership,
        (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='hospitalflow_runtime') AS bypass`,
    );
    expect(row).toEqual({
      rls: 9,
      exclusions: [
        'appointments_provider_no_overlap',
        'working_schedules_no_overlap',
      ],
      extension: 'hospitalflow_extensions',
      writes: false,
      membership: false,
      bypass: false,
    });
  });

  it('lists only public provider fields and matches active specializations', async () => {
    const doctors = await directory(patient, 'CARDIOLOGY');
    expect(doctors).toEqual([
      {
        provider_id: provider,
        professional_name: 'Dr. Fixture',
        department_id: a.department,
        specializations: ['CARDIOLOGY'],
      },
    ]);
    expect(doctors[0].provider_id).not.toBe(doctor.staff);
    expect(
      (await directory(receptionist)).map((row) => row.provider_id),
    ).toEqual([provider, otherProvider]);
    expect(await directory(patient, 'UNRELATED')).toEqual([]);
    await expect(directory(admin)).rejects.toThrow(denied);
    await expect(directory(outsideReception)).rejects.toThrow(denied);
    await expect(directory(foreignReception)).rejects.toThrow(denied);
    await expect(directory(patient, null, b)).rejects.toThrow(denied);
    await expect(assignSpecialization(doctor)).rejects.toThrow(duplicate);
    await expect(assignSpecialization(receptionist)).rejects.toThrow(denied);
    await expect(assignSpecialization(doctor, randomUUID())).rejects.toThrow(
      denied,
    );
    await expect(saveSpecialization('CARDIOLOGY')).rejects.toThrow(duplicate);
    await expect(saveSpecialization('not a code')).rejects.toThrow(invalid);
    const provisional = await saveSpecialization('DERM');
    await assignSpecialization(alternative, provisional);
    expect(
      (await directory(patient, 'DERM')).map((row) => row.provider_id),
    ).toEqual([otherProvider]);
    await saveSpecialization('DERM', false, provisional, 0);
    expect(await directory(patient, 'DERM')).toEqual([]);
    await assignSpecialization(alternative, provisional, false);
    const types = await query<{ code: string }>(
      patient,
      Prisma.sql`SELECT code FROM hospitalflow_appointments.list_types(
      ${a.hospital}::uuid,${a.department}::uuid)`,
    );
    expect(types.map((row) => row.code)).toEqual(['LONG', 'REVIEW', 'SHORT']);
  });

  it('excludes disabled and revoked identities from the directory and from new bookings', async () => {
    const colleague = await actor('DOCTOR');
    const directoryKey = await setProvider(colleague, 'Dr. Temporary');
    const found = async () =>
      (await directory(patient)).some(
        (item) => item.provider_id === directoryKey,
      );
    expect(await found()).toBe(true);
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [colleague.staff],
    );
    expect(await found()).toBe(false);
    await expect(
      call(patient, bookSql(at(1), { provider: directoryKey })),
    ).rejects.toThrow(invalid);
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='ACTIVE' WHERE id=$1",
      [colleague.staff],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [colleague.profile],
    );
    expect(await found()).toBe(false);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='ACTIVE' WHERE id=$1",
      [colleague.profile],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [colleague.membership],
    );
    expect(await found()).toBe(false);
    await expect(setProvider(receptionist, 'Public label')).rejects.toThrow(
      denied,
    );
  });

  it('enforces recurrence dates, department ownership and schedule overlap constraints', async () => {
    const date = day(2);
    const following = day(3);
    await expect(
      schedule(alternative, otherProvider, date, following, 780, 720),
    ).rejects.toThrow(invalid);
    await expect(
      schedule(alternative, otherProvider, date, date, 480, 600),
    ).rejects.toThrow(invalid);
    await expect(
      schedule(doctor, otherProvider, date, following, 480, 600),
    ).rejects.toThrow(denied);
    await expect(
      schedule(admin, otherProvider, date, following, 480, 600, isoDay(date), {
        hospital: a.hospital,
        department: b.department,
      }),
    ).rejects.toThrow(invalid);
    await expect(
      schedule(
        admin,
        otherProvider,
        date,
        following,
        480,
        600,
        isoDay(date),
        b,
      ),
    ).rejects.toThrow(denied);
    const key = await schedule(
      alternative,
      otherProvider,
      date,
      following,
      480,
      600,
    );
    await expect(
      schedule(alternative, otherProvider, date, following, 540, 660),
    ).rejects.toThrow(overlap);
    await schedule(alternative, otherProvider, date, following, 600, 660);
    await expect(retireSchedule(doctor, key)).rejects.toThrow(denied);
    await retireSchedule(alternative, key);
    const history = await query<{ retired_at: string | null }>(
      alternative,
      Prisma.sql`SELECT retired_at
      FROM hospitalflow_appointments.list_schedules(${a.hospital}::uuid,${otherProvider}::uuid,${a.department}::uuid)
      WHERE schedule_id=${key}::uuid`,
    );
    expect(history[0].retired_at).toMatch(/Z$/);
  });

  it('applies absence and additional availability with unavailability taking precedence', async () => {
    const start = at(4);
    const end = plus(start, 60);
    expect(await availability(patient, start, end, otherProvider)).toEqual([]);
    await expect(
      exception(doctor, otherProvider, start, end, 'ADDITIONAL'),
    ).rejects.toThrow(denied);
    await expect(
      exception(alternative, otherProvider, end, start, 'ADDITIONAL'),
    ).rejects.toThrow(invalid);
    const added = await exception(
      alternative,
      otherProvider,
      start,
      end,
      'ADDITIONAL',
    );
    expect(
      (await availability(patient, start, end, otherProvider)).map(
        (slot) => slot.starts_at,
      ),
    ).toContain(new Date(start).toISOString());
    const absent = await exception(alternative, otherProvider, start, end);
    expect(await availability(patient, start, end, otherProvider)).toEqual([]);
    await expect(
      call(patient, bookSql(start, { provider: otherProvider })),
    ).rejects.toThrow(invalid);
    await retireException(alternative, absent);
    await expect(
      call(patient, bookSql(start, { provider: otherProvider, type })),
    ).rejects.toThrow(invalid);
    const visit = await call(
      patient,
      bookSql(start, { provider: otherProvider }),
    );
    const original = await reservation(visit);
    await expect(
      exception(alternative, otherProvider, start, end),
    ).rejects.toThrow(invalid);
    await expect(exception(admin, null, start, end)).rejects.toThrow(invalid);
    await expect(retireException(alternative, added)).rejects.toThrow(invalid);
    expect(await reservation(visit)).toEqual(original);
    await transition(patient, visit, 'CANCELLED', 0, 'PATIENT_REQUEST');
    await retireException(alternative, added);
    expect(await availability(patient, start, end, otherProvider)).toEqual([]);
  });

  it('bounds the search and resolves DST folds explicitly while rejecting a nonexistent wall time', async () => {
    const year = today.getUTCFullYear() + 1;
    function lastSunday(monthIndex: number) {
      const end = new Date(Date.UTC(year, monthIndex + 1, 0));
      end.setUTCDate(end.getUTCDate() - end.getUTCDay());
      return end.toISOString().slice(0, 10);
    }
    const spring = lastSunday(2);
    const autumn = lastSunday(9);
    await expect(availability(patient, at(5), at(37))).rejects.toThrow(invalid);
    await expect(availability(patient, at(5, '09:00'), at(5))).rejects.toThrow(
      invalid,
    );
    await expect(
      call(patient, bookSql(spring + 'T02:30:00+01:00')),
    ).rejects.toThrow(badTime);
    await expect(call(patient, bookSql(autumn + 'T02:15:00'))).rejects.toThrow(
      badTime,
    );
    const jumps = await availability(
      patient,
      spring + 'T00:00:00Z',
      spring + 'T03:00:00Z',
    );
    const clockStarts = jumps.map((slot) => slot.starts_at);
    expect(clockStarts).not.toContain(spring + 'T00:45:00.000Z');
    expect(clockStarts).toContain(spring + 'T01:00:00.000Z');
    const fold = await availability(
      patient,
      autumn + 'T00:00:00Z',
      autumn + 'T02:00:00Z',
    );
    expect(fold.map((slot) => slot.starts_at)).toEqual(
      expect.arrayContaining([
        autumn + 'T00:15:00.000Z',
        autumn + 'T01:15:00.000Z',
      ]),
    );
    const first = await call(patient, bookSql(autumn + 'T02:15:00+02:00'));
    const second = await call(patient, bookSql(autumn + 'T02:15:00+01:00'));
    expect((await reservation(first)).starts_at.toISOString()).toBe(
      autumn + 'T00:15:00.000Z',
    );
    const saved = await reservation(second);
    expect(saved.starts_at.toISOString()).toBe(autumn + 'T01:15:00.000Z');
    await owner.query(
      "UPDATE hospitalflow.hospitals SET timezone='UTC' WHERE id=$1",
      [a.hospital],
    );
    try {
      expect(await reservation(second)).toEqual(saved);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET timezone='Europe/Berlin' WHERE id=$1",
        [a.hospital],
      );
    }
  });

  it('supports verified self booking, departmental assisted booking and a stable booked duration', async () => {
    const key = randomUUID();
    const sql = bookSql(at(6), { key });
    const result = await call(patient, sql);
    expect(await call(patient, sql)).toBe(result);
    expect((await reservation(result)).originator_membership_id).toBe(
      patient.membership,
    );
    await expect(
      call(patient, bookSql(at(6, '09:00'), { key })),
    ).rejects.toThrow(duplicate);
    await expect(
      call(patient, bookSql(at(6, '09:00'), { patient: anotherId })),
    ).rejects.toThrow(denied);
    await expect(
      call(outsideReception, bookSql(at(6, '09:00'), { patient: temporaryId })),
    ).rejects.toThrow(denied);
    await expect(
      call(receptionist, bookSql(at(6, '09:00'), { patient: foreignId })),
    ).rejects.toThrow(denied);
    await expect(
      call(patient, bookSql(at(6, '09:00'), { hospital: b.hospital })),
    ).rejects.toThrow(denied);
    await expect(
      call(patient, bookSql(at(6, '09:00'), { provider: randomUUID() })),
    ).rejects.toThrow(invalid);
    await expect(
      call(patient, bookSql(at(6, '09:00'), { type: randomUUID() })),
    ).rejects.toThrow(denied);
    const assisted = await call(
      receptionist,
      bookSql(at(6, '09:00'), { patient: temporaryId }),
    );
    expect(await reservation(assisted)).toMatchObject({
      patient_id: temporaryId,
      originator_membership_id: receptionist.membership,
    });
    await expect(saveType('INVALID', 0)).rejects.toThrow(invalid);
    const changedType = await saveType('DURATION', 40);
    const stable = await call(
      patient,
      bookSql(at(6, '10:00'), { type: changedType }),
    );
    await saveType('DURATION', 20, false, null, changedType, 0);
    expect((await reservation(stable)).duration_minutes).toBe(40);
    await saveType('DURATION', 20, false, null, changedType, 1, false);
    await expect(
      call(patient, bookSql(at(6, '11:00'), { type: changedType })),
    ).rejects.toThrow(invalid);
  });

  it('rejects variable-length overlap in the database while accepting adjacent intervals', async () => {
    const first = await call(patient, bookSql(at(7), { type }));
    const saved = await reservation(first);
    expect(saved.duration_minutes).toBe(45);
    await expect(seedReservation(at(7, '08:30'))).rejects.toMatchObject({
      code: '23P01',
    });
    await expect(seedReservation(at(7, '09:30'), 0)).rejects.toMatchObject({
      code: '23514',
    });
    await expect(
      call(receptionist, bookSql(at(7, '08:30'), { patient: temporaryId })),
    ).rejects.toThrow(invalid);
    const second = await call(
      receptionist,
      bookSql(at(7, '08:45'), { patient: temporaryId }),
    );
    expect((await reservation(second)).starts_at).toEqual(saved.ends_at);
    const slots = await availability(patient, at(7), at(7, '10:00'));
    expect(slots.some((slot) => slot.starts_at < plus(at(7, '09:15'), 0))).toBe(
      false,
    );
  });

  it('allows one concurrent overlapping reservation and returns one result for matching retry keys', async () => {
    const outcomes = await Promise.allSettled([
      call(patient, bookSql(at(8), { type })),
      call(receptionist, bookSql(at(8, '08:15'), { patient: temporaryId })),
    ]);
    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      String(outcomes.find((outcome) => outcome.status === 'rejected')?.reason),
    ).toMatch(invalid);
    const retry = bookSql(at(8, '10:00'), { key: randomUUID() });
    const [one, two] = await Promise.all([
      call(patient, retry),
      call(patient, retry),
    ]);
    expect(one).toBe(two);
    const {
      rows: [audit],
    } = await owner.query(
      "SELECT count(*)::int AS total FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1 AND event_type='appointment.booking.created'",
      [one],
    );
    expect(audit.total).toBe(1);
  });

  it('confirms or rejects live requests and atomically releases an expired hold', async () => {
    const requested = await call(patient, bookSql(at(9), { type: holdType }));
    const hold = await reservation(requested);
    expect(hold.status).toBe('REQUESTED');
    expect(hold.hold_until?.getTime()).toBeLessThan(hold.starts_at.getTime());
    await expect(
      call(receptionist, bookSql(at(9), { patient: temporaryId })),
    ).rejects.toThrow(invalid);
    await expect(
      transition(patient, requested, 'CONFIRMED', 0),
    ).rejects.toThrow(denied);
    await expect(
      transition(receptionist, requested, 'CHECKED_IN', 0),
    ).rejects.toThrow(invalid);
    await transition(receptionist, requested, 'CONFIRMED', 0);
    expect((await reservation(requested)).status).toBe('CONFIRMED');
    const refused = await call(
      patient,
      bookSql(at(9, '10:00'), { type: holdType }),
    );
    await expect(
      transition(receptionist, refused, 'REJECTED', 0),
    ).rejects.toThrow(invalid);
    await transition(
      receptionist,
      refused,
      'REJECTED',
      0,
      'PROVIDER_UNAVAILABLE',
    );
    expect((await reservation(refused)).status).toBe('REJECTED');
    await call(receptionist, bookSql(at(9, '10:00'), { patient: temporaryId }));
    const expired = await seedReservation(at(9, '12:00'), 30, 'REQUESTED');
    await expect(
      transition(receptionist, expired, 'CONFIRMED', 0),
    ).rejects.toThrow(invalid);
    expect(
      (await availability(patient, at(9, '12:00'), at(9, '13:00')))[0]
        .starts_at,
    ).toBe(plus(at(9, '12:00'), 0));
    const replacement = await call(
      anotherPatient,
      bookSql(at(9, '12:00'), { patient: anotherId }),
    );
    expect((await reservation(expired)).status).toBe('EXPIRED');
    expect((await reservation(replacement)).status).toBe('CONFIRMED');
  });

  it('cancels with an idempotent reason, releases capacity and keeps historical bookings intact', async () => {
    const scheduler = await schedule(
      alternative,
      otherProvider,
      day(10),
      day(11),
    );
    const start = at(10);
    const booking = await call(
      patient,
      bookSql(start, { provider: otherProvider }),
    );
    await expect(retireSchedule(alternative, scheduler)).rejects.toThrow(
      invalid,
    );
    await expect(
      transition(anotherPatient, booking, 'CANCELLED', 0, 'PATIENT_REQUEST'),
    ).rejects.toThrow(denied);
    await expect(transition(patient, booking, 'CANCELLED', 0)).rejects.toThrow(
      invalid,
    );
    const key = randomUUID();
    await transition(patient, booking, 'CANCELLED', 0, 'PATIENT_REQUEST', key);
    expect(
      await transition(
        patient,
        booking,
        'CANCELLED',
        0,
        'PATIENT_REQUEST',
        key,
      ),
    ).toBe(booking);
    await expect(
      transition(patient, booking, 'CANCELLED', 1, 'PATIENT_REQUEST'),
    ).rejects.toThrow(invalid);
    await expect(
      transition(alternative, booking, 'IN_PROGRESS', 1),
    ).rejects.toThrow(invalid);
    expect((await reservation(booking)).starts_at.toISOString()).toBe(
      plus(start, 0),
    );
    const newBooking = await call(
      patient,
      bookSql(start, { provider: otherProvider }),
    );
    await transition(patient, newBooking, 'CANCELLED', 0, 'PATIENT_REQUEST');
    await retireSchedule(alternative, scheduler);
    await expect(
      call(patient, bookSql(start, { provider: otherProvider })),
    ).rejects.toThrow(invalid);
  });

  it('records arrival and consultation separately and leaves the existing clinical encounter intact', async () => {
    const visit = await seedReservation(
      new Date(Date.now() - 5 * minute).toISOString(),
    );
    await expect(transition(doctor, visit, 'IN_PROGRESS', 0)).rejects.toThrow(
      invalid,
    );
    await expect(transition(patient, visit, 'CHECKED_IN', 0)).rejects.toThrow(
      denied,
    );
    const key = randomUUID();
    await transition(receptionist, visit, 'CHECKED_IN', 0, null, key);
    expect(
      await transition(receptionist, visit, 'CHECKED_IN', 0, null, key),
    ).toBe(visit);
    const arrived = await reservation(visit);
    expect(arrived).toMatchObject({
      status: 'CHECKED_IN',
      started_at: null,
      finished_at: null,
      version: 1,
    });
    expect(arrived.checked_in_at).toBeInstanceOf(Date);
    await expect(
      transition(receptionist, visit, 'CHECKED_IN', 1),
    ).rejects.toThrow(invalid);
    await expect(
      transition(alternative, visit, 'IN_PROGRESS', 1),
    ).rejects.toThrow(denied);
    await transition(doctor, visit, 'IN_PROGRESS', 1);
    expect(await reservation(visit)).toMatchObject({
      status: 'IN_PROGRESS',
      finished_at: null,
    });
    await transition(doctor, visit, 'COMPLETED', 2);
    const completed = await reservation(visit);
    expect(completed).toMatchObject({ status: 'COMPLETED', version: 3 });
    expect(completed.finished_at).toBeInstanceOf(Date);
    await expect(
      transition(receptionist, visit, 'CHECKED_IN', 3),
    ).rejects.toThrow(invalid);
    await expect(
      owner.query(
        "UPDATE hospitalflow_appointments.appointments SET status='CONFIRMED',version=version+1 WHERE id=$1",
        [visit],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(
        'DELETE FROM hospitalflow_appointments.appointments WHERE id=$1',
        [visit],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    const current = await baseline();
    expect(current[0].encounter).toEqual(oldRecords[0].encounter);
    expect(current[0].review).toEqual(oldRecords[0].review);
    expect(current[0].task).toEqual(oldRecords[0].task);
    await expect(
      query(
        doctor,
        Prisma.sql`SELECT hospitalflow_care.transition_encounter(
      ${a.hospital}::uuid,${legacy.encounter}::uuid,'CANCELLED')`,
      ),
    ).rejects.toThrow(invalid);
  });

  it('registers no-show only for an elapsed confirmed appointment', async () => {
    const visit = await seedReservation(
      new Date(Date.now() - 70 * minute).toISOString(),
    );
    const upcoming = await call(patient, bookSql(at(11)));
    await expect(
      transition(receptionist, upcoming, 'NO_SHOW', 0),
    ).rejects.toThrow(invalid);
    await expect(
      transition(receptionist, visit, 'CHECKED_IN', 0),
    ).rejects.toThrow(invalid);
    await expect(transition(doctor, visit, 'NO_SHOW', 0)).rejects.toThrow(
      denied,
    );
    await transition(receptionist, visit, 'NO_SHOW', 0);
    expect(await reservation(visit)).toMatchObject({
      status: 'NO_SHOW',
      checked_in_at: null,
    });
  });

  it('serializes cancellation against check-in and against consultation start', async () => {
    const upcoming = await seedReservation(
      new Date(Date.now() + 15 * minute).toISOString(),
      30,
      'CONFIRMED',
      otherProvider,
    );
    const outcomes = await Promise.allSettled([
      transition(receptionist, upcoming, 'CHECKED_IN', 0),
      transition(patient, upcoming, 'CANCELLED', 0, 'PATIENT_REQUEST'),
    ]);
    expect(
      outcomes.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      String(outcomes.find((result) => result.status === 'rejected')?.reason),
    ).toMatch(conflict);
    if ((await reservation(upcoming)).status === 'CHECKED_IN') {
      await transition(
        receptionist,
        upcoming,
        'CANCELLED',
        1,
        'PATIENT_REQUEST',
      );
    }
    const current = await seedReservation(
      new Date(Date.now() - 5 * minute).toISOString(),
      30,
      'CONFIRMED',
      otherProvider,
    );
    await transition(receptionist, current, 'CHECKED_IN', 0);
    const race = await Promise.allSettled([
      transition(alternative, current, 'IN_PROGRESS', 1),
      transition(receptionist, current, 'CANCELLED', 1, 'PATIENT_REQUEST'),
    ]);
    expect(race.filter((result) => result.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      String(race.find((result) => result.status === 'rejected')?.reason),
    ).toMatch(conflict);
    const last = await reservation(current);
    expect(last.checked_in_at).toBeInstanceOf(Date);
    if (last.status === 'IN_PROGRESS')
      await transition(alternative, current, 'COMPLETED', 2);
    else expect(last).toMatchObject({ status: 'CANCELLED', started_at: null });
  });

  it('rolls back a conflicting reschedule and retains a single linked replacement under concurrency', async () => {
    const original = await call(patient, bookSql(at(12)));
    const initial = await reservation(original);
    await call(
      receptionist,
      bookSql(at(12, '09:00'), { patient: temporaryId }),
    );
    await expect(
      reschedule(patient, original, at(12, '09:00')),
    ).rejects.toThrow(invalid);
    expect(await reservation(original)).toEqual(initial);
    await expect(
      reschedule(patient, original, at(12, '10:00'), 42),
    ).rejects.toThrow(conflict);
    await expect(
      reschedule(anotherPatient, original, at(12, '10:00')),
    ).rejects.toThrow(denied);
    const proposals = [at(12, '10:00'), at(12, '11:00')].map((start) => ({
      start,
      key: randomUUID(),
    }));
    const results = await Promise.allSettled(
      proposals.map((proposal) =>
        reschedule(patient, original, proposal.start, 0, proposal.key),
      ),
    );
    const winner = results.findIndex((item) => item.status === 'fulfilled');
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      String(results.find((item) => item.status === 'rejected')?.reason),
    ).toMatch(conflict);
    const proposal = proposals[winner];
    const saved = await reschedule(
      patient,
      original,
      proposal.start,
      0,
      proposal.key,
    );
    expect(await reservation(original)).toMatchObject({
      status: 'RESCHEDULED',
      starts_at: initial.starts_at,
      ends_at: initial.ends_at,
    });
    expect(await reservation(saved)).toMatchObject({
      status: 'CONFIRMED',
      rescheduled_from_id: original,
      patient_id: patientId,
    });
    const oldTimeline = await query<{
      event_type: string;
      changes: { replacementId?: string };
    }>(
      patient,
      Prisma.sql`SELECT event_type,changes FROM hospitalflow_appointments.booking_history(${a.hospital}::uuid,${original}::uuid)`,
    );
    expect(oldTimeline).toContainEqual(
      expect.objectContaining({
        event_type: 'appointment.booking.rescheduled',
        changes: expect.objectContaining({ replacementId: saved }),
      }),
    );
    await expect(
      query(
        anotherPatient,
        Prisma.sql`SELECT * FROM hospitalflow_appointments.booking_history(
      ${a.hospital}::uuid,${original}::uuid)`,
      ),
    ).rejects.toThrow(denied);
    await call(patient, bookSql(at(12)));
  });

  it('isolates waiting entries by patient and reception department without reserving a slot', async () => {
    const start = at(13);
    const waiting = (who: Actor, target = patientId) =>
      call(
        who,
        Prisma.sql`SELECT hospitalflow_appointments.join_waiting(
      ${a.hospital}::uuid,${target}::uuid,${shortType}::uuid,${provider}::uuid,
      ${day(13)}::date,${day(14)}::date,${randomUUID()}::uuid) AS value`,
      );
    const before = await availability(patient, start, plus(start, 60));
    const entry = await waiting(patient);
    expect(await availability(patient, start, plus(start, 60))).toEqual(before);
    await expect(waiting(patient)).rejects.toThrow(duplicate);
    await expect(waiting(anotherPatient)).rejects.toThrow(denied);
    await expect(waiting(outsideReception)).rejects.toThrow(denied);
    expect(await waiting(receptionist, temporaryId)).toEqual(
      expect.any(String),
    );
    const find = (who: Actor) =>
      query<{ id: string; status: string }>(
        who,
        Prisma.sql`SELECT id,status
      FROM hospitalflow_appointments.waiting_entries WHERE id=${entry}::uuid`,
      );
    expect(await find(patient)).toEqual([{ id: entry, status: 'WAITING' }]);
    expect(await find(receptionist)).toEqual([
      { id: entry, status: 'WAITING' },
    ]);
    expect(await find(anotherPatient)).toEqual([]);
    expect(await find(outsideReception)).toEqual([]);
    expect(await find(doctor)).toEqual([]);
    const withdraw = Prisma.sql`SELECT hospitalflow_appointments.withdraw_waiting(
      ${a.hospital}::uuid,${entry}::uuid,0,${randomUUID()}::uuid) AS value`;
    await expect(call(anotherPatient, withdraw)).rejects.toThrow(denied);
    expect(await call(patient, withdraw)).toBe(entry);
    expect(await call(patient, withdraw)).toBe(entry);
    expect(await find(patient)).toEqual([{ id: entry, status: 'WITHDRAWN' }]);
    expect(await waiting(patient)).not.toBe(entry);
  });

  it('serializes a hospital-wide closure and a booking into a consistent committed state', async () => {
    const start = at(14);
    const results = await Promise.allSettled([
      call(patient, bookSql(start)),
      exception(admin, null, start, plus(start, 30)),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      String(results.find((result) => result.status === 'rejected')?.reason),
    ).toMatch(invalid);
    if (results[0].status === 'fulfilled')
      expect((await reservation(results[0].value)).status).toBe('CONFIRMED');
    else
      expect(await availability(patient, start, plus(start, 30))).toEqual([]);
  });

  it('serializes schedule deactivation against booking', async () => {
    const scheduler = await schedule(
      alternative,
      otherProvider,
      day(15),
      day(16),
    );
    const start = at(15);
    const results = await Promise.allSettled([
      call(patient, bookSql(start, { provider: otherProvider })),
      retireSchedule(alternative, scheduler),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      String(results.find((result) => result.status === 'rejected')?.reason),
    ).toMatch(invalid);
    const {
      rows: [calendar],
    } = await owner.query(
      'SELECT retired_at IS NULL AS active FROM hospitalflow_appointments.working_schedules WHERE id=$1',
      [scheduler],
    );
    expect(calendar.active).toBe(results[0].status === 'fulfilled');
  });

  it('rejects a stale repeatable-read booking snapshot after an absence commits', async () => {
    const start = at(16);
    await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [patient.id],
      );
      await runtime.query(
        'SELECT count(id) FROM hospitalflow_appointments.appointments',
      );
      await exception(doctor, provider, start, plus(start, 30));
      await expect(
        runtime.query(
          'SELECT hospitalflow_appointments.book($1,$2,$3,$4,$5,$6)',
          [a.hospital, patientId, provider, shortType, start, randomUUID()],
        ),
      ).rejects.toMatchObject({ code: '40001' });
    } finally {
      await runtime.query('ROLLBACK');
    }
    await expect(call(patient, bookSql(start))).rejects.toThrow(invalid);
  });

  it('denies inaccessible rows, functions, direct mutation and audit tampering', async () => {
    const key = await call(patient, bookSql(at(17)));
    const read = (who: Actor) =>
      query<{ id: string }>(
        who,
        Prisma.sql`SELECT id
      FROM hospitalflow_appointments.appointments WHERE id=${key}::uuid`,
      );
    expect(await read(patient)).toEqual([{ id: key }]);
    expect(await read(doctor)).toEqual([{ id: key }]);
    expect(await read(receptionist)).toEqual([{ id: key }]);
    for (const actor of [
      anotherPatient,
      alternative,
      outsideReception,
      foreignReception,
      admin,
    ])
      expect(await read(actor)).toEqual([]);
    expect(
      await service.transaction(
        (tx) =>
          tx.$queryRaw`SELECT id FROM hospitalflow_appointments.appointments WHERE id=${key}::uuid`,
      ),
    ).toEqual([]);
    await expect(
      runtime.query(
        'SELECT * FROM hospitalflow_appointments.directory($1,$2,NULL)',
        [a.hospital, a.department],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT staff_id FROM hospitalflow_appointments.providers'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT originator_membership_id FROM hospitalflow_appointments.appointments',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "UPDATE hospitalflow_appointments.appointments SET status='CANCELLED' WHERE id=$1",
        [key],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_appointments.enter_mutation($1, ARRAY[]::text[])',
        [a.hospital],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "UPDATE hospitalflow_workflow.workflow_events SET details='{}' WHERE resource_id=$1",
        [key],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'UPDATE hospitalflow_workflow.outbox SET published_at=clock_timestamp()',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const anon = await fixture.connect(roles.anon);
    await expect(
      anon.query('SELECT id FROM hospitalflow_appointments.appointments'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      anon.query(
        'SELECT * FROM hospitalflow_appointments.directory($1,$2,NULL)',
        [a.hospital, a.department],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      owner.query(
        'UPDATE hospitalflow_appointments.appointments SET patient_id=$2,version=version+1 WHERE id=$1',
        [key, anotherId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('rechecks access before idempotent replay after profile, permission and hospital revocation', async () => {
    const sql = bookSql(at(18));
    const ref = await call(patient, sql);
    const removed = await owner.query<{
      role_id: string;
      permission_id: string;
    }>(
      `DELETE FROM hospitalflow_iam.role_permissions rp USING hospitalflow_iam.roles r,hospitalflow_iam.permissions p
       WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='PATIENT' AND p.code='appointment.booking.create.self'
       RETURNING rp.role_id,rp.permission_id`,
    );
    expect(removed.rows).toHaveLength(1);
    try {
      await expect(call(patient, sql)).rejects.toThrow(denied);
    } finally {
      const [row] = removed.rows;
      await owner.query(
        'INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id) VALUES($1,$2)',
        [row.role_id, row.permission_id],
      );
    }
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [patient.profile],
    );
    try {
      await expect(call(patient, sql)).rejects.toThrow(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow_iam.application_profiles SET status='ACTIVE' WHERE id=$1",
        [patient.profile],
      );
    }
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [a.hospital],
    );
    try {
      await expect(call(patient, sql)).rejects.toThrow(denied);
      await expect(directory(patient)).rejects.toThrow(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [a.hospital],
      );
    }
    expect(await call(patient, sql)).toBe(ref);
  });

  it('rolls back the reservation, audit, outbox and key together and attributes the successful retry', async () => {
    const key = randomUUID();
    const sql = bookSql(at(19), { key });
    let failedId: string | undefined;
    await expect(
      service.transactionAs(patient, async (tx) => {
        const [row] = await tx.$queryRaw<{ value: string }[]>(sql);
        failedId = row.value;
        throw new Error('deliberate rollback');
      }),
    ).rejects.toThrow('deliberate rollback');
    const {
      rows: [rolledBack],
    } = await owner.query(
      `SELECT (SELECT count(*)::int FROM hospitalflow_appointments.appointments WHERE id=$1) AS bookings,
        (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1) AS events,
        (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'appointmentId'=$1::text) AS outbox,
        (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS requests`,
      [failedId, key],
    );
    expect(rolledBack).toEqual({
      bookings: 0,
      events: 0,
      outbox: 0,
      requests: 0,
    });
    const saved = await call(patient, sql);
    expect(await call(patient, sql)).toBe(saved);
    const {
      rows: [event],
    } = await owner.query(
      `SELECT e.actor_auth_user_id AS actor,e.request_id,e.event_type,o.schema_version,o.payload,o.published_at
       FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
       WHERE e.hospital_id=$1 AND e.resource_id=$2`,
      [a.hospital, saved],
    );
    expect(event).toEqual({
      actor: patient.id,
      request_id: null,
      event_type: 'appointment.booking.created',
      schema_version: 1,
      payload: { appointmentId: saved },
      published_at: null,
    });
  });
});
