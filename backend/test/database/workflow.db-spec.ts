import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from 'pg';
import requestHttp from 'supertest';
import { apiProbePath, withApiHttp } from '../support/api-http.js';
import { documentedJsonResponse } from '../support/openapi-http.js';
import { workflowHttp } from '../support/workflow-http.js';
import { withContextualHttp } from '../support/contextual-http.js';
import { WorkflowTransactionProbeController, workflowTransactionPath } from '../support/transaction-http.js';
import { WorkflowContextService } from '../../src/modules/contextual-access/workflow-context.service.js';
import { databaseErrorCode } from '../../src/modules/database/database-error.js';
import { useHospitalTransaction, type HospitalTransaction } from '../../src/modules/hospital-context/hospital-context.service.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  careMigration,
  foundationMigration,
  identityMigration,
  organizationMigration,
  roles,
  runPrisma,
  startPostgres,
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
} from './postgres-fixture.js';

type Actor = {
  id: string;
  email: null;
  profile: string;
  membership: string;
  staff: string;
};
type Scope = { hospital: string; room: string; department: string };
const ns = 'hospitalflow_workflow';
const denied = /42501|operation denied|permission denied/i;
const invalid = /23514|required|blocked|terminal|ineligible/i;
const conflict = /40001|version conflict/i;
const duplicate = /23505|duplicate key/i;

describe('Shared workflow foundation on PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let sync: Client;
  let service: DatabaseService;
  let a: Scope;
  let b: Scope;
  let admin: Actor;
  let otherAdmin: Actor;
  let cleaner: Actor;
  let replacement: Actor;
  let dual: Actor;
  let clinician: Actor;
  let patientActor: Actor;
  let patientId: string;
  let encounterId: string;
  let oldHistory: Awaited<ReturnType<typeof history>>;
  let newHistory: typeof oldHistory;
  let base: Awaited<ReturnType<typeof baseline>>;
  let workflowHistory: Awaited<ReturnType<typeof populateWorkflowHistory>>;

  function call<T = string>(actor: Actor, sql: Prisma.Sql): Promise<T> {
    return service.transactionAs(actor, async (tx) => {
      const [row] = await tx.$queryRaw<{ value: T }[]>(sql);
      return row.value;
    });
  }

  async function id(sql: string, params: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, params)).rows[0].id;
  }

  async function scope(code: string): Promise<Scope> {
    const hospital = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Test','UTC') RETURNING id",
      [code],
    );
    const building = await id(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,'B','Test') RETURNING id",
      [hospital],
    );
    const floor = await id(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Test') RETURNING id",
      [hospital, building],
    );
    const room = await id(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,'R','OTHER') RETURNING id",
      [hospital, floor],
    );
    const department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'D','Test') RETURNING id",
      [hospital],
    );
    return { hospital, room, department };
  }

  async function actor(s: Scope, ...roleCodes: string[]): Promise<Actor> {
    const subject = randomUUID();
    const profile = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Test') RETURNING id",
      [subject],
    );
    const membership = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [s.hospital, profile],
    );
    await owner.query(
      'INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=ANY($2::text[])',
      [membership, roleCodes],
    );
    const staff = await id(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [s.hospital, membership, subject.slice(0, 8).toUpperCase()],
    );
    return { id: subject, email: null, profile, membership, staff };
  }

  function request(
    who = admin,
    where = a,
    key = randomUUID(),
    room: string | null = where.room,
    source: string | null = null,
    category = 'CLEANING',
    patient: string | null = null,
    encounter: string | null = null,
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_workflow.create_request(
      ${where.hospital}::uuid,${category},${patient}::uuid,${encounter}::uuid,${source}::uuid,
      NULL,${room}::uuid,${key}::uuid) AS value`,
    );
  }

  async function row(table: 'service_requests' | 'tasks', key: string) {
    return (
      await owner.query<{ version: number; status: string; priority: string }>(
        `SELECT version,status,priority FROM ${ns}.${table} WHERE id=$1`,
        [key],
      )
    ).rows[0];
  }

  async function createTask(
    r: string,
    options: {
      code?: string;
      required?: boolean;
      verification?: boolean;
      department?: string;
      expected?: number;
      who?: Actor;
      key?: string;
    } = {},
  ) {
    const expected =
      options.expected ?? (await row('service_requests', r))?.version ?? 0;
    return call(
      options.who ?? admin,
      Prisma.sql`SELECT hospitalflow_workflow.create_task(
      ${a.hospital}::uuid,${r}::uuid,${options.code ?? randomUUID().slice(0, 6).replace(/^./, 'T').toUpperCase()},
      ${options.department ?? null}::uuid,${options.required ?? true},${options.verification ?? false},
      ${expected},${options.key ?? randomUUID()}::uuid) AS value`,
    );
  }

  async function assign(
    t: string,
    staffKey = cleaner.staff,
    replace = false,
    who = admin,
    version?: number,
    key = randomUUID(),
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_workflow.assign_task(${a.hospital}::uuid,${t}::uuid,
      ${staffKey}::uuid,${replace},${version ?? (await row('tasks', t)).version},${key}::uuid) AS value`,
    );
  }

  async function respond(
    t: string,
    assignment: string,
    yes = true,
    who = cleaner,
    expected?: number,
    key = randomUUID(),
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_workflow.respond_assignment(${a.hospital}::uuid,${assignment}::uuid,
      ${yes},${expected ?? (await row('tasks', t)).version},${key}::uuid) AS value`,
    );
  }

  async function step(
    t: string,
    action: string,
    who = cleaner,
    expected?: number,
    key = randomUUID(),
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_workflow.advance_task(${a.hospital}::uuid,${t}::uuid,
      ${action},${expected ?? (await row('tasks', t)).version},${key}::uuid) AS value`,
    );
  }

  async function accepted(t: string, assignee = cleaner) {
    const offer = await assign(t, assignee.staff);
    await respond(t, offer, true, assignee);
    return offer;
  }

  async function finished(t: string) {
    await accepted(t);
    await step(t, 'START');
    await step(t, 'COMPLETE');
  }

  async function verify(t: string, approve: boolean, actor = admin) {
    return call(
      actor,
      Prisma.sql`SELECT hospitalflow_workflow.verify_task(${a.hospital}::uuid,${t}::uuid,
      ${approve},${(await row('tasks', t)).version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function dependency(
    t: string,
    preceding: string,
    rule = 'FINISH_TO_START',
  ) {
    return call(
      admin,
      Prisma.sql`SELECT hospitalflow_workflow.add_dependency(${a.hospital}::uuid,
      ${t}::uuid,${preceding}::uuid,${rule}::hospitalflow_workflow.dependency_kind,${(await row('tasks', t)).version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function finish(r: string, cancel = false, expected?: number) {
    return call(
      admin,
      Prisma.sql`SELECT hospitalflow_workflow.finish_request(${a.hospital}::uuid,${r}::uuid,
      ${cancel},${expected ?? (await row('service_requests', r)).version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function priority(
    r: string,
    t: string | null,
    who = admin,
    expected?: number,
  ) {
    const revision =
      expected ??
      (t ? await row('tasks', t) : await row('service_requests', r)).version;
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_workflow.set_priority(${a.hospital}::uuid,${r}::uuid,
      ${t}::uuid,'HIGH',${revision},${randomUUID()}::uuid) AS value`,
    );
  }

  async function escalate(
    t: string,
    destination = a.department,
    who = cleaner,
  ) {
    return call(
      who,
      Prisma.sql`SELECT hospitalflow_workflow.escalate_task(${a.hospital}::uuid,${t}::uuid,
      ${destination}::uuid,'BLOCKED',${(await row('tasks', t)).version},${randomUUID()}::uuid) AS value`,
    );
  }

  async function history() {
    return (
      await owner.query<{
        migration_name: string;
        checksum: string;
      }>(`SELECT migration_name,checksum
      FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)
    ).rows;
  }

  async function baseline() {
    return (
      await owner.query(
        `SELECT h.id, m.id AS member, room.id AS room, e.id AS encounter, e.patient_id
      FROM hospitalflow.hospitals h JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=h.id
      JOIN hospitalflow_org.rooms room ON room.hospital_id=h.id JOIN hospitalflow_care.encounters e ON e.hospital_id=h.id
      WHERE h.id=$1 AND m.id=$2 AND room.id=$3 AND e.id=$4`,
        [a.hospital, admin.membership, a.room, encounterId],
      )
    ).rows;
  }

  async function historySnapshot(site: Scope, parent: string, task: string) {
    const [result] = (await owner.query(`
      SELECT
        (SELECT to_jsonb(r) FROM hospitalflow_workflow.service_requests r WHERE (r.hospital_id,r.id)=($1,$2)) AS request,
        (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM hospitalflow_workflow.tasks t WHERE (t.hospital_id,t.request_id)=($1,$2)) AS tasks,
        (SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM hospitalflow_workflow.task_verifications v WHERE (v.hospital_id,v.task_id)=($1,$3)) AS verifications,
        (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id) FROM hospitalflow_workflow.task_dependencies d WHERE (d.hospital_id,d.request_id)=($1,$2)) AS dependencies,
        (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM hospitalflow_workflow.task_escalations x WHERE (x.hospital_id,x.task_id)=($1,$3)) AS escalations,
        (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM hospitalflow_workflow.workflow_events e WHERE (e.hospital_id,e.request_id)=($1,$2)) AS audit,
        (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.event_id) FROM hospitalflow_workflow.outbox o
          JOIN hospitalflow_workflow.workflow_events e ON (e.hospital_id,e.id)=(o.hospital_id,o.event_id)
          WHERE (e.hospital_id,e.request_id)=($1,$2)) AS outbox
    `, [site.hospital, parent, task])).rows;
    return result;
  }

  async function populateWorkflowHistory() {
    const site = await scope('WORK-M21');
    const manager = await actor(site, 'HOSPITAL_ADMIN');
    const worker = await actor(site, 'CLEANER');
    const observer = await actor(site, 'HEAD_NURSE');
    const originalHistory = await history();
    let records: {
      parent: string; task: string; prerequisiteId: string; resolvedId: string;
      openId: string; rejectedId: string; approvedId: string;
    } | undefined;
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const post = (path: string, who = manager) => http.post(path, who, site.hospital);
      const request = await post('/requests').send({ category: 'CLEANING', roomId: site.room }).expect(201);
      const parent: string = request.body.data.requestId;
      const parentPath = '/requests/' + parent;
      const predecessor = await post(parentPath + '/tasks').send({ version: 0, taskCode: 'FIRST' }).expect(201);
      const work = await post(parentPath + '/tasks').send({ version: 1, taskCode: 'REVIEW', requiresVerification: true }).expect(201);
      const prerequisiteId: string = predecessor.body.data.taskId;
      const task: string = work.body.data.taskId;
      const taskPath = '/tasks/' + task;
      await post(taskPath + '/dependencies').send({ version: 0, predecessorId: prerequisiteId, kind: 'FINISH_TO_START' }).expect(200);
      async function startTask(id: string, version: number) {
        const offer = await post('/tasks/' + id + '/assignments').send({ version, staffId: worker.staff }).expect(201);
        await post('/assignments/' + offer.body.data.assignmentId + '/accept', worker).send({ version: version + 1 }).expect(200);
        await post(parentPath + '/tasks/' + id + '/start', worker).send({ version: version + 2 }).expect(200);
      }
      await startTask(prerequisiteId, 0);
      await post('/tasks/' + prerequisiteId + '/complete', worker).send({ version: 3 }).expect(200);
      await startTask(task, 1);
      await post(taskPath + '/submit', worker).send({ version: 4 }).expect(200);
      const reject = await post(taskPath + '/verification/reject').send({ version: 5 }).expect(200);
      await post(taskPath + '/submit', worker).send({ version: 6 }).expect(200);
      const approve = await post(taskPath + '/verification/approve').send({ version: 7 }).expect(200);
      const escalate = (version: number) => post(taskPath + '/escalations', worker)
        .send({ version, destinationDepartmentId: site.department, reason: 'BLOCKED' }).expect(200);
      const first = await escalate(8);
      const resolvedId: string = first.body.data.escalationId;
      await post('/escalations/' + resolvedId + '/resolve').send({ version: 9 }).expect(200);
      const second = await escalate(10);
      records = {
        parent, task, prerequisiteId, resolvedId, openId: second.body.data.escalationId as string,
        rejectedId: reject.body.data.verificationId as string, approvedId: approve.body.data.verificationId as string,
      };
    });
    if (!records) throw new Error('Missing migration-21 Workflow history fixture.');
    const directReadCodes: string[] = [];
    for (const relation of ['task_verifications', 'task_dependencies', 'task_escalations', 'request_categories']) {
      try {
        await runtime.query('SELECT id FROM hospitalflow_workflow.' + relation + ' LIMIT 1');
        throw new Error('Unexpected direct runtime access to a Workflow history table.');
      } catch (error) {
        const code = databaseErrorCode(error);
        if (code !== '42501') throw error;
        directReadCodes.push(code);
      }
    }
    const missing = (await runtime.query(`
      SELECT to_regprocedure('hospitalflow_workflow.read_verifications(uuid,uuid,uuid,text,timestamptz,uuid,integer)') IS NULL AS verifications,
        to_regprocedure('hospitalflow_workflow.read_dependencies(uuid,uuid,text,timestamptz,uuid,integer)') IS NULL AS dependencies,
        to_regprocedure('hospitalflow_workflow.read_escalations(uuid,uuid,uuid,boolean,timestamptz,uuid,integer)') IS NULL AS escalations
    `)).rows[0];
    const taskVisible = (who: Actor, task: string) => call<boolean>(who, Prisma.sql`
      SELECT hospitalflow_workflow.read_task(${site.hospital}::uuid,${task}::uuid) AS value
    `);
    const baseline = {
      directReadCodes,
      missing,
      managerCanReadTask: await taskVisible(manager, records.task),
      unrelatedCanReadTask: await taskVisible(observer, records.task),
      absentTaskVisible: await taskVisible(manager, randomUUID()),
      workerCanVerify: await call<boolean>(worker, Prisma.sql`
        SELECT hospitalflow_iam.has_hospital_permission(${site.hospital}::uuid,'workflow.task.verify') AS value
      `),
    };
    return {
      ...records,
      site, manager, worker, observer, baseline, originalHistory,
      snapshot: await historySnapshot(site, records.parent, records.task),
    };
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0205_test');
    owner = await fixture.connect(roles.migration);
    const historical = await fixture.stageMigrations('care');
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      historical,
    ]);
    oldHistory = await history();
    a = await scope('WORK-A');
    b = await scope('WORK-B');
    admin = await actor(a, 'HOSPITAL_ADMIN');
    otherAdmin = await actor(b, 'HOSPITAL_ADMIN');
    cleaner = await actor(a, 'CLEANER');
    replacement = await actor(a, 'CLEANER');
    dual = await actor(a, 'CLEANER', 'HOSPITAL_ADMIN');
    clinician = await actor(a, 'HEAD_NURSE');
    patientActor = await actor(a, 'PATIENT');
    patientId = await id(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,'WORKFLOW') RETURNING id",
      [a.hospital],
    );
    encounterId = await id(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,'WORK','OUTPATIENT') RETURNING id",
      [a.hospital, patientId, clinician.staff],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
      [a.hospital, encounterId, clinician.staff],
    );
    base = await baseline();
    const migration21 = await fixture.stageMigrations('patient-self-access');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', migration21]);
    sync = await fixture.connect(roles.sync);
    runtime = await fixture.connect(roles.runtime);
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    workflowHistory = await populateWorkflowHistory();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    newHistory = await history();
    const repeat = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(repeat.stdout).toMatch(/No pending migrations to apply/i);
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('preserves incrementally deployed Hospital, IAM, Org and Care data and all migration checksums', async () => {
    expect(oldHistory.map((x) => x.migration_name)).toEqual([
      foundationMigration,
      identityMigration,
      organizationMigration,
      careMigration,
    ]);
    expect(newHistory.slice(4).map((row) => row.migration_name)).toEqual([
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
    expect(newHistory.slice(0, 4)).toEqual(oldHistory);
    expect(await history()).toEqual(newHistory);
    expect(base).toHaveLength(1);
    expect(await baseline()).toEqual(base);
    await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
  });

  it('creates an operational request without patient context and rejects invalid, foreign or missing inputs', async () => {
    const good = await request();
    expect(await row('service_requests', good)).toEqual({
      version: 0,
      status: 'OPEN',
      priority: 'NORMAL',
    });
    await expect(request(admin, a, randomUUID(), null)).rejects.toThrow(
      invalid,
    );
    await expect(request(admin, a, randomUUID(), b.room)).rejects.toThrow(
      invalid,
    );
    await expect(
      request(admin, a, randomUUID(), a.room, null, 'NOT_A_CATEGORY'),
    ).rejects.toThrow(invalid);
    await owner.query(
      `INSERT INTO ${ns}.request_categories(code,name,context_kind) VALUES ('RESERVED','Future','OPERATIONAL')`,
    );
    await expect(
      request(admin, a, randomUUID(), a.room, null, 'RESERVED'),
    ).rejects.toThrow(invalid);
    await expect(request(patientActor)).rejects.toThrow(denied);
    await expect(createTask(randomUUID())).rejects.toThrow(denied);
    await expect(createTask(good, { who: cleaner })).rejects.toThrow(denied);
    expect(await createTask(good, { code: 'VALID' })).toBeTruthy();
    await expect(createTask(good, { code: 'VALID' })).rejects.toThrow(
      duplicate,
    );
  });

  it('requires matching verified patient or active care context and hides the request from operational staff', async () => {
    const ask = (who: Actor, patient = patientId, encounter = encounterId) =>
      request(
        who,
        a,
        randomUUID(),
        null,
        null,
        'PATIENT_ASSISTANCE',
        patient,
        encounter,
      );
    await expect(ask(patientActor)).rejects.toThrow(denied);
    await expect(ask(admin)).rejects.toThrow(denied);
    await expect(ask(clinician, randomUUID())).rejects.toThrow(invalid);
    const matching = await ask(clinician);
    await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)', [
      a.hospital,
      patientId,
    ]);
    await sync.query(
      'SELECT hospitalflow_care.set_patient_account($1,$2,$3,true)',
      [a.hospital, patientId, patientActor.profile],
    );
    const own = await ask(patientActor);
    const read = (user: Actor) =>
      service.transactionAs(user, (tx) =>
        tx.workflowRequest.findMany({
          where: { id: { in: [matching, own] } },
          select: { id: true },
        }),
      );
    expect(await read(patientActor)).toEqual([{ id: own }]);
    expect(await read(cleaner)).toEqual([]);
    expect(await read(admin)).toEqual([]);
    const t = await createTask(own, { who: clinician });
    await expect(assign(t, cleaner.staff, false, clinician)).rejects.toThrow(
      invalid,
    );
    expect(await assign(t, clinician.staff, false, clinician)).toBeTruthy();
    await sync.query(
      'SELECT hospitalflow_care.set_patient_account($1,$2,$3,false)',
      [a.hospital, patientId, patientActor.profile],
    );
    expect(await read(patientActor)).toEqual([]);
  });

  it('scopes retry keys by actor and hospital, rejects changed payload and creates one concurrent result', async () => {
    const key = randomUUID();
    const results = await Promise.all([
      request(admin, a, key),
      request(admin, a, key),
    ]);
    expect(results[0]).toBe(results[1]);
    await expect(request(admin, a, key, a.room, a.department)).rejects.toThrow(
      duplicate,
    );
    expect(await request(cleaner, a, key)).not.toBe(results[0]);
    expect(await request(otherAdmin, b, key)).not.toBe(results[0]);
    const count = await owner.query(
      `SELECT count(*)::int AS count FROM ${ns}.workflow_events WHERE request_id=$1 AND event_type='service_requests.created'`,
      [results[0]],
    );
    expect(count.rows).toEqual([{ count: 1 }]);
    const r = results[0],
      taskKey = randomUUID();
    const t = await createTask(r, {
      code: 'IDEMPOTENT',
      key: taskKey,
      expected: 0,
    });
    expect(
      await createTask(r, { code: 'IDEMPOTENT', key: taskKey, expected: 0 }),
    ).toBe(t);
  });

  it('enforces staffing, scope, department routing, acceptance and historical rejection/reassignment', async () => {
    const r = await request(),
      t = await createTask(r, { department: a.department });
    const outsider = await actor(b, 'CLEANER');
    const inactive = await actor(a, 'CLEANER');
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [inactive.staff],
    );
    await expect(assign(t, outsider.staff)).rejects.toThrow(invalid);
    await expect(assign(t, inactive.staff)).rejects.toThrow(invalid);
    await expect(assign(t)).rejects.toThrow(invalid);
    for (const worker of [cleaner, replacement]) {
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments (hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [a.hospital, worker.staff, a.department],
      );
    }
    await expect(assign(t, cleaner.staff, false, cleaner)).rejects.toThrow(
      denied,
    );
    const key = randomUUID();
    const first = await assign(t, cleaner.staff, false, admin, 0, key);
    expect(await assign(t, cleaner.staff, false, admin, 0, key)).toBe(first);
    await expect(assign(t)).rejects.toThrow(invalid);
    await expect(respond(t, first, true, replacement)).rejects.toThrow(denied);
    await respond(t, first, false);
    const second = await assign(t);
    await respond(t, second);
    const third = await assign(t, replacement.staff, true);
    await expect(step(t, 'START')).rejects.toThrow(denied);
    await respond(t, third, true, replacement);
    const { rows } = await owner.query(
      `SELECT id,status,ended_at FROM ${ns}.task_assignments WHERE task_id=$1`,
      [t],
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { id: first, status: 'REJECTED', ended_at: expect.any(Date) },
        { id: second, status: 'REVOKED', ended_at: expect.any(Date) },
        { id: third, status: 'ACCEPTED', ended_at: null },
      ]),
    );
  });

  it('enforces verification, rejects self-verification and keeps corrective attempts distinct', async () => {
    const r = await request(),
      t = await createTask(r, { verification: true });
    await accepted(t, dual);
    await step(t, 'START', dual);
    await expect(step(t, 'COMPLETE', dual)).rejects.toThrow(invalid);
    await step(t, 'SUBMIT', dual);
    await expect(verify(t, true, dual)).rejects.toThrow(
      /42501|self-verification/i,
    );
    await expect(verify(t, true, cleaner)).rejects.toThrow(denied);
    await expect(finish(r)).rejects.toThrow(invalid);
    await verify(t, false);
    expect((await row('tasks', t)).status).toBe('IN_PROGRESS');
    await step(t, 'SUBMIT', dual);
    await verify(t, true);
    expect((await row('tasks', t)).status).toBe('VERIFIED');
    await step(t, 'COMPLETE', dual);
    expect((await row('service_requests', r)).status).toBe('OPEN');
    await finish(r);
    const decisions = await owner.query(
      `SELECT status FROM ${ns}.task_verifications WHERE task_id=$1 ORDER BY status`,
      [t],
    );
    expect(decisions.rows).toEqual([
      { status: 'APPROVED' },
      { status: 'REJECTED' },
    ]);
    await expect(step(t, 'START', dual)).rejects.toThrow(invalid);
  });

  it('enforces mandatory start and completion edges and rejects self, duplicate, foreign and indirect cycles', async () => {
    const r = await request();
    const x = await createTask(r, { code: 'X' }),
      y = await createTask(r, { code: 'Y' }),
      z = await createTask(r, { code: 'Z' });
    await dependency(x, y);
    await dependency(y, z, 'FINISH_TO_FINISH');
    await expect(dependency(x, x)).rejects.toThrow(invalid);
    await expect(dependency(x, y)).rejects.toThrow(duplicate);
    await expect(dependency(y, x)).rejects.toThrow(invalid);
    await expect(dependency(z, x)).rejects.toThrow(invalid);
    const foreignR = await request(otherAdmin, b);
    const foreignTask = await call(
      otherAdmin,
      Prisma.sql`SELECT hospitalflow_workflow.create_task(${b.hospital}::uuid,${foreignR}::uuid,'REMOTE',NULL,true,false,0,${randomUUID()}::uuid) AS value`,
    );
    await expect(dependency(z, foreignTask)).rejects.toThrow(
      /23503|foreign key/i,
    );
    await accepted(x);
    await accepted(y);
    await expect(step(x, 'START')).rejects.toThrow(invalid);
    await step(y, 'START');
    await expect(step(y, 'COMPLETE')).rejects.toThrow(invalid);
    await finished(z);
    await step(y, 'COMPLETE');
    await step(x, 'START');
    await step(x, 'COMPLETE');
    await finish(r);
  });

  it('serializes concurrent graph changes without admitting a cycle', async () => {
    const r = await request(),
      x = await createTask(r),
      y = await createTask(r);
    const race = await Promise.allSettled([dependency(x, y), dependency(y, x)]);
    expect(race.filter((result) => result.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(race).toContainEqual(
      expect.objectContaining({
        status: 'rejected',
        reason: expect.objectContaining({
          message: expect.stringMatching(/cycle|23514/i),
        }),
      }),
    );
    expect(
      (
        await owner.query(
          `SELECT id FROM ${ns}.task_dependencies WHERE request_id=$1`,
          [r],
        )
      ).rowCount,
    ).toBe(1);
  });

  it('audits priority and escalation without granting unrelated access', async () => {
    const r = await request(),
      t = await createTask(r);
    await expect(priority(r, t, cleaner)).rejects.toThrow(denied);
    const version = (await row('tasks', t)).version;
    await priority(r, t, admin, version);
    await expect(priority(r, t, admin, version)).rejects.toThrow(conflict);
    await expect(escalate(t)).rejects.toThrow(denied);
    await accepted(t);
    await expect(escalate(t, b.department)).rejects.toThrow(invalid);
    const escalation = await escalate(t);
    await expect(escalate(t)).rejects.toThrow(duplicate);
    await step(t, 'START');
    await expect(step(t, 'COMPLETE')).rejects.toThrow(invalid);
    await call(
      admin,
      Prisma.sql`SELECT hospitalflow_workflow.resolve_escalation(${a.hospital}::uuid,${escalation}::uuid,${(await row('tasks', t)).version},${randomUUID()}::uuid) AS value`,
    );
    await step(t, 'COMPLETE');
    const audit = await owner.query(
      `SELECT resource_id,details FROM ${ns}.workflow_events
      WHERE request_id=$1 AND event_type='tasks.priority_changed'`,
      [r],
    );
    expect(audit.rows).toEqual([
      {
        resource_id: t,
        details: expect.objectContaining({
          old_priority: 'NORMAL',
          new_priority: 'HIGH',
        }),
      },
    ]);
    expect(
      (
        await owner.query(
          `SELECT destination_department_id,resolved_at FROM ${ns}.task_escalations WHERE id=$1`,
          [escalation],
        )
      ).rows,
    ).toEqual([
      {
        destination_department_id: a.department,
        resolved_at: expect.any(Date),
      },
    ]);
  });

  it('prevents terminal request and task races, double-offer and double-accept', async () => {
    const r = await request(),
      t = await createTask(r),
      v = (await row('tasks', t)).version;
    const offers = await Promise.allSettled([
      assign(t, cleaner.staff, false, admin, v),
      assign(t, replacement.staff, false, admin, v),
    ]);
    const [winner] = offers.flatMap((item, i) =>
      item.status === 'fulfilled'
        ? [{ key: item.value, worker: [cleaner, replacement][i] }]
        : [],
    );
    expect(offers.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const acceptedVersion = (await row('tasks', t)).version;
    const accept = () =>
      respond(t, winner.key, true, winner.worker, acceptedVersion);
    expect(
      (await Promise.allSettled([accept(), accept()])).filter(
        (x) => x.status === 'fulfilled',
      ),
    ).toHaveLength(1);
    await step(t, 'START', winner.worker);
    const finalVersion = (await row('tasks', t)).version;
    const final = await Promise.allSettled([
      step(t, 'COMPLETE', winner.worker, finalVersion),
      step(t, 'CANCEL', admin, finalVersion),
    ]);
    expect(final.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const t3 = await createTask(await request());
    await accepted(t3);
    const reassignmentVersion = (await row('tasks', t3)).version;
    const reassignmentRace = await Promise.allSettled([
      assign(t3, replacement.staff, true, admin, reassignmentVersion),
      step(t3, 'START', cleaner, reassignmentVersion),
    ]);
    expect(
      reassignmentRace.filter((x) => x.status === 'fulfilled'),
    ).toHaveLength(1);
    const r2 = await request(),
      done = await createTask(r2);
    await finished(done);
    const expected = (await row('service_requests', r2)).version;
    const race = await Promise.allSettled([
      finish(r2, false, expected),
      createTask(r2, { expected }),
    ]);
    expect(race.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    if ((await row('service_requests', r2)).status === 'OPEN')
      await expect(finish(r2)).rejects.toThrow(invalid);
    else await expect(createTask(r2)).rejects.toThrow(invalid);
  });

  it('does not treat a cancelled mandatory predecessor or unfinished optional task as completed work', async () => {
    const r = await request(),
      x = await createTask(r, { code: 'MANDATORY' }),
      y = await createTask(r, { code: 'OPTIONAL', required: false });
    await dependency(y, x);
    await step(x, 'CANCEL', admin);
    await accepted(y);
    await expect(step(y, 'START')).rejects.toThrow(invalid);
    await expect(finish(r)).rejects.toThrow(invalid);
    await expect(finish(r, true)).rejects.toThrow(invalid);
    await step(y, 'CANCEL', admin);
    await expect(finish(r)).rejects.toThrow(invalid);
    await finish(r, true);
    expect((await row('service_requests', r)).status).toBe('CANCELLED');
  });

  it('rolls back request, retry record, audit and outbox and scopes identity on reused connections', async () => {
    let inserted: string | undefined;
    const retry = randomUUID(),
      marker = new Error('rollback');
    const context = () =>
      service.transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          { actor: string | null; pid: number }[]
        >`SELECT hospitalflow_iam.auth_subject() AS actor,pg_backend_pid() AS pid`;
        return { ...row, count: await tx.workflowRequest.count() };
      });
    const before = await context();
    expect(before).toMatchObject({ actor: null, count: 0 });
    await expect(
      service.transactionAs(admin, async (tx) => {
        const [row] = await tx.$queryRaw<
          { id: string; pid: number }[]
        >`SELECT hospitalflow_workflow.create_request(${a.hospital}::uuid,'CLEANING',
        NULL,NULL,NULL,NULL,${a.room}::uuid,${retry}::uuid) AS id,pg_backend_pid() AS pid`;
        inserted = row.id;
        expect(row.pid).toBe(before.pid);
        throw marker;
      }),
    ).rejects.toBe(marker);
    expect(await context()).toEqual(before);
    const erased = await owner.query(
      `SELECT
      (SELECT count(*)::int FROM ${ns}.service_requests WHERE id=$1) AS requests,
      (SELECT count(*)::int FROM ${ns}.workflow_events WHERE request_id=$1) AS events,
      (SELECT count(*)::int FROM ${ns}.outbox WHERE payload->>'requestId'=$1::text) AS pending,
      (SELECT count(*)::int FROM ${ns}.idempotency WHERE key=$2) AS keys`,
      [inserted, retry],
    );
    expect(erased.rows).toEqual([
      { requests: 0, events: 0, pending: 0, keys: 0 },
    ]);
    expect(await request(admin, a, retry)).not.toBe(inserted);
    expect(await context()).toEqual(before);
  });

  it('restricts non-owner SQL, denies foreign reads and writes, and verifies RLS and pending outbox', async () => {
    const r = await request(),
      foreignR = await request(otherAdmin, b);
    expect(
      await service.transactionAs(admin, (tx) =>
        tx.workflowRequest.findMany({
          where: { id: { in: [r, foreignR] } },
          select: { id: true },
        }),
      ),
    ).toEqual([{ id: r }]);
    await expect(createTask(foreignR)).rejects.toThrow(denied);
    for (const role of [roles.anon, roles.authenticated, roles.sync]) {
      const login = await fixture.connect(role);
      await expect(
        login.query(`SELECT id FROM ${ns}.service_requests`),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        login.query(
          `SELECT ${ns}.create_request($1,'CLEANING',NULL,NULL,NULL,NULL,$2,$3)`,
          [a.hospital, a.room, randomUUID()],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    }
    for (const sql of [
      `UPDATE ${ns}.tasks SET status='COMPLETED'`,
      `UPDATE ${ns}.workflow_events SET event_type='fake'`,
      `UPDATE ${ns}.outbox SET published_at=now()`,
      `SELECT description FROM ${ns}.patient_assistance_details`,
      `SELECT ${ns}.claim(gen_random_uuid(),'fake',gen_random_uuid(),'{}')`,
    ])
      await expect(runtime.query(sql)).rejects.toMatchObject({ code: '42501' });
    expect(
      (await runtime.query(`SELECT id FROM ${ns}.service_requests`)).rowCount,
    ).toBe(0);
    const catalog = await owner.query(
      `SELECT relrowsecurity,relowner::regrole::text AS owner FROM pg_class WHERE relnamespace='${ns}'::regnamespace AND relkind='r'`,
    );
    expect(catalog.rows).toHaveLength(11);
    expect(
      catalog.rows.every(
        (row) => row.relrowsecurity && row.owner === roles.migration,
      ),
    ).toBe(true);
    const event = await owner.query(
      `SELECT e.event_type,o.schema_version,o.payload,o.published_at FROM ${ns}.workflow_events e JOIN ${ns}.outbox o ON o.event_id=e.id WHERE e.request_id=$1`,
      [r],
    );
    expect(event.rows).toEqual([
      {
        event_type: 'service_requests.created',
        schema_version: 1,
        payload: { requestId: r, resourceId: r },
        published_at: null,
      },
    ]);
  });

  it('checks restrictive policies with a temporary grant and protects request completion from direct database updates', async () => {
    const r = await request(),
      t = await createTask(r);
    await expect(
      owner.query(
        `UPDATE ${ns}.service_requests SET status='COMPLETED',version=version+1 WHERE id=$1`,
        [r],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await assign(t);
    expect(
      await service.transactionAs(cleaner, (tx) =>
        tx.patient.count({ where: { id: patientId } }),
      ),
    ).toBe(0);
    await owner.query(`GRANT UPDATE ON ${ns}.tasks TO ${roles.runtime}`);
    try {
      expect(
        await service.transactionAs(
          admin,
          (tx) => tx.$executeRaw`
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=${t}::uuid
      `,
        ),
      ).toBe(0);
    } finally {
      await owner.query(`REVOKE UPDATE ON ${ns}.tasks FROM ${roles.runtime}`);
    }
    const indexes =
      await owner.query(`SELECT c.relname AS name, i.indisunique AS unique
      FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='hospitalflow_workflow' AND i.indpred IS NOT NULL AND i.indisvalid ORDER BY c.relname`);
    expect(indexes.rows).toEqual([
      { name: 'outbox_pending', unique: false },
      { name: 'task_assignment_one_active', unique: true },
      { name: 'task_escalation_one_open', unique: true },
      { name: 'task_verification_one_pending', unique: true },
      { name: 'workflow_events_ambulance_mission_idx', unique: false },
      { name: 'workflow_events_emergency_timeline_idx', unique: false },
    ]);
  });

  it('isolates authenticated actors on parallel pooled connections and rechecks active membership', async () => {
    const r = await request(),
      foreignR = await request(otherAdmin, b);
    const read = (who: Actor) =>
      service.transactionAs(who, async (tx) => {
        const [context] = await tx.$queryRaw<
          { actor: string; pid: number }[]
        >`SELECT hospitalflow_iam.auth_subject() AS actor,pg_backend_pid() AS pid FROM pg_sleep(0.08)`;
        return {
          ...context,
          rows: await tx.workflowRequest.findMany({
            where: { id: { in: [r, foreignR] } },
            select: { id: true },
          }),
        };
      });
    const [local, outside] = await Promise.all([read(admin), read(otherAdmin)]);
    expect(local).toMatchObject({ actor: admin.id, rows: [{ id: r }] });
    expect(outside).toMatchObject({
      actor: otherAdmin.id,
      rows: [{ id: foreignR }],
    });
    expect(local.pid).not.toBe(outside.pid);
    const disabled = await actor(a, 'CLEANER'),
      suspended = await actor(a, 'CLEANER'),
      revoked = await actor(a, 'CLEANER');
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [disabled.profile],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [suspended.membership],
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [revoked.membership],
    );
    for (const who of [disabled, suspended, revoked])
      await expect(request(who)).rejects.toThrow(denied);
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      [a.hospital],
    );
    try {
      await expect(request()).rejects.toThrow(denied);
    } finally {
      await owner.query(
        "UPDATE hospitalflow.hospitals SET status='ACTIVE' WHERE id=$1",
        [a.hospital],
      );
    }
  });

  it('binds assigned Workflow reads and START to the real parent and retains no side effects for a rejected version', async () => {
    const parent = await request();
    const unrelated = await request();
    const assignedTask = await createTask(parent);
    const assignment = await accepted(assignedTask);
    const otherTask = await createTask(unrelated);
    const otherAssignment = await accepted(otherTask);
    const nurse = await actor(a, 'NURSE');
    const { version } = await row('tasks', assignedTask);
    const path = `requests/${parent}/tasks/${assignedTask}`;
    const retry = randomUUID();

    async function effects() {
      const [counts] = (await owner.query<{ audit: number; outbox: number; retained: number }>(`SELECT
        (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1) AS audit,
        (SELECT count(*)::int FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id WHERE e.resource_id=$1) AS outbox,
        (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS retained
      `, [assignedTask, retry])).rows;
      return counts;
    }

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      const start = (worker = cleaner, key = retry, expected = version) =>
        http.post(path + '/start', worker, a.hospital).send({ version: expected, retryKey: key });
      await http.get(path, cleaner, a.hospital).expect(200, {
        requestId: parent, taskId: assignedTask, status: 'ACCEPTED', version,
      });
      await http.get(path + '/assignments/' + assignment, cleaner, a.hospital).expect(200, {
        assignmentId: assignment, taskId: assignedTask, status: 'ACCEPTED',
      });
      await http.get(path + '/assignments/' + otherAssignment, cleaner, a.hospital).expect(404);
      const wrongPath = `requests/${unrelated}/tasks/${assignedTask}`;
      await http.get(wrongPath, cleaner, a.hospital).expect(404);
      await http.post(wrongPath + '/start', cleaner, a.hospital)
        .send({ version, retryKey: retry }).expect(404);
      await http.get(path, replacement, a.hospital).expect(404);
      await http.get(path, nurse, a.hospital).expect(404);
      await http.get(path, otherAdmin, b.hospital).expect(404);

      const before = await effects();
      await start(replacement).expect(404);
      await start(cleaner, retry, version + 1).expect(409);
      expect(await effects()).toEqual(before);
      expect(await row('tasks', assignedTask)).toMatchObject({ version, status: 'ACCEPTED' });
      await start().expect(200, { taskId: assignedTask });
      await start().expect(200, { taskId: assignedTask });
      expect(await effects()).toEqual({ audit: before.audit + 1, outbox: before.outbox + 1, retained: 1 });
      expect(await row('tasks', assignedTask)).toMatchObject({ version: version + 1, status: 'IN_PROGRESS' });

      const reassign = vi.fn(async () => { await assign(assignedTask, replacement.staff, true); });
      http.setBeforeOperation(reassign);
      await start().expect(404);
      expect(reassign).toHaveBeenCalledOnce();
      const revoked = await effects();
      http.setBeforeOperation(() => Promise.resolve());
      await start().expect(404);
      await http.get(path, cleaner, a.hospital).expect(404);
      expect(await effects()).toEqual(revoked);
    });
  });

  it('keeps a retained Workflow operation behind current hospital membership on replay', async () => {
    const worker = await actor(a, 'CLEANER');
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const retryKey = randomUUID();

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      const start = () => http.post(`requests/${parent}/tasks/${task}/start`, worker, a.hospital)
        .send({ version, retryKey });
      await start().expect(200, { taskId: task });
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status = 'SUSPENDED' WHERE id=$1",
        [worker.membership],
      );
      await start().expect(403);
      expect(await row('tasks', task)).toMatchObject({ version: version + 1, status: 'IN_PROGRESS' });
    });
  });

  async function securityEffects(task: string, key: string) {
    const [effects] = (await owner.query<{
      audit: number; outbox: number; idempotency: number; assignment: string;
    }>(`SELECT
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1) AS audit,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id WHERE e.resource_id=$1) AS outbox,
      (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$2) AS idempotency,
      (SELECT status::text FROM hospitalflow_workflow.task_assignments WHERE task_id=$1 AND ended_at IS NULL) AS assignment
    `, [task, key])).rows;
    return { ...effects, task: await row('tasks', task) };
  }

  it('validates versioned DTOs before Workflow SQL under the restricted runtime login', async () => {
    const worker = await actor(a, 'CLEANER');
    const unassigned = await actor(a, 'CLEANER');
    const roleless = await actor(a);
    const parent = await request();
    const unrelated = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const retryKey = randomUUID();
    const payload = { version, retryKey };
    const before = await securityEffects(task, retryKey);

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const start = (actor = worker, parentId: string = parent, taskId: string = task) =>
        requestHttp(app.getHttpServer())
          .post(`${apiProbePath}/requests/${parentId}/tasks/${taskId}/start`)
          .auth(provider.token(actor.id), { type: 'bearer' })
          .set('X-Hospital-Id', a.hospital)
          .expect('Cache-Control', 'no-store');

      await start().unset('Authorization').send(payload).expect(401);
      await start().set('X-Hospital-Id', b.hospital).send(payload).expect(403);
      await start(roleless).send(payload).expect(403);
      await start(unassigned).send(payload).expect(404);
      await start(worker, unrelated).send(payload).expect(404);
      await start(worker, parent, 'bad-uuid').send(payload).expect(400);
      await start().send({ ...payload, version: String(version) }).expect(400);
      await start().send({ ...payload, version: version + 1 }).expect(409).expect(({ body }) => {
        expect(body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
        expect(body.error.retryable).toBeUndefined();
      });
      await start().send({ ...payload, hospitalId: b.hospital }).expect(400);
      await start().send({ ...payload, subject: unassigned.id, role: 'CLEANER' }).expect(400);
      await start().query({ retryKey }).send(payload).expect(400);
      expect(await securityEffects(task, retryKey)).toEqual(before);

      await start(worker, parent.toUpperCase(), task.toUpperCase())
        .send({ ...payload, retryKey: retryKey.toUpperCase() }).expect(200, { taskId: task });
      await start().send({ ...payload, version: version + 1 }).expect(409).expect(({ body }) => {
        expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT');
        expect(body.error.retryable).toBeUndefined();
      });
      await start().send({ version: version + 1, retryKey: randomUUID() }).expect(409).expect(({ body }) => {
        expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT');
      });
      expect(await securityEffects(task, retryKey)).toEqual({
        audit: before.audit + 1,
        outbox: before.outbox + 1,
        idempotency: 1,
        assignment: before.assignment,
        task: { ...before.task, version: version + 1, status: 'IN_PROGRESS' },
      });
      const pooled = await app.get(DatabaseService).transaction((tx) =>
        tx.$queryRaw<{ actor: string | null; principal: string }[]>`
          SELECT hospitalflow_iam.auth_subject() AS actor, current_user AS principal
        `,
      );
      expect(pooled).toEqual([{ actor: null, principal: roles.runtime }]);
    });
  });

  type TransactionHttp = Parameters<Parameters<typeof withApiHttp>[1]>;

  function startWithKey(
    app: TransactionHttp[0],
    token: string,
    hospitalId: string,
    requestId: string,
    taskId: string,
    key: string,
    version: number,
  ) {
    return requestHttp(app.getHttpServer())
      .post(`${workflowTransactionPath}/requests/${requestId}/tasks/${taskId}/start`)
      .auth(token, { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .set('Idempotency-Key', key)
      .send({ version })
      .expect('Cache-Control', 'no-store');
  }

  async function retainedClaims(key: string) {
    const { rows } = await owner.query<{
      hospital_id: string; actor_auth_user_id: string; operation: string; result_id: string;
    }>(
      'SELECT hospital_id,actor_auth_user_id,operation,result_id FROM hospitalflow_workflow.idempotency WHERE key=$1 ORDER BY operation',
      [key],
    );
    return rows;
  }

  it('composes request and first task over one live client and rolls back a failed required step', async () => {
    const author = await actor(a, 'HOSPITAL_ADMIN');
    const key = randomUUID();
    const data = { roomId: a.room, taskCode: 'FIRST_TASK', departmentId: a.department };
    let partialRequestId = '';
    let closedScope: HospitalTransaction | undefined;

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const workflow = app.get(WorkflowContextService);
      const database = app.get(DatabaseService);
      const root = vi.spyOn(database, 'transaction');
      const impersonationPath = vi.spyOn(database, 'transactionAs');
      const createRoom = vi.spyOn(workflow, 'createRoomRequest');
      const originalTask = workflow.createInitialTask.bind(workflow);
      const createTaskStep = vi.spyOn(workflow, 'createInitialTask').mockImplementationOnce(async (scope, input) => {
        closedScope = scope;
        partialRequestId = input.requestId;
        expect(createRoom.mock.calls[0][0]).toBe(scope);
        expect(() => useHospitalTransaction(scope, b.hospital, vi.fn())).toThrow();
        await useHospitalTransaction(scope, a.hospital, async (tx) => {
          const [visible] = await tx.$queryRaw<{ id: string; subject: string; principal: string }[]>`
            SELECT r.id, hospitalflow_iam.auth_subject() AS subject, current_user AS principal
            FROM hospitalflow_workflow.service_requests r WHERE r.id=${input.requestId}::uuid
          `;
          expect(visible).toEqual({ id: input.requestId, subject: author.id, principal: roles.runtime });
        });
        expect(await row('service_requests', input.requestId)).toBeUndefined();
        return originalTask(scope, input);
      });
      const intakePath = workflowTransactionPath + '/intake';
      const checkContract = documentedJsonResponse(app, 'POST', intakePath);
      const open = () => requestHttp(app.getHttpServer()).post(intakePath)
        .auth(provider.token(author.id), { type: 'bearer' })
        .set('X-Hospital-Id', a.hospital).set('Idempotency-Key', key)
        .expect('Cache-Control', 'no-store').expect(checkContract);

      try {
        await open().send({ ...data, departmentId: b.department }).expect(409).expect(({ body }) => {
          expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT');
        });
        expect(partialRequestId).toBeTruthy();
        expect(() => useHospitalTransaction(closedScope!, a.hospital, vi.fn())).toThrow();
        expect(await row('service_requests', partialRequestId)).toBeUndefined();
        expect(await retainedClaims(key)).toEqual([]);
        const rolledBack = await owner.query(`SELECT
          (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) audit,
          (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) outbox
        `, [partialRequestId]);
        expect(rolledBack.rows).toEqual([{ audit: 0, outbox: 0 }]);

        const response = await open().send(data).expect(200);
        const completed: { requestId: string; taskId: string } = response.body.data;
        expect(completed.requestId).not.toBe(partialRequestId);
        expect(await retainedClaims(key)).toEqual([
          { hospital_id: a.hospital, actor_auth_user_id: author.id, operation: 'create_request', result_id: completed.requestId },
          { hospital_id: a.hospital, actor_auth_user_id: author.id, operation: 'create_task', result_id: completed.taskId },
        ]);
        await open().send(data).expect(200).expect(({ body }) => expect(body.data).toEqual(completed));
        await open().send({ ...data, taskCode: 'DIFFERENT_TASK' }).expect(409).expect(({ body }) =>
          expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT'),
        );

        const audit = await owner.query(`SELECT e.id,e.hospital_id,e.actor_auth_user_id,e.event_type,o.event_id
          FROM hospitalflow_workflow.workflow_events e
          JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
          WHERE e.request_id=$1 ORDER BY e.event_type`, [completed.requestId]);
        expect(audit.rows.map((event) => event.event_type)).toEqual(['service_requests.created', 'tasks.created']);
        for (const event of audit.rows) {
          expect(event).toMatchObject({ hospital_id: a.hospital, actor_auth_user_id: author.id, event_id: event.id });
        }
        expect(root).not.toHaveBeenCalled();
        expect(impersonationPath).not.toHaveBeenCalled();
      } finally {
        createTaskStep.mockRestore();
        createRoom.mockRestore();
        root.mockRestore();
        impersonationPath.mockRestore();
      }
    }, WorkflowTransactionProbeController);
  });

  it('scopes the same HTTP idempotency key independently to the verified actor and hospital', async () => {
    const primary = await actor(a, 'HOSPITAL_ADMIN');
    const another = await actor(a, 'HOSPITAL_ADMIN');
    const secondMembership = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [b.hospital, primary.profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code='HOSPITAL_ADMIN' AND scope='HOSPITAL'",
      [secondMembership],
    );
    const key = randomUUID();
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      async function open(who: Actor, where: Scope) {
        const response = await requestHttp(app.getHttpServer()).post(workflowTransactionPath + '/intake')
          .auth(provider.token(who.id), { type: 'bearer' })
          .set('X-Hospital-Id', where.hospital)
          .set('Idempotency-Key', key).send({ roomId: where.room, taskCode: 'SCOPED_TASK' }).expect(200);
        return response.body.data as { requestId: string; taskId: string };
      }
      const first = await open(primary, a);
      const otherActor = await open(another, a);
      const otherHospital = await open(primary, b);
      expect(new Set([first.taskId, otherActor.taskId, otherHospital.taskId]).size).toBe(3);
      expect(await open(primary, a)).toEqual(first);
      expect(await open(primary, b)).toEqual(otherHospital);
      const claims = await retainedClaims(key);
      expect(claims).toHaveLength(6);
      expect(claims.filter((claim) => claim.actor_auth_user_id === primary.id && claim.hospital_id === b.hospital))
        .toEqual([
          { hospital_id: b.hospital, actor_auth_user_id: primary.id, operation: 'create_request', result_id: otherHospital.requestId },
          { hospital_id: b.hospital, actor_auth_user_id: primary.id, operation: 'create_task', result_id: otherHospital.taskId },
        ]);
    }, WorkflowTransactionProbeController);
  });

  it('commits one version-matched START under competing distinct HTTP keys and replays the winning key', async () => {
    const worker = await actor(a, 'CLEANER');
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const firstKey = randomUUID();
    const secondKey = randomUUID();
    const before = await securityEffects(task, firstKey);

    await withApiHttp({ url: fixture.urlFor(roles.runtime), poolMax: 2 }, async (app, provider) => {
      const token = provider.token(worker.id);
      const start = (key: string, expected = version) => startWithKey(app, token, a.hospital, parent, task, key, expected);
      const database = app.get(DatabaseService);
      const execute = database.runtimeTransactionAs.bind(database);
      const backends: number[] = [];
      let admitted = 0;
      let release!: () => void;
      const paired = new Promise<void>((resolve) => { release = resolve; });
      const barrier = vi.spyOn(database, 'runtimeTransactionAs').mockImplementation(async (
        identity, work, isolation, options,
      ) => {
        if (!options?.reportUnknownCommit || ++admitted > 2) return execute(identity, work, isolation, options);
        return execute(identity, async (tx) => {
          const [backend] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_catalog.pg_backend_pid() AS pid`;
          backends.push(backend.pid);
          if (backends.length === 2) release();
          await Promise.race([
            paired,
            delay(2_000).then(() => { throw new Error('Both synthetic runtime transactions were not acquired.'); }),
          ]);
          return work(tx);
        }, isolation, options);
      });
      const attempts = await Promise.all([start(firstKey), start(secondKey)]).finally(() => barrier.mockRestore());
      expect(new Set(backends).size).toBe(2);
      const checkContract = documentedJsonResponse(
        app, 'POST', workflowTransactionPath + '/requests/{requestId}/tasks/{taskId}/start',
      );
      attempts.forEach(checkContract);
      expect(attempts.map((attempt) => attempt.status).sort((left, right) => left - right)).toEqual([200, 409]);
      expect(attempts.find((attempt) => attempt.status === 409)?.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
      const [winner, loser] = attempts[0].status === 200 ? [firstKey, secondKey] : [secondKey, firstKey];
      await Promise.all([
        start(winner).expect(200).expect(({ body }) => expect(body.data).toEqual({ taskId: task })),
        start(winner).expect(200).expect(({ body }) => expect(body.data).toEqual({ taskId: task })),
      ]);
      await start(winner, version + 1).expect(409).expect(({ body }) =>
        expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT'),
      );
      expect(await retainedClaims(loser)).toEqual([]);
      expect(await securityEffects(task, winner)).toEqual({
        audit: before.audit + 1, outbox: before.outbox + 1, idempotency: 1, assignment: before.assignment,
        task: { ...before.task, version: version + 1, status: 'IN_PROGRESS' },
      });
    }, WorkflowTransactionProbeController);
  });

  it('retries a real PostgreSQL deadlock in a fresh transaction after rolling back a completed SQL step', async () => {
    const worker = await actor(a, 'CLEANER');
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const key = randomUUID();
    const originalEffects = await securityEffects(task, key);
    const appLock = 403_101;
    const ownerLock = 403_102;

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const database = app.get(DatabaseService);
      const execute = database.runtimeTransactionAs.bind(database);
      const transactionIds: string[] = [];
      const abortCodes: (string | undefined)[] = [];
      let attempts = 0;
      const instrument = vi.spyOn(database, 'runtimeTransactionAs').mockImplementation(async (
        identity, work, isolation, options,
      ) => {
        if (!options?.reportUnknownCommit) return execute(identity, work, isolation, options);
        const attempt = ++attempts;
        try {
          return await execute(identity, async (tx) => {
            const [state] = await tx.$queryRaw<{ id: string; subject: string }[]>`
              SELECT pg_catalog.pg_current_xact_id()::text AS id, hospitalflow_iam.auth_subject() AS subject
            `;
            transactionIds.push(state.id);
            expect(state.subject).toBe(worker.id);
            const result = await work(tx);
            if (attempt === 1) {
              await tx.$queryRaw`SELECT 1 AS held FROM pg_catalog.pg_advisory_xact_lock(${appLock}::bigint)`;
              await tx.$queryRaw`SELECT 1 AS held FROM pg_catalog.pg_advisory_xact_lock(${ownerLock}::bigint)`;
            }
            return result;
          }, isolation, options);
        } catch (error) {
          abortCodes.push(databaseErrorCode(error));
          throw error;
        }
      });

      let committed = false;
      await owner.query('BEGIN');
      let response: Promise<Awaited<ReturnType<typeof startWithKey>>> | undefined;
      try {
        await owner.query('SELECT pg_advisory_xact_lock($1::bigint)', [ownerLock]);
        response = startWithKey(app, provider.token(worker.id), a.hospital, parent, task, key, version)
          .then((value) => value);
        let waiting = false;
        for (let check = 0; check < 100 && !waiting; check++) {
          const { rows: [lock] } = await owner.query<{ waiting: boolean }>(
            "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=$1::oid AND NOT granted) AS waiting",
            [ownerLock],
          );
          waiting = lock.waiting;
          if (!waiting) await delay(20);
        }
        expect(waiting).toBe(true);
        await delay(150);
        await owner.query('SELECT pg_advisory_xact_lock($1::bigint)', [appLock]);
        await owner.query('COMMIT');
        committed = true;

        const result = await response;
        expect(result.status).toBe(200);
        expect(result.body.data).toEqual({ taskId: task });
        expect(abortCodes).toEqual(['40P01']);
        expect(attempts).toBe(2);
        expect(new Set(transactionIds).size).toBe(2);
        expect(await securityEffects(task, key)).toEqual({
          audit: originalEffects.audit + 1, outbox: originalEffects.outbox + 1, idempotency: 1,
          assignment: originalEffects.assignment,
          task: { ...originalEffects.task, version: version + 1, status: 'IN_PROGRESS' },
        });
      } finally {
        if (!committed) await owner.query('ROLLBACK');
        if (response) await response.catch(() => undefined);
        instrument.mockRestore();
      }
    }, WorkflowTransactionProbeController);
  });

  it('rolls back a PostgreSQL serialization abort and denies fresh authorization on the next attempt', async () => {
    const worker = await actor(a, 'CLEANER');
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const key = randomUUID();
    const before = await securityEffects(task, key);

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const database = app.get(DatabaseService);
      const execute = database.runtimeTransactionAs.bind(database);
      let attempts = 0;
      let firstAbort: string | undefined;
      const instrument = vi.spyOn(database, 'runtimeTransactionAs').mockImplementation(async (
        identity, work, isolation, options,
      ) => {
        if (!options?.reportUnknownCommit || ++attempts !== 1) {
          return execute(identity, work, isolation, options);
        }
        try {
          return await execute(identity, async (tx) => {
            const result = await work(tx);
            // PostgreSQL aborts the actual transaction. The SQLSTATE is deliberately injected.
            await tx.$executeRaw`DO $$ BEGIN
              RAISE EXCEPTION 'could not serialize access due to concurrent update' USING ERRCODE='40001';
            END $$`;
            return result;
          }, isolation, options);
        } catch (error) {
          firstAbort = databaseErrorCode(error);
          expect(await securityEffects(task, key)).toEqual(before);
          await owner.query(
            'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1',
            [worker.membership],
          );
          throw error;
        }
      });

      try {
        await startWithKey(app, provider.token(worker.id), a.hospital, parent, task, key, version)
          .expect(403).expect(({ body }) => expect(body.error.code).toBe('PERMISSION_DENIED'));
        expect(firstAbort).toBe('40001');
        expect(attempts).toBe(2);
        expect(await securityEffects(task, key)).toEqual(before);
      } finally {
        instrument.mockRestore();
      }
    }, WorkflowTransactionProbeController);
  });

  it('keeps the committed effect when acknowledgement is lost and replays only an authorized original key', async () => {
    const worker = await actor(a, 'CLEANER');
    const replacementWorker = await actor(a, 'CLEANER');
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const key = randomUUID();
    const before = await securityEffects(task, key);

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const database = app.get(DatabaseService);
      const execute = database.runtimeTransactionAs.bind(database);
      const client = Reflect.get(database, 'client') as {
        $transaction: (
          work: (tx: Prisma.TransactionClient) => Promise<unknown>,
          options?: { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
        ) => Promise<unknown>;
      };
      const transaction = client.$transaction.bind(client);
      let attempts = 0;
      const instrument = vi.spyOn(database, 'runtimeTransactionAs').mockImplementation(async (
        identity, work, isolation, options,
      ) => {
        if (!options?.reportUnknownCommit || ++attempts !== 1) {
          return execute(identity, work, isolation, options);
        }
        const simulateLostReply = vi.spyOn(client, '$transaction').mockImplementationOnce(async (callback, settings) => {
          await transaction(callback, settings);
          throw Object.assign(new Error('Synthetic private connection diagnostic.'), { code: 'ECONNRESET' });
        });
        try {
          return await execute(identity, work, isolation, options);
        } finally {
          simulateLostReply.mockRestore();
        }
      });

      const start = () => startWithKey(app, provider.token(worker.id), a.hospital, parent, task, key, version);
      const checkContract = documentedJsonResponse(
        app, 'POST', workflowTransactionPath + '/requests/{requestId}/tasks/{taskId}/start',
      );
      try {
        await start().expect(503).expect(checkContract).expect(({ body, text }) => {
          expect(body.error.code).toBe('TRANSACTION_OUTCOME_UNKNOWN');
          expect(body.error.retryable).toBeUndefined();
          expect(text).not.toContain('Synthetic private connection diagnostic');
          expect(text).not.toContain(key);
        });
        expect(attempts).toBe(1);
        const after = await securityEffects(task, key);
        expect(after).toEqual({
          audit: before.audit + 1, outbox: before.outbox + 1, idempotency: 1,
          assignment: before.assignment,
          task: { ...before.task, version: version + 1, status: 'IN_PROGRESS' },
        });
        await start().expect(200).expect(({ body }) => expect(body.data).toEqual({ taskId: task }));
        expect(attempts).toBe(2);
        expect(await securityEffects(task, key)).toEqual(after);
        await assign(task, replacementWorker.staff, true);
        const reassigned = await securityEffects(task, key);
        await start().expect(404).expect(({ body }) => expect(body.error.code).toBe('RESOURCE_NOT_FOUND'));
        expect(await securityEffects(task, key)).toEqual(reassigned);
        await owner.query(
          'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1',
          [worker.membership],
        );
        await start().expect(403).expect(({ body }) => expect(body.error.code).toBe('PERMISSION_DENIED'));
        await owner.query(
          "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
          [worker.membership],
        );
        await start().expect(403).expect(({ body }) => expect(body.error.code).toBe('HOSPITAL_ACCESS_DENIED'));
        expect(await securityEffects(task, key)).toEqual(reassigned);
        const [scope] = await database.transaction((tx) => tx.$queryRaw<{ actor: string | null; principal: string }[]>`
          SELECT hospitalflow_iam.auth_subject() AS actor, current_user AS principal
        `);
        expect(scope).toEqual({ actor: null, principal: roles.runtime });
      } finally {
        instrument.mockRestore();
      }
    }, WorkflowTransactionProbeController);
  });

  it('enforces every trusted boundary before a protected workflow write and commits a concurrent replay exactly once', async () => {
    const worker = await actor(a, 'CLEANER', 'PATIENT');
    const roleless = await actor(a);
    const outsider = await actor(b, 'CLEANER');
    const disabled = await actor(a, 'CLEANER');
    const unassigned = await actor(a, 'CLEANER');
    const unprovisioned = { id: randomUUID() };
    await sync.query('SELECT hospitalflow_iam.disable_verified_profile($1::uuid)', [disabled.id]);
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const path = `requests/${parent}/tasks/${task}/start`;
    const retryKey = randomUUID();
    const before = await securityEffects(task, retryKey);

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      const entered = vi.fn(() => Promise.resolve());
      http.setBeforeOperation(entered);
      const start = (who: { id: string }, token?: string, h = a.hospital, expected = version) =>
        http.post(path, who, h, token)
          .send({ version: expected, retryKey })
          .expect('Cache-Control', 'no-store');
      await start(worker).unset('Authorization').expect(401);
      await start(worker).set('Authorization', 'Basic synthetic-invalid').expect(401);
      await start(worker, http.token(worker.id, { exp: Math.floor(Date.now() / 1000) - 10 })).expect(401);
      await start(worker, http.token(worker.id, { aud: 'synthetic-untrusted' })).expect(401);
      await start(worker, http.token(worker.id, { iss: 'http://127.0.0.1:1/auth/v1' })).expect(401);
      await start(worker).unset('X-Hospital-Id').expect(400);
      await start(unprovisioned).expect(403).expect((res) =>
        expect(res.body.code).toBe('APPLICATION_PROFILE_MISSING'));
      await start(disabled).expect(403).expect((res) =>
        expect(res.body.code).toBe('APPLICATION_PROFILE_DISABLED'));
      await start(outsider).expect(403).expect((res) =>
        expect(res.body.code).toBe('HOSPITAL_ACCESS_DENIED'));
      const unsupportedAuthority = http.token(roleless.id, {
        role: 'HOSPITAL_ADMIN',
        permissions: ['workflow.task.execute', 'workflow.task.read.assigned'],
      });
      await start(roleless, unsupportedAuthority)
        .set('X-Role', 'HOSPITAL_ADMIN')
        .set('X-Membership-Id', worker.membership)
        .expect(403).expect((res) => expect(res.body.code).toBe('PERMISSION_DENIED'));
      expect(entered).not.toHaveBeenCalled();
      await start(unassigned).expect(404).expect((res) => expect(res.body.code).toBe('RESOURCE_NOT_FOUND'));
      expect(entered).toHaveBeenCalledOnce();
      expect(await securityEffects(task, retryKey)).toEqual(before);

      const credential = http.token(worker.id);
      await Promise.all([
        start(worker, credential).expect(200, { taskId: task }),
        start(worker, credential).expect(200, { taskId: task }),
      ]);
      const committed = await securityEffects(task, retryKey);
      expect(committed).toEqual({
        audit: before.audit + 1, outbox: before.outbox + 1, idempotency: 1,
        assignment: before.assignment, task: { ...before.task, status: 'IN_PROGRESS', version: version + 1 },
      });
      await start(worker, credential, a.hospital, version + 1).expect(409);
      expect(await securityEffects(task, retryKey)).toEqual(committed);

      const [pooled] = await http.app.get(DatabaseService).transaction((tx) =>
        tx.$queryRaw<{ actor: string | null; principal: string }[]>`
          SELECT hospitalflow_iam.auth_subject() AS actor, current_user AS principal
        `,
      );
      expect(pooled).toEqual({ actor: null, principal: roles.runtime });
    });
  });

  it.each([
    ['profile', 'APPLICATION_PROFILE_DISABLED'],
    ['membership', 'HOSPITAL_ACCESS_DENIED'],
    ['role', 'PERMISSION_DENIED'],
  ] as const)('denies a protected workflow write after %s revocation between the guard and the transaction', async (context, code) => {
    const worker = await actor(a, 'CLEANER');
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task, worker);
    const { version } = await row('tasks', task);
    const retryKey = randomUUID();
    const initial = await securityEffects(task, retryKey);
    const path = `requests/${parent}/tasks/${task}/start`;

    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      const credential = http.token(worker.id);
      const revoke = vi.fn(async () => {
        switch (context) {
          case 'profile':
            await sync.query('SELECT hospitalflow_iam.disable_verified_profile($1::uuid)', [worker.id]);
            break;
          case 'membership':
            await owner.query(
              "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
              [worker.membership],
            );
            break;
          case 'role':
            await owner.query(
              'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1',
              [worker.membership],
            );
            break;
        }
      });
      http.setBeforeOperation(revoke);
      const response = await http.post(path, worker, a.hospital, credential)
        .send({ version, retryKey })
        .expect('Cache-Control', 'no-store')
        .expect(403);
      expect(response.body.code).toBe(code);
      expect(revoke).toHaveBeenCalledOnce();
      expect(await securityEffects(task, retryKey)).toEqual(initial);
    });
  });

  it('publishes an idempotent production request and bounds accessible lists with scoped cursors', async () => {
    const author = await actor(a, 'CLEANER');
    const peer = await actor(a, 'CLEANER');
    const key = randomUUID();
    const input = { category: 'CLEANING', roomId: a.room };
    await withApiHttp({ url: fixture.urlFor(roles.runtime), poolMax: 2 }, async (app, provider) => {
      const http = workflowHttp(app, provider);
      const create = () => http.post('/requests', author, a.hospital, key)
        .send(input).expect(201).expect(http.documented('POST', '/requests'));
      const [first, replay] = await Promise.all([create(), create()]);
      const created: string = first.body.data.requestId;
      expect(replay.body.data).toEqual({ requestId: created });
      expect(first.headers.location).toMatch(new RegExp('/requests/' + created + '$'));
      expect(await retainedClaims(key)).toEqual([{
        hospital_id: a.hospital, actor_auth_user_id: author.id, operation: 'create_request', result_id: created,
      }]);
      const events = await owner.query(`
        SELECT e.actor_auth_user_id, e.hospital_id, e.event_type, o.payload
        FROM hospitalflow_workflow.workflow_events e
        JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
        WHERE e.request_id=$1
      `, [created]);
      expect(events.rows).toEqual([{
        actor_auth_user_id: author.id, hospital_id: a.hospital, event_type: 'service_requests.created',
        payload: { requestId: created, resourceId: created },
      }]);

      await http.get('/requests/' + created, peer, a.hospital).expect(404)
        .expect(http.documented('GET', '/requests/{requestId}'));
      const detail = await http.get('/requests/' + created, admin, a.hospital).expect(200)
        .expect(http.documented('GET', '/requests/{requestId}'));
      const original = await owner.query<{ created_at: Date; updated_at: Date }>(
        'SELECT created_at, updated_at FROM hospitalflow_workflow.service_requests WHERE id=$1', [created],
      );
      expect(detail.body.data.createdAt).toBe(original.rows[0].created_at.toISOString());
      expect(detail.body.data.updatedAt).toBe(original.rows[0].updated_at.toISOString());
      expect(detail.body.data).toEqual({
        requestId: created, roomId: a.room, categoryId: expect.any(String),
        status: 'OPEN', priority: 'NORMAL', version: 0,
        createdAt: expect.any(String), updatedAt: expect.any(String),
      });
      const newer = await http.post('/requests', author, a.hospital).send(input).expect(201);
      const order = await owner.query<{ id: string }>(
        'SELECT id FROM hospitalflow_workflow.service_requests WHERE id IN ($1,$2) ORDER BY created_at DESC,id DESC',
        [created, newer.body.data.requestId],
      );
      const list = (who = author) => http.get('/requests', who, a.hospital)
        .expect(http.documented('GET', '/requests'));
      const firstPage = await list().query({ limit: 1, scope: 'mine' }).expect(200);
      const cursor: string = firstPage.body.meta.pagination.nextCursor;
      expect(firstPage.body.data.map((r: { requestId: string }) => r.requestId)).toEqual([order.rows[0].id]);
      expect(firstPage.body.meta.pagination).toEqual({ limit: 1, hasMore: true, nextCursor: expect.any(String) });
      const lastPage = await list().query({ limit: 1, scope: 'mine', cursor }).expect(200);
      expect(lastPage.body.data.map((r: { requestId: string }) => r.requestId)).toEqual([order.rows[1].id]);
      expect(lastPage.body.meta.pagination).toEqual({ limit: 1, hasMore: false, nextCursor: null });
      for (const bad of [
        list(peer).query({ scope: 'mine', cursor }),
        list().query({ scope: 'mine', status: 'OPEN', cursor }),
      ]) {
        await bad.expect(400).expect(({ body }) => expect(body.error.code).toBe('CURSOR_INVALID'));
      }
      await owner.query('UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1', [author.membership]);
      await http.post('/requests', author, a.hospital, key).send(input).expect(403);
      expect(await retainedClaims(key)).toHaveLength(1);
    });
  });

  it('keeps patient assistance tied to authorized care or a linked patient and proves the category catalog ACL', async () => {
    const self = await actor(a, 'PATIENT');
    const unrelated = await actor(a, 'PATIENT');
    const roleless = await actor(a);
    const patient = await id(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,'WF_API_PATIENT') RETURNING id",
      [a.hospital],
    );
    const encounter = await id(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,'WF_API','OUTPATIENT') RETURNING id",
      [a.hospital, patient, clinician.staff],
    );
    await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)', [a.hospital, patient]);
    await sync.query('SELECT hospitalflow_care.set_patient_account($1,$2,$3,true)', [a.hospital, patient, self.profile]);
    await expect(runtime.query('SELECT code FROM hospitalflow_workflow.request_categories LIMIT 1'))
      .rejects.toMatchObject({ code: '42501' });

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const body = { category: 'PATIENT_ASSISTANCE', patientId: patient, encounterId: encounter };
      await http.post('/requests', unrelated, a.hospital).send(body).expect(404);
      await http.post('/requests', roleless, a.hospital).send(body).expect(403);
      await http.post('/requests', self, a.hospital).send({ ...body, encounterId: encounterId })
        .expect(409).expect(({ body }) => expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT'));
      const result = await http.post('/requests', self, a.hospital).send(body).expect(201);
      const path = '/requests/' + result.body.data.requestId;
      const own = await http.get(path, self, a.hospital).expect(200).expect(http.documented('GET', '/requests/{requestId}'));
      expect(own.body.data).not.toHaveProperty('patientId');
      expect(own.body.data).not.toHaveProperty('encounterId');
      await http.get(path, unrelated, a.hospital).expect(404);
      await http.get(path, otherAdmin, b.hospital).expect(404);
      const care = await http.post('/requests', clinician, a.hospital)
        .send({ category: 'PATIENT_ASSISTANCE', patientId, encounterId }).expect(201);
      await http.get('/requests/' + care.body.data.requestId, clinician, a.hospital).expect(200);
    });
  });

  it('creates tasks under the exact versioned parent and rolls back conflicts of code and retry key', async () => {
    const parent = await request();
    const foreignParent = await request(otherAdmin, b);
    const key = randomUUID();
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/requests/' + parent + '/tasks';
      const create = (retryKey = key) => http.post(path, admin, a.hospital, retryKey)
        .expect(http.documented('POST', '/requests/{requestId}/tasks'));
      const payload = { taskCode: 'FIRST_API_TASK', version: 0, departmentId: a.department };
      const result = await create().send(payload).expect(201);
      const taskId: string = result.body.data.taskId;
      await create().send(payload).expect(201).expect(({ body }) => expect(body.data).toEqual({ taskId }));
      await create().send({ ...payload, taskCode: 'DIFFERENT' }).expect(409).expect(({ body }) => {
        expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT');
      });
      await create(randomUUID()).send({ ...payload, taskCode: 'STALE' }).expect(409).expect(({ body }) => {
        expect(body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
      });
      const duplicateKey = randomUUID();
      await create(duplicateKey).send({ ...payload, version: 1 }).expect(409).expect(({ body }) => {
        expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT');
      });
      expect(await retainedClaims(duplicateKey)).toEqual([]);
      expect(await row('service_requests', parent)).toMatchObject({ version: 1, status: 'OPEN' });
      await http.post('/requests/' + foreignParent + '/tasks', admin, a.hospital).send(payload).expect(404);
      await http.get('/tasks/' + taskId, cleaner, a.hospital).expect(404);
      await http.get('/requests/' + foreignParent + '/tasks', admin, a.hospital).expect(404);
      const list = await http.get(path, admin, a.hospital).query({ status: 'PENDING' }).expect(200)
        .expect(http.documented('GET', '/requests/{requestId}/tasks'));
      expect(list.body.data).toEqual([expect.objectContaining({ taskId, requestId: parent, ownAssignmentId: null })]);
      await http.get('/tasks/' + taskId, admin, a.hospital).expect(200)
        .expect(http.documented('GET', '/tasks/{taskId}'));
    });
  });

  it('offers and reassigns a task to an eligible worker and prevents replay after responsibility is revoked', async () => {
    const worker = await actor(a, 'CLEANER');
    const successor = await actor(a, 'CLEANER');
    const parent = await request();
    const task = await createTask(parent);
    const other = await createTask(parent);
    await withApiHttp({ url: fixture.urlFor(roles.runtime), poolMax: 2 }, async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/tasks/' + task + '/assignments';
      await http.post(path, admin, a.hospital).send({ staffId: admin.staff, version: 0 })
        .expect(409).expect(({ body }) => expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT'));
      const [offer, competing] = await Promise.all([
        http.post(path, admin, a.hospital).send({ staffId: worker.staff, version: 0 }),
        http.post(path, admin, a.hospital).send({ staffId: worker.staff, version: 0 }),
      ]);
      const winner = offer.status === 201 ? offer : competing;
      const rejected = winner === offer ? competing : offer;
      expect(winner.status).toBe(201);
      expect(rejected.status).toBe(409);
      expect(rejected.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
      http.documented('POST', '/tasks/{taskId}/assignments')(winner);
      const original: string = winner.body.data.assignmentId;
      const inbox = await http.get('/tasks', worker, a.hospital).query({ status: 'ASSIGNED' }).expect(200)
        .expect(http.documented('GET', '/tasks'));
      expect(inbox.body.data).toEqual([expect.objectContaining({ taskId: task, ownAssignmentId: original })]);
      await http.get(path, worker, a.hospital).expect(403);
      await http.get('/tasks/' + other + '/assignments/' + original, admin, a.hospital).expect(404);
      const acceptanceKey = randomUUID();
      const accept = () => http.post('/assignments/' + original + '/accept', worker, a.hospital, acceptanceKey)
        .send({ version: 1 }).expect(http.documented('POST', '/assignments/{assignmentId}/accept'));
      await http.post('/assignments/' + original + '/accept', successor, a.hospital).send({ version: 1 }).expect(404);
      await accept().expect(200);
      await accept().expect(200);
      const replacing = await http.post('/tasks/' + task + '/reassign', admin, a.hospital)
        .send({ staffId: successor.staff, version: 2 }).expect(201)
        .expect(http.documented('POST', '/tasks/{taskId}/reassign'));
      const next: string = replacing.body.data.assignmentId;
      await accept().expect(404);
      const rejectKey = randomUUID();
      const decline = () => http.post('/assignments/' + next + '/reject', successor, a.hospital, rejectKey)
        .send({ version: 3 }).expect(http.documented('POST', '/assignments/{assignmentId}/reject'));
      await decline().expect(200);
      await decline().expect(200);
      const first = await http.get(path, admin, a.hospital).query({ limit: 1 }).expect(200)
        .expect(http.documented('GET', '/tasks/{taskId}/assignments'));
      expect(first.body.data).toEqual([expect.objectContaining({ assignmentId: next, status: 'REJECTED', staffId: successor.staff, endedAt: expect.any(String) })]);
      const nextPage = await http.get(path, admin, a.hospital).query({ limit: 1, cursor: first.body.meta.pagination.nextCursor }).expect(200);
      expect(nextPage.body.data).toEqual([expect.objectContaining({ assignmentId: original, status: 'REVOKED', endedAt: expect.any(String) })]);
      await http.get(path + '/' + original, admin, a.hospital).expect(200)
        .expect(http.documented('GET', '/tasks/{taskId}/assignments/{assignmentId}'));
      expect(await row('tasks', task)).toMatchObject({ version: 4, status: 'PENDING' });
      expect(await retainedClaims(rejectKey)).toHaveLength(1);
    });
  });

  it('protects task parent and dependency integrity and completes accepted work through production routes', async () => {
    const parent = await request();
    const wrongParent = await request();
    const predecessor = await createTask(parent);
    const task = await createTask(parent);
    await dependency(task, predecessor);
    await accepted(task);
    const version = (await row('tasks', task)).version;
    const key = randomUUID();
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const start = (requestId = parent) => http.post('/requests/' + requestId + '/tasks/' + task + '/start', cleaner, a.hospital, key)
        .send({ version }).expect(http.documented('POST', '/requests/{requestId}/tasks/{taskId}/start'));
      const before = await securityEffects(task, key);
      await start(wrongParent).expect(404);
      await start().expect(409).expect(({ body }) => expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT'));
      expect(await securityEffects(task, key)).toEqual(before);
      await finished(predecessor);
      await start().expect(200);
      await start().expect(200);
      expect(await securityEffects(task, key)).toMatchObject({
        audit: before.audit + 1, outbox: before.outbox + 1, idempotency: 1,
      });
      const finishKey = randomUUID();
      const complete = () => http.post('/tasks/' + task + '/complete', cleaner, a.hospital, finishKey)
        .send({ version: version + 1 }).expect(http.documented('POST', '/tasks/{taskId}/complete'));
      await complete().expect(200);
      await complete().expect(200);
      expect(await row('tasks', task)).toMatchObject({ version: version + 2, status: 'COMPLETED' });
      const revision = (await row('service_requests', parent)).version;
      await http.post('/requests/' + parent + '/complete', admin, a.hospital).send({ version: revision })
        .expect(200).expect(http.documented('POST', '/requests/{requestId}/complete'));
      expect(await row('service_requests', parent)).toMatchObject({ version: revision + 1, status: 'COMPLETED' });
    });
  });

  it('confirms the pending-task projection boundary and preserves native ACLs for obligation history', async () => {
    const relations = ['task_verifications', 'task_dependencies', 'task_escalations', 'request_categories'];
    const acl = await owner.query<{ name: string; rls: boolean; runtimeSelect: boolean }>(`
      SELECT c.relname AS name, c.relrowsecurity AS rls,
        has_table_privilege('hospitalflow_runtime', c.oid, 'SELECT') AS "runtimeSelect"
      FROM pg_catalog.pg_class c
      WHERE c.relnamespace = 'hospitalflow_workflow'::regnamespace
        AND c.relname = ANY($1::text[])
      ORDER BY c.relname
    `, [relations]);
    expect(acl.rows).toEqual([...relations].sort().map((name) => ({
      name, rls: true, runtimeSelect: false,
    })));
    for (const relation of relations) {
      await expect(runtime.query('SELECT id FROM hospitalflow_workflow.' + relation + ' LIMIT 1'))
        .rejects.toMatchObject({ code: '42501' });
    }
    const routines = await owner.query<{ name: string }>(`
      SELECT p.proname AS name FROM pg_catalog.pg_proc p
      WHERE p.pronamespace = 'hospitalflow_workflow'::regnamespace
        AND has_function_privilege('hospitalflow_runtime', p.oid, 'EXECUTE')
        AND p.proname ~ '^(read|list|get|remove|delete|blocked)'
      ORDER BY p.proname
    `);
    expect(routines.rows).toEqual([
      { name: 'read_dependencies' },
      { name: 'read_escalations' },
      { name: 'read_own_patient_request_progress' },
      { name: 'read_request' },
      { name: 'read_task' },
      { name: 'read_verifications' },
    ]);
  });

  it('pages pending verification tasks using current tenant, role, request and UTC sort keys', async () => {
    const parent = await request();
    const ownTask = await createTask(parent, { verification: true, code: 'OWN_WORK' });
    const visibleTask = await createTask(parent, { verification: true, code: 'OTHER_WORK' });
    await createTask(parent, { verification: true, code: 'NOT_SUBMITTED' });
    for (const [task, worker] of [[ownTask, dual], [visibleTask, cleaner]] as const) {
      await accepted(task, worker);
      await step(task, 'START', worker);
      await step(task, 'SUBMIT', worker);
    }
    const expected = (await owner.query<{
      taskId: string; requestId: string; taskCode: string; status: string;
      version: number; createdAt: Date; updatedAt: Date;
    }>(`
      SELECT id AS "taskId", request_id AS "requestId", code AS "taskCode",
        status, version, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM hospitalflow_workflow.tasks WHERE id=ANY($1::uuid[])
      ORDER BY created_at DESC,id DESC
    `, [[ownTask, visibleTask]])).rows.map((item) => ({
      ...item, createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString(),
    }));

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/verifications/pending';
      const list = (who = admin, hospital = a.hospital) => http.get(path, who, hospital)
        .query({ requestId: parent, limit: 1 }).expect(http.documented('GET', path));
      const first = await list().expect(200);
      expect(first.body.data).toEqual(expected.slice(0, 1));
      const cursor = first.body.meta.pagination.nextCursor;
      expect(cursor).toEqual(expect.any(String));
      const next = await list().query({ cursor }).expect(200);
      expect(next.body.data).toEqual(expected.slice(1));
      expect(next.body.meta.pagination).toMatchObject({ hasMore: false, nextCursor: null });
      await list(dual).expect(200).expect(({ body }) =>
        expect(body.data).toEqual(expected.filter((item) => item.taskId === visibleTask)));
      await list(dual).query({ cursor }).expect(400);
      await http.get(path, admin, a.hospital).query({ cursor, requestId: randomUUID() }).expect(400);
      await list(cleaner).expect(403);
      await list(otherAdmin).expect(403);
      await list(otherAdmin, b.hospital).expect(200).expect(({ body }) => expect(body.data).toEqual([]));
    });
  });

  it('completes the full HTTP Workflow with corrective resubmission, dependency, resolution and attributed outbox', async () => {
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const created = await http.post('/requests', admin, a.hospital)
        .send({ category: 'CLEANING', roomId: a.room }).expect(201);
      const parent: string = created.body.data.requestId;
      const parentPath = '/requests/' + parent;
      const prerequisite = await http.post(parentPath + '/tasks', admin, a.hospital)
        .send({ version: 0, taskCode: 'PREREQUISITE' }).expect(201);
      const work = await http.post(parentPath + '/tasks', admin, a.hospital)
        .send({ version: 1, taskCode: 'REVIEW_WORK', requiresVerification: true }).expect(201);
      const predecessorId: string = prerequisite.body.data.taskId;
      const task: string = work.body.data.taskId;
      const taskPath = '/tasks/' + task;
      const link = await http.post(taskPath + '/dependencies', admin, a.hospital)
        .send({ predecessorId, kind: 'FINISH_TO_START', version: 0 })
        .expect(200).expect(http.documented('POST', '/tasks/{taskId}/dependencies'));
      const dependencyId: string = link.body.data.dependencyId;
      const parentVersion = 3;
      const finishKey = randomUUID();
      const close = (version = parentVersion) => http.post(parentPath + '/complete', admin, a.hospital, finishKey)
        .send({ version }).expect(http.documented('POST', '/requests/{requestId}/complete'));
      await close().expect(409);
      expect(await retainedClaims(finishKey)).toEqual([]);

      const offerAndAccept = async (id: string, version: number) => {
        const assignment = await http.post('/tasks/' + id + '/assignments', admin, a.hospital)
          .send({ version, staffId: cleaner.staff }).expect(201);
        const assignmentId: string = assignment.body.data.assignmentId;
        await http.post('/assignments/' + assignmentId + '/accept', cleaner, a.hospital)
          .send({ version: version + 1 }).expect(200);
        return assignmentId;
      };
      const assignmentId = await offerAndAccept(task, 1);
      const start = (id: string, version: number) => http
        .post(parentPath + '/tasks/' + id + '/start', cleaner, a.hospital).send({ version });
      await start(task, 3).expect(409);
      await offerAndAccept(predecessorId, 0);
      await start(predecessorId, 2).expect(200);
      await http.post('/tasks/' + predecessorId + '/complete', cleaner, a.hospital)
        .send({ version: 3 }).expect(200);

      await start(task, 3).expect(200);
      const submit = (version: number) => http.post(taskPath + '/submit', cleaner, a.hospital)
        .send({ version }).expect(200);
      await submit(4);
      await close().expect(409);
      await http.post(taskPath + '/complete', cleaner, a.hospital).send({ version: 5 }).expect(409);
      const rejected = await http.post(taskPath + '/verification/reject', admin, a.hospital)
        .send({ version: 5 }).expect(200).expect(http.documented('POST', '/tasks/{taskId}/verification/reject'));
      const rejectedId: string = rejected.body.data.verificationId;
      expect(await row('tasks', task)).toMatchObject({ status: 'IN_PROGRESS', version: 6 });
      await close().expect(409);
      await submit(6);
      const approved = await http.post(taskPath + '/verification/approve', admin, a.hospital)
        .send({ version: 7 }).expect(200).expect(http.documented('POST', '/tasks/{taskId}/verification/approve'));
      const approvedId: string = approved.body.data.verificationId;
      expect(approvedId).not.toBe(rejectedId);
      expect(await row('tasks', task)).toMatchObject({ status: 'VERIFIED', version: 8 });
      await close().expect(409);

      const escalation = await http.post(taskPath + '/escalations', cleaner, a.hospital)
        .send({ version: 8, destinationDepartmentId: a.department, reason: 'ASSISTANCE' })
        .expect(200).expect(http.documented('POST', '/tasks/{taskId}/escalations'));
      const escalationId: string = escalation.body.data.escalationId;
      await close().expect(409);
      await http.post(taskPath + '/complete', cleaner, a.hospital).send({ version: 9 }).expect(409);
      await http.post(taskPath + '/cancel', admin, a.hospital).send({ version: 9 }).expect(409);
      await http.post('/escalations/' + escalationId + '/resolve', admin, a.hospital)
        .send({ version: 9 }).expect(200).expect(http.documented('POST', '/escalations/{escalationId}/resolve'));
      expect(await row('tasks', task)).toMatchObject({ status: 'VERIFIED', version: 10 });
      expect(await retainedClaims(finishKey)).toEqual([]);
      await http.post(taskPath + '/complete', cleaner, a.hospital).send({ version: 10 }).expect(200);
      await close(parentVersion - 1).expect(409);
      await close().expect(200);
      expect(await row('service_requests', parent)).toMatchObject({ status: 'COMPLETED', version: 4 });

      const history = await owner.query(`
        SELECT id,status,submitted_by_staff_id,decided_by_membership_id
        FROM hospitalflow_workflow.task_verifications WHERE task_id=$1 ORDER BY status
      `, [task]);
      expect(history.rows).toEqual([
        { id: approvedId, status: 'APPROVED', submitted_by_staff_id: cleaner.staff, decided_by_membership_id: admin.membership },
        { id: rejectedId, status: 'REJECTED', submitted_by_staff_id: cleaner.staff, decided_by_membership_id: admin.membership },
      ]);
      const events = await owner.query<{
        id: string; eventId: string | null; hospitalId: string; resourceId: string; actorId: string; eventType: string;
      }>(`
        SELECT e.id, o.event_id AS "eventId", e.hospital_id AS "hospitalId",
          e.resource_id AS "resourceId", e.actor_auth_user_id AS "actorId", e.event_type AS "eventType"
        FROM hospitalflow_workflow.workflow_events e
        LEFT JOIN hospitalflow_workflow.outbox o ON (o.hospital_id,o.event_id) = (e.hospital_id,e.id)
        WHERE e.hospital_id=$1 AND e.request_id=$2
      `, [a.hospital, parent]);
      expect(events.rows.length).toBeGreaterThan(10);
      const revisionEvents = events.rows.filter(({ eventType }) => eventType.endsWith('.revision_changed'));
      expect(revisionEvents.length).toBeGreaterThan(0);
      expect(revisionEvents.every(({ eventId }) => eventId === null)).toBe(true);
      const semanticEvents = events.rows.filter(({ eventType }) => !eventType.endsWith('.revision_changed'));
      expect(semanticEvents.every((event) => event.id === event.eventId && event.hospitalId === a.hospital)).toBe(true);
      for (const [eventType, resourceId, actorId] of [
        ['task_dependencies.created', dependencyId, admin.id],
        ['task_verifications.created', rejectedId, cleaner.id],
        ['task_verifications.rejected', rejectedId, admin.id],
        ['task_verifications.created', approvedId, cleaner.id],
        ['task_verifications.approved', approvedId, admin.id],
        ['task_escalations.created', escalationId, cleaner.id],
        ['task_escalations.resolved', escalationId, admin.id],
        ['task_assignments.finished', assignmentId, cleaner.id],
        ['service_requests.completed', parent, admin.id],
      ]) {
        expect(events.rows.filter((event) => event.eventType === eventType && event.resourceId === resourceId))
          .toEqual([expect.objectContaining({ actorId })]);
      }
    });
  });

  it('rejects self and unrelated verification and serializes an authorized duplicate decision', async () => {
    const parent = await request();
    const task = await createTask(parent, { verification: true });
    const approver = await actor(a, 'CLEANING_SUPERVISOR');
    await accepted(task, dual);
    await step(task, 'START', dual);
    await step(task, 'SUBMIT', dual);
    const { version } = await row('tasks', task);
    const key = randomUUID();
    const approvePath = '/tasks/' + task + '/verification/approve';
    const rejectPath = '/tasks/' + task + '/verification/reject';
    const snapshot = await securityEffects(task, key);
    await withApiHttp({ url: fixture.urlFor(roles.runtime), poolMax: 2 }, async (app, provider) => {
      const http = workflowHttp(app, provider);
      const approve = (who = approver, hospital = a.hospital, revision = version, retryKey = key) =>
        http.post(approvePath, who, hospital, retryKey).send({ version: revision })
          .expect(http.documented('POST', '/tasks/{taskId}/verification/approve'));
      await approve(cleaner).expect(403);
      await approve(dual).expect(404);
      await approve(clinician).expect(404);
      await approve(otherAdmin).expect(403);
      await approve(otherAdmin, b.hospital).expect(404);
      await approve(approver, a.hospital, version - 1).expect(409).expect(({ body }) =>
        expect(body.error.code).toBe('EXPECTED_VERSION_CONFLICT'));
      expect(await securityEffects(task, key)).toEqual(snapshot);

      const [first, replay] = await Promise.all([approve().expect(200), approve().expect(200)]);
      expect(replay.body.data).toEqual(first.body.data);
      const verificationId: string = first.body.data.verificationId;
      expect(await retainedClaims(key)).toEqual([{
        hospital_id: a.hospital, actor_auth_user_id: approver.id,
        operation: 'verify_task', result_id: verificationId,
      }]);
      await http.post(rejectPath, approver, a.hospital, key).send({ version }).expect(409)
        .expect(({ body }) => expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT'));
      await approve(approver, a.hospital, version + 1, randomUUID()).expect(409)
        .expect(({ body }) => expect(body.error.code).toBe('BUSINESS_STATE_CONFLICT'));

      const database = app.get(DatabaseService);
      const original = database.runtimeTransactionAs.bind(database);
      let operationTransactions = 0;
      const revoke = vi.spyOn(database, 'runtimeTransactionAs').mockImplementation(async (
        identity, work, isolation, options,
      ) => {
        if (options?.reportUnknownCommit) {
          operationTransactions += 1;
          await owner.query(
            'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1 AND revoked_at IS NULL',
            [approver.membership],
          );
        }
        return original(identity, work, isolation, options);
      });
      try {
        await approve().expect(403).expect(({ body }) => expect(body.error.code).toBe('PERMISSION_DENIED'));
        expect(operationTransactions).toBe(1);
      } finally {
        revoke.mockRestore();
      }
      await approve().expect(403);
      const effects = await owner.query(`
        SELECT v.status, v.decided_by_membership_id, count(o.event_id)::int AS decisions
        FROM hospitalflow_workflow.task_verifications v
        JOIN hospitalflow_workflow.workflow_events e ON e.resource_id=v.id AND e.event_type='task_verifications.approved'
        JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
        WHERE v.task_id=$1 GROUP BY v.id
      `, [task]);
      expect(effects.rows).toEqual([{ status: 'APPROVED', decided_by_membership_id: approver.membership, decisions: 1 }]);
      expect(await row('tasks', task)).toMatchObject({ status: 'VERIFIED', version: version + 1 });
    });
  });

  it('rejects invalid graph edges and serializes competing cycle creation without losing valid history', async () => {
    const parent = await request();
    const first = await createTask(parent);
    const second = await createTask(parent);
    const third = await createTask(parent);
    const separate = await createTask(await request());
    const foreignRequest = await request(otherAdmin, b);
    const foreignTask = await call(otherAdmin, Prisma.sql`
      SELECT hospitalflow_workflow.create_task(
        ${b.hospital}::uuid,${foreignRequest}::uuid,'FOREIGN',NULL,true,false,0,${randomUUID()}::uuid
      ) AS value
    `);
    const loserKey = randomUUID();

    await withApiHttp({ url: fixture.urlFor(roles.runtime), poolMax: 2 }, async (app, provider) => {
      const http = workflowHttp(app, provider);
      const add = (task: string, predecessorId: string, version: number, options: {
        key?: ReturnType<typeof randomUUID>; actor?: Actor; kind?: 'FINISH_TO_START' | 'FINISH_TO_FINISH';
      } = {}) => http.post('/tasks/' + task + '/dependencies', options.actor ?? admin, a.hospital, options.key)
        .send({ predecessorId, version, kind: options.kind ?? 'FINISH_TO_START' })
        .expect(http.documented('POST', '/tasks/{taskId}/dependencies'));
      await add(second, first, 0, { actor: cleaner }).expect(403);
      const key = randomUUID();
      const edge = await add(second, first, 0, { key }).expect(200);
      await add(second, first, 0, { key }).expect(200)
        .expect(({ body }) => expect(body.data).toEqual(edge.body.data));
      await add(second, first, 0, { key, kind: 'FINISH_TO_FINISH' }).expect(409)
        .expect(({ body }) => expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT'));
      await add(second, first, 1).expect(409);
      await add(third, second, 0, { kind: 'FINISH_TO_FINISH' }).expect(200);
      const before = await row('service_requests', parent);
      const effectsBefore = await securityEffects(first, loserKey);
      await add(first, third, 0, { key: loserKey }).expect(409);
      await add(first, first, 0, { key: loserKey }).expect(409);
      for (const predecessor of [separate, foreignTask]) {
        await add(first, predecessor, 0, { key: loserKey }).expect(404).expect(({ body, text }) => {
          expect(body.error.code).toBe('RESOURCE_NOT_FOUND');
          expect(text).not.toContain('foreign key');
        });
      }
      expect(await row('service_requests', parent)).toEqual(before);
      expect(await securityEffects(first, loserKey)).toEqual(effectsBefore);
      const history = await owner.query(
        'SELECT id FROM hospitalflow_workflow.task_dependencies WHERE request_id=$1', [parent],
      );
      expect(history.rowCount).toBe(2);

      const raceParent = await request();
      const left = await createTask(raceParent);
      const right = await createTask(raceParent);
      const keys = [randomUUID(), randomUUID()];
      const racing = await Promise.all([
        add(left, right, 0, { key: keys[0] }),
        add(right, left, 0, { key: keys[1] }),
      ]);
      expect(racing.map((response) => response.status).sort((left, right) => left - right)).toEqual([200, 409]);
      expect(await retainedClaims(keys[racing[0].status === 409 ? 0 : 1])).toEqual([]);
      const winningEdge = await owner.query(`
        SELECT d.id,e.id AS audit,o.event_id AS outbox
        FROM hospitalflow_workflow.task_dependencies d
        JOIN hospitalflow_workflow.workflow_events e ON e.resource_id=d.id
        JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
        WHERE d.request_id=$1
      `, [raceParent]);
      expect(winningEdge.rowCount).toBe(1);
      expect(winningEdge.rows[0].audit).toBe(winningEdge.rows[0].outbox);
    });
  });

  it('permits finish-to-finish work to start and resolves concurrent prerequisite completion at submission', async () => {
    const parent = await request();
    const predecessorId = await createTask(parent);
    const dependent = await createTask(parent, { verification: true });
    await withApiHttp({ url: fixture.urlFor(roles.runtime), poolMax: 2 }, async (app, provider) => {
      const http = workflowHttp(app, provider);
      await http.post('/tasks/' + dependent + '/dependencies', admin, a.hospital)
        .send({ predecessorId, kind: 'FINISH_TO_FINISH', version: 0 }).expect(200);
      await accepted(dependent);
      await accepted(predecessorId);
      await http.post('/requests/' + parent + '/tasks/' + dependent + '/start', cleaner, a.hospital)
        .send({ version: 3 }).expect(200);
      await step(predecessorId, 'START');
      const key = randomUUID();
      const submit = () => http.post('/tasks/' + dependent + '/submit', cleaner, a.hospital, key).send({ version: 4 });
      const before = await securityEffects(dependent, key);
      await submit().expect(409);
      expect(await securityEffects(dependent, key)).toEqual(before);
      const [completion, submission] = await Promise.all([
        http.post('/tasks/' + predecessorId + '/complete', cleaner, a.hospital).send({ version: 3 }),
        submit(),
      ]);
      expect(completion.status).toBe(200);
      expect([200, 409]).toContain(submission.status);
      await submit().expect(200);
      expect(await row('tasks', dependent)).toMatchObject({ status: 'PENDING_VERIFICATION', version: 5 });
      expect(await retainedClaims(key)).toHaveLength(1);
      const verifications = await owner.query(
        'SELECT id,status FROM hospitalflow_workflow.task_verifications WHERE task_id=$1', [dependent],
      );
      expect(verifications.rows).toEqual([{ id: expect.any(String), status: 'PENDING' }]);
    });
  });

  it('checks escalation destination, actor and version and persists one resolution under concurrent replay', async () => {
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task);
    const openingKey = randomUUID();
    const resolvingKey = randomUUID();
    const path = '/tasks/' + task + '/escalations';
    const before = await securityEffects(task, openingKey);
    await withApiHttp({ url: fixture.urlFor(roles.runtime), poolMax: 2 }, async (app, provider) => {
      const http = workflowHttp(app, provider);
      const open = (actor = cleaner, destinationDepartmentId = a.department, version = 2, key = openingKey) =>
        http.post(path, actor, a.hospital, key).send({ destinationDepartmentId, version, reason: 'BLOCKED' })
          .expect(http.documented('POST', '/tasks/{taskId}/escalations'));
      await open(replacement).expect(404);
      await open(otherAdmin).expect(403);
      await open(cleaner, b.department).expect(409);
      await http.post('/tasks/' + randomUUID() + '/escalations', admin, a.hospital)
        .send({ destinationDepartmentId: a.department, reason: 'BLOCKED', version: 2 }).expect(404);
      await open(cleaner, a.department, 1).expect(409);
      expect(await securityEffects(task, openingKey)).toEqual(before);

      const [opened, replay] = await Promise.all([open().expect(200), open().expect(200)]);
      const escalationId: string = opened.body.data.escalationId;
      expect(replay.body.data).toEqual(opened.body.data);
      await open(cleaner, a.department, 3, randomUUID()).expect(409);
      const resolve = (actor = admin, version = 3, key = resolvingKey, h = a.hospital) =>
        http.post('/escalations/' + escalationId + '/resolve', actor, h, key)
          .send({ version }).expect(http.documented('POST', '/escalations/{escalationId}/resolve'));
      await resolve(cleaner).expect(403);
      await resolve(clinician).expect(404);
      await resolve(otherAdmin, 3, resolvingKey, b.hospital).expect(404);
      await resolve(admin, 2).expect(409).expect(({ body }) =>
        expect(body.error.code).toBe('EXPECTED_VERSION_CONFLICT'));
      expect(await retainedClaims(resolvingKey)).toEqual([]);

      const resolutions = await Promise.all([resolve().expect(200), resolve().expect(200)]);
      expect(resolutions.map(({ body }) => body.data)).toEqual([{ escalationId }, { escalationId }]);
      await resolve(admin, 4).expect(409).expect(({ body }) => expect(body.error.code).toBe('IDEMPOTENCY_CONFLICT'));
      await resolve(admin, 4, randomUUID()).expect(409);
      expect(await row('tasks', task)).toMatchObject({ status: 'ACCEPTED', version: 4 });
      const outcome = await owner.query(`
        SELECT x.destination_department_id, x.opened_by_membership_id, x.resolved_by_membership_id,
          count(*) FILTER (WHERE e.event_type='task_escalations.created')::int AS opened,
          count(*) FILTER (WHERE e.event_type='task_escalations.resolved')::int AS resolved
        FROM hospitalflow_workflow.task_escalations x
        JOIN hospitalflow_workflow.workflow_events e ON (e.hospital_id,e.resource_id)=(x.hospital_id,x.id)
        JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
        WHERE x.id=$1 GROUP BY x.id
      `, [escalationId]);
      expect(outcome.rows).toEqual([{
        destination_department_id: a.department, opened_by_membership_id: cleaner.membership,
        resolved_by_membership_id: admin.membership, opened: 1, resolved: 1,
      }]);
    });
  });

  it('reproduces migration-21 privilege boundaries and preserves complete Workflow history through migration 22', async () => {
    const { site, parent, task, baseline, snapshot, originalHistory } = workflowHistory;
    expect(originalHistory).toHaveLength(21);
    expect(originalHistory.at(-1)?.migration_name).toBe(patientSelfAccessMigration);
    expect(baseline).toEqual({
      directReadCodes: ['42501', '42501', '42501', '42501'],
      missing: { verifications: true, dependencies: true, escalations: true },
      managerCanReadTask: true,
      unrelatedCanReadTask: false,
      absentTaskVisible: false,
      workerCanVerify: false,
    });
    expect(newHistory.slice(0, 21)).toEqual(originalHistory);
    expect(newHistory[21]?.migration_name).toBe(workflowAuthorizedReadsMigration);
    expect(newHistory[22]?.migration_name).toBe(patientSelfServiceMigration);
    expect(newHistory[23]?.migration_name).toBe(patientInformationMigration);
    expect(newHistory[24]?.migration_name).toBe(nursingContractsMigration);
    expect(newHistory[25]?.migration_name).toBe(doctorContractsMigration);
    expect(newHistory[26]?.migration_name).toBe(appointmentManagementMigration);
    expect(newHistory[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(newHistory[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(newHistory[29]?.migration_name).toBe(ambulanceTransportMigration);
    expect(await history()).toEqual(newHistory);
    expect(await historySnapshot(site, parent, task)).toEqual(snapshot);
  });

  it('returns minimized historical verification decisions with UTC pagination and current contextual authorization', async () => {
    const { site, manager, worker, observer, parent, task, prerequisiteId, approvedId, rejectedId } = workflowHistory;
    const expected = (await owner.query<{
      verificationId: string; status: string; createdAt: Date; decidedAt: Date;
    }>(`
      SELECT v.id AS "verificationId", v.status, v.created_at AS "createdAt", v.decided_at AS "decidedAt"
      FROM hospitalflow_workflow.task_verifications v WHERE v.task_id=$1
      ORDER BY v.created_at DESC,v.id DESC
    `, [task])).rows.map((item) => ({
      ...item, taskId: task, requestId: parent, decidedByMembershipId: manager.membership,
      submittedTaskVersion: item.verificationId === approvedId ? 7 : 5,
      createdAt: item.createdAt.toISOString(), decidedAt: item.decidedAt.toISOString(),
    }));
    expect(expected.map(({ verificationId }) => verificationId).sort()).toEqual([approvedId, rejectedId].sort());

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/tasks/' + task + '/verifications';
      const list = () => http.get(path, manager, site.hospital).query({ limit: 1 })
        .expect(http.documented('GET', '/tasks/{taskId}/verifications'));
      const page = await list().expect(200);
      expect(page.body.data).toEqual(expected.slice(0, 1));
      expect(page.body.meta.pagination).toMatchObject({ limit: 1, hasMore: true });
      const cursor: string = page.body.meta.pagination.nextCursor;
      const continuation = await list().query({ cursor }).expect(200);
      expect(continuation.body.data).toEqual(expected.slice(1));
      expect(continuation.body.meta.pagination).toMatchObject({ nextCursor: null, hasMore: false });
      await list().query({ status: 'REJECTED', cursor }).expect(400);
      await http.get('/tasks/' + prerequisiteId + '/verifications', manager, site.hospital)
        .query({ limit: 1, cursor }).expect(400);
      await list().query({ status: 'REJECTED' }).expect(200)
        .expect(({ body }) => expect(body.data).toEqual(expected.filter(({ status }) => status === 'REJECTED')));
      const verification = '/verifications/' + approvedId;
      await http.get(verification, manager, site.hospital).expect(200)
        .expect(http.documented('GET', '/verifications/{verificationId}'))
        .expect(({ body }) => expect(body.data).toEqual(expected.find(({ verificationId }) => verificationId === approvedId)));
      await http.get(verification, worker, site.hospital).expect(403);
      await http.get(verification, observer, site.hospital).expect(404);
      await http.get(verification, otherAdmin, site.hospital).expect(403);
      await http.get(verification, otherAdmin, b.hospital).expect(404);
      await http.get('/verifications/' + randomUUID(), manager, site.hospital).expect(404);
      await http.get('/tasks/' + prerequisiteId + '/verifications', manager, site.hospital).expect(200)
        .expect(({ body }) => expect(body.data).toEqual([]));
    });
    expect(await historySnapshot(site, parent, task)).toEqual(workflowHistory.snapshot);
  });

  it('pages real graph directions and exposes blocking without disclosing a protected related task', async () => {
    const parent = await request();
    const task = await createTask(parent, { verification: true });
    const hiddenPrerequisite = await createTask(parent);
    const visiblePrerequisite = await createTask(parent);
    const unrelated = await createTask(await request());
    const first = await dependency(task, hiddenPrerequisite, 'FINISH_TO_START');
    const second = await dependency(task, visiblePrerequisite, 'FINISH_TO_FINISH');
    await accepted(task);
    await accepted(hiddenPrerequisite, replacement);
    await accepted(visiblePrerequisite);

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/tasks/' + task + '/dependencies';
      const page = (who = admin) => http.get(path, who, a.hospital)
        .expect(http.documented('GET', '/tasks/{taskId}/dependencies'));
      const visible = await page(cleaner).expect(200);
      expect(visible.body.data).toMatchObject({
        taskId: task, requestId: parent, blockedForStart: true, blockedForFinish: true,
        edges: [{
          dependencyId: second, taskId: task, prerequisiteTaskId: visiblePrerequisite,
          required: true, kind: 'FINISH_TO_FINISH', prerequisiteStatus: 'ACCEPTED',
        }],
        pagination: { nextCursor: null, hasMore: false },
      });
      expect(visible.body.data.edges).toHaveLength(1);
      expect(visible.text).not.toContain(hiddenPrerequisite);
      expect(visible.text).not.toContain(first);
      const newest = await page().query({ limit: 1 }).expect(200);
      const cursor: string = newest.body.data.pagination.nextCursor;
      const older = await page().query({ limit: 1, cursor }).expect(200);
      const ordered = (await owner.query<{ id: string; created_at: Date }>(
        'SELECT id,created_at FROM hospitalflow_workflow.task_dependencies WHERE task_id=$1 ORDER BY created_at DESC,id DESC',
        [task],
      )).rows;
      expect([...newest.body.data.edges, ...older.body.data.edges]).toMatchObject(
        ordered.map((edge) => ({ dependencyId: edge.id, createdAt: edge.created_at.toISOString() })),
      );
      expect(older.body.data.pagination).toMatchObject({ nextCursor: null, hasMore: false });
      await page().query({ limit: 1, direction: 'dependents', cursor }).expect(400);
      await http.get('/tasks/' + unrelated + '/dependencies', admin, a.hospital)
        .query({ limit: 1, cursor }).expect(400);
      await http.get('/tasks/' + visiblePrerequisite + '/dependencies', cleaner, a.hospital)
        .query({ direction: 'dependents' }).expect(200).expect(({ body }) =>
          expect(body.data.edges).toMatchObject([{ dependencyId: second, taskId: task }]));
      await http.get('/tasks/' + hiddenPrerequisite + '/dependencies', cleaner, a.hospital).expect(404);
      await http.get(path, otherAdmin, b.hospital).expect(404);
      await page(await actor(a)).expect(403);
      await http.post('/requests/' + parent + '/tasks/' + task + '/start', cleaner, a.hospital)
        .send({ version: 4 }).expect(409);
    });
  });

  it('reads open and resolved escalation responsibility and rejects unrelated or previously assigned actors', async () => {
    const { site, manager, worker, observer, parent, task, openId, resolvedId } = workflowHistory;
    const reassignedParent = await request();
    const reassignedTask = await createTask(reassignedParent);
    await accepted(reassignedTask);
    const previousEscalation = await escalate(reassignedTask);

    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const listPath = '/tasks/' + task + '/escalations';
      const list = () => http.get(listPath, manager, site.hospital).query({ limit: 1 })
        .expect(http.documented('GET', '/tasks/{taskId}/escalations'));
      const first = await list().expect(200);
      expect(first.body.data).toHaveLength(1);
      const cursor: string = first.body.meta.pagination.nextCursor;
      const next = await list().query({ cursor }).expect(200);
      const full: { escalationId: string }[] = [...first.body.data, ...next.body.data];
      expect(full.map(({ escalationId }) => escalationId).sort()).toEqual([openId, resolvedId].sort());
      await list().query({ status: 'OPEN', cursor }).expect(400);
      await list().query({ status: 'OPEN' }).expect(200).expect(({ body }) => {
        expect(body.data).toEqual([{
          ...full.find(({ escalationId }) => escalationId === openId),
          status: 'OPEN', resolvedByMembershipId: null, resolvedAt: null,
        }]);
      });
      await list().query({ status: 'RESOLVED' }).expect(200).expect(({ body }) =>
        expect(body.data).toMatchObject([{ escalationId: resolvedId, status: 'RESOLVED' }]));
      const detail = '/escalations/' + resolvedId;
      await http.get(detail, worker, site.hospital).expect(200)
        .expect(http.documented('GET', '/escalations/{escalationId}'))
        .expect(({ body }) => expect(body.data).toMatchObject({
          escalationId: resolvedId, taskId: task, requestId: parent,
          status: 'RESOLVED', reason: 'BLOCKED', destinationDepartmentId: site.department,
          openedByMembershipId: worker.membership, resolvedByMembershipId: manager.membership,
          resolvedAt: expect.stringMatching(/Z$/),
        }));
      await http.get(detail, observer, site.hospital).expect(404);
      await http.get(detail, otherAdmin, site.hospital).expect(403);
      await http.get(detail, otherAdmin, b.hospital).expect(404);
      await http.get('/escalations/' + randomUUID(), manager, site.hospital).expect(404);

      const revoked = '/escalations/' + previousEscalation;
      await http.get(revoked, cleaner, a.hospital).expect(200);
      await assign(reassignedTask, replacement.staff, true);
      await http.get(revoked, cleaner, a.hospital).expect(404);
      await http.get(revoked, replacement, a.hospital).expect(200);
    });
  });

  it.each([
    ['profile', 'APPLICATION_PROFILE_DISABLED'],
    ['membership', 'HOSPITAL_ACCESS_DENIED'],
    ['role', 'PERMISSION_DENIED'],
  ] as const)('rejects a previously valid history cursor after %s revocation at the operation boundary', async (kind, code) => {
    const { site, task, approvedId } = workflowHistory;
    const reader = await actor(site, 'CLEANING_SUPERVISOR');
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/tasks/' + task + '/verifications';
      const first = await http.get(path, reader, site.hospital).query({ limit: 1 }).expect(200);
      const cursor: string = first.body.meta.pagination.nextCursor;
      expect(cursor).toEqual(expect.any(String));
      const database = app.get(DatabaseService);
      const original = database.runtimeTransactionAs.bind(database);
      let revoked = false;
      const revoke = vi.spyOn(database, 'runtimeTransactionAs').mockImplementation(async (
        identity, work, isolation, options,
      ) => {
        if (isolation === 'ReadCommitted' && !revoked) {
          revoked = true;
          if (kind === 'profile') {
            await sync.query('SELECT hospitalflow_iam.disable_verified_profile($1::uuid)', [reader.id]);
          } else if (kind === 'membership') {
            await owner.query(
              "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
              [reader.membership],
            );
          } else {
            await owner.query(
              'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1',
              [reader.membership],
            );
          }
        }
        return original(identity, work, isolation, options);
      });
      try {
        await http.get(path, reader, site.hospital).query({ limit: 1, cursor }).expect(403)
          .expect(({ body }) => expect(body.error.code).toBe(code));
        expect(revoked).toBe(true);
      } finally {
        revoke.mockRestore();
      }
      await http.get('/verifications/' + approvedId, reader, site.hospital).expect(403);
      const pooled = await database.transaction((tx) =>
        tx.$queryRaw<{ actor: string | null }[]>`SELECT hospitalflow_iam.auth_subject() AS actor`);
      expect(pooled).toEqual([{ actor: null }]);
    });
  });

  it('rechecks escalation visibility after waiting on a concurrent reassignment with the real parent lock', async () => {
    const parent = await request();
    const task = await createTask(parent);
    await accepted(task);
    const escalationId = await escalate(task);
    const { version } = await row('tasks', task);
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/escalations/' + escalationId;
      await http.get(path, cleaner, a.hospital).expect(200);
      const database = app.get(DatabaseService);
      const original = database.runtimeTransactionAs.bind(database);
      let reportReader!: (pid: number) => void;
      let reportWriter!: (pid: number) => void;
      let releaseWriter!: () => void;
      const readerPid = new Promise<number>((resolve) => { reportReader = resolve; });
      const writerPid = new Promise<number>((resolve) => { reportWriter = resolve; });
      const writerCanFinish = new Promise<void>((resolve) => { releaseWriter = resolve; });
      const probe = vi.spyOn(database, 'runtimeTransactionAs').mockImplementation(
        (identity, work, isolation, options) => original(identity, async (tx) => {
          if (isolation === 'ReadCommitted') {
            const [session] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
            reportReader(session.pid);
          }
          return work(tx);
        }, isolation, options),
      );
      const writer = service.transactionAs(admin, async (tx) => {
        const [session] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT hospitalflow_workflow.assign_task(
          ${a.hospital}::uuid,${task}::uuid,${replacement.staff}::uuid,true,${version}::integer,${randomUUID()}::uuid
        )`;
        reportWriter(session.pid);
        await writerCanFinish;
      });
      const blocking = await Promise.race([
        writerPid,
        writer.then(() => { throw new Error('Reassignment committed before the read was admitted.'); }),
      ]);
      const pendingRead = http.get(path, cleaner, a.hospital).then((response) => response);
      let blocked = false;
      try {
        const reader = await Promise.race([
          readerPid,
          pendingRead.then(() => { throw new Error('History read did not enter a database transaction.'); }),
        ]);
        for (let attempts = 0; attempts < 60 && !blocked; attempts += 1) {
          const [check] = (await owner.query<{ blocked: boolean }>(
            'SELECT $1::integer = ANY(pg_blocking_pids($2::integer)) AS blocked',
            [blocking, reader],
          )).rows;
          blocked = check.blocked;
          if (!blocked) await delay(25);
        }
        expect(blocked).toBe(true);
      } finally {
        releaseWriter();
        await writer;
        probe.mockRestore();
      }
      expect((await pendingRead).status).toBe(404);
      await http.get(path, replacement, a.hospital).expect(200);
    });
  });

  it('limits new definer grants and denies direct table, private helper and stale-snapshot access', async () => {
    const names = ['read_dependencies', 'read_escalations', 'read_verifications'];
    const acl = await owner.query(`
      SELECT p.proname AS name, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS definer,
        p.proconfig AS config,
        has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') AS runtime,
        has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE') AS sync,
        has_function_privilege('hospitalflow_notification_worker',p.oid,'EXECUTE') AS worker,
        has_function_privilege('anon',p.oid,'EXECUTE') AS anon,
        has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,
        EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public
      FROM pg_proc p
      WHERE p.pronamespace='hospitalflow_workflow'::regnamespace AND p.proname=ANY($1::text[])
      ORDER BY p.proname
    `, [names]);
    expect(acl.rows).toEqual(names.map((name) => ({
      name, owner: roles.migration, definer: true, config: ['search_path=pg_catalog, pg_temp'],
      runtime: true, sync: false, worker: false, anon: false, authenticated: false, public: false,
    })));
    const { site, manager, task } = workflowHistory;
    const selector = 'SELECT * FROM hospitalflow_workflow.read_dependencies($1::uuid,$2::uuid,$3::text,NULL,NULL,$4)';
    await expect(runtime.query(
      "SELECT hospitalflow_workflow.lock_history_task($1::uuid,$2::uuid,'dependency')",
      [site.hospital,task],
    )).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query(selector, [site.hospital,task,'prerequisites',1])).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query(selector, [site.hospital,task,'prerequisites',102])).rejects.toMatchObject({ code: '22023' });
    await expect(runtime.query(selector, [site.hospital,task,'all',1])).rejects.toMatchObject({ code: '22023' });
    for (const [isolation, expectedCode] of [['REPEATABLE READ', '40001'], ['READ COMMITTED READ ONLY', '42501']]) {
      await runtime.query('BEGIN ISOLATION LEVEL ' + isolation);
      try {
        await runtime.query("SELECT set_config('hospitalflow.auth_user_id',$1,true)", [manager.id]);
        await expect(runtime.query(selector, [site.hospital,task,'prerequisites',1]))
          .rejects.toMatchObject({ code: expectedCode });
      } finally {
        await runtime.query('ROLLBACK');
      }
    }
    await expect(runtime.query('SELECT hospitalflow_iam.auth_subject() AS actor'))
      .resolves.toMatchObject({ rows: [{ actor: null }] });
  });

  it('preserves mandatory verification and request cancellation conditions in production', async () => {
    const parent = await request();
    const task = await createTask(parent, { verification: true });
    await accepted(task);
    const version = (await row('tasks', task)).version;
    const parentVersion = (await row('service_requests', parent)).version;
    const failedKey = randomUUID();
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      await http.post('/requests/' + parent + '/tasks/' + task + '/start', cleaner, a.hospital).send({ version }).expect(200);
      const snapshot = await securityEffects(task, failedKey);
      await http.post('/tasks/' + task + '/complete', cleaner, a.hospital, failedKey).send({ version: version + 1 }).expect(409);
      expect(await securityEffects(task, failedKey)).toEqual(snapshot);
      await http.post('/tasks/' + task + '/submit', cleaner, a.hospital, failedKey).send({ version: version + 1 })
        .expect(200).expect(http.documented('POST', '/tasks/{taskId}/submit'));
      expect(await row('tasks', task)).toMatchObject({ status: 'PENDING_VERIFICATION' });
      const cancel = () => http.post('/requests/' + parent + '/cancel', admin, a.hospital)
        .send({ version: parentVersion }).expect(http.documented('POST', '/requests/{requestId}/cancel'));
      await cancel().expect(409);
      expect(await row('service_requests', parent)).toMatchObject({ status: 'OPEN', version: parentVersion });
      await http.post('/tasks/' + task + '/cancel', admin, a.hospital).send({ version: version + 2 })
        .expect(200).expect(http.documented('POST', '/tasks/{taskId}/cancel'));
      await cancel().expect(200);
      expect(await row('service_requests', parent)).toMatchObject({ status: 'CANCELLED', version: parentVersion + 1 });
      const verification = await owner.query('SELECT status FROM hospitalflow_workflow.task_verifications WHERE task_id=$1', [task]);
      expect(verification.rows).toEqual([{ status: 'VOIDED' }]);
    });
  });
});
