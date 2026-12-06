import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import { buildOpenApiDocument } from '../../src/http/openapi-document.js';
import { doctorPath } from '../../src/modules/doctor-management/doctor-contracts.js';
import { nursingPath } from '../../src/modules/nursing/nursing-contracts.js';
import { patientsPath } from '../../src/modules/patient-management/patient-contracts.js';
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

const reviews = doctorPath + '/reviews';
const ownRequests = patientsPath + '/me/requests';
const privateDescription = 'Synthetic private patient assistance';
const taskPath = (id: string) => workflowPath + '/tasks/' + id;
const requestPath = (id: string) => workflowPath + '/requests/' + id;
const assignmentPath = (id: string) => workflowPath + '/assignments/' + id;
const reviewPath = (id: string) => reviews + '/' + id;
const errorCode = (response: Response) => response.body.error.code as string;

describe('Doctor Management against isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let sync: Client;
  let provider: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>>;
  let openApi: ReturnType<typeof buildOpenApiDocument>;
  let validate: ReturnType<typeof createResponseValidator>;
  let hospital: string;
  let foreignHospital: string;
  let department: string;
  let specialization: string;
  let physician: Actor;
  let outsider: Actor;
  let nurse: Actor;
  let head: Actor;
  let sequence = 0;
  let previous: Awaited<ReturnType<typeof history>>;
  let preexisting: { patient: Actor; patientId: string; encounterId: string };
  let priorCareRow: unknown;

  async function id(sql: string, values: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, values)).rows[0].id;
  }

  async function actor(role: string, withStaff = true) {
    const subject = randomUUID();
    const profileId = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic') RETURNING id",
      [subject],
    );
    const membershipId = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [hospital, profileId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=$2 AND scope='HOSPITAL'",
      [membershipId, role],
    );
    const staffId = withStaff
      ? await id(
          'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
          [hospital, membershipId, 'P08-' + ++sequence],
        )
      : '';
    return { subject, profileId, membershipId, staffId };
  }

  async function native<T extends Record<string, unknown>>(
    identity: Actor,
    sql: string,
    values: unknown[],
  ) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [identity.subject],
      );
      const result = await runtime.query<T>(sql, values);
      await runtime.query('COMMIT');
      return result.rows;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }

  async function patientContext(doctor = physician) {
    const patient = await actor('PATIENT', false);
    const patientId = await id(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [hospital, 'P08-PAT-' + ++sequence],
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
      [hospital, patientId, doctor.staffId, 'P08-ENC-' + ++sequence],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN'),($1,$2,$4,'NURSE'),($1,$2,$5,'NURSE')",
      [hospital, encounterId, doctor.staffId, head.staffId, nurse.staffId],
    );
    await native(
      doctor,
      "SELECT hospitalflow_care.transition_encounter($1,$2,'ACTIVE')",
      [hospital, encounterId],
    );
    return { patient, patientId, encounterId };
  }

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }

  async function careRecord(encounterId: string) {
    return (
      await owner.query(
        'SELECT to_jsonb(e) AS record FROM hospitalflow_care.encounters e WHERE id=$1',
        [encounterId],
      )
    ).rows[0];
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p08_doctor_test');
    owner = await fixture.connect(roles.migration);
    const stage = await fixture.stageMigrations('nursing-contracts');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage]);
    runtime = await fixture.connect(roles.runtime);
    sync = await fixture.connect(roles.sync);
    hospital = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P08','Synthetic','UTC') RETURNING id",
    );
    foreignHospital = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P08B','Synthetic','UTC') RETURNING id",
    );
    department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'P08','Synthetic') RETURNING id",
      [hospital],
    );
    physician = await actor('DOCTOR');
    outsider = await actor('DOCTOR');
    nurse = await actor('NURSE');
    head = await actor('HEAD_NURSE');
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
      [hospital, physician.staffId, department],
    );
    specialization = await id(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,'SYNTH','Synthetic') RETURNING id",
      [hospital],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
      [hospital, physician.staffId, specialization],
    );
    preexisting = await patientContext();
    priorCareRow = await careRecord(preexisting.encounterId);
    previous = await history();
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
      try {
        await provider?.close();
      } finally {
        await fixture?.stop();
      }
    }
  });

  function call(
    method: 'get' | 'post',
    path: string,
    person: Actor,
    options: { key?: string; hospital?: string } = {},
  ) {
    const correlation = randomUUID();
    const pathname = path.split('?')[0];
    const template = openApi.paths[pathname]?.[method]
      ? pathname
      : Object.entries(openApi.paths).find(
          ([candidate, ops]) =>
            ops[method] &&
            new RegExp('^' + candidate.replace(/\{\w+\}/g, '[^/]+') + '$').test(
              pathname,
            ),
        )?.[0];
    if (!template)
      throw new Error('Missing production contract for ' + pathname);
    const operation = request(app.app.getHttpServer())
      [method](path)
      .auth(provider.token(person.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? hospital)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, headers, body }: Response) =>
        validate({ method, path: template, status, headers, body }),
      );
    return method === 'post'
      ? operation.set('Idempotency-Key', options.key ?? randomUUID())
      : operation;
  }

  function get(path: string, person = physician, status = 200) {
    return call('get', path, person).expect(status);
  }

  function post(
    path: string,
    person: Actor,
    body: object,
    status = 200,
    key?: string,
  ) {
    return call('post', path, person, { key }).send(body).expect(status);
  }

  async function offer(doctor = physician) {
    const context = await patientContext(doctor);
    const { patient, encounterId } = context;
    const created = await post(
      ownRequests,
      patient,
      { encounterId, description: privateDescription },
      201,
    );
    const requestId = created.body.data.requestId as string;
    const nursing = await post(
      requestPath(requestId) + '/tasks',
      head,
      { taskCode: 'NURSING', version: 0 },
      201,
    );
    const nursingTaskId = nursing.body.data.taskId as string;
    const assignment = await post(
      taskPath(nursingTaskId) + '/assignments',
      head,
      { staffId: nurse.staffId, version: 0 },
      201,
    );
    await post(
      assignmentPath(assignment.body.data.assignmentId) + '/accept',
      nurse,
      { version: 1 },
    );
    await post(
      requestPath(requestId) + '/tasks/' + nursingTaskId + '/start',
      nurse,
      { version: 2 },
    );
    const review = await post(
      nursingPath + '/tasks/' + nursingTaskId + '/doctor-review',
      nurse,
      {
        version: 3,
        doctorStaffId: doctor.staffId,
        destinationDepartmentId: department,
        reason: 'ASSISTANCE',
      },
      201,
    );
    return {
      ...context,
      requestId,
      nursingTaskId,
      reviewId: review.body.data.reviewId as string,
    };
  }

  async function startReview(reviewId: string, doctor = physician) {
    await post(reviewPath(reviewId) + '/accept', doctor, { version: 1 });
    await post(reviewPath(reviewId) + '/start', doctor, { version: 2 });
  }

  async function eventEvidence(requestId: string) {
    return (
      await owner.query<{
        event_type: string;
        outbox_count: number;
        sanitized: boolean;
      }>(
        "SELECT e.event_type, count(o.event_id)::integer AS outbox_count, bool_and(o.payload=jsonb_build_object('requestId',e.request_id,'resourceId',e.resource_id)) AS sanitized " +
          'FROM hospitalflow_workflow.workflow_events e LEFT JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id AND o.hospital_id=e.hospital_id ' +
          "WHERE e.request_id=$1 AND e.event_type LIKE 'coordination.%' GROUP BY e.event_type ORDER BY e.event_type",
        [requestId],
      )
    ).rows;
  }

  it('upgrades a populated P07 fixture with 25 preserved migrations and verifies restricted grants', async () => {
    const deployed = await history();
    expect(previous).toHaveLength(25);
    expect(previous.at(-1)?.migration_name).toBe(nursingContractsMigration);
    expect(deployed.slice(0, 25)).toEqual(previous);
    expect(deployed).toHaveLength(33);
    expect(deployed[25]?.migration_name).toBe(doctorContractsMigration);
    expect(deployed[26]?.migration_name).toBe(appointmentManagementMigration);
    expect(deployed[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29]?.migration_name).toBe(ambulanceTransportMigration);
    for (const entry of deployed) {
      expect(
        createHash('sha256')
          .update(
            await readFile(
              'prisma/migrations/' + entry.migration_name + '/migration.sql',
            ),
          )
          .digest('hex'),
      ).toBe(entry.checksum);
    }
    expect(await careRecord(preexisting.encounterId)).toEqual(priorCareRow);
    const { stdout } = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(stdout).toMatch(/No pending migrations to apply/i);
    expect(await history()).toEqual(deployed);
    const checker =
      "SELECT has_function_privilege($1,'hospitalflow_coordination.own_doctor_profile(uuid)','EXECUTE') AS granted";
    for (const principal of [
      roles.runtime,
      roles.sync,
      roles.notificationWorker,
      roles.anon,
      roles.authenticated,
    ]) {
      expect((await owner.query(checker, [principal])).rows[0].granted).toBe(
        principal === roles.runtime,
      );
    }
    await expect(
      runtime.query(
        "SELECT hospitalflow_coordination.require_doctor_staff(NULL, ARRAY['encounter.read.assigned'])",
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('shows only active own context, specialization and physician-assigned patients', async () => {
    const unrelated = await patientContext(outsider);
    const profile = await get(doctorPath + '/me');
    expect(profile.body.data).toMatchObject({
      staffId: physician.staffId,
      role: 'DOCTOR',
    });
    expect((await get(doctorPath + '/me/departments')).body.data).toEqual([
      expect.objectContaining({ departmentId: department }),
    ]);
    expect((await get(doctorPath + '/me/specializations')).body.data).toEqual([
      expect.objectContaining({
        specializationId: specialization,
        code: 'SYNTH',
      }),
    ]);
    const roster = await get(doctorPath + '/patients');
    expect(
      roster.body.data.map(({ patientId }: { patientId: string }) => patientId),
    ).toEqual([preexisting.patientId]);
    const assigned = await get(
      doctorPath + '/patients/' + preexisting.patientId + '/encounters',
    );
    expect(
      assigned.body.data.map(
        ({ encounterId }: { encounterId: string }) => encounterId,
      ),
    ).toEqual([preexisting.encounterId]);
    expect(
      (
        await get(
          doctorPath + '/patients/' + unrelated.patientId + '/encounters',
        )
      ).body.data,
    ).toEqual([]);
    expect(
      errorCode(
        await call('get', doctorPath + '/me', physician, {
          hospital: foreignHospital,
        }).expect(403),
      ),
    ).toBe('HOSPITAL_ACCESS_DENIED');
    expect(errorCode(await get(doctorPath + '/me', nurse, 404))).toBe(
      'RESOURCE_NOT_FOUND',
    );
  });

  it('coordinates patient, nurse and doctor through clarification, amendment, exact acknowledgment and mandatory follow-up', async () => {
    const { patient, requestId, nursingTaskId, reviewId } = await offer();
    const path = reviewPath(reviewId);
    const inbox = await get(reviews);
    expect(inbox.body.data).toContainEqual(
      expect.objectContaining({
        reviewId,
        taskVersion: 1,
        assignmentStatus: 'OFFERED',
      }),
    );
    expect(errorCode(await get(path, outsider, 404))).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect(JSON.stringify((await get(path)).body)).not.toContain(
      privateDescription,
    );
    await post(
      path + '/responses',
      physician,
      { version: 1, outcome: 'REVIEW_COMPLETED' },
      404,
    );
    await startReview(reviewId);

    const clarify = await post(path + '/clarifications', physician, {
      version: 3,
    });
    const clarificationId = clarify.body.data.responseId as string;
    const amend = (id: string) => path + '/responses/' + id + '/amend';
    expect(
      errorCode(
        await post(
          amend(clarificationId),
          physician,
          { version: 4, outcome: 'REVIEW_COMPLETED' },
          409,
        ),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');
    await post(
      nursingPath + '/responses/' + clarificationId + '/clarify',
      nurse,
      { version: 4, answer: 'INFORMATION_PROVIDED' },
    );
    const firstFinal = (
      await post(amend(clarificationId), physician, {
        version: 4,
        outcome: 'REVIEW_COMPLETED',
      })
    ).body.data.responseId as string;
    expect(
      errorCode(await post(path + '/complete', physician, { version: 5 }, 409)),
    ).toBe('BUSINESS_STATE_CONFLICT');
    await post(
      nursingPath + '/responses/' + firstFinal + '/acknowledge',
      nurse,
      { version: 5 },
    );

    const followUpResponse = (
      await post(amend(firstFinal), physician, {
        version: 5,
        outcome: 'NURSING_FOLLOW_UP_REQUIRED',
      })
    ).body.data.responseId as string;
    expect(
      errorCode(await post(path + '/complete', physician, { version: 6 }, 409)),
    ).toBe('BUSINESS_STATE_CONFLICT');
    expect(
      errorCode(
        await post(
          nursingPath + '/responses/' + firstFinal + '/acknowledge',
          nurse,
          { version: 6 },
          409,
        ),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');
    await post(
      nursingPath + '/responses/' + followUpResponse + '/acknowledge',
      nurse,
      { version: 6 },
    );
    const review = (await get(path)).body.data;
    expect(review.response).toMatchObject({
      responseId: followUpResponse,
      ordinal: 3,
      acknowledgedAt: expect.any(String),
    });
    expect(
      errorCode(
        await post(
          amend(followUpResponse),
          physician,
          { version: 6, outcome: 'REVIEW_COMPLETED' },
          409,
        ),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');

    const followUp = review.followUp.taskId as string;
    expect(
      errorCode(await get(taskPath(followUp) + '/assignments', nurse, 403)),
    ).toBe('PERMISSION_DENIED');
    const followUpAssignments = await get(
      nursingPath + '/assignments?requestId=' + requestId,
      nurse,
    );
    const followUpAssignment = followUpAssignments.body.data.find(
      (assignment: { taskId: string }) => assignment.taskId === followUp,
    ).assignmentId as string;
    await post(assignmentPath(followUpAssignment) + '/accept', nurse, {
      version: 1,
    });
    const startFollowUp =
      requestPath(requestId) + '/tasks/' + followUp + '/start';
    expect(
      errorCode(await post(startFollowUp, nurse, { version: 2 }, 409)),
    ).toBe('BUSINESS_STATE_CONFLICT');
    const completeKey = randomUUID();
    const completed = await post(
      path + '/complete',
      physician,
      { version: 6 },
      200,
      completeKey,
    );
    expect(
      (
        await post(
          path + '/complete',
          physician,
          { version: 6 },
          200,
          completeKey,
        )
      ).body.data,
    ).toEqual(completed.body.data);
    await post(startFollowUp, nurse, { version: 2 });
    await post(taskPath(followUp) + '/complete', nurse, { version: 3 });

    const nursingVersion = (await get(taskPath(nursingTaskId), nurse)).body.data
      .version as number;
    await post(nursingPath + '/reviews/' + reviewId + '/resolve', nurse, {
      version: nursingVersion,
    });
    await post(taskPath(nursingTaskId) + '/complete', nurse, {
      version: nursingVersion + 1,
    });
    const requestVersion = (await get(requestPath(requestId), head)).body.data
      .version as number;
    await post(requestPath(requestId) + '/complete', head, {
      version: requestVersion,
    });
    expect(
      (await get(ownRequests + '/' + requestId + '/progress', patient)).body
        .data,
    ).toMatchObject({ status: 'COMPLETED', description: privateDescription });

    const archive = (await get(reviews + '/history')).body.data;
    expect(archive).toContainEqual(
      expect.objectContaining({
        reviewId,
        assignmentStatus: 'FINISHED',
        reviewStatus: 'RESOLVED',
      }),
    );
    const first = (await get(path + '/responses?limit=1')).body;
    expect(first.data).toEqual([
      expect.objectContaining({ ordinal: 3, effective: true }),
    ]);
    const remaining = (
      await get(
        path +
          '/responses?cursor=' +
          encodeURIComponent(first.meta.pagination.nextCursor),
      )
    ).body.data;
    expect(remaining).toEqual([
      expect.objectContaining({
        ordinal: 2,
        effective: false,
        acknowledgedAt: expect.any(String),
      }),
      expect.objectContaining({
        ordinal: 1,
        effective: false,
        clarification: expect.objectContaining({
          answer: 'INFORMATION_PROVIDED',
        }),
      }),
    ]);
    const events = await eventEvidence(requestId);
    expect(
      events.every((event) => event.outbox_count > 0 && event.sanitized),
    ).toBe(true);
    expect(events).toEqual(
      expect.arrayContaining([
        {
          event_type: 'coordination.response.submitted',
          outbox_count: 1,
          sanitized: true,
        },
        {
          event_type: 'coordination.response.amended',
          outbox_count: 2,
          sanitized: true,
        },
        {
          event_type: 'coordination.response.superseded',
          outbox_count: 2,
          sanitized: true,
        },
        {
          event_type: 'coordination.followup.created',
          outbox_count: 1,
          sanitized: true,
        },
        {
          event_type: 'coordination.review.resolved',
          outbox_count: 1,
          sanitized: true,
        },
      ]),
    );
  });

  it('serializes duplicate submissions and competing amendments with the native idempotency ledger', async () => {
    const { reviewId, requestId } = await offer();
    await startReview(reviewId);
    const firstPath = reviewPath(reviewId) + '/responses';
    const firstKey = randomUUID();
    const firstBody = { version: 3, outcome: 'REVIEW_COMPLETED' };
    const duplicates = await Promise.all([
      post(firstPath, physician, firstBody, 200, firstKey),
      post(firstPath, physician, firstBody, 200, firstKey),
    ]);
    expect(duplicates[0].body.data).toEqual(duplicates[1].body.data);
    const firstId = duplicates[0].body.data.responseId as string;
    const amendment = firstPath + '/' + firstId + '/amend';
    const leftKey = randomUUID();
    const outcomes = await Promise.all([
      call('post', amendment, physician, { key: leftKey }).send({
        version: 4,
        outcome: 'REVIEW_COMPLETED',
      }),
      call('post', amendment, physician).send({
        version: 4,
        outcome: 'NURSING_FOLLOW_UP_REQUIRED',
      }),
    ]);
    expect(
      outcomes.map((result) => result.status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    const successful = outcomes.find((result) => result.status === 200)!;
    expect(errorCode(outcomes.find((result) => result.status === 409)!)).toBe(
      'EXPECTED_VERSION_CONFLICT',
    );
    expect(
      (await post(firstPath, physician, firstBody, 200, firstKey)).body.data,
    ).toEqual(duplicates[0].body.data);
    expect(
      errorCode(
        await post(
          firstPath + '/' + successful.body.data.responseId + '/amend',
          physician,
          firstBody,
          409,
          firstKey,
        ),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    const {
      rows: [ledger],
    } = await owner.query<{ entries: number }>(
      "SELECT count(*)::integer AS entries FROM hospitalflow_workflow.idempotency WHERE hospital_id=$1 AND key=$2 AND operation='coord_response'",
      [hospital, firstKey],
    );
    expect(ledger.entries).toBe(1);
    const events = await eventEvidence(requestId);
    expect(events).toEqual(
      expect.arrayContaining([
        {
          event_type: 'coordination.response.submitted',
          outbox_count: 1,
          sanitized: true,
        },
        {
          event_type: 'coordination.response.amended',
          outbox_count: 1,
          sanitized: true,
        },
      ]),
    );
  });

  it('rolls response, audit and idempotency back on a late outbox failure and denies replay after Care revocation', async () => {
    const { reviewId, requestId, encounterId } = await offer();
    await startReview(reviewId);
    const path = reviewPath(reviewId) + '/responses';
    const body = { version: 3, outcome: 'REVIEW_COMPLETED' };
    const key = randomUUID();
    const before = await eventEvidence(requestId);
    await owner.query(
      "CREATE FUNCTION hospitalflow_coordination.p08_fixture_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic outbox failure'; END; $$",
    );
    await owner.query(
      "CREATE TRIGGER p08_fixture_fault BEFORE INSERT ON hospitalflow_workflow.outbox FOR EACH ROW WHEN (NEW.event_type='coordination.response.submitted') EXECUTE FUNCTION hospitalflow_coordination.p08_fixture_fault()",
    );
    try {
      const failed = await post(path, physician, body, 500, key);
      expect(JSON.stringify(failed.body)).not.toContain(
        'Synthetic outbox failure',
      );
      expect(await eventEvidence(requestId)).toEqual(before);
      const {
        rows: [state],
      } = await owner.query(
        'SELECT (SELECT count(*)::integer FROM hospitalflow_coordination.responses WHERE review_id=$1) AS responses, ' +
          '(SELECT count(*)::integer FROM hospitalflow_workflow.idempotency WHERE hospital_id=$2 AND key=$3) AS claims',
        [reviewId, hospital, key],
      );
      expect(state).toEqual({ responses: 0, claims: 0 });
      expect((await get(reviewPath(reviewId))).body.data.taskVersion).toBe(3);
    } finally {
      await owner.query(
        'DROP TRIGGER p08_fixture_fault ON hospitalflow_workflow.outbox; DROP FUNCTION hospitalflow_coordination.p08_fixture_fault()',
      );
    }
    await post(path, physician, body, 200, key);
    await owner.query(
      "UPDATE hospitalflow_care.care_team_assignments SET ended_at=GREATEST(started_at,clock_timestamp()) WHERE encounter_id=$1 AND staff_id=$2 AND kind='PHYSICIAN'",
      [encounterId, physician.staffId],
    );
    expect(errorCode(await get(reviewPath(reviewId), physician, 404))).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect(errorCode(await post(path, physician, body, 404, key))).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect((await get(reviews)).body.data).not.toContainEqual(
      expect.objectContaining({ reviewId }),
    );
  });

  it('requires a live doctor role for dossier reads, commands and retained results', async () => {
    const doctor = await actor('DOCTOR');
    const { reviewId, requestId } = await offer(doctor);
    await startReview(reviewId, doctor);
    const path = reviewPath(reviewId) + '/responses';
    const input = { version: 3, outcome: 'REVIEW_COMPLETED' };
    const key = randomUUID();
    const { body } = await post(path, doctor, input, 200, key);
    const events = await eventEvidence(requestId);
    expect(
      (await get(reviewPath(reviewId), doctor)).body.data.response.responseId,
    ).toBe(body.data.responseId);

    await owner.query(
      'UPDATE hospitalflow_iam.membership_roles SET revoked_at=GREATEST(created_at,clock_timestamp()) WHERE membership_id=$1',
      [doctor.membershipId],
    );
    expect(errorCode(await get(reviewPath(reviewId), doctor, 403))).toBe(
      'PERMISSION_DENIED',
    );
    expect(errorCode(await post(path, doctor, input, 403, key))).toBe(
      'PERMISSION_DENIED',
    );
    await expect(
      native(
        doctor,
        'SELECT * FROM hospitalflow_coordination.read_doctor_review($1,$2)',
        [hospital, reviewId],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await eventEvidence(requestId)).toEqual(events);
  });
});
