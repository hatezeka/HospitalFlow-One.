import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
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
  roles,
  runPrisma,
  startPostgres,
  workflowMigration,
} from './postgres-fixture.js';

type Actor = {
  id: string;
  email: null;
  profile: string;
  membership: string;
  staff: string;
};
type Encounter = {
  id: string;
  patient: string;
  hospital: string;
  doctor: Actor;
};
type Consultation = {
  id: string;
  task: string;
  escalation: string;
  offer: string;
};
type Outcome =
  | 'REVIEW_COMPLETED'
  | 'ADDITIONAL_INFORMATION_REQUIRED'
  | 'NURSING_FOLLOW_UP_REQUIRED';
const denied = /42501|operation denied|permission denied/i;
const invalid = /23514|blocked|ineligible|required|unresolved/i;
const conflict = /40001|version conflict|could not serialize/i;
const duplicate = /23505|duplicate key/i;

describe('Clinical coordination on isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let service: DatabaseService;
  let hospital: string;
  let foreignHospital: string;
  let department: string;
  let foreignDepartment: string;
  let lead: Actor;
  let nurse: Actor;
  let otherNurse: Actor;
  let doctor: Actor;
  let otherDoctor: Actor;
  let foreignDoctor: Actor;
  let cleaner: Actor;
  let admin: Actor;
  let previous: Awaited<ReturnType<typeof history>>;
  let deployed: typeof previous;
  let previousData: Awaited<ReturnType<typeof historicalData>>;
  let historicalRequest: string;
  let historicalTask: string;
  let legacyClosedTask: string;

  function call<T = string>(actor: Actor, sql: Prisma.Sql) {
    return service.transactionAs(actor, async (tx) => {
      const [row] = await tx.$queryRaw<{ value: T }[]>(sql);
      return row.value;
    });
  }

  async function insertId(sql: string, parameters: unknown[]) {
    const {
      rows: [record],
    } = await owner.query<{ id: string }>(sql, parameters);
    return record.id;
  }

  async function makeActor(
    code: string,
    hospitalId = hospital,
  ): Promise<Actor> {
    const subject = randomUUID();
    const profile = await insertId(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Test') RETURNING id",
      [subject],
    );
    const membership = await insertId(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [hospitalId, profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL'",
      [membership, code],
    );
    const staff = await insertId(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [hospitalId, membership, subject.slice(0, 8).toUpperCase()],
    );
    return { id: subject, email: null, profile, membership, staff };
  }

  async function encounter(physician = doctor): Promise<Encounter> {
    const code = randomUUID().slice(0, 8).toUpperCase();
    const patient = await insertId(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',CURRENT_TIMESTAMP) RETURNING id",
      [hospital, code],
    );
    const id = await insertId(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'OUTPATIENT') RETURNING id",
      [hospital, patient, physician.staff, code],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN'),($1,$2,$4,'NURSE'),($1,$2,$5,'NURSE'),($1,$2,$6,'NURSE')",
      [
        hospital,
        id,
        physician.staff,
        lead.staff,
        nurse.staff,
        otherNurse.staff,
      ],
    );
    await transition({ id, patient, hospital, doctor: physician }, 'ACTIVE');
    return { id, patient, hospital, doctor: physician };
  }

  function transition(
    context: Encounter,
    next: 'ACTIVE' | 'COMPLETED' | 'CANCELLED',
  ) {
    return call<boolean>(
      context.doctor,
      Prisma.sql`SELECT true AS value FROM hospitalflow_care.transition_encounter(${context.hospital}::uuid,${context.id}::uuid,${next}::hospitalflow_care.encounter_status)`,
    );
  }

  function assistance(
    context: Encounter,
    actor = lead,
    key = randomUUID(),
    patient = context.patient,
  ) {
    return call(
      actor,
      Prisma.sql`SELECT hospitalflow_workflow.create_request(${context.hospital}::uuid,
      'PATIENT_ASSISTANCE',${patient}::uuid,${context.id}::uuid,NULL,NULL,NULL,${key}::uuid) AS value`,
    );
  }

  async function state(
    key: string,
    table: 'tasks' | 'service_requests' = 'tasks',
  ) {
    const {
      rows: [row],
    } = await owner.query<{
      status: string;
      version: number;
      priority: string;
    }>(
      `SELECT status,version,priority FROM hospitalflow_workflow.${table} WHERE id=$1`,
      [key],
    );
    return row;
  }

  async function assign(
    task: string,
    staff: Actor,
    by = lead,
    replace = false,
    expected?: number,
  ) {
    const version = expected ?? (await state(task)).version;
    return call(
      by,
      Prisma.sql`SELECT hospitalflow_workflow.assign_task(${hospital}::uuid,${task}::uuid,
      ${staff.staff}::uuid,${replace},${version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function accept(
    task: string,
    offer: string,
    actor: Actor,
    accepted = true,
  ) {
    const { version } = await state(task);
    return call(
      actor,
      Prisma.sql`SELECT hospitalflow_workflow.respond_assignment(${hospital}::uuid,
      ${offer}::uuid,${accepted},${version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function advance(
    task: string,
    action: 'START' | 'COMPLETE' | 'CANCEL',
    actor = nurse,
  ) {
    const { version } = await state(task);
    return call(
      actor,
      Prisma.sql`SELECT hospitalflow_workflow.advance_task(${hospital}::uuid,${task}::uuid,
      ${action},${version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function complete(request: string, cancel = false, expected?: number) {
    const version =
      expected ?? (await state(request, 'service_requests')).version;
    return call(
      lead,
      Prisma.sql`SELECT hospitalflow_workflow.finish_request(${hospital}::uuid,
      ${request}::uuid,${cancel},${version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function prepareNursing(context?: Encounter, requestId?: string) {
    const at = context ?? (await encounter());
    const request = requestId ?? (await assistance(at));
    const { version } = await state(request, 'service_requests');
    const task = await call(
      lead,
      Prisma.sql`SELECT hospitalflow_workflow.create_task(${hospital}::uuid,
      ${request}::uuid,'NURSING',NULL,true,false,${version},${randomUUID()}::uuid) AS value`,
    );
    const offer = await assign(task, nurse);
    await accept(task, offer, nurse);
    await advance(task, 'START');
    return { at, request, task, offer };
  }

  function escalationSql(
    task: string,
    version: number,
    key: string,
    physician = doctor,
    destination = department,
    tenant = hospital,
  ) {
    return Prisma.sql`SELECT hospitalflow_coordination.escalate_to_doctor(${tenant}::uuid,${task}::uuid,
      ${physician.staff}::uuid,${destination}::uuid,'ASSISTANCE',${version},${key}::uuid) AS value`;
  }

  async function review(
    task: string,
    physician = doctor,
    start = true,
  ): Promise<Consultation> {
    const { version } = await state(task);
    const id = await call(
      nurse,
      escalationSql(task, version, randomUUID(), physician),
    );
    const {
      rows: [row],
    } = await owner.query<Omit<Consultation, 'id'>>(
      `SELECT c.doctor_task_id AS task,c.escalation_id AS escalation,a.id AS offer
        FROM hospitalflow_coordination.reviews c JOIN hospitalflow_workflow.task_assignments a ON a.task_id=c.doctor_task_id
        WHERE c.id=$1 AND a.ended_at IS NULL`,
      [id],
    );
    if (start) {
      await accept(row.task, row.offer, physician);
      await advance(row.task, 'START', physician);
    }
    return { id, ...row };
  }

  function responseSql(
    reviewId: string,
    outcome: Outcome,
    version: number,
    key: string,
    tenant = hospital,
  ) {
    return Prisma.sql`SELECT hospitalflow_coordination.submit_response(${tenant}::uuid,${reviewId}::uuid,
      ${outcome}::hospitalflow_coordination.response_outcome,${version},${key}::uuid) AS value`;
  }

  async function submit(
    c: Consultation,
    outcome: Outcome = 'REVIEW_COMPLETED',
    actor = doctor,
  ) {
    return call(
      actor,
      responseSql(c.id, outcome, (await state(c.task)).version, randomUUID()),
    );
  }

  function clarificationSql(response: string, version: number, key: string) {
    return Prisma.sql`SELECT hospitalflow_coordination.supply_clarification(${hospital}::uuid,${response}::uuid,
      'INFORMATION_PROVIDED',${version},${key}::uuid) AS value`;
  }

  function acknowledgmentSql(response: string, version: number, key: string) {
    return Prisma.sql`SELECT hospitalflow_coordination.acknowledge_response(${hospital}::uuid,${response}::uuid,
      ${version},${key}::uuid) AS value`;
  }

  async function acknowledge(
    response: string,
    nursingTask: string,
    actor = nurse,
  ) {
    return call(
      actor,
      acknowledgmentSql(
        response,
        (await state(nursingTask)).version,
        randomUUID(),
      ),
    );
  }

  async function resolve(c: Consultation, task: string, actor = nurse) {
    const { version } = await state(task);
    return call(
      actor,
      Prisma.sql`SELECT hospitalflow_coordination.resolve_review(${hospital}::uuid,
      ${c.id}::uuid,${version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function followUp(c: Consultation) {
    const {
      rows: [row],
    } = await owner.query<{ task: string; offer: string; response: string }>(
      `SELECT f.task_id AS task,f.response_id AS response,a.id AS offer FROM hospitalflow_coordination.follow_ups f
       JOIN hospitalflow_workflow.task_assignments a ON a.task_id=f.task_id AND a.ended_at IS NULL WHERE f.review_id=$1`,
      [c.id],
    );
    return row;
  }

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }

  async function historicalData() {
    return (
      await owner.query(
        `SELECT h.id,m.id AS membership,d.id AS department,e.id AS encounter,e.patient_id,
        r.version AS request_version,t.status AS task_status,t.version AS task_version
       FROM hospitalflow_workflow.tasks t JOIN hospitalflow_workflow.service_requests r ON r.id=t.request_id
       JOIN hospitalflow.hospitals h ON h.id=r.hospital_id JOIN hospitalflow_iam.hospital_memberships m ON m.id=r.originator_membership_id
       JOIN hospitalflow_org.departments d ON d.hospital_id=h.id JOIN hospitalflow_care.encounters e ON e.id=r.encounter_id
       WHERE d.id=$1 AND r.id=$2 AND t.id=$3`,
        [department, historicalRequest, historicalTask],
      )
    ).rows;
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0206_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('workflow');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    previous = await history();
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    runtime = await fixture.connect(roles.runtime);
    hospital = await insertId(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('COORD-A','Test','UTC') RETURNING id",
      [],
    );
    foreignHospital = await insertId(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('COORD-B','Test','UTC') RETURNING id",
      [],
    );
    department = await insertId(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'D','Test') RETURNING id",
      [hospital],
    );
    foreignDepartment = await insertId(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'D','Test') RETURNING id",
      [foreignHospital],
    );
    lead = await makeActor('HEAD_NURSE');
    nurse = await makeActor('NURSE');
    otherNurse = await makeActor('NURSE');
    doctor = await makeActor('DOCTOR');
    otherDoctor = await makeActor('DOCTOR');
    foreignDoctor = await makeActor('DOCTOR', foreignHospital);
    cleaner = await makeActor('CLEANER');
    admin = await makeActor('HOSPITAL_ADMIN');
    const base = await encounter();
    historicalRequest = await assistance(base);
    historicalTask = await call(
      lead,
      Prisma.sql`SELECT hospitalflow_workflow.create_task(${hospital}::uuid,
      ${historicalRequest}::uuid,'HISTORIC',NULL,true,false,0,${randomUUID()}::uuid) AS value`,
    );
    previousData = await historicalData();
    const legacy = await prepareNursing();
    legacyClosedTask = legacy.task;
    await transition(legacy.at, 'CANCELLED');
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    deployed = await history();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('deploys incrementally, retaining the first five checksums and existing records on redeploy', async () => {
    expect(previous).toHaveLength(5);
    expect(previous[4].migration_name).toBe(workflowMigration);
    expect(deployed.slice(0, 5)).toEqual(previous);
    expect(deployed.slice(5).map((row) => row.migration_name)).toEqual([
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
    expect(await history()).toEqual(deployed);
    expect(previousData).toHaveLength(1);
    expect(await historicalData()).toEqual(previousData);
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

  it('preserves but denies ordinary execution against preexisting cancelled encounters', async () => {
    const initial = await state(legacyClosedTask);
    expect(initial.status).toBe('IN_PROGRESS');
    await expect(advance(legacyClosedTask, 'COMPLETE')).rejects.toThrow(denied);
    await expect(
      call(
        nurse,
        escalationSql(legacyClosedTask, initial.version, randomUUID()),
      ),
    ).rejects.toThrow(invalid);
    expect(await state(legacyClosedTask)).toEqual(initial);
  });

  it('registers the exact table, policy and effective permission catalog', async () => {
    const { rows } = await owner.query<{
      name: string;
      secured: boolean;
      read: boolean;
      write: boolean;
      policies: number;
    }>(
      `SELECT c.relname AS name,c.relrowsecurity AS secured,
        has_table_privilege('hospitalflow_runtime',c.oid,'SELECT') AS read,
        has_table_privilege('hospitalflow_runtime',c.oid,'INSERT, UPDATE, DELETE, TRUNCATE') AS write,
        (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS policies
       FROM pg_class c WHERE c.relnamespace='hospitalflow_coordination'::regnamespace AND c.relkind='r'
       ORDER BY c.relname`,
    );
    expect(rows).toEqual(
      [
        'acknowledgments',
        'clarifications',
        'follow_ups',
        'responses',
        'reviews',
      ].map((name) => ({
        name,
        secured: true,
        read: true,
        write: false,
        policies: 3,
      })),
    );
    const {
      rows: [catalog],
    } = await owner.query(
      `SELECT (SELECT count(*)::int FROM hospitalflow_iam.roles) AS roles,
        (SELECT count(*)::int FROM hospitalflow_iam.permissions) AS permissions,
        (SELECT count(*)::int FROM hospitalflow_iam.role_permissions) AS mappings,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE c.relkind='r' AND n.nspname IN ('hospitalflow','hospitalflow_iam','hospitalflow_org','hospitalflow_care','hospitalflow_workflow','hospitalflow_coordination','hospitalflow_appointments','hospitalflow_ambulance','hospitalflow_emergency','hospitalflow_cleaning','hospitalflow_transport','hospitalflow_equipment','hospitalflow_laboratory','hospitalflow_radiology','hospitalflow_pharmacy','hospitalflow_nutrition','hospitalflow_communication')) AS tables`,
    );
    expect(catalog).toEqual({
      roles: 23,
      permissions: 340,
      mappings: 778,
      tables: 249,
    });
    const {
      rows: [login],
    } = await runtime.query(
      'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
    );
    expect(login).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('supports a linked patient request, nursing assignment, priority and completion without an escalation', async () => {
    const at = await encounter();
    const patient = await makeActor('PATIENT');
    await owner.query(
      'INSERT INTO hospitalflow_care.patient_account_links(hospital_id,patient_id,profile_id) VALUES($1,$2,$3)',
      [hospital, at.patient, patient.profile],
    );
    const key = randomUUID();
    const request = await assistance(at, patient, key);
    expect(await assistance(at, patient, key)).toBe(request);
    await expect(assistance(at, cleaner)).rejects.toThrow(denied);
    await expect(
      assistance(at, lead, randomUUID(), (await encounter()).patient),
    ).rejects.toThrow(invalid);
    const { task } = await prepareNursing(at, request);
    const canRead = (actor: Actor) =>
      call<number>(
        actor,
        Prisma.sql`SELECT count(*)::int AS value
      FROM hospitalflow_workflow.tasks WHERE id=${task}::uuid`,
      );
    expect(await canRead(nurse)).toBe(1);
    expect(await canRead(cleaner)).toBe(0);
    expect(await canRead(otherNurse)).toBe(0);
    const { version } = await state(task);
    const priority = Prisma.sql`SELECT hospitalflow_workflow.set_priority(${hospital}::uuid,${request}::uuid,
      ${task}::uuid,'HIGH',${version},${randomUUID()}::uuid) AS value`;
    await expect(call(nurse, priority)).rejects.toThrow(denied);
    await call(lead, priority);
    expect((await state(task)).priority).toBe('HIGH');
    await advance(task, 'COMPLETE');
    await complete(request);
    await transition(at, 'COMPLETED');
    expect((await state(request, 'service_requests')).status).toBe('COMPLETED');
    await expect(assistance(at)).rejects.toThrow(denied);
  });

  it('requires explicit review acceptance, clarification, exact acknowledgment and mandatory nursing follow-up', async () => {
    const { at, request, task } = await prepareNursing();
    const c = await review(task, doctor, false);
    await expect(submit(c)).rejects.toThrow(denied);
    await expect(accept(c.task, c.offer, nurse)).rejects.toThrow(denied);
    await expect(advance(c.task, 'START', doctor)).rejects.toThrow(invalid);
    await accept(c.task, c.offer, doctor);
    await expect(submit(c)).rejects.toThrow(invalid);
    await advance(c.task, 'START', doctor);

    const clarification = await submit(c, 'ADDITIONAL_INFORMATION_REQUIRED');
    await expect(acknowledge(clarification, task)).rejects.toThrow(invalid);
    await expect(submit(c)).rejects.toThrow(invalid);
    await expect(advance(c.task, 'COMPLETE', doctor)).rejects.toThrow(invalid);
    await expect(advance(c.task, 'CANCEL', lead)).rejects.toThrow(invalid);
    await expect(complete(request, true)).rejects.toThrow(invalid);
    await expect(transition(at, 'CANCELLED')).rejects.toThrow(invalid);
    await expect(resolve(c, task)).rejects.toThrow(invalid);
    const supply = clarificationSql(
      clarification,
      (await state(task)).version,
      randomUUID(),
    );
    await expect(call(otherNurse, supply)).rejects.toThrow(denied);
    expect(await call(nurse, supply)).toBe(clarification);
    expect(await call(nurse, supply)).toBe(clarification);
    await expect(advance(c.task, 'COMPLETE', doctor)).rejects.toThrow(invalid);

    const final = await submit(c, 'NURSING_FOLLOW_UP_REQUIRED');
    expect(await followUp(c)).toBeUndefined();
    await expect(acknowledge(final, task, otherNurse)).rejects.toThrow(denied);
    await expect(advance(c.task, 'COMPLETE', doctor)).rejects.toThrow(invalid);
    await expect(transition(at, 'COMPLETED')).rejects.toThrow(invalid);
    const ack = acknowledgmentSql(
      final,
      (await state(task)).version,
      randomUUID(),
    );
    expect(await call(nurse, ack)).toBe(final);
    expect(await call(nurse, ack)).toBe(final);
    expect(await acknowledge(final, task)).toBe(final);
    const follow = await followUp(c);
    expect(follow.response).toBe(final);
    expect((await state(follow.task)).status).toBe('ASSIGNED');
    expect((await state(task)).status).toBe('IN_PROGRESS');
    await expect(submit(c)).rejects.toThrow(invalid);
    await expect(accept(follow.task, follow.offer, otherNurse)).rejects.toThrow(
      denied,
    );
    await accept(follow.task, follow.offer, nurse);
    await expect(advance(follow.task, 'START')).rejects.toThrow(invalid);
    await advance(c.task, 'COMPLETE', doctor);
    await expect(complete(request)).rejects.toThrow(invalid);
    await expect(advance(task, 'COMPLETE')).rejects.toThrow(invalid);
    await expect(resolve(c, task)).rejects.toThrow(invalid);
    const [close, start] = await Promise.allSettled([
      transition(at, 'COMPLETED'),
      advance(follow.task, 'START'),
    ]);
    expect(close.status).toBe('rejected');
    expect(start.status).toBe('fulfilled');
    await advance(follow.task, 'COMPLETE');
    await expect(resolve(c, task, doctor)).rejects.toThrow(denied);
    expect(await resolve(c, task)).toBe(c.id);
    await advance(task, 'COMPLETE');
    await complete(request);
    await transition(at, 'COMPLETED');
    await expect(advance(follow.task, 'START')).rejects.toThrow(denied);

    const { rows } = await owner.query<{
      event_type: string;
      version: number;
      payload: unknown;
      context: string;
      pending: boolean;
    }>(
      `SELECT e.event_type,o.schema_version AS version,o.payload,e.resource_id AS context,o.published_at IS NULL AS pending
       FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
       WHERE e.request_id=$1 AND e.event_type LIKE 'coordination.%' ORDER BY e.event_type`,
      [request],
    );
    expect(rows.map((event) => event.event_type)).toEqual([
      'coordination.clarification.requested',
      'coordination.clarification.supplied',
      'coordination.escalation.created',
      'coordination.followup.completed',
      'coordination.followup.created',
      'coordination.followup.started',
      'coordination.nursing.assigned',
      'coordination.nursing.assigned',
      'coordination.response.acknowledged',
      'coordination.response.amended',
      'coordination.response.submitted',
      'coordination.response.superseded',
      'coordination.review.accepted',
      'coordination.review.created',
      'coordination.review.resolved',
    ]);
    expect(rows.every((event) => event.pending && event.version === 1)).toBe(
      true,
    );
    for (const event of rows)
      expect(event.payload).toEqual({
        requestId: request,
        resourceId: event.context,
      });
  });

  it('P02.12 routes nursing offers and exact doctor review and response notices to assigned care staff only', async () => {
    const w = await prepareNursing();
    const c = await review(w.task);
    const original = await submit(c);
    const amended = await submit(c);
    const worker = await fixture.connect(roles.notificationWorker);
    const key = randomUUID;
    const names = [
      'coordination.nursing.assigned',
      'coordination.review.created',
      'coordination.response.submitted',
      'coordination.response.amended',
    ];
    await call(
      admin,
      Prisma.sql`SELECT hospitalflow_communication.configure_worker(${hospital}::uuid,true,0,${key()}::uuid) AS value`,
    );
    const template = await call(
      admin,
      Prisma.sql`SELECT hospitalflow_communication.configure_template(
      ${hospital}::uuid,'CARE_REVIEW','REVIEW_REQUESTED','SQ',0,${key()}::uuid) AS value`,
    );
    for (const name of names) {
      const contract = await insertId(
        'SELECT id FROM hospitalflow_communication.event_contracts WHERE event_type=$1',
        [name],
      );
      const policy = await call(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.configure_policy(${hospital}::uuid,${contract}::uuid,${key()}::uuid) AS value`,
      );
      if (name === names[0]) {
        await expect(
          call(
            admin,
            Prisma.sql`SELECT hospitalflow_communication.publish_policy(
          ${hospital}::uuid,${policy}::uuid,${template}::uuid,true,'NORMAL',false,NULL,false,
          ARRAY['IN_APP','PUSH']::hospitalflow_communication.notice_channel[],3,10,0,${key()}::uuid) AS value`,
          ),
        ).rejects.toThrow(invalid);
      }
      await call(
        admin,
        Prisma.sql`SELECT hospitalflow_communication.publish_policy(
        ${hospital}::uuid,${policy}::uuid,${template}::uuid,true,'NORMAL',true,60,false,
        ARRAY['IN_APP']::hospitalflow_communication.notice_channel[],3,10,0,${key()}::uuid) AS value`,
      );
    }
    for (const [name, resource, result] of [
      [names[0], w.offer, 'MATERIALIZED'],
      [names[1], c.id, 'MATERIALIZED'],
      [names[2], original, 'NO_RECIPIENT'],
      [names[3], amended, 'MATERIALIZED'],
    ]) {
      const event = await insertId(
        'SELECT id FROM hospitalflow_workflow.workflow_events WHERE event_type=$1 AND resource_id=$2',
        [name, resource],
      );
      const materialized = await worker.query(
        'SELECT * FROM hospitalflow_communication.materialize_event($1,$2)',
        [hospital, event],
      );
      expect(materialized.rows).toMatchObject([
        {
          event_id: event,
          outcome: result,
          recipient_count: result === 'MATERIALIZED' ? 1 : 0,
        },
      ]);
    }
    const inbox = (actor: Actor) =>
      service.transactionAs(
        actor,
        (tx) => tx.$queryRaw<
          { notice: { recipientId: string; resourceId: string } }[]
        >`
      SELECT hospitalflow_communication.list_inbox(${hospital}::uuid,'CLINICAL',NULL,false,NULL,NULL,10) AS notice`,
      );
    expect((await inbox(doctor)).map((x) => x.notice.resourceId)).toEqual([
      c.id,
    ]);
    expect(await inbox(otherNurse)).toEqual([]);
    const notices = (await inbox(nurse)).map((x) => x.notice);
    expect(notices.map((n) => n.resourceId).sort()).toEqual(
      [amended, w.offer].sort(),
    );
    expect(JSON.stringify(notices)).not.toContain('REVIEW_COMPLETED');
    const responseNotice = notices.find((n) => n.resourceId === amended);
    if (!responseNotice) throw new Error('Missing response notice.');
    await call(
      nurse,
      Prisma.sql`SELECT hospitalflow_communication.acknowledge(${hospital}::uuid,${responseNotice.recipientId}::uuid) AS value`,
    );
    expect(
      (
        await owner.query(
          'SELECT response_id FROM hospitalflow_coordination.acknowledgments WHERE response_id=$1',
          [amended],
        )
      ).rows,
    ).toEqual([]);
    await owner.query(
      'UPDATE hospitalflow_care.care_team_assignments SET ended_at=clock_timestamp() WHERE encounter_id=$1 AND staff_id=$2 AND ended_at IS NULL',
      [w.at.id, nurse.staff],
    );
    await expect(
      call(
        nurse,
        Prisma.sql`SELECT hospitalflow_communication.read_notification(
      ${hospital}::uuid,${responseNotice.recipientId}::uuid) AS value`,
      ),
    ).rejects.toThrow(denied);
  });

  it('guards the patient, author and tenant context of review operations and RLS reads', async () => {
    const { at, task } = await prepareNursing();
    const { version } = await state(task);
    await expect(
      call(lead, escalationSql(task, version, randomUUID())),
    ).rejects.toThrow(denied);
    await expect(
      call(nurse, escalationSql(task, version, randomUUID(), otherDoctor)),
    ).rejects.toThrow(invalid);
    await expect(
      call(nurse, escalationSql(task, version, randomUUID(), foreignDoctor)),
    ).rejects.toThrow(invalid);
    await expect(
      call(
        nurse,
        escalationSql(task, version, randomUUID(), doctor, foreignDepartment),
      ),
    ).rejects.toThrow(invalid);
    await expect(
      call(
        nurse,
        escalationSql(
          task,
          version,
          randomUUID(),
          doctor,
          department,
          foreignHospital,
        ),
      ),
    ).rejects.toThrow(denied);
    expect((await state(task)).version).toBe(version);
    const c = await review(task);
    await expect(submit(c, 'REVIEW_COMPLETED', nurse)).rejects.toThrow(denied);
    await expect(submit(c, 'REVIEW_COMPLETED', otherDoctor)).rejects.toThrow(
      denied,
    );
    await expect(
      call(
        foreignDoctor,
        responseSql(
          c.id,
          'REVIEW_COMPLETED',
          (await state(c.task)).version,
          randomUUID(),
          foreignHospital,
        ),
      ),
    ).rejects.toThrow(denied);

    const none = await runtime.query(
      'SELECT count(*)::int AS count FROM hospitalflow_coordination.reviews WHERE id=$1',
      [c.id],
    );
    expect(none.rows[0].count).toBe(0);
    await expect(
      runtime.query(
        "SELECT hospitalflow_coordination.submit_response($1,$2,'REVIEW_COMPLETED',3,gen_random_uuid())",
        [hospital, c.id],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    const response = await submit(c);
    const canSee = (actor: Actor) =>
      call<number>(
        actor,
        Prisma.sql`SELECT count(*)::int AS value
      FROM hospitalflow_coordination.responses WHERE id=${response}::uuid`,
      );
    const visible = await Promise.all(
      [
        doctor,
        otherDoctor,
        nurse,
        otherNurse,
        cleaner,
        admin,
        foreignDoctor,
      ].map(canSee),
    );
    expect(visible).toEqual([1, 0, 1, 0, 0, 0, 0]);
    const unrelated = await encounter(otherDoctor);
    expect(
      await call<number>(
        doctor,
        Prisma.sql`SELECT count(*)::int AS value FROM hospitalflow_care.patients
      WHERE id IN (${at.patient}::uuid,${unrelated.patient}::uuid)`,
      ),
    ).toBe(1);
    expect(
      await service.transaction(
        async (tx) =>
          tx.$queryRaw`SELECT count(*)::int AS count FROM hospitalflow_coordination.responses WHERE id=${response}::uuid`,
      ),
    ).toEqual([{ count: 0 }]);

    const anon = await fixture.connect(roles.anon);
    await expect(
      anon.query('SELECT * FROM hospitalflow_coordination.reviews'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      anon.query(
        "SELECT hospitalflow_coordination.submit_response($1,$2,'REVIEW_COMPLETED',3,gen_random_uuid())",
        [hospital, c.id],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT hospitalflow_coordination.latest($1,$2)', [
        hospital,
        c.id,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'UPDATE hospitalflow_coordination.responses SET ordinal=99 WHERE id=$1',
        [response],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "UPDATE hospitalflow_workflow.workflow_events SET event_type='spoofed' WHERE resource_id=$1",
        [response],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      owner.query(
        'UPDATE hospitalflow_coordination.responses SET ordinal=99 WHERE id=$1',
        [response],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(
        "INSERT INTO hospitalflow_coordination.responses(hospital_id,review_id,staff_id,ordinal,outcome) VALUES($1,$2,$3,2,'REVIEW_COMPLETED')",
        [foreignHospital, c.id, foreignDoctor.staff],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      owner.query(
        'INSERT INTO hospitalflow_coordination.acknowledgments(response_id,hospital_id,review_id,staff_id) VALUES($1,$2,$3,$4)',
        [response, hospital, randomUUID(), nurse.staff],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    const {
      rows: [authorship],
    } = await owner.query(
      'SELECT staff_id,ordinal FROM hospitalflow_coordination.responses WHERE id=$1',
      [response],
    );
    expect(authorship).toEqual({ staff_id: doctor.staff, ordinal: 1 });
  });

  it.each([
    [
      'disabled profile',
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      'profile',
    ],
    [
      'revoked membership',
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      'membership',
    ],
    [
      'inactive staff',
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      'staff',
    ],
    [
      'revoked doctor role',
      'UPDATE hospitalflow_iam.membership_roles SET revoked_at=GREATEST(created_at,clock_timestamp()) WHERE membership_id=$1',
      'membership',
    ],
  ] as const)(
    'denies acceptance and submission for a %s',
    async (_, revoke, field) => {
      const physician = await makeActor('DOCTOR');
      const { task } = await prepareNursing(await encounter(physician));
      const c = await review(task, physician, false);
      await owner.query(revoke, [physician[field]]);
      await expect(accept(c.task, c.offer, physician)).rejects.toThrow(denied);
      await expect(submit(c, 'REVIEW_COMPLETED', physician)).rejects.toThrow(
        denied,
      );
    },
  );

  it('requires the clinical accept grant and an active hospital', async () => {
    const { task } = await prepareNursing();
    const c = await review(task, doctor, false);
    const removed = await owner.query<{
      role_id: string;
      permission_id: string;
    }>(
      `DELETE FROM hospitalflow_iam.role_permissions rp USING hospitalflow_iam.roles r,hospitalflow_iam.permissions p
       WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='DOCTOR' AND p.code='doctor.review.accept'
       RETURNING rp.role_id,rp.permission_id`,
    );
    expect(removed.rows).toHaveLength(1);
    try {
      await expect(accept(c.task, c.offer, doctor)).rejects.toThrow(denied);
    } finally {
      const [row] = removed.rows;
      await owner.query(
        'INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id) VALUES($1,$2)',
        [row.role_id, row.permission_id],
      );
    }
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [hospital],
    );
    try {
      await expect(accept(c.task, c.offer, doctor)).rejects.toThrow(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [hospital],
      );
    }
    expect(await accept(c.task, c.offer, doctor)).toBe(c.offer);
  });

  it('keeps earlier versions immutable and requires a new acknowledgment after amendment', async () => {
    const { task, request } = await prepareNursing();
    const c = await review(task);
    const first = await submit(c);
    await acknowledge(first, task);
    await expect(submit(c, 'REVIEW_COMPLETED', otherDoctor)).rejects.toThrow(
      denied,
    );
    const second = await submit(c);
    await expect(acknowledge(first, task)).rejects.toThrow(invalid);
    await expect(advance(c.task, 'COMPLETE', doctor)).rejects.toThrow(invalid);
    await acknowledge(second, task);
    await advance(c.task, 'COMPLETE', doctor);
    await expect(submit(c)).rejects.toThrow(denied);
    await resolve(c, task);
    await advance(task, 'COMPLETE');
    await complete(request);
    expect(await followUp(c)).toBeUndefined();
    const { rows } = await owner.query(
      'SELECT id,ordinal FROM hospitalflow_coordination.responses WHERE review_id=$1 ORDER BY ordinal',
      [c.id],
    );
    expect(rows).toEqual([
      { id: first, ordinal: 1 },
      { id: second, ordinal: 2 },
    ]);
  });

  it('serializes duplicate escalation and races with parent completion', async () => {
    const { task, request } = await prepareNursing();
    const { version } = await state(task);
    const parentVersion = (await state(request, 'service_requests')).version;
    const same = escalationSql(task, version, randomUUID());
    const [first, replay, finish] = await Promise.allSettled([
      call(nurse, same),
      call(nurse, same),
      complete(request, false, parentVersion),
    ]);
    expect(first.status).toBe('fulfilled');
    expect(replay).toEqual(first);
    expect(finish.status).toBe('rejected');

    const competingTask = (await prepareNursing()).task;
    const competingVersion = (await state(competingTask)).version;
    function competingEscalation() {
      return call(
        nurse,
        escalationSql(competingTask, competingVersion, randomUUID()),
      );
    }
    const outcomes = await Promise.allSettled([
      competingEscalation(),
      competingEscalation(),
    ]);
    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      String(outcomes.find((outcome) => outcome.status === 'rejected')?.reason),
    ).toMatch(conflict);
    const {
      rows: [linked],
    } = await owner.query(
      `SELECT count(*)::int AS count FROM hospitalflow_coordination.reviews c
       JOIN hospitalflow_workflow.task_dependencies d ON d.task_id=c.nursing_task_id AND d.predecessor_id=c.doctor_task_id
       JOIN hospitalflow_workflow.task_escalations e ON e.id=c.escalation_id
       WHERE c.nursing_task_id=$1 AND d.kind='FINISH_TO_FINISH' AND e.resolved_at IS NULL`,
      [task],
    );
    expect(linked.count).toBe(1);
    await expect(
      call(
        nurse,
        escalationSql(task, (await state(task)).version, randomUUID()),
      ),
    ).rejects.toThrow(invalid);
    expect((await state(request, 'service_requests')).status).toBe('OPEN');
  });

  it('serializes competing submissions, amendments and exact acknowledgments', async () => {
    const { task } = await prepareNursing();
    const c = await review(task);
    async function compete() {
      const { version } = await state(c.task);
      const attempt = (key: string) =>
        call(doctor, responseSql(c.id, 'REVIEW_COMPLETED', version, key));
      const outcomes = await Promise.allSettled([
        attempt(randomUUID()),
        attempt(randomUUID()),
      ]);
      expect(
        outcomes.filter((outcome) => outcome.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        String(
          outcomes.find((outcome) => outcome.status === 'rejected')?.reason,
        ),
      ).toMatch(conflict);
    }
    await compete();
    await compete();
    const {
      rows: [old],
    } = await owner.query<{ id: string }>(
      'SELECT id FROM hospitalflow_coordination.responses WHERE review_id=$1 AND ordinal=2',
      [c.id],
    );
    const [amendment, acknowledgment] = await Promise.allSettled([
      submit(c),
      acknowledge(old.id, task),
    ]);
    expect(amendment.status).toBe('fulfilled');
    if (acknowledgment.status === 'rejected')
      expect(String(acknowledgment.reason)).toMatch(invalid);
    const { rows } = await owner.query<{ id: string; ordinal: number }>(
      'SELECT id,ordinal FROM hospitalflow_coordination.responses WHERE review_id=$1 ORDER BY ordinal',
      [c.id],
    );
    expect(rows.map((row) => row.ordinal)).toEqual([1, 2, 3]);
    await expect(advance(c.task, 'COMPLETE', doctor)).rejects.toThrow(invalid);
    await acknowledge(rows[2].id, task);
    await advance(c.task, 'COMPLETE', doctor);
  });

  it('serializes care-team turnover and doctor reassignment with response submission', async () => {
    const { task, at } = await prepareNursing();
    const c = await review(task);
    async function setTeam(actor: Actor, assign: boolean) {
      await call<boolean>(
        lead,
        Prisma.sql`SELECT true AS value FROM hospitalflow_care.set_team_assignment(
        ${hospital}::uuid,${at.id}::uuid,${actor.staff}::uuid,'PHYSICIAN',${assign})`,
      );
    }
    await setTeam(doctor, false);
    await setTeam(otherDoctor, true);
    await expect(
      assign(c.task, otherDoctor, otherDoctor, true),
    ).rejects.toThrow(denied);
    const [response, reassignment] = await Promise.allSettled([
      submit(c),
      assign(c.task, otherDoctor, lead, true),
    ]);
    expect(response.status).toBe('rejected');
    if (reassignment.status !== 'fulfilled') throw reassignment.reason;
    await expect(accept(c.task, c.offer, doctor)).rejects.toThrow(denied);
    await accept(c.task, reassignment.value, otherDoctor);
    await advance(c.task, 'START', otherDoctor);
    await submit(c, 'REVIEW_COMPLETED', otherDoctor);
    await setTeam(otherDoctor, false);
    await setTeam(doctor, true);
    await expect(assign(c.task, doctor, lead, true)).rejects.toThrow(invalid);
    await expect(submit(c, 'REVIEW_COMPLETED', otherDoctor)).rejects.toThrow(
      denied,
    );
  });

  it('rolls back business rows, audit, outbox and idempotency together and permits retry', async () => {
    const { task, request } = await prepareNursing();
    const key = randomUUID();
    const initial = await state(task);
    const sql = escalationSql(task, initial.version, key);
    const auditBefore = await owner.query(
      'SELECT id FROM hospitalflow_workflow.workflow_events WHERE request_id=$1 ORDER BY id',
      [request],
    );

    const outboxBefore = await owner.query(
      "SELECT event_id FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1 AND event_type LIKE 'coordination.%' ORDER BY event_id",
      [request],
    );
    await expect(
      service.transactionAs(nurse, async (tx) => {
        await tx.$queryRaw(sql);
        throw new Error('deliberate rollback');
      }),
    ).rejects.toThrow('deliberate rollback');
    expect(await state(task)).toEqual(initial);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_coordination.reviews WHERE nursing_task_id=$1',
          [task],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_workflow.workflow_events WHERE request_id=$1 ORDER BY id',
          [request],
        )
      ).rows,
    ).toEqual(auditBefore.rows);
    expect(
      (
        await owner.query(
          "SELECT event_id FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1 AND event_type LIKE 'coordination.%' ORDER BY event_id",
          [request],
        )
      ).rows,
    ).toEqual(outboxBefore.rows);
    expect(
      (
        await owner.query(
          'SELECT key FROM hospitalflow_workflow.idempotency WHERE key=$1',
          [key],
        )
      ).rowCount,
    ).toBe(0);
    const id = await call(nurse, sql);
    expect(await call(nurse, sql)).toBe(id);
    await expect(
      call(nurse, escalationSql(task, initial.version + 1, key)),
    ).rejects.toThrow(duplicate);
    const {
      rows: [assignment],
    } = await owner.query<{ task: string; offer: string }>(
      `SELECT c.doctor_task_id AS task,a.id AS offer FROM hospitalflow_coordination.reviews c
      JOIN hospitalflow_workflow.task_assignments a ON a.task_id=c.doctor_task_id WHERE c.id=$1`,
      [id],
    );
    await accept(assignment.task, assignment.offer, doctor);
    await advance(assignment.task, 'START', doctor);
    const revision = (await state(assignment.task)).version;
    const responseKey = randomUUID();
    const response = responseSql(id, 'REVIEW_COMPLETED', revision, responseKey);
    await expect(
      service.transactionAs(doctor, async (tx) => {
        await tx.$queryRaw(response);
        throw new Error('deliberate rollback');
      }),
    ).rejects.toThrow('deliberate rollback');
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_coordination.responses WHERE review_id=$1',
          [id],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await owner.query(
          "SELECT event_id FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1 AND event_type='coordination.response.submitted'",
          [request],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await owner.query(
          'SELECT key FROM hospitalflow_workflow.idempotency WHERE key=$1',
          [responseKey],
        )
      ).rowCount,
    ).toBe(0);
    const committed = await call(doctor, response);
    expect(await call(doctor, response)).toBe(committed);
    expect((await state(assignment.task)).version).toBe(revision + 1);
  });

  it('prevents closure against a new request even from an older transaction snapshot', async () => {
    const at = await encounter();
    await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [doctor.id],
      );
      await runtime.query(
        'SELECT count(*) FROM hospitalflow_workflow.service_requests',
      );
      const request = await assistance(at);
      await expect(
        runtime.query(
          "SELECT hospitalflow_care.transition_encounter($1,$2,'CANCELLED')",
          [hospital, at.id],
        ),
      ).rejects.toMatchObject({ code: '40001' });
      expect((await state(request, 'service_requests')).status).toBe('OPEN');
      await expect(transition(at, 'CANCELLED')).rejects.toThrow(invalid);
      await complete(request, true);
      await transition(at, 'CANCELLED');
      await expect(assistance(at)).rejects.toThrow(denied);
    } finally {
      await runtime.query('ROLLBACK');
    }
  });

  it('prevents request creation when encounter closure acquires the row first', async () => {
    const at = await encounter();
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [doctor.id],
      );
      await runtime.query(
        "SELECT hospitalflow_care.transition_encounter($1,$2,'CANCELLED')",
        [hospital, at.id],
      );
      const attempt = expect(assistance(at)).rejects.toThrow(
        /23514|42501|operation denied|required/i,
      );
      await runtime.query('COMMIT');
      await attempt;
      const {
        rows: [closed],
      } = await owner.query(
        'SELECT status FROM hospitalflow_care.encounters WHERE id=$1',
        [at.id],
      );
      expect(closed.status).toBe('CANCELLED');
    } finally {
      await runtime.query('ROLLBACK');
    }
  });
});
