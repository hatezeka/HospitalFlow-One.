import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { withContextualHttp } from '../support/contextual-http.js';
import { withApiHttp } from '../support/api-http.js';
import { workflowHttp } from '../support/workflow-http.js';
import { validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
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
  nursingContractsMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const signatures = {
  configure_location: 'uuid,uuid,hospitalflow_cleaning.location_kind,text,uuid',
  configure_category:
    'uuid,hospitalflow_cleaning.category_code,text,hospitalflow_cleaning.location_kind,uuid',
  set_category_active: 'uuid,uuid,boolean,integer,uuid',
  configure_checklist: 'uuid,uuid,text,text,uuid',
  publish_checklist: 'uuid,uuid,jsonb,integer,uuid',
  create_request:
    'uuid,uuid,uuid,hospitalflow_cleaning.request_source,uuid,uuid',
  assign_task: 'uuid,uuid,uuid,boolean,integer,uuid',
  respond_assignment: 'uuid,uuid,boolean,integer,uuid',
  start_task: 'uuid,uuid,integer,uuid',
  record_check:
    'uuid,uuid,uuid,uuid,hospitalflow_cleaning.check_outcome,integer,uuid',
  submit_completion: 'uuid,uuid,integer,uuid',
  verify_completion:
    'uuid,uuid,boolean,hospitalflow_cleaning.rejection_reason,integer,uuid',
  finish_request: 'uuid,uuid,boolean,integer,integer,uuid',
  set_priority: 'uuid,uuid,hospitalflow_workflow.priority,integer,integer,uuid',
  escalate_task:
    'uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid',
  resolve_escalation: 'uuid,uuid,integer,uuid',
  save_schedule:
    'uuid,uuid,uuid,uuid,boolean,date,date,time,smallint,integer,uuid',
  generate_scheduled: 'uuid,uuid,date,integer,uuid',
  own_requests: 'uuid,uuid,integer',
  task_queue: 'uuid,uuid,boolean,integer',
  read_checklist: 'uuid,uuid,uuid',
  read_history: 'uuid,uuid,integer',
  schedule_history: 'uuid,uuid,integer',
} as const;
const namespace = 'hospitalflow_cleaning';
const denied = /42501|permission denied|operation denied/i;
const invalid = /23514|constraint|requires|must be/i;
const stale = /40001|version conflict|could not serialize/i;
const duplicate = /23505|duplicate key/i;
const fixtureCode = () => randomUUID().slice(0, 8).toUpperCase();
const retry = randomUUID;
const initialItems = [
  {
    code: 'SYNTHETIC_REQUIRED',
    label: 'Synthetic required check',
    mandatory: true,
  },
  {
    code: 'SYNTHETIC_OPTIONAL',
    label: 'Synthetic optional check',
    mandatory: false,
  },
];
type Actor = {
  id: string;
  email: null;
  staff: string;
  profile: string;
  membership: string;
};
type Campus = {
  hospital: string;
  department: string;
  floor: string;
  admin: Actor;
  supervisor: Actor;
  worker: Actor;
};
type Patient = {
  actor: Actor;
  patient: string;
  encounter: string;
  location: string;
  bed: string;
  link: string;
};
type Work = {
  request: string;
  task: string;
  requestVersion: number;
  taskVersion: number;
  taskStatus: string;
};
type Check = {
  revision_id: string;
  attempt_id: string | null;
  item_id: string;
  mandatory: boolean;
  outcome: string | null;
};
type History = { migration_name: string; checksum: string };

function expression(
  schema: string,
  operation: string,
  signature: string,
  args: unknown[],
) {
  const casts = signature.split(',');
  if (casts.length !== args.length)
    throw new Error('Wrong fixture argument count.');
  return Prisma.sql`${Prisma.raw(schema + '.' + operation)}(${Prisma.join(
    args.map((value, i) => Prisma.sql`${value}::${Prisma.raw(casts[i])}`),
  )})`;
}

describe('Cleaning and hygiene with PostgreSQL 18 in loopback', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let service: DatabaseService;
  let owner: Client;
  let runtime: Client;
  let home: Campus;
  let foreign: Campus;
  let nurse: Actor;
  let stranger: Actor;
  let outsideSupervisor: Actor;
  let cleaner2: Actor;
  let patient: Patient;
  let otherPatient: Patient;
  let room: string;
  let otherRoom: string;
  let place: string;
  let otherPlace: string;
  let category: string;
  let mainTemplate: string;
  let priorCase: string;
  let oldWorkflowRequest: string;
  let oldWorkflowTask: string;
  let before: History[];
  let deployed: History[];
  let oldRows: Record<string, unknown>[];

  async function key(sql: string, values: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, values)).rows[0].id;
  }

  function query<T>(who: Actor, sql: Prisma.Sql) {
    return service.transactionAs(who, (tx) => tx.$queryRaw<T[]>(sql));
  }

  function call<T = Record<string, unknown>>(
    who: Actor,
    name: keyof typeof signatures,
    ...values: unknown[]
  ) {
    return query<T>(
      who,
      Prisma.sql`SELECT * FROM ${expression(namespace, name, signatures[name], values)}`,
    );
  }

  async function operation(
    who: Actor,
    name: keyof typeof signatures,
    ...values: unknown[]
  ) {
    return execute(who, namespace, name, signatures[name], ...values);
  }

  async function execute(
    who: Actor,
    schema: string,
    name: string,
    signature: string,
    ...values: unknown[]
  ) {
    const [row] = await query<{ value: string }>(
      who,
      Prisma.sql`SELECT ${expression(schema, name, signature, values)} AS value`,
    );
    return row.value;
  }

  async function makeActor(
    h: string,
    role: string,
    dept?: string,
    secondRole?: string,
  ): Promise<Actor> {
    const id = retry();
    const profile = await key(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic user') RETURNING id",
      [id],
    );
    const membership = await key(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profile],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=ANY($2::text[]) AND scope='HOSPITAL'",
      [membership, secondRole ? [role, secondRole] : [role]],
    );
    const staff =
      role === 'PATIENT'
        ? ''
        : await key(
            'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
            [h, membership, fixtureCode()],
          );
    if (dept)
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [h, staff, dept],
      );
    return { id, email: null, staff, profile, membership };
  }

  async function campus(code: string): Promise<Campus> {
    const hospital = await key(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic hospital','Europe/Berlin') RETURNING id",
      [code],
    );
    const department = await key(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id",
      [hospital, fixtureCode()],
    );
    const building = await key(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
      [hospital, fixtureCode()],
    );
    const floor = await key(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
      [hospital, building],
    );
    const admin = await makeActor(hospital, 'HOSPITAL_ADMIN');
    const supervisor = await makeActor(
      hospital,
      'CLEANING_SUPERVISOR',
      department,
    );
    const worker = await makeActor(hospital, 'CLEANER', department);
    return { hospital, department, floor, admin, supervisor, worker };
  }

  async function makeRoom(site: Campus, type: string) {
    const roomId = await key(
      'INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,$4) RETURNING id',
      [site.hospital, site.floor, fixtureCode(), type],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(room_id,hospital_id,department_id) VALUES($1,$2,$3)',
      [roomId, site.hospital, site.department],
    );
    return roomId;
  }

  async function placePatient(
    site: Campus,
    roomId: string,
    caregiver: Actor,
  ): Promise<Patient> {
    const h = site.hospital;
    const actor = await makeActor(h, 'PATIENT');
    const subject = await key(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',CURRENT_TIMESTAMP) RETURNING id",
      [h, fixtureCode()],
    );
    const link = await key(
      'INSERT INTO hospitalflow_care.patient_account_links(hospital_id,patient_id,profile_id) VALUES($1,$2,$3) RETURNING id',
      [h, subject, actor.profile],
    );
    const bed = await key(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [h, roomId, fixtureCode()],
    );
    const encounter = await key(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [h, subject, caregiver.staff, fixtureCode()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounter],
    );
    const location = await key(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [h, encounter, site.department, roomId, bed],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
      [h, encounter, caregiver.staff],
    );
    return { actor, patient: subject, encounter, location, bed, link };
  }

  async function history(): Promise<History[]> {
    const result = await owner.query<History>(
      'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    );
    return result.rows;
  }

  async function legacyRows() {
    return (
      await owner.query(
        `SELECT to_jsonb(r) request,to_jsonb(t) task,to_jsonb(c) emergency,to_jsonb(e) occupancy,
        to_jsonb(s) member,to_jsonb(h) hospital
      FROM hospitalflow_workflow.service_requests r
      JOIN hospitalflow_workflow.tasks t ON t.hospital_id=r.hospital_id AND t.request_id=r.id AND t.id=$2
      JOIN hospitalflow_emergency.cases c ON c.hospital_id=r.hospital_id AND c.id=$3
      JOIN hospitalflow_care.encounter_locations e ON e.hospital_id=r.hospital_id AND e.id=$4
      JOIN hospitalflow_iam.hospital_memberships s ON s.hospital_id=r.hospital_id AND s.id=r.originator_membership_id
      JOIN hospitalflow.hospitals h ON h.id=r.hospital_id WHERE r.id=$1`,
        [oldWorkflowRequest, oldWorkflowTask, priorCase, patient.location],
      )
    ).rows;
  }

  async function configurePlace(site: Campus, roomId: string, kind = 'ROOM') {
    return operation(
      site.admin,
      'configure_location',
      site.hospital,
      roomId,
      kind,
      fixtureCode(),
      retry(),
    );
  }

  async function configureCategory(
    site: Campus,
    code: string,
    kind: string,
    items = initialItems,
  ) {
    const categoryKey = await operation(
      site.admin,
      'configure_category',
      site.hospital,
      code,
      'Synthetic ' + code,
      kind,
      retry(),
    );
    const template = await operation(
      site.admin,
      'configure_checklist',
      site.hospital,
      categoryKey,
      fixtureCode(),
      'Synthetic checklist',
      retry(),
    );
    const revision = await operation(
      site.admin,
      'publish_checklist',
      site.hospital,
      template,
      JSON.stringify(items),
      0,
      retry(),
    );
    return { category: categoryKey, template, revision };
  }

  async function readWork(request: string) {
    const rows = await owner.query<Work>(
      `SELECT r.id request,t.id task,r.version "requestVersion",t.version "taskVersion",t.status "taskStatus"
      FROM hospitalflow_workflow.service_requests r JOIN hospitalflow_workflow.tasks t ON t.hospital_id=r.hospital_id AND t.request_id=r.id WHERE r.id=$1`,
      [request],
    );
    return rows.rows[0];
  }

  async function createRequest(
    who = home.supervisor,
    where = place,
    source = 'OPERATIONAL',
    encounter: string | null = null,
    retryKey = retry(),
    cat = category,
  ) {
    return operation(
      who,
      'create_request',
      home.hospital,
      cat,
      where,
      source,
      encounter,
      retryKey,
    );
  }

  async function work(where = place) {
    return readWork(await createRequest(home.supervisor, where));
  }

  async function assign(row: Work, worker = home.worker, replace = false) {
    return operation(
      home.supervisor,
      'assign_task',
      home.hospital,
      row.task,
      worker.staff,
      replace,
      (await readWork(row.request)).taskVersion,
      retry(),
    );
  }

  async function start(row: Work, who = home.worker) {
    const assignment = await assign(row, who);
    await operation(
      who,
      'respond_assignment',
      home.hospital,
      assignment,
      true,
      1,
      retry(),
    );
    const attempt = await operation(
      who,
      'start_task',
      home.hospital,
      row.task,
      2,
      retry(),
    );
    return { assignment, attempt };
  }

  async function signChecks(
    row: Work,
    attempt: string,
    who = home.worker,
    outcome = 'PASS',
  ) {
    const items = await call<Check>(
      who,
      'read_checklist',
      home.hospital,
      row.task,
      attempt,
    );
    for (const item of items.filter((i) => i.mandatory)) {
      const { taskVersion } = await readWork(row.request);
      await operation(
        who,
        'record_check',
        home.hospital,
        row.task,
        attempt,
        item.item_id,
        outcome,
        taskVersion,
        retry(),
      );
    }
  }

  async function submit(row: Work, who = home.worker) {
    const { taskVersion } = await readWork(row.request);
    return operation(
      who,
      'submit_completion',
      home.hospital,
      row.task,
      taskVersion,
      retry(),
    );
  }

  async function verify(
    row: Work,
    approve: boolean,
    reason: string | null = null,
    who = home.supervisor,
  ) {
    return operation(
      who,
      'verify_completion',
      home.hospital,
      row.task,
      approve,
      reason,
      (await readWork(row.request)).taskVersion,
      retry(),
    );
  }

  async function close(row: Work, cancel = false) {
    const { requestVersion, taskVersion } = await readWork(row.request);
    return operation(
      home.supervisor,
      'finish_request',
      home.hospital,
      row.request,
      cancel,
      requestVersion,
      taskVersion,
      retry(),
    );
  }

  async function pending(where = place, who = home.worker) {
    const row = await work(where);
    const { attempt } = await start(row, who);
    await signChecks(row, attempt, who);
    const verification = await submit(row, who);
    return { ...row, attempt, verification };
  }

  beforeAll(async () => {
    const started = performance.now();
    fixture = await startPostgres('hospitalflow_p021001_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const config = await fixture.stageMigrations('emergency');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    before = await history();
    home = await campus('HYGIENE-A');
    foreign = await campus('HYGIENE-B');
    room = await makeRoom(home, 'INPATIENT');
    otherRoom = await makeRoom(home, 'INPATIENT');
    nurse = await makeActor(home.hospital, 'NURSE', home.department);
    stranger = await makeActor(home.hospital, 'NURSE', home.department);
    cleaner2 = await makeActor(home.hospital, 'CLEANER', home.department);
    const otherDept = await key(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Different department') RETURNING id",
      [home.hospital, fixtureCode()],
    );
    outsideSupervisor = await makeActor(
      home.hospital,
      'CLEANING_SUPERVISOR',
      otherDept,
    );
    patient = await placePatient(home, room, nurse);
    otherPatient = await placePatient(home, otherRoom, stranger);
    oldWorkflowRequest = await execute(
      home.supervisor,
      'hospitalflow_workflow',
      'create_request',
      'uuid,text,uuid,uuid,uuid,uuid,uuid,uuid',
      home.hospital,
      'CLEANING',
      null,
      null,
      null,
      null,
      room,
      retry(),
    );
    oldWorkflowTask = await execute(
      home.supervisor,
      'hospitalflow_workflow',
      'create_task',
      'uuid,uuid,text,uuid,boolean,boolean,integer,uuid',
      home.hospital,
      oldWorkflowRequest,
      'LEGACY_CLEAN',
      null,
      true,
      false,
      0,
      retry(),
    );
    const dispatcher = await makeActor(home.hospital, 'EMERGENCY_DISPATCHER');
    priorCase = await execute(
      dispatcher,
      'hospitalflow_emergency',
      'register_case',
      'uuid,text,hospitalflow_workflow.priority,uuid',
      home.hospital,
      fixtureCode(),
      'NORMAL',
      retry(),
    );
    oldRows = await legacyRows();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    deployed = await history();
    place = await configurePlace(home, room);
    otherPlace = await configurePlace(home, otherRoom);
    const seeded = await configureCategory(home, 'ROOM_CLEANING', 'ROOM');
    category = seeded.category;
    mainTemplate = seeded.template;
    if (process.env.HOSPITALFLOW_TEST_TIMINGS === '1')
      console.info(
        'P02.10.01 fixture setup: ' +
          Math.round(performance.now() - started) +
          ' ms',
      );
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('applies the tenth migration over real P02.09 data and repeats without changing nine checksums or existing records', async () => {
    expect(before).toHaveLength(9);
    expect(deployed.slice(0, 9)).toEqual(before);
    expect(deployed[9]?.migration_name).toBe(cleaningMigration);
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
    expect(await legacyRows()).toEqual(oldRows);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(await history()).toEqual(deployed);
    expect(await legacyRows()).toEqual(oldRows);
    expect(
      await execute(
        home.supervisor,
        'hospitalflow_workflow',
        'assign_task',
        'uuid,uuid,uuid,boolean,integer,uuid',
        home.hospital,
        oldWorkflowTask,
        home.worker.staff,
        false,
        0,
        retry(),
      ),
    ).toBeTruthy();
  });

  it('matches the Prisma schema and verifies policies and grants against the PostgreSQL catalog', async () => {
    const diff = await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
    expect(diff.stdout).toMatch(/no difference/i);
    const policies = await owner.query(
      `SELECT c.relname,c.relrowsecurity,p.polpermissive,
        pg_get_expr(p.polqual,p.polrelid) using_expr,pg_get_expr(p.polwithcheck,p.polrelid) check_expr
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_policy p ON p.polrelid=c.oid
      WHERE n.nspname=$1 AND p.polname='cleaning_runtime_deny'`,
      [namespace],
    );
    expect(policies.rows).toHaveLength(13);
    expect(
      policies.rows.every(
        (r) =>
          r.relrowsecurity &&
          !r.polpermissive &&
          r.using_expr === 'false' &&
          r.check_expr === 'false',
      ),
    ).toBe(true);
    const catalog = await owner.query<{
      name: string;
      definer: boolean;
      config: string[];
    }>(
      `SELECT p.proname name,p.prosecdef definer,p.proconfig config
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=$1 AND has_function_privilege($2,p.oid,'EXECUTE')`,
      [namespace, roles.runtime],
    );
    expect(catalog.rows.map((r) => r.name).sort()).toEqual(
      [
        ...Object.keys(signatures),
        'create_encounter_request',
        'read_management_assignments',
        'read_management_attempts',
        'read_management_catalog',
        'read_management_checklist',
        'read_management_checklist_catalog',
        'read_management_history',
        'read_management_occurrences',
        'read_management_requests',
        'read_management_schedules',
        'read_management_staff',
        'read_management_tasks',
        'read_supervisor_departments',
      ].sort(),
    );
    expect(
      catalog.rows.every(
        (r) =>
          r.definer && r.config.includes('search_path=pg_catalog, pg_temp'),
      ),
    ).toBe(true);
    expect(
      (
        await runtime.query(
          'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
        )
      ).rows,
    ).toEqual([{ rolsuper: false, rolbypassrls: false }]);
    expect(
      (
        await owner.query(
          "SELECT to_regclass('public.kerkesat_pastrimit') legacy,to_regnamespace('auth') managed",
        )
      ).rows,
    ).toEqual([{ legacy: null, managed: null }]);
  });

  it('creates a patient request only for the linked active encounter room and discloses no patient context to workers', async () => {
    const request = await createRequest(
      patient.actor,
      place,
      'PATIENT',
      patient.encounter,
    );
    expect(
      await call(patient.actor, 'own_requests', home.hospital, request, 10),
    ).toMatchObject([
      {
        request_id: request,
        category: 'ROOM_CLEANING',
        status: 'OPEN',
        priority: 'NORMAL',
      },
    ]);
    expect(
      await call(
        otherPatient.actor,
        'own_requests',
        home.hospital,
        request,
        10,
      ),
    ).toEqual([]);
    await expect(
      createRequest(patient.actor, otherPlace, 'PATIENT', patient.encounter),
    ).rejects.toThrow(denied);
    await expect(
      createRequest(
        patient.actor,
        otherPlace,
        'PATIENT',
        otherPatient.encounter,
      ),
    ).rejects.toThrow(denied);
    await expect(
      createRequest(patient.actor, place, 'PATIENT', null),
    ).rejects.toThrow(denied);
    const row = await readWork(request);
    await assign(row);
    const [projection] = await call(
      home.worker,
      'task_queue',
      home.hospital,
      home.department,
      true,
      100,
    );
    expect(projection).toBeDefined();
    expect(
      await call(
        home.worker,
        'task_queue',
        home.hospital,
        home.department,
        true,
        100,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          request_id: request,
          task_id: row.task,
          room_id: room,
        }),
      ]),
    );
    for (const privateField of [
      'patient_id',
      'encounter_id',
      'encounter_location_id',
      'originator_membership_id',
      'source',
    ]) {
      expect(projection).not.toHaveProperty(privateField);
    }
    expect(
      await query(
        home.worker,
        Prisma.sql`SELECT id FROM hospitalflow_care.patients WHERE id=${patient.patient}::uuid`,
      ),
    ).toEqual([]);
    expect(
      await query(
        home.worker,
        Prisma.sql`SELECT * FROM hospitalflow_workflow.service_requests WHERE id=${request}::uuid`,
      ),
    ).toEqual([]);
    expect(
      await query(
        home.worker,
        Prisma.sql`SELECT * FROM hospitalflow_workflow.tasks WHERE id=${row.task}::uuid`,
      ),
    ).toEqual([]);
  });

  it('checks assisted staff against the exact care team and provides operational requests without a clinical link', async () => {
    await expect(
      createRequest(stranger, place, 'ASSISTED', patient.encounter),
    ).rejects.toThrow(denied);
    await expect(
      createRequest(nurse, otherPlace, 'ASSISTED', patient.encounter),
    ).rejects.toThrow(denied);
    const assisted = await createRequest(
      nurse,
      place,
      'ASSISTED',
      patient.encounter,
    );
    const operational = await createRequest(nurse);
    const [actual] = (
      await owner.query(
        `SELECT r.patient_id,r.encounter_id,d.encounter_location_id,d.source FROM hospitalflow_workflow.service_requests r
      JOIN hospitalflow_cleaning.request_details d ON d.hospital_id=r.hospital_id AND d.request_id=r.id WHERE r.id=$1`,
        [assisted],
      )
    ).rows;
    expect(actual).toEqual({
      patient_id: null,
      encounter_id: null,
      encounter_location_id: patient.location,
      source: 'ASSISTED',
    });
    expect(
      await call(patient.actor, 'own_requests', home.hospital, assisted, 10),
    ).toMatchObject([{ request_id: assisted }]);
    expect(
      await call(patient.actor, 'own_requests', home.hospital, operational, 10),
    ).toEqual([]);
    expect(
      await call(nurse, 'own_requests', home.hospital, operational, 10),
    ).toMatchObject([{ request_id: operational }]);
    await expect(
      createRequest(nurse, place, 'OPERATIONAL', patient.encounter),
    ).rejects.toThrow(invalid);
  });

  it('revalidates account linkage, role and hospital scope on request replay', async () => {
    const person = await placePatient(home, room, nurse);
    const requestKey = retry();
    const create = () =>
      createRequest(
        person.actor,
        place,
        'PATIENT',
        person.encounter,
        requestKey,
      );
    const request = await create();
    expect(await create()).toBe(request);
    await owner.query(
      'UPDATE hospitalflow_care.patient_account_links SET ended_at=GREATEST(clock_timestamp(),started_at) WHERE id=$1',
      [person.link],
    );
    await expect(create()).rejects.toThrow(denied);
    expect(
      await call(person.actor, 'own_requests', home.hospital, request, 10),
    ).toEqual([]);
    await expect(
      operation(
        foreign.supervisor,
        'create_request',
        home.hospital,
        category,
        place,
        'OPERATIONAL',
        null,
        retry(),
      ),
    ).rejects.toThrow(denied);
    await expect(createRequest(home.supervisor, retry())).rejects.toThrow(
      denied,
    );
  });

  it('validates local locations and category eligibility and handles concurrent idempotent registration', async () => {
    const remoteRoom = await makeRoom(foreign, 'OTHER');
    await expect(configurePlace(home, remoteRoom)).rejects.toThrow(invalid);
    const remotePlace = await configurePlace(
      foreign,
      remoteRoom,
      'COMMON_AREA',
    );
    await expect(createRequest(home.supervisor, remotePlace)).rejects.toThrow(
      denied,
    );
    const bathroom = await configurePlace(home, room, 'BATHROOM');
    const area = await configurePlace(
      home,
      await makeRoom(home, 'OTHER'),
      'COMMON_AREA',
    );
    const bathroomCat = await configureCategory(
      home,
      'BATHROOM_CLEANING',
      'BATHROOM',
    );
    const areaCat = await configureCategory(
      home,
      'COMMON_AREA_CLEANING',
      'COMMON_AREA',
    );
    const linen = await configureCategory(home, 'LINEN_REPLACEMENT', 'ROOM');
    const waste = await configureCategory(
      home,
      'WASTE_COLLECTION',
      'COMMON_AREA',
    );
    for (const [location, cat] of [
      [bathroom, bathroomCat.category],
      [area, areaCat.category],
      [place, linen.category],
      [area, waste.category],
    ]) {
      expect(
        await createRequest(
          home.supervisor,
          location,
          'OPERATIONAL',
          null,
          retry(),
          cat,
        ),
      ).toBeTruthy();
    }
    await expect(
      createRequest(
        home.supervisor,
        bathroom,
        'OPERATIONAL',
        null,
        retry(),
        areaCat.category,
      ),
    ).rejects.toThrow(invalid);
    const key = retry();
    const [a, b] = await Promise.all([
      createRequest(home.supervisor, place, 'OPERATIONAL', null, key),
      createRequest(home.supervisor, place, 'OPERATIONAL', null, key),
    ]);
    expect(a).toBe(b);
    await expect(
      createRequest(home.supervisor, otherPlace, 'OPERATIONAL', null, key),
    ).rejects.toThrow(duplicate);
  });

  it('guards assignment and acceptance with live role, department, version and ownership checks', async () => {
    const row = await work();
    const inactive = await makeActor(home.hospital, 'CLEANER', home.department);
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [inactive.staff],
    );
    const outsider = await makeActor(home.hospital, 'CLEANER');
    await expect(assign(row, inactive)).rejects.toThrow(invalid);
    await expect(assign(row, foreign.worker)).rejects.toThrow(invalid);
    await expect(assign(row, nurse)).rejects.toThrow(invalid);
    await expect(assign(row, outsider)).rejects.toThrow(denied);
    await expect(
      operation(
        outsideSupervisor,
        'assign_task',
        home.hospital,
        row.task,
        home.worker.staff,
        false,
        0,
        retry(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      operation(home.worker, 'start_task', home.hospital, row.task, 0, retry()),
    ).rejects.toThrow(denied);
    const competing = await Promise.allSettled(
      [home.worker, cleaner2].map((who) =>
        operation(
          home.supervisor,
          'assign_task',
          home.hospital,
          row.task,
          who.staff,
          false,
          0,
          retry(),
        ),
      ),
    );
    expect(competing.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(competing.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(stale);
    const selected =
      competing[0].status === 'fulfilled' ? home.worker : cleaner2;
    const other = selected === home.worker ? cleaner2 : home.worker;
    const result = competing.find((x) => x.status === 'fulfilled');
    if (!result || result.status !== 'fulfilled')
      throw new Error('No assignment produced');
    const assignment = result.value;
    await expect(
      operation(
        other,
        'respond_assignment',
        home.hospital,
        assignment,
        true,
        1,
        retry(),
      ),
    ).rejects.toThrow(denied);
    const accept = () =>
      operation(
        selected,
        'respond_assignment',
        home.hospital,
        assignment,
        true,
        1,
        retry(),
      );
    const approvals = await Promise.allSettled([accept(), accept()]);
    expect(approvals.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(approvals.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(stale);
    expect((await readWork(row.request)).taskStatus).toBe('ACCEPTED');
  });

  it('serializes evidence against reassignment and removes authority from a revoked assignment', async () => {
    const row = await work();
    const { attempt } = await start(row);
    const [item] = await call<Check>(
      home.worker,
      'read_checklist',
      home.hospital,
      row.task,
      attempt,
    );
    const taskVersion = (await readWork(row.request)).taskVersion;
    const outcome = await Promise.allSettled([
      operation(
        home.supervisor,
        'assign_task',
        home.hospital,
        row.task,
        cleaner2.staff,
        true,
        taskVersion,
        retry(),
      ),
      operation(
        home.worker,
        'record_check',
        home.hospital,
        row.task,
        attempt,
        item.item_id,
        'PASS',
        taskVersion,
        retry(),
      ),
    ]);
    expect(outcome.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(outcome.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(/40001|42501|version conflict|operation denied/i);
    if (outcome[0].status !== 'fulfilled') await assign(row, cleaner2, true);
    await expect(submit(row)).rejects.toThrow(denied);
    await expect(
      call(home.worker, 'read_checklist', home.hospital, row.task, attempt),
    ).rejects.toThrow(denied);
    const bits = await owner.query(
      'SELECT status FROM hospitalflow_workflow.task_assignments WHERE task_id=$1 ORDER BY status',
      [row.task],
    );
    expect(bits.rows.map((r) => r.status)).toEqual(['OFFERED', 'REVOKED']);
  });

  it('pins historical checklist revisions and rejects unauthorized or empty publication', async () => {
    const row = await work();
    const before = await call<Check>(
      home.supervisor,
      'read_checklist',
      home.hospital,
      row.task,
      null,
    );
    await expect(
      operation(
        home.worker,
        'publish_checklist',
        home.hospital,
        mainTemplate,
        JSON.stringify(initialItems),
        1,
        retry(),
      ),
    ).rejects.toThrow(denied);
    await expect(
      operation(
        home.admin,
        'publish_checklist',
        home.hospital,
        mainTemplate,
        JSON.stringify([]),
        1,
        retry(),
      ),
    ).rejects.toThrow(invalid);
    await expect(
      operation(
        home.admin,
        'publish_checklist',
        home.hospital,
        mainTemplate,
        JSON.stringify([initialItems[1]]),
        1,
        retry(),
      ),
    ).rejects.toThrow(invalid);
    const revision = await operation(
      home.admin,
      'publish_checklist',
      home.hospital,
      mainTemplate,
      JSON.stringify([
        {
          code: 'REVISED_TEST',
          label: 'Revised synthetic check',
          mandatory: true,
        },
      ]),
      1,
      retry(),
    );
    expect(
      await call(
        home.supervisor,
        'read_checklist',
        home.hospital,
        row.task,
        null,
      ),
    ).toEqual(before);
    const newer = await work();
    expect(
      await call(
        home.supervisor,
        'read_checklist',
        home.hospital,
        newer.task,
        null,
      ),
    ).toMatchObject([{ revision_id: revision, code: 'REVISED_TEST' }]);
    await expect(
      owner.query(
        'DELETE FROM hospitalflow_cleaning.checklist_items WHERE id=$1',
        [before[0].item_id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects missing mandatory results and protects concurrent checklist writes and submission', async () => {
    const row = await work();
    const { attempt } = await start(row);
    const [item] = await call<Check>(
      home.worker,
      'read_checklist',
      home.hospital,
      row.task,
      attempt,
    );
    await expect(submit(row)).rejects.toThrow(invalid);
    await expect(
      operation(
        home.worker,
        'record_check',
        home.hospital,
        row.task,
        attempt,
        item.item_id,
        'NOT_APPLICABLE',
        3,
        retry(),
      ),
    ).rejects.toThrow(invalid);
    const key = retry();
    const evidence = () =>
      operation(
        home.worker,
        'record_check',
        home.hospital,
        row.task,
        attempt,
        item.item_id,
        'PASS',
        3,
        key,
      );
    const [a, b] = await Promise.all([evidence(), evidence()]);
    expect(a).toBe(b);
    await expect(
      operation(
        home.worker,
        'record_check',
        home.hospital,
        row.task,
        attempt,
        item.item_id,
        'FAILED',
        4,
        retry(),
      ),
    ).rejects.toThrow(duplicate);
    const result = await Promise.allSettled([
      submit(row),
      operation(
        home.worker,
        'record_check',
        home.hospital,
        row.task,
        attempt,
        item.item_id,
        'PASS',
        4,
        retry(),
      ),
    ]);
    expect(result[0].status).toBe('fulfilled');
    expect(result[1].status).toBe('rejected');
    expect((await readWork(row.request)).taskStatus).toBe(
      'PENDING_VERIFICATION',
    );
  });

  it('blocks approval on failed checks and requires fresh, linked evidence for corrective work', async () => {
    const row = await work();
    const { attempt } = await start(row);
    await signChecks(row, attempt, home.worker, 'FAILED');
    const failed = await submit(row);
    await expect(verify(row, true)).rejects.toThrow(invalid);
    await expect(close(row)).rejects.toThrow(invalid);
    await expect(verify(row, false)).rejects.toThrow(invalid);
    expect(await verify(row, false, 'CHECKLIST_FAILED')).toBe(failed);
    expect((await readWork(row.request)).taskStatus).toBe('IN_PROGRESS');
    const [fresh] = await call<Check>(
      home.worker,
      'read_checklist',
      home.hospital,
      row.task,
      null,
    );
    expect(fresh.attempt_id).not.toBe(attempt);
    expect(fresh.outcome).toBeNull();
    expect(
      await call(
        home.supervisor,
        'read_checklist',
        home.hospital,
        row.task,
        attempt,
      ),
    ).toMatchObject([{ outcome: 'FAILED' }]);
    await expect(submit(row)).rejects.toThrow(invalid);
    if (!fresh.attempt_id) throw new Error('Missing corrective attempt');
    await signChecks(row, fresh.attempt_id);
    expect(await submit(row)).not.toBe(failed);
    await verify(row, true);
    await close(row);
    expect(
      await call(
        home.supervisor,
        'read_history',
        home.hospital,
        row.request,
        100,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event_type: 'task_verifications.rejected' }),
        expect.objectContaining({
          event_type: 'cleaning.work.corrective_created',
          facts: expect.objectContaining({ reason: 'CHECKLIST_FAILED' }),
        }),
        expect.objectContaining({ event_type: 'service_requests.completed' }),
      ]),
    );
    expect((await readWork(row.request)).taskStatus).toBe('COMPLETED');
  });

  it('uses separation of duties, one verification decision and versioned cancellation', async () => {
    const dual = await makeActor(
      home.hospital,
      'CLEANER',
      home.department,
      'CLEANING_SUPERVISOR',
    );
    const first = await pending(place, dual);
    await expect(verify(first, true, null, dual)).rejects.toThrow(denied);
    await expect(verify(first, true, null, home.worker)).rejects.toThrow(
      denied,
    );
    await expect(verify(first, true, null, home.admin)).rejects.toThrow(denied);
    await expect(verify(first, true, null, foreign.supervisor)).rejects.toThrow(
      denied,
    );
    await expect(verify(first, true, null, outsideSupervisor)).rejects.toThrow(
      denied,
    );
    const version = (await readWork(first.request)).taskVersion;
    const approve = () =>
      operation(
        home.supervisor,
        'verify_completion',
        home.hospital,
        first.task,
        true,
        null,
        version,
        retry(),
      );
    const results = await Promise.allSettled([approve(), approve()]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(results.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(stale);
    const { requestVersion, taskVersion } = await readWork(first.request);
    const finished = await Promise.allSettled(
      [false, true].map((cancel) =>
        operation(
          home.supervisor,
          'finish_request',
          home.hospital,
          first.request,
          cancel,
          requestVersion,
          taskVersion,
          retry(),
        ),
      ),
    );
    expect(finished.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(
      String(finished.find((x) => x.status === 'rejected')?.reason),
    ).toMatch(stale);
    expect(['COMPLETED', 'CANCELLED']).toContain(
      (await readWork(first.request)).taskStatus,
    );
    await expect(
      owner.query(
        'UPDATE hospitalflow_cleaning.submissions SET submitted_at=clock_timestamp() WHERE verification_id=$1',
        [first.verification],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('keeps priority and unresolved escalation under supervisor and assignment control', async () => {
    const row = await work();
    await expect(
      operation(
        patient.actor,
        'set_priority',
        home.hospital,
        row.task,
        'URGENT',
        1,
        0,
        retry(),
      ),
    ).rejects.toThrow(denied);
    await operation(
      home.supervisor,
      'set_priority',
      home.hospital,
      row.task,
      'HIGH',
      1,
      0,
      retry(),
    );
    expect(
      await call(
        home.supervisor,
        'task_queue',
        home.hospital,
        home.department,
        false,
        100,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          task_id: row.task,
          priority: 'HIGH',
          request_version: 2,
          task_version: 1,
        }),
      ]),
    );
    await expect(
      operation(
        home.worker,
        'escalate_task',
        home.hospital,
        row.task,
        'BLOCKED',
        1,
        retry(),
      ),
    ).rejects.toThrow(denied);
    const escalation = await operation(
      home.supervisor,
      'escalate_task',
      home.hospital,
      row.task,
      'BLOCKED',
      1,
      retry(),
    );
    await expect(
      operation(
        home.supervisor,
        'escalate_task',
        home.hospital,
        row.task,
        'BLOCKED',
        2,
        retry(),
      ),
    ).rejects.toThrow(duplicate);
    await expect(close(row, true)).rejects.toThrow(invalid);
    await operation(
      home.supervisor,
      'resolve_escalation',
      home.hospital,
      escalation,
      2,
      retry(),
    );
    await close(row, true);
    expect((await readWork(row.request)).taskStatus).toBe('CANCELLED');
  });

  it('generates at most one due cleaning request per local date across retries and revisions', async () => {
    const h = home.hospital;
    const save = (
      active: boolean,
      schedule: string | null,
      expected: number,
      weekday: number | null = 1,
    ) =>
      operation(
        home.supervisor,
        'save_schedule',
        h,
        schedule,
        place,
        category,
        active,
        '2026-11-02',
        '2026-11-15',
        '08:00',
        weekday,
        expected,
        retry(),
      );
    await expect(save(true, null, 0, 8)).rejects.toThrow(invalid);
    await expect(
      operation(
        home.supervisor,
        'save_schedule',
        h,
        null,
        place,
        category,
        true,
        '2026-11-15',
        '2026-11-02',
        '08:00',
        1,
        0,
        retry(),
      ),
    ).rejects.toThrow(invalid);
    const schedule = await save(true, null, 0);
    const generate = (day: string, expected: number, key = retry()) =>
      operation(
        home.supervisor,
        'generate_scheduled',
        h,
        schedule,
        day,
        expected,
        key,
      );
    await expect(generate('2026-11-03', 1)).rejects.toThrow(invalid);
    const key = retry();
    const [a, b] = await Promise.all([
      generate('2026-11-02', 1, key),
      generate('2026-11-02', 1),
    ]);
    expect(a).toBe(b);
    expect((await readWork(a)).taskStatus).toBe('PENDING');
    await save(true, schedule, 1);
    expect(await generate('2026-11-02', 2)).toBe(a);
    await save(false, schedule, 2);
    await expect(generate('2026-11-09', 3)).rejects.toThrow(invalid);
    expect(
      await call(home.supervisor, 'schedule_history', h, schedule, 10),
    ).toMatchObject([
      { revision: 3, active: false },
      { revision: 2, active: true },
      { revision: 1, active: true, time_zone: 'Europe/Berlin', weekday: 1 },
    ]);
    const occurrence = await owner.query(
      'SELECT schedule_revision,request_id FROM hospitalflow_cleaning.schedule_occurrences WHERE schedule_id=$1',
      [schedule],
    );
    expect(occurrence.rows).toEqual([{ schedule_revision: 1, request_id: a }]);
  });

  it('handles hospital timezone gaps and folds deterministically', async () => {
    const h = home.hospital;
    const save = (day: string) =>
      operation(
        home.supervisor,
        'save_schedule',
        h,
        null,
        place,
        category,
        true,
        day,
        day,
        '02:30',
        null,
        0,
        retry(),
      );
    const gap = await save('2026-03-29');
    await expect(
      operation(
        home.supervisor,
        'generate_scheduled',
        h,
        gap,
        '2026-03-29',
        1,
        retry(),
      ),
    ).rejects.toThrow(invalid);
    const fold = await save('2026-10-25');
    const request = await operation(
      home.supervisor,
      'generate_scheduled',
      h,
      fold,
      '2026-10-25',
      1,
      retry(),
    );
    const result = await owner.query(
      'SELECT due_at FROM hospitalflow_cleaning.schedule_occurrences WHERE request_id=$1',
      [request],
    );
    expect(result.rows).toEqual([{ due_at: new Date('2026-10-25T01:30:00Z') }]);
  });

  it('denies generic workflow bypasses, direct writes, anonymous access and audit tampering', async () => {
    const row = await pending();
    const h = home.hospital;
    const old = 'hospitalflow_workflow';
    const version = (await readWork(row.request)).taskVersion;
    for (const call of [
      () =>
        execute(
          home.supervisor,
          old,
          'verify_task',
          'uuid,uuid,boolean,integer,uuid',
          h,
          row.task,
          true,
          version,
          retry(),
        ),
      () =>
        execute(
          home.worker,
          old,
          'advance_task',
          'uuid,uuid,text,integer,uuid',
          h,
          row.task,
          'COMPLETE',
          version,
          retry(),
        ),
      () =>
        execute(
          home.supervisor,
          old,
          'create_task',
          'uuid,uuid,text,uuid,boolean,boolean,integer,uuid',
          h,
          row.request,
          'BYPASS',
          null,
          true,
          false,
          1,
          retry(),
        ),
      () =>
        execute(
          home.supervisor,
          old,
          'finish_request',
          'uuid,uuid,boolean,integer,uuid',
          h,
          row.request,
          true,
          1,
          retry(),
        ),
      () =>
        execute(
          home.supervisor,
          old,
          'verify_task_internal',
          'uuid,uuid,boolean,integer,uuid',
          h,
          row.task,
          true,
          version,
          retry(),
        ),
    ])
      await expect(call()).rejects.toThrow(denied);
    for (const statement of [
      'SELECT * FROM hospitalflow_cleaning.request_details',
      "UPDATE hospitalflow_cleaning.item_results SET outcome='PASS'",
      'DELETE FROM hospitalflow_cleaning.checklist_revisions',
      'SELECT hospitalflow_cleaning.lock_member(NULL,NULL,NULL)',
      'DELETE FROM hospitalflow_workflow.workflow_events',
      'UPDATE hospitalflow_workflow.outbox SET published_at=now()',
      'SELECT * FROM hospitalflow_cleaning.own_requests(NULL,NULL,10)',
    ])
      await expect(runtime.query(statement)).rejects.toMatchObject({
        code: '42501',
      });
    const anon = await fixture.connect(roles.anon);
    await expect(
      anon.query(
        'SELECT * FROM hospitalflow_cleaning.own_requests(NULL,NULL,10)',
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('withdraws requests and assignments from inactive, revoked or pooled unrelated identities', async () => {
    const disabled = await makeActor(home.hospital, 'CLEANER', home.department);
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
      [disabled.profile],
    );
    await expect(
      call(disabled, 'task_queue', home.hospital, home.department, true, 10),
    ).rejects.toThrow(denied);
    const worker = await makeActor(home.hospital, 'CLEANER', home.department);
    const row = await work();
    const { attempt } = await start(row, worker);
    const [ok, no] = await Promise.all([
      call(worker, 'read_checklist', home.hospital, row.task, attempt),
      call(cleaner2, 'task_queue', home.hospital, home.department, true, 100),
    ]);
    expect(ok[0]).toMatchObject({ attempt_id: attempt });
    expect(no).not.toContainEqual(
      expect.objectContaining({ task_id: row.task }),
    );
    await expect(
      service.transaction((tx) =>
        tx.$queryRaw(Prisma.sql`SELECT * FROM hospitalflow_cleaning.task_queue(
        ${home.hospital}::uuid,${home.department}::uuid,true,10)`),
      ),
    ).rejects.toThrow(denied);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='REVOKED' WHERE id=$1",
      [worker.membership],
    );
    await expect(submit(row, worker)).rejects.toThrow(denied);
    await expect(
      call(worker, 'read_checklist', home.hospital, row.task, attempt),
    ).rejects.toThrow(denied);
    await assign(row, cleaner2, true);
  });

  it('rolls back checklist outcome, task version, audit, outbox and retry evidence together', async () => {
    const row = await work();
    const { attempt } = await start(row);
    const [item] = await call<Check>(
      home.worker,
      'read_checklist',
      home.hospital,
      row.task,
      attempt,
    );
    const key = retry();
    const args = [
      home.hospital,
      row.task,
      attempt,
      item.item_id,
      'PASS',
      3,
      key,
    ];
    await expect(
      service.transactionAs(home.worker, async (tx) => {
        await tx.$queryRaw(
          Prisma.sql`SELECT ${expression(namespace, 'record_check', signatures.record_check, args)}`,
        );
        throw new Error('synthetic rollback');
      }),
    ).rejects.toThrow('synthetic rollback');
    const counts = await owner.query(
      `SELECT
      (SELECT count(*)::int FROM hospitalflow_cleaning.item_results WHERE attempt_id=$1) evidence,
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$2 AND event_type='cleaning.checklist.recorded') events,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$2::text AND event_type='cleaning.checklist.recorded') messages,
      (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$3) retries`,
      [attempt, row.request, key],
    );
    expect(counts.rows).toEqual([
      { evidence: 0, events: 0, messages: 0, retries: 0 },
    ]);
    expect((await readWork(row.request)).taskVersion).toBe(3);
    const result = await operation(home.worker, 'record_check', ...args);
    expect(await operation(home.worker, 'record_check', ...args)).toBe(result);
    expect(
      (
        await owner.query(
          "SELECT schema_version,payload,published_at FROM hospitalflow_workflow.outbox WHERE payload->>'resourceId'=$1",
          [result],
        )
      ).rows,
    ).toEqual([
      {
        schema_version: 1,
        payload: { resourceId: result, requestId: row.request },
        published_at: null,
      },
    ]);
  });

  it('keeps verified cleaning separate from bed occupancy, emergency reservation and ambulance inspection', async () => {
    const h = home.hospital;
    const emergencyRoom = await makeRoom(home, 'EMERGENCY_TREATMENT');
    const emergencyPlace = await configurePlace(home, emergencyRoom);
    const amb = 'hospitalflow_ambulance';
    const em = 'hospitalflow_emergency';
    const lead = await makeActor(h, 'PARAMEDIC');
    const driver = await makeActor(h, 'AMBULANCE_DRIVER');
    const dispatcher = await makeActor(h, 'EMERGENCY_DISPATCHER');
    const recipient = await makeActor(h, 'EMERGENCY_DOCTOR', home.department);
    const fleet = await execute(
      home.admin,
      amb,
      'create_fleet_type',
      'uuid,text,text,uuid',
      h,
      fixtureCode(),
      'Synthetic type',
      retry(),
    );
    const requirement = await execute(
      home.admin,
      amb,
      'create_requirement',
      'uuid,uuid,text,text,boolean,uuid',
      h,
      fleet,
      fixtureCode(),
      'Synthetic inspection requirement',
      true,
      retry(),
    );
    const vehicle = await execute(
      home.admin,
      amb,
      'register_vehicle',
      'uuid,uuid,text,text,uuid',
      h,
      fleet,
      fixtureCode(),
      'Synthetic vehicle',
      retry(),
    );
    const crew = await execute(
      home.admin,
      amb,
      'register_crew',
      'uuid,text,text,uuid',
      h,
      fixtureCode(),
      'Synthetic crew',
      retry(),
    );
    for (const [actor, duty, isLead] of [
      [driver, 'DRIVER', false],
      [lead, 'CLINICIAN', true],
    ] as const) {
      await execute(
        home.admin,
        amb,
        'set_crew_member',
        'uuid,uuid,uuid,hospitalflow_ambulance.crew_duty,boolean,boolean,uuid',
        h,
        crew,
        actor.staff,
        duty,
        isLead,
        true,
        retry(),
      );
    }
    const shift = await execute(
      lead,
      amb,
      'activate_shift',
      'uuid,uuid,uuid,integer,uuid',
      h,
      vehicle,
      crew,
      0,
      retry(),
    );
    const vehicleState = async () =>
      (
        await owner.query<{ version: number; availability: string }>(
          'SELECT version,availability FROM hospitalflow_ambulance.vehicles WHERE id=$1',
          [vehicle],
        )
      ).rows[0];
    const occupant = async () =>
      (
        await owner.query(
          'SELECT patient_id,bed_id,l.ended_at FROM hospitalflow_care.encounter_locations l JOIN hospitalflow_care.encounters e ON e.hospital_id=l.hospital_id AND e.id=l.encounter_id WHERE l.id=$1',
          [patient.location],
        )
      ).rows[0];
    const initialState = await vehicleState();
    const first = await pending();
    await verify(first, true);
    await close(first);
    expect(await occupant()).toEqual({
      patient_id: patient.patient,
      bed_id: patient.bed,
      ended_at: null,
    });
    expect(await vehicleState()).toEqual(initialState);
    await expect(
      execute(
        lead,
        amb,
        'confirm_readiness',
        'uuid,uuid,integer,uuid',
        h,
        shift,
        initialState.version,
        retry(),
      ),
    ).rejects.toThrow(invalid);
    await execute(
      driver,
      amb,
      'record_inspection',
      'uuid,uuid,boolean,boolean,jsonb,integer,uuid',
      h,
      shift,
      true,
      true,
      JSON.stringify({ [requirement]: 'PASS' }),
      initialState.version,
      retry(),
    );
    await execute(
      lead,
      amb,
      'confirm_readiness',
      'uuid,uuid,integer,uuid',
      h,
      shift,
      (await vehicleState()).version,
      retry(),
    );
    const mission = await execute(
      dispatcher,
      amb,
      'assign_mission',
      'uuid,text,uuid,uuid',
      h,
      fixtureCode(),
      shift,
      retry(),
    );
    const missionVersion = async () =>
      (
        await owner.query<{ version: number }>(
          'SELECT version FROM hospitalflow_ambulance.missions WHERE id=$1',
          [mission],
        )
      ).rows[0].version;
    for (const [who, status] of [
      [lead, 'ACCEPTED'],
      [driver, 'EN_ROUTE_TO_SCENE'],
      [driver, 'AT_SCENE'],
    ] as const) {
      await execute(
        who,
        amb,
        'advance_mission',
        'uuid,uuid,hospitalflow_ambulance.mission_status,hospitalflow_ambulance.mission_reason,uuid,integer,uuid',
        h,
        mission,
        status,
        null,
        null,
        await missionVersion(),
        retry(),
      );
    }
    const dest = await execute(
      lead,
      amb,
      'set_destination',
      'uuid,uuid,uuid,integer,uuid',
      h,
      mission,
      h,
      await missionVersion(),
      retry(),
    );
    await execute(
      home.admin,
      em,
      'configure_receiver',
      'uuid,uuid,hospitalflow_org.room_type,boolean,uuid',
      h,
      home.department,
      'EMERGENCY_TREATMENT',
      false,
      retry(),
    );
    const emCase = await execute(
      dispatcher,
      em,
      'register_case',
      'uuid,text,hospitalflow_workflow.priority,uuid',
      h,
      fixtureCode(),
      'NORMAL',
      retry(),
    );
    await execute(
      dispatcher,
      em,
      'link_mission',
      'uuid,uuid,uuid,integer,integer,uuid',
      h,
      emCase,
      mission,
      await missionVersion(),
      0,
      retry(),
    );
    const incoming = await execute(
      dispatcher,
      em,
      'offer_incoming',
      'uuid,uuid,uuid,uuid,integer,integer,uuid',
      h,
      emCase,
      mission,
      dest,
      1,
      await missionVersion(),
      retry(),
    );
    await execute(
      recipient,
      em,
      'change_incoming',
      'uuid,uuid,boolean,integer,uuid',
      h,
      incoming,
      true,
      0,
      retry(),
    );
    const reservation = await execute(
      recipient,
      em,
      'reserve_room',
      'uuid,uuid,uuid,integer,uuid',
      h,
      incoming,
      emergencyRoom,
      1,
      retry(),
    );
    const missionVehicle = await vehicleState();
    const second = await pending(emergencyPlace);
    await verify(second, true);
    await close(second);
    const stored = await owner.query(
      'SELECT room_id,released_at FROM hospitalflow_emergency.room_reservations WHERE id=$1',
      [reservation],
    );
    expect(stored.rows).toEqual([
      { room_id: emergencyRoom, released_at: null },
    ]);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_emergency.readiness_attestations WHERE incoming_id=$1',
          [incoming],
        )
      ).rowCount,
    ).toBe(0);
    expect(missionVehicle.availability).toBe('ON_MISSION');
    expect(await vehicleState()).toEqual(missionVehicle);
  });

  it('blocks new work on an inactive category while preserving the original checklist and history', async () => {
    const row = await work();
    await operation(
      home.admin,
      'set_category_active',
      home.hospital,
      category,
      false,
      0,
      retry(),
    );
    await expect(createRequest()).rejects.toThrow(invalid);
    const { attempt } = await start(row);
    await signChecks(row, attempt);
    await submit(row);
    await verify(row, true);
    await close(row);
    await operation(
      home.admin,
      'set_category_active',
      home.hospital,
      category,
      true,
      1,
      retry(),
    );
    expect((await readWork(row.request)).taskStatus).toBe('COMPLETED');
  });

  it('keeps Hygiene verification, dependencies and escalation resolution behind domain authority', async () => {
    const work = await pending();
    const { taskVersion } = await readWork(work.request);
    const escalationId = await operation(
      home.supervisor, 'escalate_task', home.hospital, work.task, 'BLOCKED', taskVersion, retry(),
    );
    const before = await readWork(work.request);
    const version = before.taskVersion;
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/tasks/' + work.task;
      await http.get('/verifications/pending', home.supervisor, home.hospital)
        .query({ requestId: work.request }).expect(200)
        .expect(({ body }) => expect(body.data).toEqual([]));
      await http.get(path + '/verifications', home.supervisor, home.hospital).expect(404);
      await http.get('/verifications/' + work.verification, home.supervisor, home.hospital).expect(404);
      await http.get(path + '/dependencies', home.supervisor, home.hospital).expect(404);
      await http.get(path + '/escalations', home.supervisor, home.hospital).expect(404);
      await http.get('/escalations/' + escalationId, home.supervisor, home.hospital).expect(404);
      for (const action of ['approve', 'reject']) {
        await http.post(path + '/verification/' + action, home.supervisor, home.hospital)
          .send({ version }).expect(404).expect(({ body }) => expect(body.error.code).toBe('RESOURCE_NOT_FOUND'));
      }
      await http.post(path + '/dependencies', home.supervisor, home.hospital)
        .send({ version, predecessorId: randomUUID(), kind: 'FINISH_TO_START' }).expect(404);
      await http.post(path + '/escalations', home.supervisor, home.hospital)
        .send({ version, destinationDepartmentId: home.department, reason: 'SUPERVISOR' }).expect(404);
      await http.post('/escalations/' + escalationId + '/resolve', home.supervisor, home.hospital)
        .send({ version }).expect(404);
      await http.post('/requests/' + work.request + '/complete', home.supervisor, home.hospital)
        .send({ version: before.requestVersion }).expect(404);
    });
    expect(await readWork(work.request)).toEqual(before);
    const [record] = (await owner.query(`
      SELECT v.status,x.resolved_at
      FROM hospitalflow_workflow.task_verifications v
      JOIN hospitalflow_workflow.task_escalations x ON (x.hospital_id,x.task_id)=(v.hospital_id,v.task_id)
      WHERE v.id=$1 AND x.id=$2
    `, [work.verification, escalationId])).rows;
    expect(record).toEqual({ status: 'PENDING', resolved_at: null });
    await operation(home.supervisor, 'resolve_escalation', home.hospital, escalationId, version, retry());
    expect((await readWork(work.request)).taskStatus).toBe('PENDING_VERIFICATION');
  });

  it('projects only assigned cleaning work through the real HTTP boundary and rejects generic Workflow access', async () => {
    const row = await work();
    const assignmentId = await assign(row);
    const path = `cleaning/${home.department}`;
    await withContextualHttp(fixture.urlFor(roles.runtime), async (http) => {
      const result = await http.get(path, home.worker, home.hospital).expect(200);
      expect(result.body).toContainEqual({
        requestId: row.request, taskId: row.task, assignmentId,
        locationCode: expect.any(String), priority: expect.any(String), taskStatus: 'ASSIGNED',
      });
      const unassigned = await http.get(path, cleaner2, home.hospital).expect(200);
      expect(unassigned.body).not.toContainEqual(expect.objectContaining({ taskId: row.task }));
      await http.get(`cleaning/${foreign.department}`, home.worker, home.hospital).expect(404);
      const taskPath = `requests/${row.request}/tasks/${row.task}`;
      await http.get(taskPath, home.worker, home.hospital).expect(404);
      await http.post(taskPath + '/start', home.worker, home.hospital)
        .send({ version: (await readWork(row.request)).taskVersion, retryKey: retry() }).expect(404);
      expect((await readWork(row.request)).taskStatus).toBe('ASSIGNED');
    });
    await withApiHttp(fixture.urlFor(roles.runtime), async (app, provider) => {
      const http = workflowHttp(app, provider);
      const path = '/tasks/' + row.task;
      const version = (await readWork(row.request)).taskVersion;
      await http.get(path, home.worker, home.hospital).expect(404);
      await http.post(path + '/complete', home.worker, home.hospital)
        .send({ version }).expect(404).expect(http.documented('POST', '/tasks/{taskId}/complete'));
      expect((await readWork(row.request)).taskStatus).toBe('ASSIGNED');
    });
  });
});
