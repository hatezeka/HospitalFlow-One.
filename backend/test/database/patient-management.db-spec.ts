import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import { buildOpenApiDocument } from '../../src/http/openapi-document.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import { PatientReadsService } from '../../src/modules/patient-management/patient-reads.service.js';
import { PatientService } from '../../src/modules/patient-management/patient.service.js';
import {
  encountersPath,
  patientsPath,
} from '../../src/modules/patient-management/patient-contracts.js';
import { workflowPath } from '../../src/modules/workflow/workflow-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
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
  workflowAuthorizedReadsMigration,
} from './postgres-fixture.js';

type Actor = {
  id: string;
  profile: string;
  membership: string;
  staff?: string;
};
type Method = 'get' | 'post' | 'patch';
type Options = { hospital?: string; key?: string };
const assistancePath = patientsPath + '/me/requests';
const ownEncountersPath = patientsPath + '/me/encounters';
const contactPath = patientsPath + '/me/contact';
const historyPath = ownEncountersPath + '/history';
const rawContact = 'SELECT * FROM hospitalflow_care.read_own_patient_contact($1,$2)';
const rawUpdateContact = 'SELECT * FROM hospitalflow_care.update_own_patient_contact($1,$2,$3,$4,$5,$6,$7)';
const rawHistory = 'SELECT * FROM hospitalflow_care.read_own_encounter_history($1,$2,$3,$4,$5,$6)';
const progressPath = (requestId: string) =>
  assistancePath + '/' + requestId + '/progress';
const links = 'SELECT hospitalflow_care.set_patient_account($1,$2,$3,$4)';
const casePath = (encounterId: string) => encountersPath + '/' + encounterId;
const recordPath = (patientId: string) => patientsPath + '/' + patientId;

describe('Patient Management production HTTP with the restricted PostgreSQL runtime', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let sync: Client;
  let provider: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>>;
  let runtime: DatabaseService;
  let openApi: ReturnType<typeof buildOpenApiDocument>;
  let validate: ReturnType<typeof createResponseValidator>;
  let hospital: string;
  let foreign: string;
  let clerk: Actor;
  let doctor: Actor;
  let nurse: Actor;
  let admin: Actor;
  let foreignClerk: Actor;
  let foreignDoctor: Actor;
  let department: string;
  let unrelatedDepartment: string;
  let room: string;
  let nextCode = 0;
  let legacy: {
    person: Actor;
    patientId: string;
    encounterId: string;
    path: string;
    requestId: string;
    key: string;
    originalHistory: Awaited<ReturnType<typeof migrationHistory>>;
    originalState: Awaited<ReturnType<typeof patientScenario>>;
    originalVisibility: unknown;
  };

  let historyBefore24: Awaited<ReturnType<typeof migrationHistory>>;

  async function migrationHistory() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(`
      SELECT migration_name, checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
    `)
    ).rows;
  }

  async function patientScenario(
    patientId: string,
    encounterId: string,
    requestId: string,
  ) {
    return (
      await owner.query(
        `
      SELECT
        (SELECT to_jsonb(p) FROM hospitalflow_care.patients p WHERE p.id=$1) AS patient,
        (SELECT to_jsonb(e) FROM hospitalflow_care.encounters e WHERE e.id=$2) AS encounter,
        (SELECT to_jsonb(l) FROM hospitalflow_care.encounter_locations l WHERE l.encounter_id=$2 AND l.ended_at IS NULL) AS location,
        (SELECT to_jsonb(a) FROM hospitalflow_care.care_team_assignments a WHERE a.encounter_id=$2 AND a.ended_at IS NULL) AS team,
        (SELECT to_jsonb(r) FROM hospitalflow_workflow.service_requests r WHERE r.id=$3) AS request,
        (SELECT to_jsonb(i) FROM hospitalflow_workflow.idempotency i WHERE i.result_id=$3) AS idempotency
    `,
        [patientId, encounterId, requestId],
      )
    ).rows;
  }

  async function id(sql: string, params: unknown[] = []) {
    const result = await owner.query<{ id: string }>(sql, params);
    return result.rows[0].id;
  }

  async function actor(
    h: string,
    role?: string,
    staff = false,
  ): Promise<Actor> {
    const subject = randomUUID();
    const profile = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic') RETURNING id",
      [subject],
    );
    const membership = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profile],
    );
    if (role) await grant(membership, role);
    const staffId = staff
      ? await id(
          'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
          [h, membership, 'STAFF-' + ++nextCode],
        )
      : undefined;
    return { id: subject, profile, membership, staff: staffId };
  }

  function grant(membership: string, role: string) {
    return owner.query(
      'INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2',
      [membership, role],
    );
  }

  function bed() {
    return id(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [hospital, room, 'BED-' + ++nextCode],
    );
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p06_patient_test');
    owner = await fixture.connect(roles.migration);
    const migration22 = await fixture.stageMigrations(
      'workflow-authorized-reads',
    );
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      migration22,
    ]);
    sync = await fixture.connect(roles.sync);
    hospital = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P06A','Synthetic','Europe/Berlin') RETURNING id",
    );
    foreign = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P06B','Synthetic','UTC') RETURNING id",
    );
    clerk = await actor(hospital, 'RECEPTIONIST', true);
    doctor = await actor(hospital, 'DOCTOR', true);
    nurse = await actor(hospital, 'NURSE', true);
    admin = await actor(hospital, 'HOSPITAL_ADMIN');
    foreignClerk = await actor(foreign, 'RECEPTIONIST', true);
    foreignDoctor = await actor(foreign, 'DOCTOR', true);
    department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'IN','Synthetic') RETURNING id",
      [hospital],
    );
    unrelatedDepartment = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'OUT','Synthetic') RETURNING id",
      [hospital],
    );
    const building = await id(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,'BLD','Synthetic') RETURNING id",
      [hospital],
    );
    const floor = await id(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic') RETURNING id",
      [hospital, building],
    );
    room = await id(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,'RM','INPATIENT') RETURNING id",
      [hospital, floor],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
      [hospital, room, department],
    );

    provider = await startTlsSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
          DATABASE_POOL_MAX: '3',
        }),
      })
      .compile();
    app = await startApiTestApp(testing);
    runtime = app.app.get(DatabaseService);
    openApi = buildOpenApiDocument(app.app);
    validate = createResponseValidator(openApi);

    const person = await actor(hospital, 'PATIENT');
    const scenario = await active();
    await link(scenario.patientId, person);
    await post(scenario.path + '/location', doctor, { bedId: await bed() });
    const key = randomUUID();
    // The generic API here uses the same native operation as the P06 self route.
    const oldRequest = await post(
      workflowPath + '/requests',
      person,
      {
        category: 'PATIENT_ASSISTANCE',
        patientId: scenario.patientId,
        encounterId: scenario.encounterId,
      },
      201,
      { key },
    );
    const requestId = oldRequest.body.data.requestId as string;
    const originalVisibility = await runtime.transactionAs(
      { id: person.id, email: null },
      (tx) => tx.$queryRaw`
      SELECT
        (SELECT count(*)::int FROM hospitalflow_care.patients WHERE id=${scenario.patientId}::uuid) AS patient,
        (SELECT count(*)::int FROM hospitalflow_care.encounters WHERE id=${scenario.encounterId}::uuid) AS encounters,
        (SELECT count(*)::int FROM hospitalflow_care.encounter_locations WHERE encounter_id=${scenario.encounterId}::uuid) AS location,
        (SELECT count(*)::int FROM hospitalflow_care.care_team_assignments WHERE encounter_id=${scenario.encounterId}::uuid) AS team,
        to_regprocedure('hospitalflow_care.read_own_encounters(uuid,uuid,text,timestamptz,uuid,integer)') IS NULL AS missing_projection
    `,
    );
    legacy = {
      ...scenario,
      person,
      requestId,
      key,
      originalVisibility,
      originalHistory: await migrationHistory(),
      originalState: await patientScenario(
        scenario.patientId,
        scenario.encounterId,
        requestId,
      ),
    };
    const stage23 = await fixture.stageMigrations('patient-self-service');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage23]);
    historyBefore24 = await migrationHistory();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      try {
        await provider?.close();
      } finally {
        await fixture?.stop();
      }
    }
  });

  function call(
    method: Method,
    path: string,
    actor: Actor,
    options: Options = {},
  ) {
    const operation = request(app.app.getHttpServer())
      [method](path)
      .auth(provider.token(actor.id), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? hospital)
      .expect('Cache-Control', 'no-store');
    return options.key
      ? operation.set('Idempotency-Key', options.key)
      : operation;
  }

  function documented(method: Method, path: string) {
    const pathname = path.split('?')[0];
    const matching = Object.entries(openApi.paths).find(
      ([template, operations]) =>
        operations[method] &&
        new RegExp('^' + template.replace(/\{\w+\}/g, '[^/]+') + '$').test(
          pathname,
        ),
    );
    const template = openApi.paths[pathname]?.[method]
      ? pathname
      : matching?.[0];
    if (!template)
      throw new Error('Missing Patient test operation ' + pathname);
    return ({ status, headers, body }: Response) =>
      validate({ method, path: template, status, headers, body });
  }

  const get = (path: string, actor: Actor, status = 200, options?: Options) =>
    call('get', path, actor, options)
      .expect(status)
      .expect(documented('get', path));
  const post = (
    path: string,
    actor: Actor,
    body: object,
    status = 200,
    options?: Options,
  ) =>
    call('post', path, actor, options)
      .send(body)
      .expect(status)
      .expect(documented('post', path));

  const patchContact = (person: Actor, body: object, status = 200, options?: Options) =>
    call('patch', contactPath, person, options)
      .send(body)
      .expect(status)
      .expect(documented('patch', contactPath));

  async function beginRawIdentity(client: Client, person: Actor) {
    await client.query('BEGIN');
    await client.query("SELECT set_config('hospitalflow.auth_user_id',$1,true)", [person.id]);
  }

  async function waitForRuntimeBlockedBy(blocker: Client) {
    const [{ pid }] = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows;
    await expect.poll(async () => (await owner.query<{ blocked: boolean }>(`
      SELECT EXISTS (SELECT 1 FROM pg_stat_activity
      WHERE usename=$1 AND $2::integer=ANY(pg_blocking_pids(pid))) AS blocked
    `, [roles.runtime, pid])).rows[0].blocked).toBe(true);
  }

  async function registerPatient(
    initiator = clerk,
    h = hospital,
    recordCode = 'PAT-' + ++nextCode,
  ) {
    const result = await post(patientsPath, initiator, { recordCode }, 201, {
      hospital: h,
    });
    const { patientId } = result.body.data as { patientId: string };
    expect(result.headers.location).toBe(recordPath(patientId));
    return { patientId, recordCode };
  }

  async function registerEncounter(
    patientId: string,
    patientClerk = clerk,
    h = hospital,
  ) {
    const body = { encounterCode: 'ENC-' + ++nextCode, type: 'INPATIENT' };
    const response = await post(
      recordPath(patientId) + '/encounters',
      patientClerk,
      body,
      201,
      { hospital: h },
    );
    expect(response.body.data).toMatchObject({
      patientId,
      status: 'REGISTERED',
    });
    const { encounterId } = response.body.data as { encounterId: string };
    expect(response.headers.location).toBe(casePath(encounterId));
    return encounterId;
  }

  async function registered(patientId: string, physician = doctor) {
    const encounterId = await registerEncounter(patientId);
    await post(casePath(encounterId) + '/care-team', clerk, {
      staffId: physician.staff,
      kind: 'PHYSICIAN',
    });
    return encounterId;
  }

  async function active(patientId?: string) {
    const patient = patientId ?? (await registerPatient()).patientId;
    const encounterId = await registered(patient);
    await post(casePath(encounterId) + '/activate', doctor, {});
    return { patientId: patient, encounterId, path: casePath(encounterId) };
  }

  async function link(patientId: string, linked: Actor) {
    await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)', [
      hospital,
      patientId,
    ]);
    await sync.query(links, [hospital, patientId, linked.profile, true]);
  }

  it('registers one temporary hospital patient, logs the actor, rejects duplicates and creates no account link', async () => {
    const { patientId, recordCode } = await registerPatient();
    const { rows } = await owner.query(
      `SELECT p.status, p.identity_status, e.actor_auth_user_id AS actor, e.action,
          (SELECT count(*)::int FROM hospitalflow_care.patient_account_links WHERE patient_id=p.id) AS links
        FROM hospitalflow_care.patients p JOIN hospitalflow_care.care_events e ON e.entity_id=p.id
        WHERE p.id=$1 AND p.hospital_id=$2`,
      [patientId, hospital],
    );
    expect(rows).toEqual([
      {
        status: 'ACTIVE',
        identity_status: 'TEMPORARY',
        actor: clerk.id,
        action: 'INSERT',
        links: 0,
      },
    ]);
    const duplicate = await post(patientsPath, clerk, { recordCode }, 409);
    expect(duplicate.body.error.code).toBe('BUSINESS_STATE_CONFLICT');
    expect(duplicate.text).not.toContain(recordCode);
    expect(
      (await registerPatient(foreignClerk, foreign, recordCode)).patientId,
    ).not.toBe(patientId);
    await post(patientsPath, nurse, { recordCode: 'DENIED' }, 403);
    await post(
      patientsPath,
      await actor(hospital),
      { recordCode: 'NO-ROLES' },
      403,
    );
  });

  it('keeps exclusive patient and professional identities distinct and revokes a verified link', async () => {
    const person = await actor(hospital, 'DOCTOR', true);
    await grant(person.membership, 'PATIENT');
    const own = await registerPatient();
    const assigned = await registerPatient();
    const encounterId = await registered(assigned.patientId, person);
    await get(patientsPath + '/me', person, 404);
    await expect(
      sync.query(links, [hospital, own.patientId, person.profile, true]),
    ).rejects.toMatchObject({ code: '23514' });
    await link(own.patientId, person);
    const result = await get(patientsPath + '/me', person);
    expect(result.body.data).toEqual({ ...own, identityStatus: 'VERIFIED' });
    await get(recordPath(own.patientId), person, 404);
    await get(casePath(encounterId), person);
    const visible = await get(patientsPath, person);
    expect(
      visible.body.data.map((row: { patientId: string }) => row.patientId),
    ).toEqual([assigned.patientId]);
    await sync.query(links, [hospital, own.patientId, person.profile, false]);
    await get(patientsPath + '/me', person, 404);
    await get(casePath(encounterId), person);
  });

  it('requires current assigned Care context for patient search, details, and encounter associations', async () => {
    const { patientId, recordCode, encounterId, path } = await (async () => {
      const patient = await registerPatient();
      return { ...patient, ...(await active(patient.patientId)) };
    })();
    const other = await registerPatient();
    const differentEncounter = await registered(other.patientId);
    const unassigned = await actor(hospital, 'DOCTOR', true);
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
      [hospital, unassigned.staff, unrelatedDepartment],
    );
    const found = await get(patientsPath + '?recordCode=' + recordCode, doctor);
    expect(found.body.data).toEqual([
      expect.objectContaining({
        patientId,
        recordCode,
        identityStatus: 'TEMPORARY',
      }),
    ]);
    await get(recordPath(patientId), doctor);
    await get(recordPath(patientId), unassigned, 404);
    await get(recordPath(patientId), admin, 403);
    await get(recordPath(patientId), foreignDoctor, 404, { hospital: foreign });
    await get(recordPath(patientId), foreignDoctor, 403);
    await get(path, unassigned, 404);
    const list = await get(recordPath(patientId) + '/encounters', doctor);
    expect(
      list.body.data.map((row: { encounterId: string }) => row.encounterId),
    ).toEqual([encounterId]);
    expect(list.body.data).not.toContainEqual(
      expect.objectContaining({ encounterId: differentEncounter }),
    );
    const first = await get(patientsPath + '?limit=1', doctor);
    const cursor = first.body.meta.pagination.nextCursor as string;
    expect(cursor).toEqual(expect.any(String));
    const second = await get(
      patientsPath + '?limit=1&cursor=' + cursor,
      doctor,
    );
    expect(second.body.data[0].patientId).not.toBe(
      first.body.data[0].patientId,
    );
    await get(
      patientsPath + '?limit=1&cursor=' + cursor + '&recordCode=' + recordCode,
      doctor,
      400,
    );
    await get(patientsPath + '?limit=1&cursor=' + cursor, unassigned, 400);
  });

  it('registers separately from activation, rejects inactive or foreign patients, and returns all assigned active encounters', async () => {
    const { patientId } = await registerPatient();
    const foreignPatient = await registerPatient(foreignClerk, foreign);
    const inactive = await registerPatient();
    await owner.query(
      "UPDATE hospitalflow_care.patients SET status='INACTIVE' WHERE id=$1",
      [inactive.patientId],
    );
    for (const record of [
      foreignPatient.patientId,
      inactive.patientId,
      randomUUID(),
    ]) {
      await post(
        recordPath(record) + '/encounters',
        clerk,
        { encounterCode: 'BLOCKED', type: 'INPATIENT' },
        404,
      );
    }
    const encounterId = await registered(patientId);
    await post(casePath(encounterId) + '/complete', doctor, {}, 409);
    await post(casePath(encounterId) + '/activate', clerk, {}, 403);
    const before = await get(casePath(encounterId), doctor);
    expect(before.body.data.status).toBe('REGISTERED');
    expect(
      (await get(casePath(encounterId) + '/locations', doctor)).body.data,
    ).toEqual([]);
    await post(casePath(encounterId) + '/activate', doctor, {}, 200);
    await post(casePath(encounterId) + '/activate', doctor, {}, 409);
    const second = await active(patientId);
    const results = await get(
      recordPath(patientId) + '/encounters?status=ACTIVE',
      doctor,
    );
    expect(
      results.body.data
        .map((row: { encounterId: string }) => row.encounterId)
        .sort(),
    ).toEqual([encounterId, second.encounterId].sort());
  });

  it('reserves a bed once under contention, rolls back an occupied transfer and checks the expected location', async () => {
    const first = await active();
    const second = await active();
    const occupied = await bed();
    const alternate = await bed();
    const attempts = await Promise.all(
      [first, second].map(async (visit) => ({
        visit,
        response: await call('post', visit.path + '/location', doctor).send({
          bedId: occupied,
        }),
      })),
    );
    expect(
      attempts.map(({ response }) => response.status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    for (const { visit, response } of attempts)
      documented('post', visit.path + '/location')(response);
    const winner = attempts.find(({ response }) => response.status === 200)!;
    const loser = attempts.find(({ response }) => response.status === 409)!;
    expect(
      (await get(loser.visit.path + '/locations', doctor)).body.data,
    ).toEqual([]);
    const secondLocation = await post(loser.visit.path + '/location', doctor, {
      bedId: alternate,
    });
    const expectedLocationId = secondLocation.body.data.locationId as string;
    await post(
      loser.visit.path + '/transfer',
      doctor,
      { bedId: occupied, expectedLocationId },
      409,
    );
    const still = await get(
      loser.visit.path + '/locations?scope=history',
      doctor,
    );
    expect(still.body.data).toEqual([
      expect.objectContaining({
        bedId: alternate,
        locationId: expectedLocationId,
        endedAt: null,
      }),
    ]);
    const outdated = await post(
      loser.visit.path + '/transfer',
      doctor,
      { roomId: room, expectedLocationId: randomUUID() },
      409,
    );
    expect(outdated.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(outdated.text).not.toContain('Current location changed');
    await post(winner.visit.path + '/location/release', doctor, {
      expectedLocationId: winner.response.body.data.locationId,
    });
    await post(loser.visit.path + '/transfer', doctor, {
      bedId: occupied,
      expectedLocationId,
    });
    const history = await get(
      loser.visit.path + '/locations?scope=history',
      doctor,
    );
    expect(history.body.data).toEqual([
      expect.objectContaining({ bedId: occupied, endedAt: null }),
      expect.objectContaining({
        bedId: alternate,
        endedAt: expect.stringMatching(/\.\d{3}Z$/),
      }),
    ]);
  });

  it('assigns eligible care-team members, denies unrelated actors and keeps ended assignments for the active team', async () => {
    const { path, encounterId } = await active();
    const unrelated = await actor(hospital, 'DOCTOR', true);
    await post(
      path + '/care-team',
      unrelated,
      { staffId: nurse.staff, kind: 'NURSE' },
      404,
    );
    await post(
      path + '/care-team',
      doctor,
      { staffId: foreignDoctor.staff, kind: 'PHYSICIAN' },
      409,
    );
    await post(
      path + '/care-team',
      doctor,
      { staffId: nurse.staff, kind: 'PHYSICIAN' },
      409,
    );
    await post(
      path + '/care-team',
      doctor,
      { staffId: unrelated.staff, kind: 'PHYSICIAN' },
      409,
    );
    await post(path + '/care-team', doctor, {
      staffId: nurse.staff,
      kind: 'NURSE',
    });
    const team = await get(path + '/care-team', nurse);
    expect(team.body.data).toContainEqual(
      expect.objectContaining({
        encounterId,
        staffId: nurse.staff,
        kind: 'NURSE',
      }),
    );
    await post(path + '/care-team/end', doctor, {
      staffId: nurse.staff,
      kind: 'NURSE',
    });
    await post(
      path + '/care-team/end',
      doctor,
      { staffId: nurse.staff, kind: 'NURSE' },
      404,
    );
    await get(path + '/care-team', nurse, 404);
    const history = await get(path + '/care-team?scope=history', doctor);
    expect(history.body.data).toContainEqual(
      expect.objectContaining({ kind: 'NURSE', endedAt: expect.any(String) }),
    );
  });

  it('creates and tracks own assistance with one native replay, audit and outbox record under concurrency', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId, encounterId } = await active();
    const second = await active(patientId);
    const unrelated = await active();
    const otherPerson = await actor(hospital, 'PATIENT');
    await link(patientId, person);
    await link(unrelated.patientId, otherPerson);
    const key = randomUUID();
    const results = await Promise.all([
      post(assistancePath, person, { encounterId }, 201, { key }),
      post(assistancePath, person, { encounterId }, 201, { key }),
    ]);
    const requestId = results[0].body.data.requestId as string;
    expect(results[1].body.data.requestId).toBe(requestId);
    const path = assistancePath + '/' + requestId;
    expect(results[0].headers.location).toBe(path);
    const conflict = await post(
      assistancePath,
      person,
      { encounterId: second.encounterId },
      409,
      { key },
    );
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    await post(
      assistancePath,
      person,
      { encounterId: unrelated.encounterId },
      409,
      { key: randomUUID() },
    );
    await get(path, otherPerson, 404);
    const detail = await get(path, person);
    expect(detail.body.data).toEqual({
      requestId,
      encounterId,
      status: 'OPEN',
      createdAt: expect.stringMatching(/\.\d{3}Z$/),
      updatedAt: expect.stringMatching(/\.\d{3}Z$/),
    });
    const list = await get(assistancePath + '?status=OPEN&limit=1', person);
    expect(list.body.data).toEqual([detail.body.data]);
    const evidence = await owner.query(
      `SELECT r.patient_id, r.originator_membership_id, e.actor_auth_user_id, e.event_type,
          to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created,
          o.payload, i.result_id
        FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.workflow_events e ON e.request_id=r.id
        JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
        JOIN hospitalflow_workflow.idempotency i ON i.result_id=r.id
        WHERE r.id=$1 AND i.key=$2`,
      [requestId, key],
    );
    expect(evidence.rows).toEqual([
      {
        patient_id: patientId,
        originator_membership_id: person.membership,
        actor_auth_user_id: person.id,
        event_type: 'service_requests.created',
        created: detail.body.data.createdAt,
        payload: { requestId, resourceId: requestId },
        result_id: requestId,
      },
    ]);
    await sync.query(links, [hospital, patientId, person.profile, false]);
    await get(path, person, 404);
    await post(assistancePath, person, { encounterId }, 404, { key });
  });

  it('keeps closure atomic across location and Workflow guards and preserves closed history', async () => {
    const { patientId, encounterId, path } = await active();
    const actorPatient = await actor(hospital, 'PATIENT');
    await link(patientId, actorPatient);
    const allocated = await post(path + '/location', doctor, { roomId: room });
    await post(path + '/complete', doctor, {}, 409);
    await post(path + '/location/release', doctor, {
      expectedLocationId: allocated.body.data.locationId,
    });
    const assistance = await post(
      assistancePath,
      actorPatient,
      { encounterId },
      201,
      { key: randomUUID() },
    );
    await post(path + '/complete', doctor, {}, 409);
    expect((await get(path + '/care-team', doctor)).body.data).toEqual([
      expect.objectContaining({ endedAt: null }),
    ]);
    const requestId = assistance.body.data.requestId as string;
    const workflowRequest = workflowPath + '/requests/' + requestId;
    const retry = () => ({ key: randomUUID() });
    await post(
      workflowRequest + '/complete',
      doctor,
      { version: 0 },
      409,
      retry(),
    );
    await post(path + '/care-team', doctor, {
      staffId: nurse.staff,
      kind: 'NURSE',
    });
    const task = await post(
      workflowRequest + '/tasks',
      doctor,
      {
        version: 0,
        taskCode: 'ASSISTANCE',
        required: true,
      },
      201,
      retry(),
    );
    const taskPath = '/tasks/' + task.body.data.taskId;
    const assignment = await post(
      workflowPath + taskPath + '/assignments',
      doctor,
      {
        staffId: nurse.staff,
        version: 0,
      },
      201,
      retry(),
    );
    await post(
      workflowPath +
        '/assignments/' +
        assignment.body.data.assignmentId +
        '/accept',
      nurse,
      {
        version: 1,
      },
      200,
      retry(),
    );
    await post(
      workflowRequest + taskPath + '/start',
      nurse,
      { version: 2 },
      200,
      retry(),
    );
    await post(
      workflowPath + taskPath + '/complete',
      nurse,
      { version: 3 },
      200,
      retry(),
    );
    await post(
      workflowRequest + '/complete',
      doctor,
      { version: 1 },
      200,
      retry(),
    );
    await post(path + '/complete', doctor, {});
    await get(path, doctor, 404);
    const cancelled = await registered(patientId);
    await post(casePath(cancelled) + '/cancel', doctor, {});
    const result = await owner.query(
      `SELECT e.status, bool_and(a.ended_at IS NOT NULL) AS team_ended, e.closed_at IS NOT NULL AS closed
        FROM hospitalflow_care.encounters e JOIN hospitalflow_care.care_team_assignments a ON a.encounter_id=e.id
        WHERE e.id=ANY($1::uuid[]) GROUP BY e.id ORDER BY e.status::text`,
      [[encounterId, cancelled]],
    );
    expect(result.rows).toEqual([
      { status: 'CANCELLED', team_ended: true, closed: true },
      { status: 'COMPLETED', team_ended: true, closed: true },
    ]);
    const patientView = await get(
      assistancePath + '/' + requestId,
      actorPatient,
    );
    expect(patientView.body.data).toMatchObject({ status: 'COMPLETED' });
  });

  it('revalidates permissions after the guard and clears subject state when the operation transaction finishes', async () => {
    const physician = await actor(hospital, 'DOCTOR', true);
    const { patientId } = await registerPatient();
    await registered(patientId, physician);
    await get(recordPath(patientId), physician);
    const reads = app.app.get(PatientReadsService);
    const read = reads.patient.bind(reads);
    const revoke = vi
      .spyOn(reads, 'patient')
      .mockImplementationOnce(async (req, record) => {
        await owner.query(
          'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1 AND revoked_at IS NULL',
          [physician.membership],
        );
        return read(req, record);
      });
    try {
      await get(recordPath(patientId), physician, 403);
      expect(revoke).toHaveBeenCalledOnce();
    } finally {
      revoke.mockRestore();
    }
    const record = await runtime.transaction(
      (tx) => tx.$queryRaw<
        { principal: string; subject: string | null; rows: number }[]
      >`
      SELECT current_user AS principal, hospitalflow_iam.auth_subject() AS subject,
        (SELECT count(*)::int FROM hospitalflow_care.patients WHERE id=${patientId}::uuid) AS rows
    `,
    );
    expect(record).toEqual([
      { principal: roles.runtime, subject: null, rows: 0 },
    ]);
  });

  it('reproduces unsupported self clinical reads, direct patient writes, identity sync and Workflow graph access', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId, encounterId, path } = await active();
    await link(patientId, person);
    await post(path + '/location', doctor, { roomId: room });
    const access = await runtime.transactionAs(
      { id: person.id, email: null },
      (tx) => tx.$queryRaw`
      SELECT
        (SELECT count(*)::int FROM hospitalflow_care.patients WHERE id=${patientId}::uuid) AS patient,
        (SELECT count(*)::int FROM hospitalflow_care.encounters WHERE id=${encounterId}::uuid) AS encounters,
        (SELECT count(*)::int FROM hospitalflow_care.encounter_locations WHERE encounter_id=${encounterId}::uuid) AS location,
        (SELECT count(*)::int FROM hospitalflow_care.care_team_assignments WHERE encounter_id=${encounterId}::uuid) AS team,
        hospitalflow_iam.has_hospital_permission(${hospital}::uuid,'workflow.task.read.assigned') AS task_permission,
        has_function_privilege(current_user,'hospitalflow_care.verify_patient(uuid,uuid)','EXECUTE') AS verify,
        has_function_privilege(current_user,'hospitalflow_care.set_patient_account(uuid,uuid,uuid,boolean)','EXECUTE') AS link,
        has_table_privilege(current_user,'hospitalflow_care.patients','UPDATE') AS patient_update,
        (SELECT count(*)::int FROM information_schema.columns
          WHERE table_schema='hospitalflow_workflow' AND table_name='service_requests' AND column_name='description') AS description
    `,
    );
    expect(access).toEqual([
      {
        patient: 1,
        encounters: 0,
        location: 0,
        team: 0,
        task_permission: false,
        verify: false,
        link: false,
        patient_update: false,
        description: 0,
      },
    ]);
    await expect(
      runtime.transactionAs(
        { id: clerk.id, email: null },
        (tx) => tx.$executeRaw`
      UPDATE hospitalflow_care.patients SET record_code='DISALLOWED' WHERE id=${patientId}::uuid
    `,
      ),
    ).rejects.toMatchObject({ code: 'P2010' });
  });

  it('upgrades a populated migration 22, preserves checksums and reads legacy assistance without changing its fingerprint', async () => {
    expect(legacy.originalVisibility).toEqual([
      {
        patient: 1,
        encounters: 0,
        location: 0,
        team: 0,
        missing_projection: true,
      },
    ]);
    expect(legacy.originalHistory).toHaveLength(22);
    expect(legacy.originalHistory.at(-1)).toEqual({
      migration_name: workflowAuthorizedReadsMigration,
      checksum:
        '5409335e2ee2492b52dcaa4a21cc108785b9ef6c6c31c45bdf5c9061762bc20c',
    });
    const deployed = await migrationHistory();
    expect(deployed).toHaveLength(33);
    expect(deployed.slice(0, 22)).toEqual(legacy.originalHistory);
    expect(deployed[22]?.migration_name).toBe(patientSelfServiceMigration);
    expect(deployed[23]?.migration_name).toBe(patientInformationMigration);
    expect(deployed[24]?.migration_name).toBe(nursingContractsMigration);
    expect(deployed[25]?.migration_name).toBe(doctorContractsMigration);
    expect(deployed[26]?.migration_name).toBe(appointmentManagementMigration);
    expect(deployed[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29]?.migration_name).toBe(ambulanceTransportMigration);
    for (const row of deployed) {
      const sql = await readFile(
        'prisma/migrations/' + row.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(sql).digest('hex')).toBe(row.checksum);
    }
    expect(
      await patientScenario(
        legacy.patientId,
        legacy.encounterId,
        legacy.requestId,
      ),
    ).toEqual(legacy.originalState);
    const repeat = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(repeat.stdout).toContain('No pending migrations');
    expect(await migrationHistory()).toEqual(deployed);

    const before = await get(progressPath(legacy.requestId), legacy.person);
    expect(before.body.data).toMatchObject({
      requestId: legacy.requestId,
      status: 'OPEN',
      description: null,
    });
    const replay = await post(
      assistancePath,
      legacy.person,
      { encounterId: legacy.encounterId },
      201,
      { key: legacy.key },
    );
    expect(replay.body.data).toEqual({ requestId: legacy.requestId });
    const conflict = await post(
      assistancePath,
      legacy.person,
      {
        encounterId: legacy.encounterId,
        description: 'Synthetic legacy change',
      },
      409,
      { key: legacy.key },
    );
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(
      await patientScenario(
        legacy.patientId,
        legacy.encounterId,
        legacy.requestId,
      ),
    ).toEqual(legacy.originalState);
  });

  it('returns all eligible current encounters, one permanent location and only active own Care responsibilities', async () => {
    const { person, patientId, encounterId, path } = legacy;
    const activeSibling = await active(patientId);
    const registeredSibling = await registered(patientId);
    const neverAdmitted = await actor(hospital, 'PATIENT');
    await link((await registerPatient()).patientId, neverAdmitted);
    expect((await get(ownEncountersPath, neverAdmitted)).body.data).toEqual([]);

    const profile = await get(patientsPath + '/me', person);
    expect(profile.body.data.patientId).toBe(patientId);
    const first = await get(
      ownEncountersPath + '?status=ACTIVE&limit=1',
      person,
    );
    const cursor = first.body.meta.pagination.nextCursor as string;
    expect(cursor).toEqual(expect.any(String));
    const next = await get(
      ownEncountersPath + '?status=ACTIVE&limit=1&cursor=' + cursor,
      person,
    );
    expect(
      new Set([first.body.data[0].encounterId, next.body.data[0].encounterId]),
    ).toEqual(new Set([encounterId, activeSibling.encounterId]));
    expect(next.body.meta.pagination.nextCursor).toBeNull();
    expect(Object.keys(first.body.data[0]).sort()).toEqual([
      'encounterId',
      'openedAt',
      'status',
      'type',
    ]);
    expect(first.body.data[0].openedAt).toMatch(/\.\d{3}Z$/);
    await get(
      ownEncountersPath + '?status=REGISTERED&limit=1&cursor=' + cursor,
      person,
      400,
    );
    expect(
      (await get(ownEncountersPath + '?status=REGISTERED', person)).body.data,
    ).toMatchObject([{ encounterId: registeredSibling, status: 'REGISTERED' }]);

    const current = await get(
      ownEncountersPath + '/' + encounterId + '/location',
      person,
    );
    expect(current.body.data).toMatchObject({
      encounterId,
      roomId: room,
      bedId: expect.any(String),
    });
    expect(Object.keys(current.body.data).sort()).toEqual([
      'bedId',
      'encounterId',
      'locationId',
      'roomId',
      'startedAt',
    ]);
    await get(
      ownEncountersPath + '/' + registeredSibling + '/location',
      person,
      404,
    );
    await post(path + '/care-team', doctor, {
      staffId: nurse.staff,
      kind: 'NURSE',
    });
    const teamPath = ownEncountersPath + '/' + encounterId + '/care-team';
    const team = await get(teamPath + '?limit=1', person);
    const teamCursor = team.body.meta.pagination.nextCursor as string;
    const teamSecond = await get(
      teamPath + '?limit=1&cursor=' + teamCursor,
      person,
    );
    expect(
      new Set([team.body.data[0].duty, teamSecond.body.data[0].duty]),
    ).toEqual(new Set(['PHYSICIAN', 'NURSE']));
    expect(Object.keys(team.body.data[0]).sort()).toEqual([
      'assignmentId',
      'duty',
      'startedAt',
    ]);
    await post(path + '/care-team/end', doctor, {
      staffId: nurse.staff,
      kind: 'NURSE',
    });
    expect((await get(teamPath, person)).body.data).toMatchObject([
      { duty: 'PHYSICIAN' },
    ]);
    await get(ownEncountersPath, person, 403, { hospital: foreign });

    await post(activeSibling.path + '/complete', doctor, {});
    await get(activeSibling.path, doctor, 404);
    const remaining = await get(ownEncountersPath, person);
    expect(remaining.body.data).toHaveLength(2);
    expect(
      remaining.body.data.every(
        (item: { encounterId: string }) =>
          item.encounterId !== activeSibling.encounterId,
      ),
    ).toBe(true);
    await get(
      ownEncountersPath + '/' + activeSibling.encounterId + '/care-team',
      person,
      404,
    );
  });

  it('keeps self-service independent from professional patients and rejects stale cursors after relinking', async () => {
    const dual = await actor(hospital, 'DOCTOR', true);
    await grant(dual.membership, 'PATIENT');
    const own = await active();
    await registered(own.patientId);
    await link(own.patientId, dual);
    const other = await registered((await registerPatient()).patientId, dual);
    const otherStillAssigned = await registered(
      (await registerPatient()).patientId,
      dual,
    );
    const page = await get(ownEncountersPath + '?limit=1', dual);
    const cursor = page.body.meta.pagination.nextCursor as string;
    expect(cursor).toEqual(expect.any(String));

    await get(casePath(other), dual);
    await get(ownEncountersPath + '/' + other + '/care-team', dual, 404);
    await get(ownEncountersPath + '/' + other + '/location', dual, 404);
    await post(casePath(other) + '/cancel', dual, {});
    await get(casePath(other), dual, 404);
    await get(ownEncountersPath, dual);

    await sync.query(links, [hospital, own.patientId, dual.profile, false]);
    await get(ownEncountersPath, dual, 404);
    await get(casePath(otherStillAssigned), dual);
    const relinked = await active();
    await link(relinked.patientId, dual);
    await get(ownEncountersPath + '?limit=1&cursor=' + cursor, dual, 400);
    expect((await get(ownEncountersPath, dual)).body.data).toMatchObject([
      { encounterId: relinked.encounterId },
    ]);
  });

  it('persists a described assistance once and exposes operational progress without staff or routing details', async () => {
    const person = await actor(hospital, 'PATIENT');
    const outside = await actor(hospital, 'PATIENT');
    const { patientId, encounterId, path } = await active();
    await link(patientId, person);
    await link((await registerPatient()).patientId, outside);
    const key = randomUUID();
    const description = '  Kërkesë sintetike për asistencë  ';
    const command = { encounterId, description };

    const [created, replay] = await Promise.all([
      post(assistancePath, person, command, 201, { key }),
      post(assistancePath, person, command, 201, { key }),
    ]);
    const requestId = created.body.data.requestId as string;
    expect(replay.body.data).toEqual({ requestId });
    const { rows: evidence } = await owner.query(
      `
      SELECT d.description, (SELECT count(*)::int FROM hospitalflow_workflow.idempotency i WHERE i.result_id=r.id) AS claims,
        event.details AS audit, outbox.payload
      FROM hospitalflow_workflow.service_requests r
      JOIN hospitalflow_workflow.patient_assistance_details d ON (d.hospital_id,d.request_id)=(r.hospital_id,r.id)
      JOIN hospitalflow_workflow.workflow_events event ON event.request_id=r.id AND event.event_type='service_requests.created'
      JOIN hospitalflow_workflow.outbox outbox ON outbox.event_id=event.id
      WHERE r.id=$1
    `,
      [requestId],
    );
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({
      description,
      claims: 1,
      payload: { requestId, resourceId: requestId },
    });
    expect(
      JSON.stringify({
        audit: evidence[0].audit,
        payload: evidence[0].payload,
      }),
    ).not.toContain(description.trim());
    for (const changed of ['Changed description', undefined]) {
      const conflict = await post(
        assistancePath,
        person,
        { encounterId, description: changed },
        409,
        { key },
      );
      expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
      expect(conflict.text).not.toContain(description.trim());
    }
    await post(
      workflowPath + '/requests',
      person,
      {
        category: 'PATIENT_ASSISTANCE',
        patientId,
        encounterId,
      },
      409,
      { key },
    );

    const progress = async () =>
      (await get(progressPath(requestId), person)).body.data;
    expect(await progress()).toMatchObject({
      description,
      encounterId,
      status: 'OPEN',
      tasks: { pending: 0, completed: 0 },
      verifications: { pending: 0, approved: 0, rejected: 0, voided: 0 },
      escalations: { open: 0, resolved: 0 },
    });
    expect(
      (await get(assistancePath + '/' + requestId, person)).body.data,
    ).not.toHaveProperty('description');
    await get(progressPath(requestId), outside, 404);
    await get(progressPath(requestId), doctor, 404);
    const parent = workflowPath + '/requests/' + requestId;
    const fresh = () => ({ key: randomUUID() });
    await post(path + '/care-team', doctor, {
      staffId: nurse.staff,
      kind: 'NURSE',
    });
    const task = await post(
      parent + '/tasks',
      doctor,
      {
        version: 0,
        taskCode: 'SELF_SERVICE_ASSISTANCE',
        requiresVerification: true,
      },
      201,
      fresh(),
    );
    const taskId = task.body.data.taskId as string;
    const taskPath = workflowPath + '/tasks/' + taskId;
    expect((await progress()).tasks.pending).toBe(1);

    const assignment = await post(
      taskPath + '/assignments',
      doctor,
      { version: 0, staffId: nurse.staff },
      201,
      fresh(),
    );
    expect((await progress()).tasks.assigned).toBe(1);
    const assignmentId = assignment.body.data.assignmentId as string;
    await post(
      workflowPath + '/assignments/' + assignmentId + '/accept',
      nurse,
      { version: 1 },
      200,
      fresh(),
    );
    expect((await progress()).tasks.accepted).toBe(1);
    await post(
      parent + '/tasks/' + taskId + '/start',
      nurse,
      { version: 2 },
      200,
      fresh(),
    );
    expect((await progress()).tasks.inProgress).toBe(1);

    const escalation = await post(
      taskPath + '/escalations',
      doctor,
      {
        version: 3,
        destinationDepartmentId: department,
        reason: 'ASSISTANCE',
      },
      200,
      fresh(),
    );
    expect((await progress()).escalations).toEqual({ open: 1, resolved: 0 });
    await post(
      workflowPath +
        '/escalations/' +
        escalation.body.data.escalationId +
        '/resolve',
      doctor,
      { version: 4 },
      200,
      fresh(),
    );
    expect((await progress()).escalations).toEqual({ open: 0, resolved: 1 });

    await post(taskPath + '/submit', nurse, { version: 5 }, 200, fresh());
    expect(await progress()).toMatchObject({
      status: 'OPEN',
      tasks: { pendingVerification: 1, completed: 0 },
      verifications: { pending: 1, approved: 0 },
    });
    await post(
      taskPath + '/verification/reject',
      doctor,
      { version: 6 },
      200,
      fresh(),
    );
    expect(await progress()).toMatchObject({
      tasks: { inProgress: 1 },
      verifications: { pending: 0, rejected: 1 },
    });
    await post(taskPath + '/submit', nurse, { version: 7 }, 200, fresh());
    await post(
      taskPath + '/verification/approve',
      doctor,
      { version: 8 },
      200,
      fresh(),
    );
    expect(await progress()).toMatchObject({
      status: 'OPEN',
      tasks: { verified: 1, completed: 0 },
      verifications: { pending: 0, approved: 1, rejected: 1 },
    });
    await post(taskPath + '/complete', nurse, { version: 9 }, 200, fresh());
    expect(await progress()).toMatchObject({
      status: 'OPEN',
      tasks: { completed: 1 },
    });
    await post(parent + '/complete', doctor, { version: 1 }, 200, fresh());
    const final = await progress();
    expect(final).toMatchObject({
      status: 'COMPLETED',
      description,
      tasks: { completed: 1 },
    });
    for (const privateValue of [
      taskId,
      assignmentId,
      nurse.staff,
      doctor.membership,
      department,
      'SELF_SERVICE_ASSISTANCE',
    ]) {
      expect(JSON.stringify(final)).not.toContain(privateValue);
    }
    await sync.query(links, [hospital, patientId, person.profile, false]);
    await get(progressPath(requestId), person, 404);
  });

  it('rolls back the request, claim, audit and outbox if description persistence fails', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId, encounterId } = await active();
    await link(patientId, person);
    const key = randomUUID();
    const description = 'Synthetic rollback text';
    await owner.query(`
      CREATE FUNCTION hospitalflow_workflow.test_assistance_detail_failure() RETURNS trigger
      LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
      BEGIN RAISE EXCEPTION 'Synthetic storage fault' USING ERRCODE='23514'; END;
      $$;
      CREATE TRIGGER test_assistance_detail_failure BEFORE INSERT
      ON hospitalflow_workflow.patient_assistance_details FOR EACH ROW
      EXECUTE FUNCTION hospitalflow_workflow.test_assistance_detail_failure();
    `);
    try {
      const failed = await call('post', assistancePath, person, { key })
        .send({ encounterId, description })
        .expect(500);
      expect(failed.body.error.code).toEqual(expect.any(String));
      expect(failed.text).not.toMatch(
        /Synthetic (storage fault|rollback text)|patient_assistance_details/i,
      );
      const { rows } = await owner.query(
        `
        SELECT
          (SELECT count(*)::int FROM hospitalflow_workflow.service_requests WHERE encounter_id=$1) AS requests,
          (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE actor_auth_user_id=$2) AS audit,
          (SELECT count(*)::int FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id
           WHERE e.actor_auth_user_id=$2) AS outbox,
          (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$3) AS claims
      `,
        [encounterId, person.id, key],
      );
      expect(rows).toEqual([{ requests: 0, audit: 0, outbox: 0, claims: 0 }]);
    } finally {
      await owner.query(`
        DROP TRIGGER test_assistance_detail_failure ON hospitalflow_workflow.patient_assistance_details;
        DROP FUNCTION hospitalflow_workflow.test_assistance_detail_failure();
      `);
    }
    await post(assistancePath, person, { encounterId, description }, 201, {
      key,
    });
  });

  it('revalidates the self link after the HTTP guard and independently denies disabled profiles, memberships and permissions', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await active();
    await link(patientId, person);
    await get(ownEncountersPath, person);

    const reads = app.app.get(PatientReadsService);
    const read = reads.ownEncounters.bind(reads);
    const revokeAfterGuard = vi
      .spyOn(reads, 'ownEncounters')
      .mockImplementationOnce(async (req, query) => {
        await sync.query(links, [hospital, patientId, person.profile, false]);
        return read(req, query);
      });
    try {
      await get(ownEncountersPath, person, 404);
      expect(revokeAfterGuard).toHaveBeenCalledOnce();
    } finally {
      revokeAfterGuard.mockRestore();
    }

    for (const [sql, field] of [
      [
        "UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1",
        'profile',
      ],
      [
        "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
        'membership',
      ],
      [
        'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1 AND revoked_at IS NULL',
        'membership',
      ],
    ] as const) {
      const other = await actor(hospital, 'PATIENT');
      await link((await active()).patientId, other);
      await get(ownEncountersPath, other);
      await owner.query(sql, [other[field]]);
      await get(ownEncountersPath, other, 403);
    }

    expect(
      await runtime.transaction(
        (tx) => tx.$queryRaw`
      SELECT hospitalflow_iam.auth_subject() AS subject, current_user AS principal
    `,
      ),
    ).toEqual([{ subject: null, principal: roles.runtime }]);
  });

  it('orders a concurrent link revocation before a waiting self read and rejects a fixed stale snapshot', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId, encounterId } = await active();
    await link(patientId, person);
    const stale = await fixture.connect(roles.runtime);
    const revoker = await fixture.connect(roles.sync);
    const [{ pid }] = (
      await revoker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
    ).rows;
    await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await stale.query(
      "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
      [person.id],
    );
    expect(
      (
        await stale.query(
          'SELECT id FROM hospitalflow_care.patients WHERE id=$1',
          [patientId],
        )
      ).rows,
    ).toEqual([{ id: patientId }]);

    await revoker.query('BEGIN');
    await revoker.query(links, [hospital, patientId, person.profile, false]);
    const pending = get(
      ownEncountersPath + '/' + encounterId + '/care-team',
      person,
      404,
    ).then(
      (response) => ({ response }),
      (error: unknown) => ({ error }),
    );
    try {
      await expect
        .poll(
          async () =>
            (
              await owner.query<{ blocked: boolean }>(
                `
        SELECT EXISTS (SELECT 1 FROM pg_stat_activity
          WHERE usename=$1 AND $2::integer=ANY(pg_blocking_pids(pid))) AS blocked
      `,
                [roles.runtime, pid],
              )
            ).rows[0].blocked,
        )
        .toBe(true);
      await revoker.query('COMMIT');
      expect(await pending).toMatchObject({ response: { status: 404 } });
      await expect(
        stale.query(
          'SELECT * FROM hospitalflow_care.read_own_encounters($1,$2,NULL,NULL,NULL,2)',
          [hospital, patientId],
        ),
      ).rejects.toMatchObject({ code: '40001' });
    } finally {
      await revoker.query('ROLLBACK');
      await pending;
      await stale.query('ROLLBACK');
    }
  });

  it('upgrades the populated migration 23 without inventing contact values or changing the Care and Workflow record', async () => {
    const deployed = await migrationHistory();
    expect(deployed.slice(0, 23)).toEqual(historyBefore24);
    expect(historyBefore24[22]).toEqual({
      migration_name: patientSelfServiceMigration,
      checksum: '04110791a11024f13fc5f4d0cb9f6e0ed37bdcba055341e9319e88a21023a9ed',
    });
    expect(deployed[23]?.migration_name).toBe(patientInformationMigration);
    expect(deployed[24]?.migration_name).toBe(nursingContractsMigration);
    expect(deployed[25]?.migration_name).toBe(doctorContractsMigration);
    expect(deployed[26]?.migration_name).toBe(appointmentManagementMigration);
    expect(deployed[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29]?.migration_name).toBe(ambulanceTransportMigration);
    expect(await patientScenario(legacy.patientId, legacy.encounterId, legacy.requestId))
      .toEqual(legacy.originalState);
    expect((await get(contactPath, legacy.person)).body.data).toEqual({
      telephone: null, email: null, version: 0,
    });
    expect((await owner.query('SELECT count(*)::int AS count FROM hospitalflow_care.patient_contacts WHERE patient_id=$1',
      [legacy.patientId])).rows).toEqual([{ count: 0 }]);
  });

  it('manages own optional contact fields and audits only actual changed names and the trusted actor', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);

    const snapshot = async () => (await owner.query(
      'SELECT (SELECT to_jsonb(p) FROM hospitalflow_care.patients p WHERE p.id=$1) AS patient, ' +
      '(SELECT to_jsonb(a) FROM hospitalflow_iam.application_profiles a WHERE a.id=$2) AS profile, ' +
      '(SELECT to_jsonb(l) FROM hospitalflow_care.patient_account_links l WHERE l.patient_id=$1) AS link, ' +
      '(SELECT count(*)::int FROM hospitalflow_workflow.outbox) AS outbox',
      [patientId, person.profile],
    )).rows;
    const initial = await snapshot();
    const telephone = '+49234567890';
    const email = 'synth.contact+test@example.test';
    expect((await get(contactPath, person)).body.data).toEqual({
      telephone: null, email: null, version: 0,
    });
    expect((await patchContact(person, { expectedVersion: 0, telephone })).body.data)
      .toEqual({ telephone, email: null, version: 1 });
    expect((await patchContact(person, { expectedVersion: 1, email })).body.data)
      .toEqual({ telephone, email, version: 2 });
    const stale = await patchContact(person, { expectedVersion: 1, email: null }, 409);
    expect(stale.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect((await get(contactPath, person)).body.data).toEqual({ telephone, email, version: 2 });
    expect((await patchContact(person, { expectedVersion: 2, telephone: null })).body.data)
      .toEqual({ telephone: null, email, version: 3 });
    expect((await patchContact(person, { expectedVersion: 3, email: null })).body.data)
      .toEqual({ telephone: null, email: null, version: 4 });
    expect((await patchContact(person, { expectedVersion: 4, email: null })).body.data)
      .toEqual({ telephone: null, email: null, version: 4 });

    expect(await snapshot()).toEqual(initial);
    const audit = await owner.query(
      "SELECT actor_auth_user_id, details FROM hospitalflow_care.care_events " +
      "WHERE hospital_id=$1 AND entity='patients' AND entity_id=$2 " +
      "AND details->>'operation'='patient.contact.update.self' ORDER BY (details->>'version')::int",
      [hospital, patientId],
    );
    expect(audit.rows).toEqual(['telephone', 'email', 'telephone', 'email'].map(
      (field, index) => ({
        actor_auth_user_id: person.id,
        details: {
          operation: 'patient.contact.update.self',
          membership_id: person.membership,
          version: index + 1,
          changed_fields: [field],
          transaction: expect.stringMatching(/^\d+$/),
        },
      }),
    ));
  });

  it('serializes competing contact updates for both a first insert and an existing revision', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    const locker = await fixture.connect(roles.runtime);
    const firstAddress = 'winner@example.test';
    await beginRawIdentity(locker, person);
    let waiting: Promise<Response> | undefined;
    try {
      expect((await locker.query(rawUpdateContact, [hospital, patientId, 0, false, null, true, firstAddress])).rows)
        .toEqual([{ telephone: null, email: firstAddress, version: 1 }]);
      waiting = Promise.resolve(patchContact(person, { expectedVersion: 0, telephone: '+49234567890' }, 409));
      void waiting.catch(() => undefined);
      await waitForRuntimeBlockedBy(locker);
      await locker.query('COMMIT');
      expect((await waiting).body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    } finally {
      await locker.query('ROLLBACK');
      await waiting?.catch(() => undefined);
    }

    const two = await Promise.all([
      call('patch', contactPath, person).send({ expectedVersion: 1, email: 'first@example.test' }),
      call('patch', contactPath, person).send({ expectedVersion: 1, email: 'second@example.test' }),
    ]);
    expect(two.map(({ status }) => status).sort((left, right) => left - right)).toEqual([200, 409]);
    for (const response of two) documented('patch', contactPath)(response);
    expect(two.find(({ status }) => status === 409)?.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect((await get(contactPath, person)).body.data)
      .toEqual(two.find(({ status }) => status === 200)?.body.data);
    expect((await owner.query(
      "SELECT array_agg((details->>'version')::int ORDER BY (details->>'version')::int) AS versions " +
      "FROM hospitalflow_care.care_events WHERE entity_id=$1 AND details->>'operation'='patient.contact.update.self'",
      [patientId],
    )).rows).toEqual([{ versions: [1, 2] }]);
  });

  it('rolls back contact state if the required Care audit insert fails', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    const original = { telephone: '+49234567890', email: null, version: 1 };
    await patchContact(person, { expectedVersion: 0, telephone: original.telephone });
    await owner.query('CREATE FUNCTION hospitalflow_care.test_contact_audit_failure() RETURNS trigger ' +
      "LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$ BEGIN IF NEW.details->>'operation'='patient.contact.update.self' " +
      "THEN RAISE EXCEPTION 'Synthetic audit failure.' USING ERRCODE='23514'; END IF; RETURN NEW; END; $$");
    await owner.query('CREATE TRIGGER test_contact_audit_failure BEFORE INSERT ON hospitalflow_care.care_events ' +
      'FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.test_contact_audit_failure()');
    try {
      await patchContact(person, { expectedVersion: 1, email: 'retry@example.test' }, 409);
      expect((await get(contactPath, person)).body.data).toEqual(original);
      expect((await owner.query(
        "SELECT count(*)::int AS count FROM hospitalflow_care.care_events WHERE entity_id=$1 AND details->>'operation'='patient.contact.update.self'",
        [patientId],
      )).rows).toEqual([{ count: 1 }]);
    } finally {
      await owner.query('DROP TRIGGER test_contact_audit_failure ON hospitalflow_care.care_events');
      await owner.query('DROP FUNCTION hospitalflow_care.test_contact_audit_failure()');
    }
    expect((await patchContact(person, { expectedVersion: 1, email: 'retry@example.test' })).body.data)
      .toEqual({ ...original, email: 'retry@example.test', version: 2 });
  });

  it('enforces the contact allowlist and value checks when the restricted SQL routine is called directly', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    const client = await fixture.connect(roles.runtime);
    for (const args of [
      [0, false, null, false, null],
      [0, true, '+0123456', false, null],
      [0, false, '+49234567890', true, null],
      [0, false, null, true, 'bad@domain-.test'],
      [0, false, null, true, 'a'.repeat(65) + '@example.test'],
      [0, false, null, true, 'synth@example.test\n'],
      [null, true, null, false, null],
    ]) {
      await beginRawIdentity(client, person);
      try {
        await expect(client.query(rawUpdateContact, [hospital, patientId, ...args]))
          .rejects.toMatchObject({ code: '22023' });
      } finally {
        await client.query('ROLLBACK');
      }
    }
    expect((await get(contactPath, person)).body.data).toEqual({ telephone: null, email: null, version: 0 });
    expect((await client.query('SELECT hospitalflow_iam.auth_subject() AS subject')).rows)
      .toEqual([{ subject: null }]);
  });

  it('projects only own administrative history for open, completed and cancelled encounters', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    const empty = await get(historyPath, person);
    expect(empty.body.data).toEqual([]);
    expect(empty.body.meta.pagination.nextCursor).toBeNull();
    const current = await active(patientId);
    const completed = await active(patientId);
    const cancelled = await registered(patientId);
    const other = await active();
    await post(completed.path + '/complete', doctor, {});
    await post(casePath(cancelled) + '/cancel', doctor, {});
    await get(completed.path, doctor, 404);
    await get(casePath(cancelled) + '/care-team?scope=history', doctor, 404);

    const actual = (await get(historyPath, person)).body.data as {
      encounterId: string;
      openedAt: string;
      activationRecordedAt: string | null;
      closedAt: string | null;
      status: string;
      type: string;
    }[];
    expect(actual).toHaveLength(3);
    expect(actual.map((row) => row.encounterId)).not.toContain(other.encounterId);
    const byStatus = Object.fromEntries(actual.map((row) => [row.status, row]));
    const evidence = await owner.query<{
      id: string; opened_at: Date; closed_at: Date | null; recorded: Date | null;
    }>(
      "SELECT e.id,e.opened_at,e.closed_at,(SELECT min(a.created_at) FROM hospitalflow_care.care_events a " +
      "WHERE a.hospital_id=e.hospital_id AND a.entity_id=e.id AND a.entity='encounters' " +
      "AND a.details->>'previous_status'='REGISTERED' AND a.details->>'current_status'='ACTIVE') AS recorded " +
      "FROM hospitalflow_care.encounters e WHERE e.patient_id=$1",
      [patientId],
    );
    expect(byStatus.ACTIVE.encounterId).toBe(current.encounterId);
    expect(byStatus.COMPLETED.encounterId).toBe(completed.encounterId);
    expect(byStatus.COMPLETED.activationRecordedAt).toMatch(/\.\d{3}Z$/);
    expect(byStatus.CANCELLED.encounterId).toBe(cancelled);
    expect(byStatus.CANCELLED.activationRecordedAt).toBeNull();
    for (const row of actual) {
      const expected = evidence.rows.find(({ id }) => id === row.encounterId);
      expect(row).toEqual({
        encounterId: expected?.id,
        type: 'INPATIENT',
        status: row.status,
        openedAt: expected?.opened_at.toISOString(),
        activationRecordedAt: expected?.recorded?.toISOString() ?? null,
        closedAt: expected?.closed_at?.toISOString() ?? null,
      });
    }
    expect((await get(historyPath + '?status=COMPLETED', person)).body.data)
      .toEqual([byStatus.COMPLETED]);
    expect((await get(historyPath + '?status=CANCELLED', person)).body.data)
      .toEqual([byStatus.CANCELLED]);
    expect((await get(ownEncountersPath, person)).body.data)
      .toEqual([{ encounterId: current.encounterId, type: 'INPATIENT', status: 'ACTIVE', openedAt: byStatus.ACTIVE.openedAt }]);
  });

  it('paginates equal UTC timestamps without duplicates and rejects a cursor across status or link changes', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    const prefix = 'HISTORY-' + ++nextCode + '-';
    const openedAt = '2024-10-27T02:30:00.444+02:00';
    const closedAt = '2024-10-27T02:30:00.555+01:00';
    const inserted = await owner.query<{ id: string }>(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type,opened_at) " +
      "SELECT $1,$2,$3,$4 || seq,'OUTPATIENT',$5 FROM generate_series(1,103) seq RETURNING id",
      [hospital, patientId, clerk.staff, prefix, openedAt],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='CANCELLED',closed_at=$2 WHERE hospital_id=$1 AND patient_id=$3",
      [hospital, closedAt, patientId],
    );
    const initial = await get(historyPath + '?status=CANCELLED&limit=100', person);
    const cursor = initial.body.meta.pagination.nextCursor as string;
    expect(typeof cursor).toBe('string');
    const tail = await get(historyPath + '?status=CANCELLED&limit=100&cursor=' + cursor, person);
    const first = initial.body.data as { encounterId: string; openedAt: string; closedAt: string }[];
    const last = tail.body.data as typeof first;
    expect(first).toHaveLength(100);
    expect(last).toHaveLength(3);
    expect(tail.body.meta.pagination.nextCursor).toBeNull();
    const actual = [...first, ...last];
    expect(actual.map(({ encounterId }) => encounterId)).toEqual(
      inserted.rows.map(({ id }) => id).sort((left, right) => right.localeCompare(left, 'en')),
    );
    expect(new Set(actual.map((row) => row.openedAt))).toEqual(new Set(['2024-10-27T00:30:00.444Z']));
    expect(new Set(actual.map((row) => row.closedAt))).toEqual(new Set(['2024-10-27T01:30:00.555Z']));
    expect((await get(historyPath + '?status=COMPLETED&cursor=' + cursor, person, 400)).body.error.code)
      .toBe('CURSOR_INVALID');
    await get(historyPath + '?limit=101', person, 400);

    await sync.query(links, [hospital, patientId, person.profile, false]);
    await get(historyPath + '?status=CANCELLED&cursor=' + cursor, person, 404);
    await sync.query(links, [hospital, patientId, person.profile, true]);
    expect((await get(historyPath + '?status=CANCELLED&cursor=' + cursor, person, 400)).body.error.code)
      .toBe('CURSOR_INVALID');
    const newPage = await get(historyPath + '?status=CANCELLED&limit=1', person);
    const newCursor = newPage.body.meta.pagination.nextCursor as string;
    const other = (await registerPatient()).patientId;
    await sync.query(links, [hospital, patientId, person.profile, false]);
    await link(other, person);
    expect((await get(historyPath + '?status=CANCELLED&cursor=' + newCursor, person, 400)).body.error.code)
      .toBe('CURSOR_INVALID');
    expect((await get(historyPath, person)).body.data).toEqual([]);
  });

  it('preserves dual-context separation and blocks another patient and another hospital in both SQL projections', async () => {
    const dual = await actor(hospital, 'DOCTOR', true);
    const { patientId } = await registerPatient();
    await link(patientId, dual);
    const own = await registered(patientId);
    const other = (await registerPatient()).patientId;
    const assigned = await registered(other, dual);
    await get(casePath(assigned), dual);
    await get(contactPath, dual, 403);
    await get(historyPath, dual, 403);
    await grant(dual.membership, 'PATIENT');
    await get(contactPath, dual);
    expect((await get(historyPath, dual)).body.data.map((row: { encounterId: string }) => row.encounterId))
      .toEqual([own]);
    await get(contactPath, dual, 403, { hospital: foreign });
    await get(historyPath, dual, 403, { hospital: foreign });

    const crossMembership = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [foreign, dual.profile],
    );
    await grant(crossMembership, 'PATIENT');
    await get(contactPath, dual, 404, { hospital: foreign });
    await get(historyPath, dual, 404, { hospital: foreign });
    const client = await fixture.connect(roles.runtime);
    const denied = { code: '42501' };
    for (const [sql, args] of [
      [rawContact, [hospital, other]],
      [rawUpdateContact, [hospital, other, 0, true, '+49234567890', false, null]],
      [rawHistory, [hospital, other, null, null, null, 2]],
      [rawContact, [foreign, patientId]],
      [rawHistory, [foreign, patientId, null, null, null, 2]],
    ] as const) {
      await beginRawIdentity(client, dual);
      try {
        await expect(client.query(sql, [...args])).rejects.toMatchObject(denied);
      } finally {
        await client.query('ROLLBACK');
      }
    }
  });

  it('bounds low-level history reads and rejects unsupported states and incomplete positions', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    const client = await fixture.connect(roles.runtime);
    for (const [status, beforeAt, beforeId, limit] of [
      ['DISCHARGED', null, null, 2],
      [null, null, null, 102],
      [null, null, null, null],
      [null, 'infinity', randomUUID(), 2],
      [null, null, randomUUID(), 2],
    ]) {
      await beginRawIdentity(client, person);
      try {
        await expect(client.query(rawHistory, [hospital, patientId, status, beforeAt, beforeId, limit]))
          .rejects.toMatchObject({ code: '22023' });
      } finally {
        await client.query('ROLLBACK');
      }
    }
  });

  it('denies revoked links, disabled profiles and authorization revoked after the HTTP guard', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    await patchContact(person, { expectedVersion: 0, email: 'original@example.test' });

    const service = app.app.get(PatientService);
    const update = service.updateOwnContact.bind(service);
    const revokeAfterGuard = vi.spyOn(service, 'updateOwnContact').mockImplementationOnce(
      async (req, body) => {
        await sync.query(links, [hospital, patientId, person.profile, false]);
        return update(req, body);
      },
    );
    try {
      await patchContact(person, { expectedVersion: 1, email: 'rejected@example.test' }, 404);
      expect(revokeAfterGuard).toHaveBeenCalledOnce();
    } finally {
      revokeAfterGuard.mockRestore();
    }
    await get(contactPath, person, 404);
    await get(historyPath, person, 404);
    await sync.query(links, [hospital, patientId, person.profile, true]);
    expect((await get(contactPath, person)).body.data)
      .toEqual({ telephone: null, email: 'original@example.test', version: 1 });

    await owner.query("UPDATE hospitalflow_iam.application_profiles SET status='DISABLED' WHERE id=$1", [person.profile]);
    expect((await get(contactPath, person, 403)).body.error.code).toBe('APPLICATION_PROFILE_DISABLED');
    expect((await get(historyPath, person, 403)).body.error.code).toBe('APPLICATION_PROFILE_DISABLED');
    await patchContact(person, { expectedVersion: 1, email: null }, 403);
  });

  it('rechecks a pending permission revocation while a native contact update waits for the grant', async () => {
    const person = await actor(hospital, 'PATIENT');
    const { patientId } = await registerPatient();
    await link(patientId, person);
    const client = await fixture.connect(roles.runtime);
    const revoker = await fixture.connect(roles.migration);
    await beginRawIdentity(client, person);
    await revoker.query('BEGIN');
    await revoker.query(
      'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1',
      [person.membership],
    );
    const attempted = client.query(rawUpdateContact, [hospital, patientId, 0, true, '+49234567890', false, null])
      .then(() => undefined, (error: unknown) => error);
    try {
      await waitForRuntimeBlockedBy(revoker);
      await revoker.query('COMMIT');
      expect(await attempted).toMatchObject({ code: '42501' });
    } finally {
      await revoker.query('ROLLBACK');
      await attempted;
      await client.query('ROLLBACK');
    }
    expect((await owner.query('SELECT version FROM hospitalflow_care.patient_contacts WHERE patient_id=$1', [patientId])).rows)
      .toEqual([]);
    await get(contactPath, person, 403);
    await get(historyPath, person, 403);
  });

  it('grants only the two Patient permissions and four definer operations with no table or helper execution grants', async () => {
    const principals = [roles.runtime, roles.sync, roles.notificationWorker, roles.anon, roles.authenticated, roles.outsider];
    const signatures = [
      'hospitalflow_care.read_own_patient_contact(uuid,uuid)',
      'hospitalflow_care.update_own_patient_contact(uuid,uuid,integer,boolean,text,boolean,text)',
      'hospitalflow_care.own_encounter_history_cursor_binding(uuid,uuid)',
      'hospitalflow_care.read_own_encounter_history(uuid,uuid,text,timestamptz,uuid,integer)',
      'hospitalflow_care.valid_patient_contact_email(text)',
      'hospitalflow_care.require_patient_information_permission(uuid,uuid,text)',
    ];
    const mapping = await owner.query(
      'SELECT p.code,r.code AS role,r.scope FROM hospitalflow_iam.permissions p ' +
      'JOIN hospitalflow_iam.role_permissions rp ON rp.permission_id=p.id ' +
      'JOIN hospitalflow_iam.roles r ON r.id=rp.role_id WHERE p.code=ANY($1) ORDER BY p.code',
      [['encounter.history.read.self', 'patient.contact.manage.self']],
    );
    expect(mapping.rows).toEqual([
      { code: 'encounter.history.read.self', role: 'PATIENT', scope: 'HOSPITAL' },
      { code: 'patient.contact.manage.self', role: 'PATIENT', scope: 'HOSPITAL' },
    ]);
    const grants = await owner.query(
      "SELECT s.signature,p.proowner::regrole::text AS owner,p.prosecdef AS definer,p.proconfig AS config, " +
      "ARRAY(SELECT grantee FROM unnest($2::text[]) q(grantee) WHERE has_function_privilege(grantee,p.oid,'EXECUTE')) AS executors, " +
      "EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS public " +
      "FROM unnest($1::text[]) WITH ORDINALITY AS s(signature,position) " +
      "JOIN pg_proc p ON p.oid=to_regprocedure(s.signature) ORDER BY s.position",
      [signatures, principals],
    );
    expect(grants.rows).toEqual(signatures.map((signature, idx) => ({
      signature, owner: roles.migration, config: ['search_path=pg_catalog, pg_temp'],
      executors: idx < 4 ? [roles.runtime] : [], definer: idx < 4, public: false,
    })));
    const relation = await owner.query(
      "SELECT c.relrowsecurity AS rls,p.polpermissive AS permissive,p.polcmd::text AS command," +
      "pg_get_expr(p.polqual,c.oid) AS using,pg_get_expr(p.polwithcheck,c.oid) AS check," +
      "ARRAY(SELECT grantee FROM unnest($1::text[]) q(grantee) " +
      "WHERE has_any_column_privilege(grantee,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') " +
      "OR has_table_privilege(grantee,c.oid,'DELETE,TRUNCATE,TRIGGER')) AS access " +
      "FROM pg_class c JOIN pg_policy p ON p.polrelid=c.oid WHERE c.oid='hospitalflow_care.patient_contacts'::regclass",
      [principals],
    );
    expect(relation.rows).toEqual([{ rls: true, permissive: false, command: '*', using: 'false', check: 'false', access: [] }]);
    const raw = await fixture.connect(roles.runtime);
    for (const statement of [
      'SELECT telephone,email FROM hospitalflow_care.patient_contacts',
      'UPDATE hospitalflow_care.patient_contacts SET telephone=NULL',
      "SELECT hospitalflow_care.valid_patient_contact_email('test@example.test')",
    ]) await expect(raw.query(statement)).rejects.toMatchObject({ code: '42501' });
    for (const role of [roles.sync, roles.notificationWorker]) {
      const client = await fixture.connect(role);
      await expect(client.query(rawContact, [hospital, legacy.patientId]))
        .rejects.toMatchObject({ code: '42501' });
    }
  });

  it('installs only the five restricted runtime entry points and keeps request descriptions private', async () => {
    const signatures = [
      'hospitalflow_care.read_own_encounters(uuid,uuid,text,timestamptz,uuid,integer)',
      'hospitalflow_care.read_own_encounter_location(uuid,uuid,uuid)',
      'hospitalflow_care.read_own_care_team(uuid,uuid,uuid,timestamptz,uuid,integer)',
      'hospitalflow_workflow.create_patient_assistance(uuid,uuid,uuid,text,uuid)',
      'hospitalflow_workflow.read_own_patient_request_progress(uuid,uuid,uuid)',
    ];
    const grants = await owner.query(
      `
      SELECT s.signature, p.prosecdef AS definer, p.proconfig AS config, pg_get_userbyid(p.proowner) AS owner,
        has_function_privilege($2,p.oid,'EXECUTE') AS runtime,
        has_function_privilege($3,p.oid,'EXECUTE') AS sync,
        has_function_privilege($4,p.oid,'EXECUTE') AS worker,
        has_function_privilege($5,p.oid,'EXECUTE') AS anon,
        has_function_privilege($6,p.oid,'EXECUTE') AS authenticated,
        EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public
      FROM unnest($1::text[]) AS s(signature)
      JOIN pg_proc p ON p.oid=to_regprocedure(s.signature)
    `,
      [
        signatures,
        roles.runtime,
        roles.sync,
        roles.notificationWorker,
        roles.anon,
        roles.authenticated,
      ],
    );
    expect(grants.rows).toEqual(
      signatures.map((signature) => ({
        signature,
        definer: true,
        config: ['search_path=pg_catalog, pg_temp'],
        owner: roles.migration,
        runtime: true,
        sync: false,
        worker: false,
        anon: false,
        authenticated: false,
        public: false,
      })),
    );
    const privateNames = [
      'hospitalflow_care.require_self_service_patient(uuid,uuid)',
      'hospitalflow_care.check_self_service_page(timestamptz,uuid,integer)',
      'hospitalflow_workflow.create_request_internal(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text)',
      'hospitalflow_workflow.valid_patient_assistance_description(text)',
    ];
    expect(
      (
        await owner.query(
          `
      SELECT signature, has_function_privilege($2,to_regprocedure(signature),'EXECUTE') AS granted
      FROM unnest($1::text[]) AS signature
    `,
          [privateNames, roles.runtime],
        )
      ).rows,
    ).toEqual(privateNames.map((signature) => ({ signature, granted: false })));
    const raw = await fixture.connect(roles.runtime);
    await expect(
      raw.query(
        'SELECT description FROM hospitalflow_workflow.patient_assistance_details LIMIT 1',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      raw.query(
        'SELECT * FROM hospitalflow_care.read_own_encounters($1,$2,NULL,NULL,NULL,2)',
        [hospital, legacy.patientId],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await raw.query('BEGIN');
    try {
      await raw.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [legacy.person.id],
      );
      await expect(
        raw.query(
          'SELECT * FROM hospitalflow_care.read_own_encounters($1,$2,NULL,NULL,NULL,102)',
          [hospital, legacy.patientId],
        ),
      ).rejects.toMatchObject({ code: '22023' });
    } finally {
      await raw.query('ROLLBACK');
    }
  });
});
