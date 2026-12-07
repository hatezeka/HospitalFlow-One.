import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { AuthorizationService } from '../../src/modules/authorization/authorization.service.js';
import { useHospitalTransaction } from '../../src/modules/hospital-context/hospital-context.service.js';
import { withContextualHttp } from '../support/contextual-http.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  careMigration,
  workflowMigration,
  coordinationMigration,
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
  foundationMigration,
  identityMigration,
  organizationMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = {
  id: string;
  email: null;
  profile: string;
  membership?: string;
  staff?: string;
};
type Location = {
  department?: string;
  ward?: string;
  room?: string;
  bed?: string;
  expected?: string | null;
};
const deny = /42501|Care operation denied|permission denied/i;
const integrity = /23514|required|inactive|does not match/i;
const duplicate = /23505|duplicate key/i;

describe('Patient and staff foundation on PostgreSQL 18', () => {
  let db: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let sync: Client;
  let service: DatabaseService;
  let h: string, foreign: string;
  let admin: Actor,
    clerk: Actor,
    doctor: Actor,
    nurse: Actor,
    unassigned: Actor,
    otherAdmin: Actor;
  let place: Awaited<ReturnType<typeof topology>>, otherPlace: typeof place;
  let before: Awaited<ReturnType<typeof history>>, after: typeof before;
  let preservedBefore: Awaited<ReturnType<typeof preserved>>;
  let originalPatientRead: Awaited<ReturnType<typeof patientReadCatalog>>;
  let counter = 0;

  function code(prefix: string) {
    return prefix + '-' + ++counter;
  }

  async function id(sql: string, args: unknown[] = []) {
    const result = await owner.query<{ id: string }>(sql, args);
    return result.rows[0].id;
  }

  async function hospital(label: string) {
    return id(
      "INSERT INTO hospitalflow.hospitals (code,name,timezone) VALUES ($1,'Spital sintetik','UTC') RETURNING id",
      [label],
    );
  }

  async function identity(hospitalId: string, role?: string): Promise<Actor> {
    const subject = randomUUID();
    const profile = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Person sintetik') RETURNING id",
      [subject],
    );
    const signed = { id: subject, email: null, profile };
    if (!role) return signed;
    const membership = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [hospitalId, profile],
    );
    await owner.query(
      'INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2',
      [membership, role],
    );
    return { ...signed, membership };
  }

  async function topology(hospitalId: string) {
    const building = await id(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,'B','Test') RETURNING id",
      [hospitalId],
    );
    const floor = await id(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Test') RETURNING id",
      [hospitalId, building],
    );
    const department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'D','Test') RETURNING id",
      [hospitalId],
    );
    const secondDepartment = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'E','Test') RETURNING id",
      [hospitalId],
    );
    const ward = await id(
      "INSERT INTO hospitalflow_org.wards(hospital_id,department_id,code,name) VALUES($1,$2,'W','Test') RETURNING id",
      [hospitalId, department],
    );
    const room = await id(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,'R','INPATIENT') RETURNING id",
      [hospitalId, floor],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id,ward_id) VALUES($1,$2,$3,$4)',
      [hospitalId, room, department, ward],
    );
    return { building, floor, department, secondDepartment, ward, room };
  }

  async function bed() {
    return id(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [h, place.room, code('BED')],
    );
  }

  function scalar<T>(actor: Actor, sql: Prisma.Sql): Promise<T> {
    return service.transactionAs(actor, async (tx) => {
      const [row] = await tx.$queryRaw<{ value: T }[]>(sql);
      return row.value;
    });
  }

  function registerStaff(
    actor: Actor,
    hospitalId: string,
    membership: string,
    label = code('STAFF'),
  ) {
    return scalar<string>(
      actor,
      Prisma.sql`SELECT hospitalflow_care.register_staff(${hospitalId}::uuid,${membership}::uuid,${label}) AS value`,
    );
  }

  async function staff(role: string) {
    const member = await identity(h, role);
    return {
      ...member,
      staff: await registerStaff(admin, h, member.membership!),
    };
  }

  function patient(actor = admin, hospitalId = h, label = code('PAT')) {
    return scalar<string>(
      actor,
      Prisma.sql`SELECT hospitalflow_care.register_patient(${hospitalId}::uuid,${label}) AS value`,
    );
  }

  function encounter(
    patientId: string,
    kind = 'INPATIENT',
    actor = clerk,
    hospitalId = h,
  ) {
    return scalar<string>(
      actor,
      Prisma.sql`SELECT hospitalflow_care.register_encounter(${hospitalId}::uuid,${patientId}::uuid,${code('ENC')},${kind}::hospitalflow_care.encounter_type) AS value`,
    );
  }

  function team(
    encounterId: string,
    member: Actor,
    kind: 'PHYSICIAN' | 'NURSE',
    add = true,
    actor = clerk,
    hospitalId = h,
  ) {
    return scalar<boolean>(
      actor,
      Prisma.sql`SELECT hospitalflow_care.set_team_assignment(${hospitalId}::uuid,${encounterId}::uuid,${member.staff}::uuid,${kind}::hospitalflow_care.care_team_kind,${add}) AS value`,
    );
  }

  function transition(encounterId: string, next: string, actor = doctor) {
    return service.transactionAs(
      actor,
      (tx) =>
        tx.$executeRaw`SELECT hospitalflow_care.transition_encounter(${h}::uuid,${encounterId}::uuid,${next}::hospitalflow_care.encounter_status)`,
    );
  }

  async function active(kind = 'INPATIENT') {
    const patientId = await patient();
    const encounterId = await encounter(patientId, kind);
    await team(encounterId, doctor, 'PHYSICIAN');
    await transition(encounterId, 'ACTIVE');
    return { patientId, encounterId };
  }

  function move(e: string, target: Location, actor = doctor, hospitalId = h) {
    return scalar<string | null>(
      actor,
      Prisma.sql`SELECT hospitalflow_care.move_encounter(
      ${hospitalId}::uuid,${e}::uuid,${target.department ?? null}::uuid,${target.ward ?? null}::uuid,
      ${target.room ?? null}::uuid,${target.bed ?? null}::uuid,${target.expected ?? null}::uuid) AS value`,
    );
  }

  function department(
    member: Actor,
    d = place.department,
    ward: string | null = null,
    add = true,
  ) {
    return scalar<boolean>(
      admin,
      Prisma.sql`SELECT hospitalflow_care.set_department_assignment(
      ${h}::uuid,${member.staff}::uuid,${d}::uuid,${ward}::uuid,${add}) AS value`,
    );
  }

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name, checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }

  async function preserved() {
    return (
      await owner.query(
        `SELECT h.id, h.tableoid::text AS hos_oid, m.id AS member,
      p.id AS profile, r.id AS room, r.tableoid::text AS room_oid FROM hospitalflow.hospitals h
      JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id = h.id
      JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
      JOIN hospitalflow_org.rooms r ON r.hospital_id = h.id WHERE h.id = $1 AND m.id = $2 AND r.id = $3`,
        [h, admin.membership, place.room],
      )
    ).rows;
  }

  beforeAll(async () => {
    db = await startPostgres('hospitalflow_p0204_test');
    owner = await db.connect(roles.migration);
    const config = await db.stageMigrations('organization');
    await runPrisma(db, owner, ['migrate', 'deploy', '--config', config]);
    before = await history();
    h = await hospital('CARE-A');
    foreign = await hospital('CARE-B');
    admin = await identity(h, 'HOSPITAL_ADMIN');
    otherAdmin = await identity(foreign, 'HOSPITAL_ADMIN');
    place = await topology(h);
    otherPlace = await topology(foreign);
    preservedBefore = await preserved();
    const prior = await db.stageMigrations('own-hospital-membership');
    await runPrisma(db, owner, ['migrate', 'deploy', '--config', prior]);
    runtime = await db.connect(roles.runtime);
    originalPatientRead = await patientReadCatalog();
    await runPrisma(db, owner, ['migrate', 'deploy']);
    after = await history();
    await runPrisma(db, owner, ['migrate', 'deploy']);
    sync = await db.connect(roles.sync);
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: db.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    clerk = await staff('RECEPTIONIST');
    doctor = await staff('DOCTOR');
    nurse = await staff('NURSE');
    unassigned = await staff('DOCTOR');
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await db?.stop();
    }
  });

  it('upgrades the three-migration history, preserves checksums and existing Hospital/IAM/Org records, and repeats unchanged', async () => {
    expect(before.map((row) => row.migration_name)).toEqual([
      foundationMigration,
      identityMigration,
      organizationMigration,
    ]);
    expect(after.slice(3).map((row) => row.migration_name)).toEqual([
      careMigration,
      workflowMigration,
      coordinationMigration,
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
    expect(after.slice(0, 3)).toEqual(before);
    expect(await history()).toEqual(after);
    expect(preservedBefore).toHaveLength(1);
    expect(await preserved()).toEqual(preservedBefore);
  });

  it('introspects all care models and compares the applied PostgreSQL schema with Prisma', async () => {
    const result = await runPrisma(db, owner, ['db', 'pull', '--print']);
    for (const model of [
      'Patient',
      'PatientAccountLink',
      'Staff',
      'StaffDepartmentAssignment',
      'Encounter',
      'EncounterLocation',
      'CareTeamAssignment',
      'CareEvent',
    ]) {
      expect(result.stdout).toContain('model ' + model + ' {');
    }
    await runPrisma(db, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
  });

  it('registers a temporary patient without an account and scopes the code to the hospital', async () => {
    const label = code('LOCAL');
    const first = await patient(admin, h, label);
    const second = await patient(otherAdmin, foreign, label);
    expect(second).not.toBe(first);
    const { rows } = await owner.query(
      `SELECT identity_status, verified_at,
      EXISTS (SELECT 1 FROM hospitalflow_care.patient_account_links WHERE patient_id = $1) AS linked
      FROM hospitalflow_care.patients WHERE id = $1`,
      [first],
    );
    expect(rows).toEqual([
      { identity_status: 'TEMPORARY', verified_at: null, linked: false },
    ]);
    await expect(patient(admin, h, label)).rejects.toThrow(duplicate);
    await expect(patient(admin, foreign)).rejects.toThrow(deny);
    await expect(patient(admin, h, 'invalid code')).rejects.toThrow(integrity);
  });

  it('requires trusted verification and a unique active link, reads only the linked patient, and revokes access without data loss', async () => {
    const first = await patient();
    const unrelated = await patient();
    const subject = await identity(h);
    const link = 'SELECT hospitalflow_care.set_patient_account($1,$2,$3,$4)';
    await expect(
      sync.query(link, [h, first, subject.profile, true]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      runtime.query(link, [h, first, subject.profile, true]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT hospitalflow_care.verify_patient($1,$2)', [
        h,
        first,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
    await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)', [
      h,
      first,
    ]);
    await sync.query(link, [h, first, subject.profile, true]);
    await expect(
      sync.query(link, [h, first, subject.profile, true]),
    ).rejects.toMatchObject({ code: '23505' });
    const visible = () =>
      service.transactionAs(subject, (tx) =>
        tx.patient.findMany({ select: { id: true } }),
      );
    expect(await visible()).toEqual([{ id: first }]);
    expect((await visible()).some(({ id }) => id === unrelated)).toBe(false);
    await sync.query(link, [h, first, subject.profile, false]);
    expect(await visible()).toEqual([]);
    const { rows } = await owner.query(
      'SELECT ended_at FROM hospitalflow_care.patient_account_links WHERE patient_id=$1',
      [first],
    );
    expect(rows[0].ended_at).toBeInstanceOf(Date);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_care.patients WHERE id=$1',
          [first],
        )
      ).rowCount,
    ).toBe(1);
  });

  it('blocks patient identity changes, raw searches, writes, audit modification and internal function execution', async () => {
    const key = await patient();
    await expect(
      runtime.query(
        "UPDATE hospitalflow_care.patients SET record_code = 'CHANGED' WHERE id=$1",
        [key],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,'BAD')",
        [h],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      owner.query(
        'UPDATE hospitalflow_care.patients SET hospital_id=$1 WHERE id=$2',
        [foreign, key],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query('DELETE FROM hospitalflow_care.patients WHERE id=$1', [key]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      runtime.query('SELECT id FROM hospitalflow_care.patient_account_links'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query("UPDATE hospitalflow_care.care_events SET action='UPDATE'"),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT hospitalflow_care.record_event()'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      owner.query('TRUNCATE hospitalflow_care.care_events'),
    ).rejects.toMatchObject({ code: '23514' });

    for (const role of [roles.anon, roles.authenticated]) {
      const login = await db.connect(role);
      await expect(
        login.query('SELECT id FROM hospitalflow_care.patients'),
      ).rejects.toMatchObject({ code: '42501' });
    }
    expect(
      (await runtime.query('SELECT id FROM hospitalflow_care.patients')).rows,
    ).toEqual([]);
    expect(await service.transactionAs(admin, (tx) => tx.patient.count())).toBe(
      0,
    );
  });

  it('denies raw runtime INSERT by RLS even after an isolated temporary table grant', async () => {
    await owner.query(
      `GRANT INSERT ON hospitalflow_care.patients TO ${roles.runtime}`,
    );
    try {
      await expect(
        service.transactionAs(
          admin,
          (tx) => tx.$executeRaw`
        INSERT INTO hospitalflow_care.patients(hospital_id, record_code)
        VALUES (${h}::uuid, ${code('DENIED')})
      `,
        ),
      ).rejects.toThrow(/row-level security|42501/i);
    } finally {
      await owner.query(
        `REVOKE INSERT ON hospitalflow_care.patients FROM ${roles.runtime}`,
      );
    }
  });

  it('enforces staff membership scope and prevents duplicate staff records', async () => {
    const foreignMember = await identity(foreign, 'NURSE');
    expect(doctor.staff).toBeTruthy();
    await expect(registerStaff(admin, h, doctor.membership!)).rejects.toThrow(
      duplicate,
    );
    await expect(registerStaff(admin, h, randomUUID())).rejects.toThrow(
      /23503|foreign key/i,
    );
    await expect(
      registerStaff(admin, h, foreignMember.membership!),
    ).rejects.toThrow(/23503|foreign key/i);
    await expect(
      registerStaff(doctor, h, foreignMember.membership!),
    ).rejects.toThrow(deny);
  });

  it('preserves department history, supports multiple departments and rejects inactive or inconsistent assignments', async () => {
    const member = await staff('NURSE');
    expect(await department(member)).toBe(true);
    expect(await department(member, place.secondDepartment)).toBe(true);
    await expect(department(member)).rejects.toThrow(duplicate);
    await expect(
      department(member, place.secondDepartment, place.ward),
    ).rejects.toThrow(integrity);
    await expect(department(member, otherPlace.department)).rejects.toThrow(
      integrity,
    );
    expect(await department(member, place.department, null, false)).toBe(true);
    const { rows } = await owner.query(
      'SELECT ended_at FROM hospitalflow_care.staff_department_assignments WHERE staff_id=$1 AND department_id=$2',
      [member.staff, place.department],
    );
    expect(rows[0].ended_at).toBeInstanceOf(Date);
    await scalar(
      admin,
      Prisma.sql`SELECT hospitalflow_care.set_staff_status(${h}::uuid,${member.staff!}::uuid,'INACTIVE') AS value`,
    );
    await expect(
      department(member, place.department, place.ward),
    ).rejects.toThrow(integrity);
    await owner.query(
      "UPDATE hospitalflow_org.departments SET status='INACTIVE' WHERE id=$1",
      [place.secondDepartment],
    );
    try {
      await expect(department(nurse, place.secondDepartment)).rejects.toThrow(
        integrity,
      );
    } finally {
      await owner.query(
        "UPDATE hospitalflow_org.departments SET status='ACTIVE' WHERE id=$1",
        [place.secondDepartment],
      );
    }
  });

  it('supports outpatient and temporary emergency encounters without beds and enforces isolation and lifecycle', async () => {
    const outpatient = await active('OUTPATIENT');
    const emergency = await active('EMERGENCY');
    expect(
      await service.transactionAs(doctor, (tx) =>
        tx.encounter.findUnique({
          where: { id: emergency.encounterId },
          select: {
            encounterType: true,
            status: true,
            patient: { select: { identityStatus: true } },
          },
        }),
      ),
    ).toEqual({
      encounterType: 'EMERGENCY',
      status: 'ACTIVE',
      patient: { identityStatus: 'TEMPORARY' },
    });
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_care.encounter_locations WHERE encounter_id=ANY($1::uuid[])',
          [[outpatient.encounterId, emergency.encounterId]],
        )
      ).rowCount,
    ).toBe(0);
    await expect(encounter(randomUUID())).rejects.toThrow(integrity);
    await expect(encounter(await patient(otherAdmin, foreign))).rejects.toThrow(
      integrity,
    );
    await expect(encounter(emergency.patientId, 'INVALID')).rejects.toThrow(
      /22P02|invalid input/i,
    );
    await expect(
      transition(outpatient.encounterId, 'COMPLETED', unassigned),
    ).rejects.toThrow(deny);
    await expect(
      owner.query(
        "UPDATE hospitalflow_care.encounters SET status='COMPLETED',closed_at=opened_at - interval '1 day' WHERE id=$1",
        [outpatient.encounterId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await transition(outpatient.encounterId, 'COMPLETED');
    await expect(transition(outpatient.encounterId, 'ACTIVE')).rejects.toThrow(
      deny,
    );
  });

  it('checks care assignments against staff role, hospital, lifecycle and active encounter context', async () => {
    const key = await encounter(await patient());
    await expect(team(key, nurse, 'PHYSICIAN')).rejects.toThrow(integrity);
    await expect(
      team(key, doctor, 'PHYSICIAN', true, unassigned),
    ).rejects.toThrow(deny);
    await expect(team(key, clerk, 'PHYSICIAN')).rejects.toThrow(deny);
    const foreignMember = await identity(foreign, 'DOCTOR');
    const foreignStaff = {
      ...foreignMember,
      staff: await registerStaff(
        otherAdmin,
        foreign,
        foreignMember.membership!,
      ),
    };
    await expect(team(key, foreignStaff, 'PHYSICIAN')).rejects.toThrow(
      integrity,
    );
    const inactive = await staff('NURSE');
    await scalar(
      admin,
      Prisma.sql`SELECT hospitalflow_care.set_staff_status(${h}::uuid,${inactive.staff!}::uuid,'INACTIVE') AS value`,
    );
    await expect(team(key, inactive, 'NURSE')).rejects.toThrow(integrity);

    expect(await team(key, doctor, 'PHYSICIAN')).toBe(true);
    await expect(team(key, unassigned, 'PHYSICIAN')).rejects.toThrow(duplicate);
    expect(await team(key, nurse, 'NURSE')).toBe(true);
    await expect(team(key, nurse, 'NURSE')).rejects.toThrow(duplicate);
    const read = (actor: Actor) =>
      service.transactionAs(actor, (tx) =>
        tx.encounter.count({ where: { id: key } }),
      );
    expect(await read(nurse)).toBe(1);
    expect(await read(unassigned)).toBe(0);
    expect(await team(key, nurse, 'NURSE', false)).toBe(true);
    expect(await read(nurse)).toBe(0);
  });

  it('denies contextual reads when profiles, staff, memberships or the hospital are deactivated', async () => {
    const { patientId, encounterId } = await active();
    const testNurses = [
      await staff('NURSE'),
      await staff('NURSE'),
      await staff('NURSE'),
    ];
    const canRead = (actor: Actor) =>
      service.transactionAs(actor, (tx) =>
        tx.patient.count({ where: { id: patientId } }),
      );
    for (const person of testNurses) {
      await team(encounterId, person, 'NURSE', true, doctor);
      expect(await canRead(person)).toBe(1);
    }
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [testNurses[0].profile],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [testNurses[1].membership],
    );
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [testNurses[2].staff],
    );
    for (const person of testNurses) expect(await canRead(person)).toBe(0);
    expect(await canRead(otherAdmin)).toBe(0);
    expect(await canRead(admin)).toBe(0);
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [h],
    );
    try {
      expect(await canRead(doctor)).toBe(0);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [h],
      );
    }
  });

  it('assigns department and room consistently, retains history and rejects foreign placements', async () => {
    const { encounterId: e } = await active();
    const first = await move(e, { department: place.department });
    await expect(
      move(e, {
        room: place.room,
        department: place.secondDepartment,
        expected: first,
      }),
    ).rejects.toThrow(integrity);
    await expect(
      move(e, { department: otherPlace.department, expected: first }),
    ).rejects.toThrow(integrity);
    await expect(
      move(e, {
        department: place.secondDepartment,
        ward: place.ward,
        expected: first,
      }),
    ).rejects.toThrow(integrity);
    await expect(
      move(e, { room: place.room, expected: first }, unassigned),
    ).rejects.toThrow(deny);
    const next = await move(e, { room: place.room, expected: first });
    expect(next).not.toBe(first);
    const { rows } = await owner.query(
      `SELECT id,room_id,ward_id,started_at,ended_at FROM hospitalflow_care.encounter_locations
      WHERE encounter_id=$1 ORDER BY (ended_at IS NULL)`,
      [e],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      id: first,
      room_id: null,
      ward_id: null,
      ended_at: rows[1].started_at,
    });
    expect(rows[1]).toMatchObject({
      id: next,
      room_id: place.room,
      ward_id: place.ward,
      ended_at: null,
    });
  });

  it('prevents bed occupancy when any physical or organizational parent is inactive', async () => {
    const { encounterId: e } = await active();
    const target = await bed();
    for (const [table, key] of [
      ['beds', target],
      ['rooms', place.room],
      ['floors', place.floor],
      ['buildings', place.building],
      ['departments', place.department],
      ['wards', place.ward],
    ] as const) {
      await owner.query(
        `UPDATE hospitalflow_org.${table} SET status='INACTIVE' WHERE id=$1`,
        [key],
      );
      try {
        await expect(move(e, { bed: target })).rejects.toThrow(integrity);
      } finally {
        await owner.query(
          `UPDATE hospitalflow_org.${table} SET status='ACTIVE' WHERE id=$1`,
          [key],
        );
      }
    }
    const outside = await id(
      "INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,'FOREIGN') RETURNING id",
      [foreign, otherPlace.room],
    );
    await expect(move(e, { bed: outside })).rejects.toThrow(integrity);
    await transition(e, 'COMPLETED');
    await expect(move(e, { bed: target })).rejects.toThrow(deny);
  });

  it('assigns, transfers and releases atomically, preserving original occupancy on a failed transfer', async () => {
    const { encounterId: e } = await active();
    const { encounterId: other } = await active();
    const oldBed = await bed(),
      busy = await bed(),
      nextBed = await bed();
    const first = await move(e, { bed: oldBed });
    const occupied = await move(other, { bed: busy });
    await expect(move(e, { bed: busy, expected: first })).rejects.toThrow(
      duplicate,
    );
    const original = await owner.query(
      'SELECT id,bed_id FROM hospitalflow_care.encounter_locations WHERE encounter_id=$1 AND ended_at IS NULL',
      [e],
    );
    expect(original.rows).toEqual([{ id: first, bed_id: oldBed }]);
    const next = await move(e, { bed: nextBed, expected: first });
    await expect(transition(e, 'COMPLETED')).rejects.toThrow(integrity);
    const moved = await owner.query(
      `SELECT old.ended_at, fresh.started_at,
      (SELECT count(DISTINCT ev.details->>'transaction')::int FROM hospitalflow_care.care_events ev
        WHERE (ev.entity_id=old.id AND ev.action='UPDATE') OR (ev.entity_id=fresh.id AND ev.action='INSERT')) AS transactions
      FROM hospitalflow_care.encounter_locations old, hospitalflow_care.encounter_locations fresh WHERE old.id=$1 AND fresh.id=$2`,
      [first, next],
    );
    expect(moved.rows[0].ended_at).toEqual(moved.rows[0].started_at);
    expect(moved.rows[0].transactions).toBe(1);
    expect(await move(e, { expected: next })).toBeNull();
    expect(await move(other, { expected: occupied })).toBeNull();
    const room = await owner.query(
      'SELECT status FROM hospitalflow_org.rooms WHERE id=$1',
      [place.room],
    );
    expect(room.rows).toEqual([{ status: 'ACTIVE' }]);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_care.encounter_locations WHERE encounter_id=$1 AND ended_at IS NULL',
          [e],
        )
      ).rowCount,
    ).toBe(0);
    await transition(e, 'COMPLETED');
  });

  it('rejects concurrent duplicate bed occupancy and stale concurrent placements of the same encounter', async () => {
    const { encounterId: first } = await active(),
      { encounterId: second } = await active(),
      { encounterId: third } = await active();
    const shared = await bed(),
      one = await bed(),
      two = await bed();
    const bedRace = await Promise.allSettled([
      move(first, { bed: shared }),
      move(second, { bed: shared }),
    ]);
    expect(bedRace.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(bedRace).toContainEqual(
      expect.objectContaining({
        status: 'rejected',
        reason: expect.objectContaining({
          message: expect.stringMatching(duplicate),
        }),
      }),
    );
    const encounterRace = await Promise.allSettled([
      move(third, { bed: one }),
      move(third, { bed: two }),
    ]);
    expect(encounterRace.filter((x) => x.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(encounterRace).toContainEqual(
      expect.objectContaining({
        status: 'rejected',
        reason: expect.objectContaining({
          message: expect.stringMatching(/40001|Current location changed/i),
        }),
      }),
    );
  });

  it('serializes concurrent registry, staff department and care team duplicates', async () => {
    const label = code('CONCURRENT');
    const person = await staff('NURSE');
    const { encounterId: e } = await active();
    for (const run of [
      () => patient(admin, h, label),
      () => department(person),
      () => team(e, person, 'NURSE', true, doctor),
    ]) {
      const results = await Promise.allSettled([run(), run()]);
      expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      expect(results).toContainEqual(
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({
            message: expect.stringMatching(duplicate),
          }),
        }),
      );
    }
  });

  it('rolls back the record and audit event and clears identity on a reused Prisma connection', async () => {
    const marker = new Error('Intentional rollback');
    let written: string | undefined;
    const context = () =>
      service.transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          { pid: number; actor: string | null }[]
        >`SELECT pg_backend_pid() AS pid,hospitalflow_iam.auth_subject() AS actor`;
        return { ...row, count: await tx.patient.count() };
      });
    const initial = await context();
    expect(initial).toMatchObject({ actor: null, count: 0 });
    await expect(
      service.transactionAs(admin, async (tx) => {
        const [row] = await tx.$queryRaw<
          { value: string; pid: number }[]
        >`SELECT hospitalflow_care.register_patient(${h}::uuid,${code('ROLL')}) AS value, pg_backend_pid() AS pid`;
        expect(row.pid).toBe(initial.pid);
        written = row.value;
        throw marker;
      }),
    ).rejects.toBe(marker);
    expect(await context()).toEqual(initial);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_care.patients WHERE id=$1',
          [written],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_care.care_events WHERE entity_id=$1',
          [written],
        )
      ).rowCount,
    ).toBe(0);
    await patient();
    expect(await context()).toEqual(initial);
  });

  it('isolates concurrent verified identities and denies cross-hospital patient reads on the runtime pool', async () => {
    const own = await active();
    const foreignPatient = await patient(otherAdmin, foreign);
    const check = (actor: Actor) =>
      service.transactionAs(actor, async (tx) => {
        const [row] = await tx.$queryRaw<
          { pid: number; actor: string }[]
        >`SELECT pg_backend_pid() AS pid,hospitalflow_iam.auth_subject() AS actor FROM pg_sleep(0.07)`;
        const visible = await tx.patient.findMany({
          where: { id: { in: [own.patientId, foreignPatient] } },
          select: { id: true },
        });
        return { ...row, visible };
      });
    const [a, b] = await Promise.all([check(doctor), check(otherAdmin)]);
    expect(a.actor).toBe(doctor.id);
    expect(b.actor).toBe(otherAdmin.id);
    expect(a.pid).not.toBe(b.pid);
    expect(a.visible).toEqual([{ id: own.patientId }]);
    expect(b.visible).toEqual([]);
  });

  it('verifies RLS, ownership, protected write policies, partial indexes and no patient-read grant to hospital administrators', async () => {
    const flags = await runtime.query(
      'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
    );
    expect(flags.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
    const catalog =
      await owner.query(`SELECT relrowsecurity,relowner::regrole::text AS owner FROM pg_class
      WHERE relnamespace='hospitalflow_care'::regnamespace AND relkind='r'`);
    expect(catalog.rows).toHaveLength(11);
    expect(
      catalog.rows.every(
        (row) => row.relrowsecurity && row.owner === roles.migration,
      ),
    ).toBe(true);
    const activeIndex =
      await owner.query(`SELECT c.relname AS indexname FROM pg_index i
      JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'hospitalflow_care' AND i.indpred IS NOT NULL AND i.indisunique AND i.indisvalid
      ORDER BY c.relname`);
    expect(activeIndex.rows.map((row) => row.indexname)).toEqual([
      'care_team_one_active_physician',
      'care_team_one_active_staff',
      'encounter_location_one_active',
      'encounter_location_one_active_bed',
      'patient_link_one_active_patient',
      'patient_link_one_active_profile_per_hospital',
      'staff_department_one_active',
      'staff_specializations_one_active',
    ]);
    const policy =
      await owner.query(`SELECT with_check FROM pg_policies WHERE schemaname='hospitalflow_care'
      AND tablename='patients' AND policyname='patients_deny_update'`);
    expect(policy.rows).toEqual([{ with_check: 'false' }]);
    const permission =
      await owner.query(`SELECT p.code FROM hospitalflow_iam.permissions p JOIN hospitalflow_iam.role_permissions rp ON rp.permission_id=p.id
      JOIN hospitalflow_iam.roles r ON r.id=rp.role_id WHERE r.code='HOSPITAL_ADMIN' AND p.code LIKE 'patient.record.read.%'`);
    expect(permission.rows).toEqual([]);
  });

  it('serves minimal verified patient context over HTTPS-authenticated HTTP and denies substitutions or revoked links', async () => {
    const signed = await identity(h, 'PATIENT');
    const own = await patient();
    const other = await patient();
    const outside = await patient(otherAdmin, foreign);
    const roleless = await identity(h);
    await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, roleless.profile],
    );
    const link = 'SELECT hospitalflow_care.set_patient_account($1,$2,$3,$4)';
    await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)', [h, own]);
    await sync.query(link, [h, own, signed.profile, true]);
    await withContextualHttp(db.urlFor(roles.runtime), async (http) => {
      const lookup = (key: string, actor = signed, target = h) =>
        http.get('patients/' + key, actor, target);
      await lookup(own.toUpperCase()).expect(200, { patientId: own });
      const hidden = await lookup(other).expect(404);
      expect(hidden.body).toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
      await lookup(randomUUID()).expect(404, hidden.body);
      await lookup(outside).expect(404, hidden.body);
      await lookup(outside, signed, foreign).expect(403);
      await lookup(own, roleless).expect(403);
      await lookup('invalid').expect(400);
      await sync.query(link, [h, own, signed.profile, false]);
      await lookup(own).expect(404, hidden.body);
    });
  });

  it('checks Care relationships over HTTP for both clinicians and binds the encounter to its actual parent patient', async () => {
    const first = await patient();
    const second = await patient();
    const visit = await encounter(first);
    const secondVisit = await encounter(second);
    const physician = await staff('DOCTOR');
    const assignedNurse = await staff('NURSE');
    const unassignedNurse = await staff('NURSE');
    await team(visit, physician, 'PHYSICIAN');
    await team(visit, assignedNurse, 'NURSE');
    await team(secondVisit, physician, 'PHYSICIAN');

    await withContextualHttp(db.urlFor(roles.runtime), async (http) => {
      const lookup = (actor: Actor, patientId = first, visitId = visit) =>
        http.get(`patients/${patientId}/encounters/${visitId}`, actor, h);
      const projection = { patientId: first, encounterId: visit, status: 'REGISTERED' };
      await lookup(physician).expect(200, projection);
      await lookup(assignedNurse).expect(200, projection);
      await lookup(physician, second, secondVisit).expect(200);
      await lookup(physician, second).expect(404);
      await lookup(unassigned).expect(404);
      await lookup(unassignedNurse).expect(404);
      await lookup(admin).expect(403);

      const revoke = vi.fn(async () => {
        expect(await team(visit, physician, 'PHYSICIAN', false)).toBe(true);
      });
      http.setBeforeOperation(revoke);
      await lookup(physician).expect(404);
      expect(revoke).toHaveBeenCalledOnce();
    });
  });

  it('sees a Care relationship revocation committed after in-transaction RBAC and clears the subject on the reused connection', async () => {
    const record = await patient();
    const visit = await encounter(record);
    const physician = await staff('DOCTOR');
    await team(visit, physician, 'PHYSICIAN');
    await withContextualHttp(db.urlFor(roles.runtime), async (http) => {
      const authorization = http.app.get(AuthorizationService);
      const original = authorization.require.bind(authorization);
      let checks = 0;
      let operationPid: number | undefined;
      const spy = vi.spyOn(authorization, 'require').mockImplementation(async (scope, rules) => {
        await original(scope, rules);
        if (++checks !== 3) return;
        await useHospitalTransaction(scope, h, async (tx) => {
          const [row] = await tx.$queryRaw<{ pid: number; subject: string; mode: string; principal: string }[]>`
            SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS subject,
              current_setting('transaction_isolation') AS mode, current_user AS principal
          `;
          expect(row).toMatchObject({ subject: physician.id, mode: 'read committed', principal: roles.runtime });
          operationPid = row.pid;
        });
        expect(await team(visit, physician, 'PHYSICIAN', false)).toBe(true);
      });
      try {
        await http.get(`patients/${record}/encounters/${visit}`, physician, h).expect(404);
        expect(checks).toBe(3);
        expect(operationPid).toEqual(expect.any(Number));
        const [reused] = await http.app.get(DatabaseService).transaction(
          (tx) => tx.$queryRaw<{ pid: number; subject: string | null }[]>`
            SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS subject
          `,
        );
        expect(reused).toEqual({ pid: operationPid, subject: null });
      } finally {
        spy.mockRestore();
      }
    });
  });

  it('uses active own department and ward assignments under runtime RLS and rechecks staff status', async () => {
    const worker = await staff('CLEANER');
    const change = (active: boolean) => scalar<boolean>(
      admin,
      Prisma.sql`SELECT hospitalflow_care.set_department_assignment(
        ${h}::uuid, ${worker.staff}::uuid, ${place.department}::uuid, ${place.ward}::uuid, ${active}
      ) AS value`,
    );
    await change(true);
    await withContextualHttp(db.urlFor(roles.runtime), async (http) => {
      const lookup = (department = place.department) =>
        http.get(`departments/${department}/assignments`, worker, h);
      await lookup().expect(200, [{
        staffId: worker.staff, departmentId: place.department, wardId: place.ward,
      }]);
      await lookup(place.secondDepartment).expect(404);
      await change(false);
      await lookup().expect(404);
      await change(true);
      await scalar(
        admin,
        Prisma.sql`SELECT hospitalflow_care.set_staff_status(
          ${h}::uuid, ${worker.staff}::uuid, 'INACTIVE'::hospitalflow_care.registry_status
        ) AS value`,
      );
      await lookup().expect(404);
    });
  });

  async function patientReadCatalog() {
    const [access] = (await runtime.query(`SELECT
      has_table_privilege(current_user, 'hospitalflow_care.patient_account_links', 'SELECT') AS links,
      has_function_privilege(current_user, 'hospitalflow_workflow.linked_patient(uuid,uuid)', 'EXECUTE') AS own_predicate,
      has_function_privilege(current_user, 'hospitalflow_care.may_read_patient(uuid,uuid)', 'EXECUTE') AS combined_predicate,
      has_function_privilege(current_user, to_regprocedure('hospitalflow_care.own_verified_patient_context(uuid,uuid)'), 'EXECUTE') AS dedicated
    `)).rows;
    const policy = await owner.query(`SELECT qual FROM pg_policies
      WHERE schemaname = 'hospitalflow_care' AND tablename = 'patients' AND cmd = 'SELECT'`);
    return { access, policies: policy.rows };
  }

  it('confirms that the patient RLS policy combines own and assigned Care access without a separate runtime self-only contract', async () => {
    expect(originalPatientRead).toEqual({
      access: { links: false, own_predicate: false, combined_predicate: true, dedicated: null },
      policies: [{ qual: 'hospitalflow_care.may_read_patient(hospital_id, id)' }],
    });
    expect(await patientReadCatalog()).toEqual({
      ...originalPatientRead,
      access: { ...originalPatientRead.access, dedicated: true },
    });
  });
});
