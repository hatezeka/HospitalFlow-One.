import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import { buildOpenApiDocument } from '../../src/http/openapi-document.js';
import { NursingReadsService } from '../../src/modules/nursing/nursing-reads.service.js';
import { nursingPath } from '../../src/modules/nursing/nursing-contracts.js';
import {
  encountersPath,
  patientsPath,
} from '../../src/modules/patient-management/patient-contracts.js';
import { workflowPath } from '../../src/modules/workflow/workflow-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  doctorContractsMigration,
  appointmentManagementMigration,
  cleaningManagementMigration,
  ambulanceManagementMigration,
  ambulanceTransportMigration,
  nursingContractsMigration,
  patientInformationMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = {
  subject: string;
  profileId: string;
  membershipId: string;
  staffId: string;
};

const description = 'Synthetic assistance at the bedside';

describe('Nurse Management against isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let restricted: Client;
  let sync: Client;
  let hospital: string;
  let department: string;
  let doctor: Actor;
  let headNurse: Actor;
  let nurse: Actor;
  let otherNurse: Actor;
  let patientActor: Actor;
  let sequence = 0;

  async function id(sql: string, params: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, params)).rows[0].id;
  }

  async function actor(
    role: string,
    h = hospital,
    withStaff = true,
  ): Promise<Actor> {
    const subject = randomUUID();
    const profileId = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic') RETURNING id",
      [subject],
    );
    const membershipId = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profileId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL'",
      [membershipId, role],
    );
    const staffId = withStaff
      ? await id(
          'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
          [h, membershipId, 'STAFF-' + ++sequence],
        )
      : '';
    return { subject, profileId, membershipId, staffId };
  }

  async function native<T extends Record<string, unknown>>(
    identity: Actor,
    sql: string,
    params: unknown[],
    client = restricted,
  ) {
    await client.query('BEGIN');
    try {
      await client.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [identity.subject],
      );
      const result = await client.query<T>(sql, params);
      await client.query('COMMIT');
      return result.rows;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }

  async function nativeId(identity: Actor, sql: string, params: unknown[]) {
    return (await native<{ id: string }>(identity, sql, params))[0].id;
  }

  async function scenario(
    assigned = nurse,
    patient = patientActor,
    physician = doctor,
    allocateTask = true,
  ) {
    const patientId = await id(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [hospital, 'PAT-' + ++sequence],
    );
    await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)', [
      hospital,
      patientId,
    ]);
    await sync.query(
      'SELECT hospitalflow_care.set_patient_account($1,$2,$3,true)',
      [hospital, patientId, patient.profileId],
    );
    const encounterId = await id(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'OUTPATIENT') RETURNING id",
      [hospital, patientId, physician.staffId, 'ENC-' + ++sequence],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN'),($1,$2,$4,'NURSE'),($1,$2,$5,'NURSE')",
      [
        hospital,
        encounterId,
        physician.staffId,
        headNurse.staffId,
        assigned.staffId,
      ],
    );
    await native(
      physician,
      "SELECT hospitalflow_care.transition_encounter($1,$2,'ACTIVE')",
      [hospital, encounterId],
    );
    const base = { patient, patientId, encounterId, physician, assigned };
    if (!allocateTask)
      return { ...base, requestId: '', taskId: '', assignmentId: '' };
    const requestId = await nativeId(
      patient,
      'SELECT hospitalflow_workflow.create_patient_assistance($1,$2,$3,$4,$5) AS id',
      [hospital, patientId, encounterId, description, randomUUID()],
    );
    const taskId = await nativeId(
      headNurse,
      "SELECT hospitalflow_workflow.create_task($1,$2,'NURSING',NULL,true,false,0,$3) AS id",
      [hospital, requestId, randomUUID()],
    );
    const assignmentId = await nativeId(
      headNurse,
      'SELECT hospitalflow_workflow.assign_task($1,$2,$3,false,0,$4) AS id',
      [hospital, taskId, assigned.staffId, randomUUID()],
    );
    return { ...base, requestId, taskId, assignmentId };
  }

  async function start(taskId: string, assignmentId: string, identity = nurse) {
    await native(
      identity,
      'SELECT hospitalflow_workflow.respond_assignment($1,$2,true,1,$3)',
      [hospital, assignmentId, randomUUID()],
    );
    await native(
      identity,
      "SELECT hospitalflow_workflow.advance_task($1,$2,'START',2,$3)",
      [hospital, taskId, randomUUID()],
    );
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p07_nursing_test');
    owner = await fixture.connect(roles.migration);
    const stage24 = await fixture.stageMigrations('patient-information');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage24]);
    restricted = await fixture.connect(roles.runtime);
    sync = await fixture.connect(roles.sync);
    hospital = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P07','Synthetic','Europe/Berlin') RETURNING id",
    );
    department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'CARE','Synthetic') RETURNING id",
      [hospital],
    );
    nurse = await actor('NURSE');
    otherNurse = await actor('NURSE');
    headNurse = await actor('HEAD_NURSE');
    doctor = await actor('DOCTOR');
    patientActor = await actor('PATIENT', hospital, false);
  });

  afterAll(async () => {
    await fixture?.stop();
  });

  it('reproduces the migration 24 restrictions on descriptions, role-dependent Care and finished assignment history', async () => {
    const item = await scenario();
    expect(
      await native(
        nurse,
        'SELECT id FROM hospitalflow_workflow.service_requests WHERE id=$1',
        [item.requestId],
      ),
    ).toEqual([{ id: item.requestId }]);
    await expect(
      native(
        nurse,
        'SELECT description FROM hospitalflow_workflow.patient_assistance_details WHERE request_id=$1',
        [item.requestId],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      native(
        nurse,
        "SELECT hospitalflow_care.is_eligible_for_team($1,$2,'NURSE')",
        [hospital, nurse.staffId],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await start(item.taskId, item.assignmentId);
    await native(
      nurse,
      "SELECT hospitalflow_workflow.advance_task($1,$2,'COMPLETE',3,$3)",
      [hospital, item.taskId, randomUUID()],
    );
    expect(
      await native(
        nurse,
        'SELECT id FROM hospitalflow_workflow.task_assignments WHERE id=$1',
        [item.assignmentId],
      ),
    ).toEqual([]);
    expect(
      await native(
        nurse,
        'SELECT id FROM hospitalflow_workflow.tasks WHERE id=$1',
        [item.taskId],
      ),
    ).toEqual([]);
  });

  it('reproduces the migration 24 separation between own department assignments and the organizational catalog', async () => {
    const assignmentId = await id(
      'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3) RETURNING id',
      [hospital, nurse.staffId, department],
    );
    expect(
      await native(
        nurse,
        'SELECT id FROM hospitalflow_care.staff_department_assignments WHERE id=$1',
        [assignmentId],
      ),
    ).toEqual([{ id: assignmentId }]);
    expect(
      await native(
        nurse,
        'SELECT status FROM hospitalflow_org.departments WHERE id=$1',
        [department],
      ),
    ).toEqual([]);
  });

  it('reproduces the migration 24 gap between authorized review metadata and current doctor task status', async () => {
    const patient = await actor('PATIENT', hospital, false);
    const item = await scenario(nurse, patient);
    await start(item.taskId, item.assignmentId);
    const reviewId = await nativeId(
      nurse,
      "SELECT hospitalflow_coordination.escalate_to_doctor($1,$2,$3,$4,'ASSISTANCE',3,$5) AS id",
      [hospital, item.taskId, doctor.staffId, department, randomUUID()],
    );
    const visible = await native<{ doctor_task_id: string }>(
      nurse,
      'SELECT doctor_task_id FROM hospitalflow_coordination.reviews WHERE id=$1',
      [reviewId],
    );
    expect(visible).toHaveLength(1);
    expect(
      await native(
        nurse,
        'SELECT status FROM hospitalflow_workflow.tasks WHERE id=$1',
        [visible[0].doctor_task_id],
      ),
    ).toEqual([]);
    expect(
      await native(
        otherNurse,
        'SELECT id FROM hospitalflow_coordination.reviews WHERE id=$1',
        [reviewId],
      ),
    ).toEqual([]);
  });

  describe('Production API on migration 25', () => {
    let app: Awaited<ReturnType<typeof startApiTestApp>>;
    let provider: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
    let openApi: ReturnType<typeof buildOpenApiDocument>;
    let validate: ReturnType<typeof createResponseValidator>;
    let priorMigrations: Awaited<ReturnType<typeof migrationHistory>>;
    let legacy: Awaited<ReturnType<typeof scenario>>;
    let legacyState: unknown;
    let foreignHospital: string;

    const nursing = nursingPath;
    const assistance = (requestId: string) =>
      nursing + '/requests/' + requestId + '/assistance';
    const reviewPath = (reviewId: string) => nursing + '/reviews/' + reviewId;
    const taskPath = (taskId: string) => workflowPath + '/tasks/' + taskId;
    const requestPath = (requestId: string) =>
      workflowPath + '/requests/' + requestId;
    const assignmentPath = (assignmentId: string) =>
      workflowPath + '/assignments/' + assignmentId;
    const escalationPath = (taskId: string) =>
      nursing + '/tasks/' + taskId + '/doctor-review';
    const responsePath = (responseId: string) =>
      nursing + '/responses/' + responseId;
    const ownRequests = patientsPath + '/me/requests';
    const idem = randomUUID;
    type Options = { key?: string; hospital?: string };

    async function migrationHistory() {
      return (
        await owner.query<{ migration_name: string; checksum: string }>(
          'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
        )
      ).rows;
    }

    async function records(item: typeof legacy) {
      return (
        await owner.query(
          'SELECT to_jsonb(r) AS request,to_jsonb(t) AS task,to_jsonb(a) AS assignment,to_jsonb(d) AS detail ' +
            'FROM hospitalflow_workflow.service_requests r JOIN hospitalflow_workflow.tasks t ON t.request_id=r.id ' +
            'JOIN hospitalflow_workflow.task_assignments a ON a.task_id=t.id ' +
            'JOIN hospitalflow_workflow.patient_assistance_details d ON d.request_id=r.id WHERE r.id=$1',
          [item.requestId],
        )
      ).rows;
    }

    beforeAll(async () => {
      foreignHospital = await id(
        "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P07B','Synthetic','UTC') RETURNING id",
      );
      legacy = await scenario(nurse, await actor('PATIENT', hospital, false));
      legacyState = await records(legacy);
      priorMigrations = await migrationHistory();
      await runPrisma(fixture, owner, ['migrate', 'deploy']);
      provider = await startTlsSyntheticAuthProvider();
      const testing = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(AppConfig)
        .useValue({
          settings: validateConfig({
            NODE_ENV: 'test',
            ...provider.config,
            TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
            DATABASE_POOL_MAX: '4',
          }),
        })
        .compile();
      app = await startApiTestApp(testing);
      openApi = buildOpenApiDocument(app.app);
      validate = createResponseValidator(openApi);
    });

    afterAll(async () => {
      try {
        await app?.app.close();
      } finally {
        await provider?.close();
      }
    });

    function verify(method: 'get' | 'post', path: string) {
      const pathname = path.split('?')[0];
      const template = openApi.paths[pathname]?.[method]
        ? pathname
        : Object.entries(openApi.paths).find(
            ([candidate, ops]) =>
              ops[method] &&
              new RegExp(
                '^' + candidate.replace(/\{\w+\}/g, '[^/]+') + '$',
              ).test(pathname),
          )?.[0];
      if (!template) throw new Error('Missing test operation ' + pathname);
      return ({ status, headers, body }: Response) =>
        validate({ method, path: template, status, headers, body });
    }

    function call(
      method: 'get' | 'post',
      path: string,
      person: Actor,
      options: Options = {},
    ) {
      const requestId = randomUUID();
      const operation = request(app.app.getHttpServer())
        [method](path)
        .auth(provider.token(person.subject), { type: 'bearer' })
        .set('X-Hospital-Id', options.hospital ?? hospital)
        .set('X-Request-Id', requestId)
        .expect('X-Request-Id', requestId)
        .expect('Cache-Control', 'no-store');
      return method === 'post'
        ? operation.set('Idempotency-Key', options.key ?? idem())
        : operation;
    }

    const get = (
      path: string,
      person: Actor,
      status = 200,
      options?: Options,
    ) =>
      call('get', path, person, options)
        .expect(status)
        .expect(verify('get', path));
    const post = (
      path: string,
      person: Actor,
      body: object,
      status = 200,
      options?: Options,
    ) =>
      call('post', path, person, options)
        .send(body)
        .expect(status)
        .expect(verify('post', path));

    async function prepareOverHttp(
      assigned = nurse,
      linked?: Actor,
      needsVerification = false,
    ) {
      const patient = linked ?? (await actor('PATIENT', hospital, false));
      const context = await scenario(assigned, patient, doctor, false);
      const created = await post(
        ownRequests,
        patient,
        { encounterId: context.encounterId, description },
        201,
      );
      const requestId = created.body.data.requestId as string;
      const task = await post(
        requestPath(requestId) + '/tasks',
        headNurse,
        {
          taskCode: 'NURSING',
          version: 0,
          required: true,
          requiresVerification: needsVerification,
        },
        201,
      );
      const taskId = task.body.data.taskId as string;
      const offer = await post(
        taskPath(taskId) + '/assignments',
        headNurse,
        { staffId: assigned.staffId, version: 0 },
        201,
      );
      return {
        ...context,
        requestId,
        taskId,
        assignmentId: offer.body.data.assignmentId as string,
      };
    }

    async function startOverHttp(item: typeof legacy) {
      await post(assignmentPath(item.assignmentId) + '/accept', item.assigned, {
        version: 1,
      });
      await post(
        requestPath(item.requestId) + '/tasks/' + item.taskId + '/start',
        item.assigned,
        { version: 2 },
      );
    }

    async function version(table: 'tasks' | 'service_requests', key: string) {
      return (
        await owner.query<{ version: number }>(
          'SELECT version FROM hospitalflow_workflow.' + table + ' WHERE id=$1',
          [key],
        )
      ).rows[0].version;
    }

    const escalation = (current: number) => ({
      version: current,
      doctorStaffId: doctor.staffId,
      destinationDepartmentId: department,
      reason: 'ASSISTANCE',
    });

    it('upgrades populated migration 24, preserves all deployed checksums and repeats without pending migration', async () => {
      const deployed = await migrationHistory();
      expect(priorMigrations).toHaveLength(24);
      expect(priorMigrations[23]).toEqual({
        migration_name: patientInformationMigration,
        checksum:
          '11f588889b030107ab21a86a45f27be80411fcce211b11f7cd7b745bd7fc648e',
      });
      expect(deployed).toHaveLength(43);
      expect(deployed.slice(0, 24)).toEqual(priorMigrations);
      expect(deployed[24].migration_name).toBe(nursingContractsMigration);
      expect(deployed[25].migration_name).toBe(doctorContractsMigration);
      expect(deployed[26].migration_name).toBe(appointmentManagementMigration);
      expect(deployed[27].migration_name).toBe(cleaningManagementMigration);
      expect(deployed[28].migration_name).toBe(ambulanceManagementMigration);
      expect(deployed[29].migration_name).toBe(ambulanceTransportMigration);
      for (const item of deployed) {
        const sql = await readFile(
          'prisma/migrations/' + item.migration_name + '/migration.sql',
        );
        expect(createHash('sha256').update(sql).digest('hex')).toBe(
          item.checksum,
        );
      }
      expect(await records(legacy)).toEqual(legacyState);
      expect(
        (await get(assistance(legacy.requestId), nurse)).body.data,
      ).toEqual({
        requestId: legacy.requestId,
        encounterId: legacy.encounterId,
        description,
      });
      expect(
        (await runPrisma(fixture, owner, ['migrate', 'deploy'])).stdout,
      ).toContain('No pending migrations');
      expect(await migrationHistory()).toEqual(deployed);
      const diff = await runPrisma(fixture, owner, [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ]);
      expect(diff.stdout).toMatch(/No difference detected|Empty migration/i);
    });

    it('retrieves own nursing context, active department links and the bounded nursing Care cohort', async () => {
      const first = await prepareOverHttp();
      const second = await prepareOverHttp();
      const outsider = await prepareOverHttp(otherNurse);
      expect((await get(nursing + '/me', nurse)).body.data).toEqual({
        staffId: nurse.staffId,
        staffCode: expect.stringMatching(/^STAFF-/),
        roles: ['NURSE'],
      });
      expect((await get(nursing + '/me', headNurse)).body.data.roles).toEqual([
        'HEAD_NURSE',
      ]);
      await get(nursing + '/me', doctor, 404);
      await get(nursing + '/me', first.patient, 403);
      expect((await get(nursing + '/me/departments', nurse)).body.data).toEqual(
        [
          {
            assignmentId: expect.any(String),
            departmentId: department,
            wardId: null,
            startedAt: expect.stringMatching(/Z$/),
          },
        ],
      );

      const initial = await get(nursing + '/patients?limit=1', nurse);
      const cursor = initial.body.meta.pagination.nextCursor as string;
      expect(typeof cursor).toBe('string');
      const rest = await get(
        nursing + '/patients?limit=100&cursor=' + cursor,
        nurse,
      );
      const listed = [...initial.body.data, ...rest.body.data] as {
        patientId: string;
      }[];
      expect(listed.map((row) => row.patientId)).toEqual(
        expect.arrayContaining([first.patientId, second.patientId]),
      );
      expect(listed.map((row) => row.patientId)).not.toContain(
        outsider.patientId,
      );
      await get(nursing + '/patients?cursor=' + cursor, otherNurse, 400);
      expect(
        (
          await get(
            nursing +
              '/patients/' +
              first.patientId +
              '/encounters?status=ACTIVE',
            nurse,
          )
        ).body.data,
      ).toMatchObject([{ encounterId: first.encounterId, status: 'ACTIVE' }]);
      expect(
        (
          await get(
            nursing + '/patients/' + outsider.patientId + '/encounters',
            nurse,
          )
        ).body.data,
      ).toEqual([]);
      expect(
        (await get(patientsPath + '/' + first.patientId, nurse)).body.data
          .patientId,
      ).toBe(first.patientId);
      const encounter = encountersPath + '/' + first.encounterId;
      const location = await post(encounter + '/location', nurse, {
        departmentId: department,
      });
      const current = await get(encounter + '/locations', nurse);
      expect(current.body.data).toMatchObject([
        { locationId: location.body.data.locationId, departmentId: department },
      ]);
      const team = await get(encounter + '/care-team', nurse);
      expect(team.body.data.map((row: { kind: string }) => row.kind)).toContain(
        'NURSE',
      );
      await get(patientsPath + '/me/contact', nurse, 403);
    });

    it('executes direct nursing resolution through Workflow and preserves authorized history and patient progress', async () => {
      const item = await prepareOverHttp();
      const currentPath = nursing + '/assignments?requestId=' + item.requestId;
      const offers = await get(currentPath, nurse);
      expect(offers.body.data).toEqual([
        {
          assignmentId: item.assignmentId,
          requestId: item.requestId,
          encounterId: item.encounterId,
          taskId: item.taskId,
          reviewId: null,
          assignmentStatus: 'OFFERED',
          taskStatus: 'ASSIGNED',
          requestStatus: 'OPEN',
          taskVersion: 1,
          assignedAt: expect.stringMatching(/Z$/),
          endedAt: null,
        },
      ]);
      await get(assistance(item.requestId), nurse);
      await get(assistance(item.requestId), headNurse, 404);
      await get(assistance(item.requestId), otherNurse, 404);
      await get(assistance(item.requestId), nurse, 403, {
        hospital: foreignHospital,
      });
      await startOverHttp(item);
      expect((await get(currentPath, nurse)).body.data[0]).toMatchObject({
        assignmentStatus: 'ACCEPTED',
        taskStatus: 'IN_PROGRESS',
        taskVersion: 3,
      });
      const complete = taskPath(item.taskId) + '/complete';
      expect(
        (await post(complete, nurse, { version: 2 }, 409)).body.error.code,
      ).toBe('EXPECTED_VERSION_CONFLICT');
      await post(complete, nurse, { version: 3 });
      await get(assistance(item.requestId), nurse, 404);
      expect((await get(currentPath, nurse)).body.data).toEqual([]);
      const nursingHistory = currentPath + '&scope=history';
      expect((await get(nursingHistory, nurse)).body.data[0]).toMatchObject({
        assignmentStatus: 'FINISHED',
        taskStatus: 'COMPLETED',
        endedAt: expect.stringMatching(/Z$/),
      });
      await post(
        requestPath(item.requestId) + '/complete',
        nurse,
        { version: await version('service_requests', item.requestId) },
        403,
      );
      await post(requestPath(item.requestId) + '/complete', headNurse, {
        version: await version('service_requests', item.requestId),
      });
      expect(
        (
          await get(
            ownRequests + '/' + item.requestId + '/progress',
            item.patient,
          )
        ).body.data,
      ).toMatchObject({
        description,
        status: 'COMPLETED',
        tasks: { completed: 1 },
      });
      await native(
        doctor,
        "SELECT hospitalflow_care.transition_encounter($1,$2,'COMPLETED')",
        [hospital, item.encounterId],
      );
      expect((await get(nursingHistory, nurse)).body.data).toEqual([]);
    });

    it('composes doctor review once and requires the effective response, acknowledgement, follow-up and resolution before completion', async () => {
      const item = await prepareOverHttp();
      await startOverHttp(item);
      const escalationUrl = escalationPath(item.taskId);
      const input = escalation(3);
      const key = idem();
      const [first, duplicate] = await Promise.all([
        post(escalationUrl, nurse, input, 201, { key }),
        post(escalationUrl, nurse, input, 201, { key }),
      ]);
      const reviewId = first.body.data.reviewId as string;
      expect(duplicate.body.data).toEqual({ reviewId });
      expect(first.headers.location).toBe(reviewPath(reviewId));
      expect(
        (
          await post(
            escalationUrl,
            nurse,
            { ...input, reason: 'BLOCKED' },
            409,
            { key },
          )
        ).body.error.code,
      ).toBe('IDEMPOTENCY_CONFLICT');

      const initial = (await get(reviewPath(reviewId), nurse)).body.data;
      expect(initial).toMatchObject({
        requestId: item.requestId,
        encounterId: item.encounterId,
        nursingTaskId: item.taskId,
        nursingTaskVersion: 4,
        doctorTaskStatus: 'ASSIGNED',
        reviewStatus: 'OPEN',
        response: null,
        followUp: null,
      });
      const doctorTaskId = initial.doctorTaskId as string;
      const [{ id: doctorOffer }] = (
        await owner.query<{ id: string }>(
          'SELECT id FROM hospitalflow_workflow.task_assignments WHERE task_id=$1 AND ended_at IS NULL AND staff_id=$2',
          [doctorTaskId, doctor.staffId],
        )
      ).rows;
      expect(
        (
          await owner.query(
            'SELECT kind FROM hospitalflow_workflow.task_dependencies WHERE task_id=$1 AND predecessor_id=$2',
            [item.taskId, doctorTaskId],
          )
        ).rows,
      ).toEqual([{ kind: 'FINISH_TO_FINISH' }]);
      expect(
        (
          await owner.query(
            'SELECT count(*)::int AS count FROM hospitalflow_coordination.reviews WHERE nursing_task_id=$1',
            [item.taskId],
          )
        ).rows,
      ).toEqual([{ count: 1 }]);
      await get(reviewPath(reviewId), otherNurse, 404);
      await get(reviewPath(reviewId), doctor, 404);
      await post(
        taskPath(item.taskId) + '/complete',
        nurse,
        { version: 4 },
        409,
      );
      await post(reviewPath(reviewId) + '/resolve', nurse, { version: 4 }, 409);
      await start(doctorTaskId, doctorOffer, doctor);

      const submit = async (outcome: string) =>
        nativeId(
          doctor,
          'SELECT hospitalflow_coordination.submit_response($1,$2,$3,$4,$5) AS id',
          [
            hospital,
            reviewId,
            outcome,
            await version('tasks', doctorTaskId),
            randomUUID(),
          ],
        );
      const initialResponse = await submit('ADDITIONAL_INFORMATION_REQUIRED');
      const clarificationUrl = responsePath(initialResponse) + '/clarify';
      let review = (await get(reviewPath(reviewId), nurse)).body.data;
      expect(review.response).toMatchObject({
        responseId: initialResponse,
        ordinal: 1,
        outcome: 'ADDITIONAL_INFORMATION_REQUIRED',
        submittedAt: expect.stringMatching(/\.\d{3}Z$/),
        clarification: null,
        acknowledgedAt: null,
      });
      expect(review.doctorTaskStatus).toBe('IN_PROGRESS');
      await post(
        responsePath(initialResponse) + '/acknowledge',
        nurse,
        { version: 4 },
        409,
      );
      const answer = { answer: 'INFORMATION_PROVIDED', version: 4 };
      expect(
        (await post(clarificationUrl, nurse, { ...answer, version: 3 }, 409))
          .body.error.code,
      ).toBe('EXPECTED_VERSION_CONFLICT');
      const clarifyKey = idem();
      expect(
        (await post(clarificationUrl, nurse, answer, 200, { key: clarifyKey }))
          .body.data,
      ).toEqual({ responseId: initialResponse });
      await post(clarificationUrl, nurse, answer, 200, { key: clarifyKey });
      review = (await get(reviewPath(reviewId), nurse)).body.data;
      expect(review.response.clarification).toEqual({
        answer: 'INFORMATION_PROVIDED',
        recordedAt: expect.stringMatching(/Z$/),
      });

      const effective = await submit('NURSING_FOLLOW_UP_REQUIRED');
      await post(
        responsePath(initialResponse) + '/acknowledge',
        nurse,
        { version: 5 },
        409,
      );
      const ackUrl = responsePath(effective) + '/acknowledge';
      const ackKey = idem();
      await post(ackUrl, headNurse, { version: 5 }, 404);
      expect(
        (await post(ackUrl, nurse, { version: 5 }, 200, { key: ackKey })).body
          .data,
      ).toEqual({ responseId: effective });
      await post(ackUrl, nurse, { version: 5 }, 200, { key: ackKey });
      review = (await get(reviewPath(reviewId), nurse)).body.data;
      expect(review.response).toMatchObject({
        responseId: effective,
        ordinal: 2,
        outcome: 'NURSING_FOLLOW_UP_REQUIRED',
        acknowledgedAt: expect.stringMatching(/Z$/),
        clarification: null,
      });
      expect(review.followUp).toMatchObject({ status: 'ASSIGNED', version: 1 });
      const followUp = review.followUp.taskId as string;
      const follow = (
        await get(nursing + '/assignments?requestId=' + item.requestId, nurse)
      ).body.data.find(
        (row: { taskId: string }) => row.taskId === followUp,
      ) as { assignmentId: string };
      await post(assignmentPath(follow.assignmentId) + '/accept', nurse, {
        version: 1,
      });
      const startFollow =
        requestPath(item.requestId) + '/tasks/' + followUp + '/start';
      await post(startFollow, nurse, { version: 2 }, 409);
      await post(reviewPath(reviewId) + '/resolve', nurse, { version: 6 }, 409);

      await native(
        doctor,
        "SELECT hospitalflow_workflow.advance_task($1,$2,'COMPLETE',$3,$4)",
        [hospital, doctorTaskId, await version('tasks', doctorTaskId), idem()],
      );
      await post(startFollow, nurse, { version: 2 });
      await post(taskPath(followUp) + '/complete', nurse, { version: 3 });
      await post(
        taskPath(item.taskId) + '/complete',
        nurse,
        { version: 6 },
        409,
      );
      await post(reviewPath(reviewId) + '/resolve', nurse, { version: 6 });
      review = (await get(reviewPath(reviewId), nurse)).body.data;
      expect(review).toMatchObject({
        reviewStatus: 'RESOLVED',
        doctorTaskStatus: 'COMPLETED',
        followUp: { taskId: followUp, status: 'COMPLETED' },
      });
      await post(taskPath(item.taskId) + '/complete', nurse, { version: 7 });
      await post(requestPath(item.requestId) + '/complete', headNurse, {
        version: await version('service_requests', item.requestId),
      });
      const executed = await owner.query(
        'SELECT e.event_type,e.actor_auth_user_id AS actor,o.payload ' +
          'FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id ' +
          "WHERE e.request_id=$1 AND e.event_type IN ('coordination.review.created','coordination.response.acknowledged'," +
          "'coordination.followup.created','coordination.review.resolved') ORDER BY e.event_type",
        [item.requestId],
      );
      expect(executed.rows.map((row) => row.event_type)).toEqual([
        'coordination.followup.created',
        'coordination.response.acknowledged',
        'coordination.review.created',
        'coordination.review.resolved',
      ]);
      for (const row of executed.rows) {
        expect(row.actor).toBe(nurse.subject);
        expect(row.payload).toEqual({
          requestId: item.requestId,
          resourceId: expect.any(String),
        });
      }
      await native(
        doctor,
        "SELECT hospitalflow_care.transition_encounter($1,$2,'COMPLETED')",
        [hospital, item.encounterId],
      );
      await get(reviewPath(reviewId), nurse, 404);
    });

    it('keeps rejected assignment history, requires independent verification and never treats submission as completion', async () => {
      const item = await prepareOverHttp(nurse, undefined, true);
      await post(assignmentPath(item.assignmentId) + '/reject', nurse, {
        version: 1,
      });
      await get(assistance(item.requestId), nurse, 404);
      expect(
        (
          await get(
            nursing + '/assignments?scope=history&requestId=' + item.requestId,
            nurse,
          )
        ).body.data,
      ).toMatchObject([
        { assignmentId: item.assignmentId, assignmentStatus: 'REJECTED' },
      ]);
      const offered = await post(
        taskPath(item.taskId) + '/assignments',
        headNurse,
        { staffId: nurse.staffId, version: 2 },
        201,
      );
      await post(
        assignmentPath(offered.body.data.assignmentId) + '/accept',
        nurse,
        { version: 3 },
      );
      await post(
        requestPath(item.requestId) + '/tasks/' + item.taskId + '/start',
        nurse,
        { version: 4 },
      );
      await post(
        taskPath(item.taskId) + '/complete',
        nurse,
        { version: 5 },
        409,
      );
      await post(taskPath(item.taskId) + '/submit', nurse, { version: 5 });
      const waiting = await get(
        nursing + '/assignments?requestId=' + item.requestId,
        nurse,
      );
      expect(waiting.body.data).toMatchObject([
        { taskStatus: 'PENDING_VERIFICATION', taskVersion: 6 },
      ]);
      await post(
        taskPath(item.taskId) + '/complete',
        nurse,
        { version: 6 },
        409,
      );
      await post(taskPath(item.taskId) + '/verification/approve', headNurse, {
        version: 6,
      });
      await post(taskPath(item.taskId) + '/complete', nurse, { version: 7 });
    });

    it('separates dual patient and nurse contexts and rejects direct and cross-hospital access', async () => {
      const dual = await actor('NURSE');
      await owner.query(
        "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code='PATIENT'",
        [dual.membershipId],
      );
      const item = await prepareOverHttp(nurse, dual);
      await get(nursing + '/me', dual);
      await get(ownRequests + '/' + item.requestId + '/progress', dual);
      await get(assistance(item.requestId), dual, 404);
      const clinicalOnly = await actor('NURSE', foreignHospital);
      await get(assistance(item.requestId), clinicalOnly, 404, {
        hospital: foreignHospital,
      });
      await get(assistance(item.requestId), clinicalOnly, 403);
      expect(
        await native(
          dual,
          'SELECT * FROM hospitalflow_coordination.read_assigned_patient_assistance($1,$2)',
          [hospital, item.requestId],
        ),
      ).toEqual([]);
      expect(
        await native(
          dual,
          'SELECT hospitalflow_iam.auth_subject() AS subject',
          [],
        ),
      ).toEqual([{ subject: dual.subject }]);
      expect(
        (
          await restricted.query(
            'SELECT hospitalflow_iam.auth_subject() AS subject',
          )
        ).rows,
      ).toEqual([{ subject: null }]);
    });

    it('denies a waiting description read after reassignment and denies the new assignee after Care revocation', async () => {
      const item = await prepareOverHttp();
      await owner.query(
        "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
        [hospital, item.encounterId, otherNurse.staffId],
      );
      const revoker = await fixture.connect(roles.runtime);
      const [{ pid }] = (
        await revoker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
      ).rows;
      await revoker.query('BEGIN');
      await revoker.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [headNurse.subject],
      );
      await revoker.query(
        'SELECT hospitalflow_workflow.assign_task($1,$2,$3,true,1,$4)',
        [hospital, item.taskId, otherNurse.staffId, idem()],
      );
      const pending = Promise.resolve(
        get(assistance(item.requestId), nurse, 404),
      );
      void pending.catch(() => undefined);
      try {
        await expect
          .poll(
            async () =>
              (
                await owner.query<{ blocked: boolean }>(
                  'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename=$1 AND $2::integer=ANY(pg_blocking_pids(pid))) AS blocked',
                  [roles.runtime, pid],
                )
              ).rows[0].blocked,
          )
          .toBe(true);
        await revoker.query('COMMIT');
        await pending;
      } finally {
        await revoker.query('ROLLBACK');
        await pending.catch(() => undefined);
      }
      expect(
        (
          await owner.query(
            'SELECT staff_id FROM hospitalflow_workflow.task_assignments WHERE task_id=$1 AND ended_at IS NULL',
            [item.taskId],
          )
        ).rows,
      ).toEqual([{ staff_id: otherNurse.staffId }]);
      await get(assistance(item.requestId), otherNurse);
      expect(
        (
          await get(
            nursing + '/assignments?scope=history&requestId=' + item.requestId,
            nurse,
          )
        ).body.data,
      ).toEqual([]);
      await post(
        encountersPath + '/' + item.encounterId + '/care-team/end',
        doctor,
        { staffId: otherNurse.staffId, kind: 'NURSE' },
      );
      await get(assistance(item.requestId), otherNurse, 404);
    });

    it('checks effective permission between HTTP guard and SQL and gates each subsequent page', async () => {
      const item = await prepareOverHttp();
      const cursor = (await get(nursing + '/assignments?limit=1', nurse)).body
        .meta.pagination.nextCursor as string;
      expect(typeof cursor).toBe('string');
      const reads = app.app.get(NursingReadsService);
      const original = reads.assistance.bind(reads);
      let grant: { role_id: string; permission_id: string } | undefined;
      const revoke = vi
        .spyOn(reads, 'assistance')
        .mockImplementationOnce(async (req, requestId) => {
          grant = (
            await owner.query<{ role_id: string; permission_id: string }>(
              'DELETE FROM hospitalflow_iam.role_permissions rp USING hospitalflow_iam.roles r,hospitalflow_iam.permissions p ' +
                "WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='NURSE' AND p.code='workflow.request.read.assigned' " +
                'RETURNING rp.role_id,rp.permission_id',
            )
          ).rows[0];
          return original(req, requestId);
        });
      try {
        await get(assistance(item.requestId), nurse, 403);
        expect(revoke).toHaveBeenCalledOnce();
        await get(nursing + '/assignments?cursor=' + cursor, nurse, 403);
        await expect(
          native(
            nurse,
            'SELECT * FROM hospitalflow_coordination.read_assigned_patient_assistance($1,$2)',
            [hospital, item.requestId],
          ),
        ).rejects.toMatchObject({ code: '42501' });
      } finally {
        revoke.mockRestore();
        if (grant)
          await owner.query(
            'INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id) VALUES($1,$2)',
            [grant.role_id, grant.permission_id],
          );
      }
      await get(assistance(item.requestId), nurse);

      const revoked = await actor('NURSE');
      const affected = await prepareOverHttp(revoked);
      await get(assistance(affected.requestId), revoked);
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
        [revoked.membershipId],
      );
      await get(assistance(affected.requestId), revoked, 403);
      await expect(
        native(
          revoked,
          'SELECT * FROM hospitalflow_coordination.read_assigned_patient_assistance($1,$2)',
          [hospital, affected.requestId],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    });

    it('bounds historical paging, binds cursors to the requested scope and blocks direct private table access', async () => {
      const path = nursing + '/assignments';
      const first = await get(path + '?limit=1', nurse);
      const cursor = first.body.meta.pagination.nextCursor as string;
      expect(typeof cursor).toBe('string');
      const tail = await get(path + '?cursor=' + cursor, nurse);
      expect(tail.body.data).not.toEqual(
        expect.arrayContaining(first.body.data),
      );
      expect(
        (await get(path + '?scope=history&cursor=' + cursor, nurse, 400)).body
          .error.code,
      ).toBe('CURSOR_INVALID');
      await get(path + '?limit=101', nurse, 400);
      await expect(
        native(
          nurse,
          'SELECT * FROM hospitalflow_coordination.read_nursing_assignments($1,false,NULL,NULL,NULL,102)',
          [hospital],
        ),
      ).rejects.toMatchObject({ code: '22023' });
      await expect(
        native(
          nurse,
          'SELECT description FROM hospitalflow_workflow.patient_assistance_details',
          [],
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        native(
          nurse,
          "SELECT * FROM hospitalflow_coordination.require_nursing_staff($1,ARRAY['encounter.read.assigned'])",
          [hospital],
        ),
      ).rejects.toMatchObject({ code: '42501' });
      const grants = await owner.query<{
        name: string;
        definer: boolean;
        config: string[];
        grantees: string[];
      }>(
        'SELECT p.proname AS name,p.prosecdef AS definer,p.proconfig AS config,ARRAY(' +
          "SELECT coalesce(r.rolname::text,'PUBLIC') FROM aclexplode(p.proacl) a LEFT JOIN pg_roles r ON r.oid=a.grantee " +
          "WHERE a.grantee<>p.proowner AND a.privilege_type='EXECUTE' ORDER BY 1) AS grantees " +
          "FROM pg_proc p WHERE pronamespace='hospitalflow_coordination'::regnamespace AND proname=ANY($1) ORDER BY proname",
        [
          [
            'own_nursing_staff',
            'read_nursing_departments',
            'read_nursing_assignments',
            'read_assigned_patient_assistance',
            'read_nursing_review',
          ],
        ],
      );
      expect(grants.rows).toHaveLength(5);
      expect(
        grants.rows.every(
          (row) =>
            row.definer &&
            row.config.join() === 'search_path=pg_catalog, pg_temp' &&
            row.grantees.join() === roles.runtime,
        ),
      ).toBe(true);
    });

    it('rolls back review, doctor task, dependencies, escalation, events, outbox and idempotency on a late failure', async () => {
      const item = await prepareOverHttp();
      await startOverHttp(item);
      const key = idem();
      async function effects() {
        return (
          await owner.query(
            'SELECT (SELECT count(*)::int FROM hospitalflow_coordination.reviews WHERE request_id=$1) AS reviews,' +
              '(SELECT count(*)::int FROM hospitalflow_workflow.tasks WHERE request_id=$1) AS tasks,' +
              '(SELECT count(*)::int FROM hospitalflow_workflow.task_dependencies WHERE request_id=$1) AS edges,' +
              '(SELECT count(*)::int FROM hospitalflow_workflow.task_escalations WHERE task_id=$2) AS escalations,' +
              '(SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS events,' +
              "(SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$1::text) AS outbox," +
              '(SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$3) AS claims,' +
              '(SELECT version FROM hospitalflow_workflow.tasks WHERE id=$2) AS revision',
            [item.requestId, item.taskId, key],
          )
        ).rows;
      }
      const previous = await effects();
      await owner.query(
        'CREATE FUNCTION hospitalflow_coordination.test_review_outbox_failure() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$ ' +
          "BEGIN IF NEW.event_type='coordination.review.created' THEN RAISE EXCEPTION 'Synthetic review outbox failure.'; END IF; RETURN NEW; END; $$",
      );
      await owner.query(
        'CREATE TRIGGER test_review_outbox_failure BEFORE INSERT ON hospitalflow_workflow.outbox FOR EACH ROW ' +
          'EXECUTE FUNCTION hospitalflow_coordination.test_review_outbox_failure()',
      );
      try {
        await post(escalationPath(item.taskId), nurse, escalation(3), 500, {
          key,
        });
        expect(await effects()).toEqual(previous);
      } finally {
        await owner.query(
          'DROP TRIGGER test_review_outbox_failure ON hospitalflow_workflow.outbox',
        );
        await owner.query(
          'DROP FUNCTION hospitalflow_coordination.test_review_outbox_failure()',
        );
      }
      await post(escalationPath(item.taskId), nurse, escalation(3), 201, {
        key,
      });
      expect((await effects())[0]).toMatchObject({
        reviews: 1,
        tasks: 2,
        edges: 1,
        escalations: 1,
        claims: 1,
      });
    });
  });
});
