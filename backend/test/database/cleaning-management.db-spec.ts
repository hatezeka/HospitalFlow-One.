import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import {
  type OpenApiDocument,
  buildOpenApiDocument,
} from '../../src/http/openapi-document.js';
import { cleaningPath } from '../../src/modules/cleaning-management/cleaning-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import {
  type CleaningActor,
  seedCleaningData,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  appointmentManagementMigration,
  cleaningManagementMigration,
  ambulanceManagementMigration,
  ambulanceTransportMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Cluster = Awaited<ReturnType<typeof startPostgres>>;
type Work = {
  requestId: string;
  taskId: string;
  requestVersion: number;
  taskVersion: number;
  taskStatus: string;
};
const runtimeArtifact = process.env.HOSPITALFLOW_P10_RUNTIME_ARTIFACT;
const requestTemplate = '/requests/{requestId}';
const taskTemplate = '/tasks/{taskId}';
const departmentTemplate = '/departments/{departmentId}';
const scheduleTemplate = '/schedules/{scheduleId}';
const itemTemplate = taskTemplate + '/attempts/{attemptId}/items/{itemId}';
const taskPath = (row: Work) => '/tasks/' + row.taskId;
const requestPath = (row: Work) => '/requests/' + row.requestId;
const errorCode = (response: Response) => response.body.error.code as string;

async function priorContractFailures(runtime: Client) {
  const codes = [];
  for (const query of [
    'SELECT id FROM hospitalflow_cleaning.locations',
    'SELECT id FROM hospitalflow_cleaning.categories',
    'SELECT task_id FROM hospitalflow_cleaning.request_details',
    'SELECT id FROM hospitalflow_cleaning.execution_attempts',
    'SELECT id FROM hospitalflow_cleaning.checklist_templates',
    'SELECT id FROM hospitalflow_cleaning.schedules',
    'SELECT id FROM hospitalflow_cleaning.schedule_occurrences',
    'SELECT staff_id FROM hospitalflow_workflow.task_assignments',
    'SELECT id FROM hospitalflow_workflow.workflow_events',
    'SELECT hospitalflow_cleaning.staff_actor(NULL,NULL,NULL,NULL)',
  ]) {
    try {
      codes.push('rows:' + (await runtime.query(query)).rowCount);
    } catch (error) {
      codes.push((error as { code: string }).code);
    }
  }
  return codes;
}

async function migrationHistory(owner: Client) {
  return (
    await owner.query<{ migration_name: string; checksum: string }>(
      'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
}

describe('P10 Cleaning and Hygiene through the restricted PostgreSQL runtime', () => {
  let fixture: Cluster;
  let databaseStopped = false;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let before: Awaited<ReturnType<typeof migrationHistory>>;
  let historicalWork: Work;
  let denied: string[];
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let http: ReturnType<typeof request>;
  let validate: ReturnType<typeof createResponseValidator>;
  const verifiedOperations = new Set<string>();

  async function work(requestId: string) {
    const result = await owner.query<Work>(
      `
      SELECT r.id "requestId",t.id "taskId",r.version "requestVersion",t.version "taskVersion",t.status "taskStatus"
      FROM hospitalflow_cleaning.request_details d
      JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id,r.id)=(d.hospital_id,d.request_id)
      JOIN hospitalflow_workflow.tasks t ON (t.hospital_id,t.id)=(d.hospital_id,d.task_id)
      WHERE d.request_id=$1`,
      [requestId],
    );
    expect(result.rowCount).toBe(1);
    return result.rows[0];
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p10_cleaning_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const config = await fixture.stageMigrations('appointment-management');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    before = await migrationHistory(owner);
    data = await seedCleaningData(owner, runtime);
    historicalWork = await work(data.historicRequestId);
    denied = await priorContractFailures(runtime);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    auth = await startTlsSyntheticAuthProvider();
    if (runtimeArtifact) {
      production = await startCompiledApiRuntime(
        'p10',
        runtimeArtifact,
        fixture.urlFor(roles.runtime),
        auth.config,
        auth.certificate,
      );
      http = request(production.origin);
      validate = createResponseValidator(
        JSON.parse(
          await readFile('../docs/architecture/openapi.json', 'utf8'),
        ) as OpenApiDocument,
      );
    } else {
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(AppConfig)
        .useValue({
          settings: validateConfig({
            NODE_ENV: 'test',
            ...auth.config,
            TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
            DATABASE_POOL_MAX: '5',
          }),
        })
        .compile();
      app = await startApiTestApp(module);
      http = request(app.app.getHttpServer());
      validate = createResponseValidator(buildOpenApiDocument(app.app));
    }
  });

  afterAll(async () => {
    try {
      await app?.app.close();
      await production?.stop();
    } finally {
      try {
        await auth?.close();
      } finally {
        if (!databaseStopped) await fixture?.stop();
      }
    }
  });

  function call(
    method: 'get' | 'post',
    path: string,
    who: CleaningActor,
    options: { template?: string; key?: string; hospital?: string } = {},
  ) {
    const correlation = randomUUID();
    const template = cleaningPath + (options.template ?? path.split('?')[0]);
    const test = http[method](cleaningPath + path)
      .auth(auth.token(who.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? data.hospital)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, body, headers }: Response) => {
        validate({
          method: method.toUpperCase(),
          path: template,
          status,
          body,
          headers,
        });
        if (status === 200)
          verifiedOperations.add(method.toUpperCase() + ' ' + template);
      });
    return method === 'post'
      ? test.set('Idempotency-Key', options.key ?? randomUUID())
      : test;
  }
  const get = (
    path: string,
    actor: CleaningActor,
    template?: string,
    status = 200,
  ) => call('get', path, actor, { template }).expect(status);
  const post = (
    path: string,
    actor: CleaningActor,
    body: object,
    template?: string,
    status = 200,
    key?: string,
  ) => call('post', path, actor, { template, key }).send(body).expect(status);
  const task = (
    row: Work,
    who = data.supervisor,
    scope = 'supervisor',
    status = 200,
  ) => get(taskPath(row) + '?perspective=' + scope, who, taskTemplate, status);
  const checklist = (
    row: Work,
    who = data.worker,
    scope = 'worker',
    attemptId?: string,
    status = 200,
  ) =>
    get(
      taskPath(row) +
        '/checklist?perspective=' +
        scope +
        (attemptId ? '&attemptId=' + attemptId : ''),
      who,
      taskTemplate + '/checklist',
      status,
    );
  const taskAction = (
    row: Work,
    path: string,
    who: CleaningActor,
    body: object,
    status = 200,
    key?: string,
  ) => post(taskPath(row) + path, who, body, taskTemplate + path, status, key);

  async function requestWork(who = data.supervisor) {
    const response = await post('/requests/operational', who, {
      locationId: data.locationId,
      categoryId: data.categoryId,
    });
    return work(response.body.data.requestId as string);
  }

  async function assign(
    row: Work,
    worker = data.worker,
    replaceActive = false,
  ) {
    const { taskVersion } = await work(row.requestId);
    return (
      await taskAction(row, '/assignments', data.supervisor, {
        workerId: worker.staffId,
        replaceActive,
        version: taskVersion,
      })
    ).body.data.assignmentId as string;
  }

  const respond = (
    assignmentId: string,
    who: CleaningActor,
    accept: boolean,
    version: number,
    status = 200,
  ) =>
    post(
      '/assignments/' + assignmentId + '/respond',
      who,
      { accept, version },
      '/assignments/{assignmentId}/respond',
      status,
    );

  async function start(row: Work, worker = data.worker) {
    const assignmentId = await assign(row, worker);
    await respond(
      assignmentId,
      worker,
      true,
      (await work(row.requestId)).taskVersion,
    );
    return (
      await taskAction(row, '/start', worker, {
        version: (await work(row.requestId)).taskVersion,
      })
    ).body.data.attemptId as string;
  }

  async function record(
    row: Work,
    attemptId: string,
    itemId: string,
    outcome = 'PASS',
    who = data.worker,
    status = 200,
    key?: string,
  ) {
    const version = (await work(row.requestId)).taskVersion;
    return post(
      taskPath(row) + '/attempts/' + attemptId + '/items/' + itemId,
      who,
      { outcome, version },
      itemTemplate,
      status,
      key,
    );
  }
  async function submit(row: Work, who = data.worker, status = 200) {
    return taskAction(
      row,
      '/submit',
      who,
      { version: (await work(row.requestId)).taskVersion },
      status,
    );
  }
  async function inspect(
    row: Work,
    decision: 'APPROVE' | 'REJECT',
    who = data.supervisor,
    status = 200,
  ) {
    return taskAction(
      row,
      '/inspection',
      who,
      {
        decision,
        version: (await work(row.requestId)).taskVersion,
        ...(decision === 'REJECT' && { reason: 'CHECKLIST_FAILED' }),
      },
      status,
    );
  }
  async function finish(row: Work, cancel = false, status = 200) {
    const { requestVersion, taskVersion } = await work(row.requestId);
    return post(
      requestPath(row) + '/finish',
      data.supervisor,
      { cancel, requestVersion, taskVersion },
      requestTemplate + '/finish',
      status,
    );
  }
  async function requiredItem(row: Work, who = data.worker) {
    const view = (await checklist(row, who)).body.data;
    return view.items.find((item: { mandatory: boolean }) => item.mandatory)
      .itemId as string;
  }

  it('reproduces the missing restricted Cleaning integration contracts at migration 27', () => {
    expect(before).toHaveLength(27);
    expect(before.at(-1)?.migration_name).toBe(appointmentManagementMigration);
    expect(historicalWork.taskStatus).toBe('ASSIGNED');
    expect(denied).toEqual([
      ...Array<string>(7).fill('42501'),
      'rows:0',
      '42501',
      '42501',
    ]);
  });

  it('upgrades populated P09, preserves its migration checksums and grants only the Cleaning bindings', async () => {
    const deployed = await migrationHistory(owner);
    expect(deployed.slice(0, 27)).toEqual(before);
    expect(deployed).toHaveLength(36);
    expect(deployed[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29]?.migration_name).toBe(ambulanceTransportMigration);
    for (const migration of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + migration.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        migration.checksum,
      );
    }
    expect(await work(data.historicRequestId)).toEqual(historicalWork);
    expect(
      (await runPrisma(fixture, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await migrationHistory(owner)).toEqual(deployed);
    const security = await owner.query<{ name: string; allowed: boolean }>(`
      SELECT p.proname AS name,
        p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp']
        AND has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE')
        AND NOT has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE')
        AND NOT has_function_privilege('hospitalflow_notification_worker',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0) AS allowed
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_cleaning' AND (p.proname LIKE 'read_management_%' OR p.proname='create_encounter_request')
      ORDER BY p.proname`);
    expect(security.rows).toHaveLength(12);
    expect(security.rows.every((entry) => entry.allowed)).toBe(true);
    await expect(
      runtime.query(
        'SELECT task_id FROM hospitalflow_cleaning.request_details',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_cleaning.management_task_reader(NULL,NULL,NULL)',
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('completes the patient-to-worker-to-supervisor lifecycle and preserves cross-domain state', async () => {
    const snapshot = await data.seedRelatedState();
    const prior = await snapshot();
    expect(prior).toMatchObject({
      location: { bed_id: data.patient.bedId, ended_at: null },
      reservation: { released_at: null },
      asset: { condition: 'UNDER_MAINTENANCE' },
      ambulance: { availability: 'MAINTENANCE' },
      custodyRecords: 0,
    });
    const initial = await post('/requests/self', data.patient, {
      encounterId: data.patient.encounterId,
    });
    const row = await work(initial.body.data.requestId as string);
    const priorityBody = {
      priority: 'HIGH',
      requestVersion: row.requestVersion,
      taskVersion: row.taskVersion,
    };
    await taskAction(row, '/priority', data.worker, priorityBody, 403);
    await taskAction(row, '/priority', data.supervisor, priorityBody);
    expect(
      errorCode(
        await taskAction(row, '/priority', data.supervisor, priorityBody, 409),
      ),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    const progress = async () =>
      (
        await get(
          requestPath(row) + '?perspective=patient',
          data.patient,
          requestTemplate,
        )
      ).body.data;
    expect(await progress()).toMatchObject({
      requestId: row.requestId,
      status: 'OPEN',
      taskStatus: 'PENDING',
      priority: 'HIGH',
    });
    expect(await progress()).toMatchObject({ priority: 'HIGH' });
    const supervisorDepartments = await get('/supervisors/me/departments', data.supervisor);
    expect(supervisorDepartments.body.data).toEqual([
      { departmentId: data.department, code: expect.any(String), name: 'Synthetic department' },
    ]);
    const me = (await get('/workers/me', data.worker)).body.data;
    expect(me).toEqual([
      expect.objectContaining({
        staffId: data.worker.staffId,
        departmentId: data.department,
      }),
    ]);
    const dept = '/departments/' + data.department;
    const eligible = (
      await get(
        dept + '/workers',
        data.supervisor,
        departmentTemplate + '/workers',
      )
    ).body.data;
    expect(eligible).toContainEqual(
      expect.objectContaining({ staffId: data.worker.staffId }),
    );
    expect(eligible).not.toContainEqual(
      expect.objectContaining({ staffId: data.outsider.staffId }),
    );
    const attempt = await start(row);
    const inbox = (
      await get(
        dept + '/tasks?perspective=worker&status=IN_PROGRESS',
        data.worker,
        departmentTemplate + '/tasks',
      )
    ).body.data;
    expect(inbox).toContainEqual(
      expect.objectContaining({
        taskId: row.taskId,
        attemptId: attempt,
        roomId: data.patient.roomId,
      }),
    );
    expect((await task(row, data.worker, 'worker')).body.data).toMatchObject({
      taskStatus: 'IN_PROGRESS',
      attemptId: attempt,
    });
    const list = (await checklist(row)).body.data;
    expect(list).toMatchObject({
      revisionId: data.revisionId,
      revision: 1,
      attemptId: attempt,
    });
    expect(
      list.items.map((item: { mandatory: boolean }) => item.mandatory),
    ).toEqual([true, false]);
    await submit(row, data.worker, 409);
    await finish(row, false, 409);
    for (const item of list.items as { itemId: string; mandatory: boolean }[]) {
      await record(
        row,
        attempt,
        item.itemId,
        item.mandatory ? 'PASS' : 'NOT_APPLICABLE',
      );
    }
    const verificationId = (await submit(row)).body.data.verificationId;
    expect(await progress()).toMatchObject({
      status: 'OPEN',
      taskStatus: 'PENDING_VERIFICATION',
    });
    const inspections = (
      await get(
        dept + '/inspections',
        data.supervisor,
        departmentTemplate + '/inspections',
      )
    ).body.data;
    expect(inspections).toContainEqual(
      expect.objectContaining({
        taskId: row.taskId,
        pendingVerificationId: verificationId,
      }),
    );
    expect(
      (await checklist(row, data.supervisor, 'supervisor', attempt)).body.data
        .items[0].outcome,
    ).toBe('PASS');
    await inspect(row, 'APPROVE');
    expect(await progress()).toMatchObject({
      status: 'OPEN',
      taskStatus: 'VERIFIED',
    });
    await finish(row);
    expect(await progress()).toMatchObject({
      status: 'COMPLETED',
      taskStatus: 'COMPLETED',
    });
    const more = (
      await get(
        requestPath(row) + '/history?limit=1',
        data.supervisor,
        requestTemplate + '/history',
      )
    ).body;
    expect(more.data).toHaveLength(1);
    const older = (
      await get(
        requestPath(row) +
          '/history?limit=1&cursor=' +
          encodeURIComponent(more.meta.pagination.nextCursor),
        data.supervisor,
        requestTemplate + '/history',
      )
    ).body.data;
    expect(older[0].eventId).not.toBe(more.data[0].eventId);
    await checklist(row, data.worker, 'worker', attempt, 404);
    expect(await snapshot()).toEqual(prior);
    const emergencyWork = await work(
      (
        await post('/requests/operational', data.supervisor, {
          locationId: data.emergencyLocationId,
          categoryId: data.categoryId,
        })
      ).body.data.requestId,
    );
    const emergencyAttempt = await start(emergencyWork);
    await record(
      emergencyWork,
      emergencyAttempt,
      await requiredItem(emergencyWork),
    );
    await submit(emergencyWork);
    await inspect(emergencyWork, 'APPROVE');
    await finish(emergencyWork);
    expect(await snapshot()).toEqual(prior);
  });

  it('uses the exact nurse Care relationship and returns only operational room facts to staff', async () => {
    const {
      nurse,
      unrelatedNurse,
      patient,
      otherPatient,
      worker,
      supervisor,
      locationId,
      otherLocationId,
      categoryId,
    } = data;
    const input = { encounterId: patient.encounterId };
    await post('/requests/assisted', unrelatedNurse, input, undefined, 404);
    await call('post', '/requests/assisted', nurse, {
      hospital: data.foreignHospital,
    })
      .send(input)
      .expect(403);
    await post(
      '/requests/self',
      patient,
      { encounterId: otherPatient.encounterId },
      undefined,
      404,
    );
    await post(
      '/requests/self',
      patient,
      { ...input, roomId: otherPatient.roomId },
      undefined,
      400,
    );
    const assisted = await work(
      (await post('/requests/assisted', nurse, input)).body.data
        .requestId as string,
    );
    expect(
      (
        await get(
          requestPath(assisted) + '?perspective=originator',
          nurse,
          requestTemplate,
        )
      ).body.data.requestId,
    ).toBe(assisted.requestId);
    await get(
      requestPath(assisted) + '?perspective=originator',
      unrelatedNurse,
      requestTemplate,
      404,
    );
    await get(
      requestPath(assisted) + '?perspective=patient',
      otherPatient,
      requestTemplate,
      404,
    );
    expect(
      (
        await get(
          requestPath(assisted) + '?perspective=patient',
          patient,
          requestTemplate,
        )
      ).body.data.requestId,
    ).toBe(assisted.requestId);
    const dept = '/departments/' + data.department;
    const locations = (
      await get(dept + '/locations', nurse, departmentTemplate + '/locations')
    ).body.data;
    expect(locations).toContainEqual(
      expect.objectContaining({ locationId, roomId: patient.roomId }),
    );
    expect(locations).not.toContainEqual(
      expect.objectContaining({ locationId: otherLocationId }),
    );
    expect(
      (
        await get(
          dept + '/categories',
          nurse,
          departmentTemplate + '/categories',
        )
      ).body.data,
    ).toContainEqual(
      expect.objectContaining({ categoryId, code: 'ROOM_CLEANING' }),
    );
    await post(
      '/requests/operational',
      nurse,
      { locationId: otherLocationId, categoryId },
      undefined,
      404,
    );
    await requestWork(nurse);
    await assign(assisted);
    const view = (await task(assisted, worker, 'worker')).body.data;
    expect(view).toMatchObject({
      roomId: patient.roomId,
      taskStatus: 'ASSIGNED',
    });
    for (const key of [
      'patientId',
      'encounterId',
      'description',
      'contact',
      'originatorMembershipId',
      'patientName',
    ])
      expect(view).not.toHaveProperty(key);
    const raw = await owner.query(
      'SELECT patient_id,encounter_id FROM hospitalflow_workflow.service_requests WHERE id=$1',
      [assisted.requestId],
    );
    expect(raw.rows[0]).toEqual({ patient_id: null, encounter_id: null });
    await http
      .get('/api/v1/hospitals/workflow/tasks/' + assisted.taskId)
      .auth(auth.token(worker.subject), { type: 'bearer' })
      .set('X-Hospital-Id', data.hospital)
      .expect(404);
    await http
      .post('/api/v1/hospitals/workflow/tasks/' + assisted.taskId + '/complete')
      .auth(auth.token(worker.subject), { type: 'bearer' })
      .set('X-Hospital-Id', data.hospital)
      .set('Idempotency-Key', randomUUID())
      .send({ version: 1 })
      .expect(404);
    await get(
      requestPath(assisted) + '/history',
      worker,
      requestTemplate + '/history',
      403,
    );
    await get(
      requestPath(assisted) + '/history',
      supervisor,
      requestTemplate + '/history',
    );
  });

  it('records assignment rejection and reassignment without granting a previous worker continuing access', async () => {
    const row = await requestWork();
    const assignPath = '/assignments';
    const initial = {
      workerId: data.worker.staffId,
      replaceActive: false,
      version: 0,
    };
    await taskAction(row, assignPath, data.worker, initial, 403);
    await taskAction(
      row,
      assignPath,
      data.supervisor,
      { ...initial, workerId: data.outsider.staffId },
      404,
    );
    const first = await assign(row);
    await respond(first, data.colleague, true, 1, 404);
    await respond(first, data.worker, false, 1);
    expect((await work(row.requestId)).taskStatus).toBe('PENDING');
    const stale = await taskAction(
      row,
      assignPath,
      data.supervisor,
      initial,
      409,
    );
    expect(errorCode(stale)).toBe('EXPECTED_VERSION_CONFLICT');
    const second = await assign(row);
    await respond(
      second,
      data.worker,
      true,
      (await work(row.requestId)).taskVersion,
    );
    const third = await assign(row, data.colleague, true);
    const page = (
      await get(
        taskPath(row) + '/assignments?perspective=supervisor',
        data.supervisor,
        taskTemplate + '/assignments',
      )
    ).body.data;
    expect(page).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assignmentId: first, status: 'REJECTED' }),
        expect.objectContaining({ assignmentId: second, status: 'REVOKED' }),
        expect.objectContaining({ assignmentId: third, status: 'OFFERED' }),
      ]),
    );
    await task(row, data.worker, 'worker', 404);
    const own = (
      await get(
        taskPath(row) + '/assignments?perspective=worker',
        data.colleague,
        taskTemplate + '/assignments',
      )
    ).body.data;
    expect(own).toEqual([
      expect.objectContaining({
        assignmentId: third,
        staffId: data.colleague.staffId,
      }),
    ]);
  });

  it('requires independent reinspection with fresh evidence and retains the failed attempt', async () => {
    const dual = await data.actor(
      ['CLEANER', 'CLEANING_SUPERVISOR'],
      data.department,
    );
    const row = await requestWork();
    const first = await start(row, dual);
    const itemId = await requiredItem(row, dual);
    await record(row, first, itemId, 'NOT_APPLICABLE', dual, 409);
    await record(row, first, itemId, 'FAILED', dual);
    const rejectedId = (await submit(row, dual)).body.data.verificationId;
    await inspect(row, 'APPROVE', dual, 404);
    await inspect(row, 'APPROVE', data.supervisor, 409);
    await inspect(row, 'REJECT');
    expect((await work(row.requestId)).taskStatus).toBe('IN_PROGRESS');
    await finish(row, false, 409);
    const attempts = (
      await get(
        taskPath(row) + '/attempts?perspective=supervisor',
        data.supervisor,
        taskTemplate + '/attempts',
      )
    ).body.data;
    expect(attempts).toHaveLength(2);
    const corrective = attempts.find(
      (entry: { attemptNumber: number }) => entry.attemptNumber === 2,
    );
    expect(corrective).toMatchObject({
      correctsVerificationId: rejectedId,
      inspectionStatus: null,
      revisionId: data.revisionId,
    });
    expect(attempts).toContainEqual(
      expect.objectContaining({
        attemptId: first,
        verificationId: rejectedId,
        inspectionStatus: 'REJECTED',
        rejectionReason: 'CHECKLIST_FAILED',
      }),
    );
    expect(
      (await checklist(row, data.supervisor, 'supervisor', first)).body.data
        .items[0].outcome,
    ).toBe('FAILED');
    expect(
      (await checklist(row, dual, 'worker', corrective.attemptId)).body.data
        .items[0].outcome,
    ).toBeNull();
    await submit(row, dual, 409);
    await record(row, first, itemId, 'PASS', dual, 404);
    await record(row, corrective.attemptId, itemId, 'PASS', dual);
    await submit(row, dual);
    await inspect(row, 'APPROVE');
    await finish(row);
    expect((await work(row.requestId)).taskStatus).toBe('COMPLETED');
    expect(
      (await checklist(row, data.supervisor, 'supervisor', first)).body.data
        .items[0].outcome,
    ).toBe('FAILED');
  });

  it('uses authoritative local dates and deduplicates scheduled generation across keys', async () => {
    const schedule = {
      locationId: data.locationId,
      categoryId: data.categoryId,
      active: true,
      effectiveFrom: '2025-01-01',
      effectiveTo: '2025-12-31',
      localTime: '02:30:00',
      weekday: 7,
    };
    await post('/schedules', data.worker, schedule, undefined, 403);
    const created = await post('/schedules', data.supervisor, schedule);
    const scheduleId = created.body.data.scheduleId as string;
    const path = '/schedules/' + scheduleId;
    const dept = '/departments/' + data.department;
    expect(
      (
        await get(
          dept + '/schedules',
          data.supervisor,
          departmentTemplate + '/schedules',
        )
      ).body.data,
    ).toContainEqual(
      expect.objectContaining({
        scheduleId,
        version: 1,
        weekday: 7,
        localTime: '02:30:00',
        timeZone: 'Europe/Berlin',
      }),
    );
    await get(
      '/departments/' + data.otherDepartment + '/schedules',
      data.supervisor,
      departmentTemplate + '/schedules',
      404,
    );
    const occurrence = path + '/occurrences';
    const template = scheduleTemplate + '/occurrences';
    const version = 1;
    await post(
      occurrence,
      data.supervisor,
      { localDate: '2025-03-30', version },
      template,
      409,
    );
    await post(
      occurrence,
      data.supervisor,
      { localDate: '2025-10-27', version },
      template,
      409,
    );
    const payload = { localDate: '2025-10-26', version };
    const key = randomUUID();
    const outcomes = await Promise.all([
      post(occurrence, data.supervisor, payload, template, 200, key),
      post(occurrence, data.supervisor, payload, template),
    ]);
    expect(outcomes[0].body.data).toEqual(outcomes[1].body.data);
    expect(
      errorCode(
        await post(
          occurrence,
          data.supervisor,
          { ...payload, localDate: '2025-10-19' },
          template,
          409,
          key,
        ),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    const listed = (await get(occurrence, data.supervisor, template)).body.data;
    expect(listed).toEqual([
      expect.objectContaining({
        requestId: outcomes[0].body.data.requestId,
        localDate: '2025-10-26',
        dueAt: '2025-10-26T01:30:00.000Z',
        scheduleVersion: 1,
      }),
    ]);
    const effects = await owner.query(
      `
      SELECT count(*)::int AS effects FROM hospitalflow_workflow.outbox
      WHERE event_type='cleaning.schedule.generated' AND payload->>'requestId'=$1`,
      [outcomes[0].body.data.requestId],
    );
    expect(effects.rows[0].effects).toBe(1);
    await post(
      path,
      data.supervisor,
      { ...schedule, active: false, version },
      scheduleTemplate,
    );
    expect(
      (await get(path, data.supervisor, scheduleTemplate)).body.data,
    ).toMatchObject({ active: false, version: 2 });
    expect(
      errorCode(
        await post(
          path,
          data.supervisor,
          { ...schedule, version },
          scheduleTemplate,
          409,
        ),
      ),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    await post(
      occurrence,
      data.supervisor,
      { localDate: '2025-10-19', version: 2 },
      template,
      409,
    );
    const revisions = (
      await get(
        path + '/revisions',
        data.supervisor,
        scheduleTemplate + '/revisions',
      )
    ).body.data;
    expect(
      revisions.map((entry: { version: number }) => entry.version),
    ).toEqual([2, 1]);
  });

  it('publishes checklist revisions through admin authority while existing work stays pinned', async () => {
    const {
      auditor,
      worker,
      supervisor,
      templateId,
      steps,
      bathroomCategoryId,
      bathroomId,
      revisionId,
    } = data;
    await get('/checklists', supervisor, undefined, 403);
    const first = (await get('/checklists', auditor)).body.data;
    expect(first).toContainEqual(
      expect.objectContaining({ templateId, version: 1 }),
    );
    const record = (
      await post('/checklists', auditor, {
        categoryId: bathroomCategoryId,
        code: 'P10-BATH',
        name: 'Synthetic checklist',
      })
    ).body.data;
    const template = '/checklists/{templateId}/revisions';
    const roomPath = '/checklists/' + templateId + '/revisions';
    const bathroomPath = '/checklists/' + record.templateId + '/revisions';
    await post(
      bathroomPath,
      auditor,
      { version: 0, items: [{ ...steps[0], mandatory: false }] },
      template,
      400,
    );
    await post(
      bathroomPath,
      worker,
      { version: 0, items: steps },
      template,
      403,
    );
    await post(bathroomPath, auditor, { version: 0, items: steps }, template);
    await post('/requests/operational', supervisor, {
      locationId: bathroomId,
      categoryId: bathroomCategoryId,
    });
    const updated = (
      await post(
        roomPath,
        auditor,
        {
          version: 1,
          items: [{ ...steps[0], label: 'Synthetic revised item' }, steps[1]],
        },
        template,
      )
    ).body.data.revisionId;
    const versions = (await get(roomPath, auditor, template)).body.data;
    expect(versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ revisionId: updated, version: 2 }),
        expect.objectContaining({ revisionId, version: 1 }),
      ]),
    );
    const pinned = await work(data.historicRequestId);
    expect((await checklist(pinned, worker)).body.data.revisionId).toBe(
      revisionId,
    );
    const newTask = await requestWork();
    await assign(newTask);
    expect((await checklist(newTask, worker)).body.data.revisionId).toBe(
      updated,
    );
  });

  it('binds each signed page to actor and filters, then removes patient progress after linkage revocation', async () => {
    const { patient, otherPatient, nurse, hospital } = data;
    for (let i = 0; i < 2; i++) {
      await post('/requests/self', otherPatient, {
        encounterId: otherPatient.encounterId,
      });
    }
    const feed = '/requests?perspective=patient&limit=1';
    const page = (await get(feed, otherPatient)).body;
    expect(page.data).toHaveLength(1);
    const next = encodeURIComponent(page.meta.pagination.nextCursor);
    const second = (await get(feed + '&cursor=' + next, otherPatient)).body;
    expect(second.data[0].requestId).not.toBe(page.data[0].requestId);
    expect(
      errorCode(await get(feed + '&cursor=' + next, patient, '/requests', 400)),
    ).toBe('CURSOR_INVALID');
    expect(
      errorCode(
        await get(
          feed + '&status=OPEN&cursor=' + next,
          otherPatient,
          '/requests',
          400,
        ),
      ),
    ).toBe('CURSOR_INVALID');
    const linked = page.data[0].requestId as string;
    const sync = await fixture.connect(roles.sync);
    await sync.query(
      'SELECT hospitalflow_care.set_patient_account($1,$2,$3,false)',
      [hospital, otherPatient.patientId, otherPatient.profileId],
    );
    await get(
      '/requests/' + linked + '?perspective=patient',
      otherPatient,
      requestTemplate,
      404,
    );
    expect(
      (await get(feed + '&cursor=' + next, otherPatient)).body.data,
    ).toEqual([]);
    await post(
      '/requests/self',
      otherPatient,
      { encounterId: otherPatient.encounterId },
      undefined,
      404,
    );
    const assisted = await work(
      (
        await post('/requests/assisted', nurse, {
          encounterId: patient.encounterId,
        })
      ).body.data.requestId,
    );
    await owner.query(
      `UPDATE hospitalflow_care.care_team_assignments SET ended_at=GREATEST(started_at,clock_timestamp())
      WHERE hospital_id=$1 AND encounter_id=$2 AND staff_id=$3 AND ended_at IS NULL`,
      [hospital, patient.encounterId, nurse.staffId],
    );
    await get(
      requestPath(assisted) + '?perspective=originator',
      nurse,
      requestTemplate,
      404,
    );
    await post(
      '/requests/assisted',
      nurse,
      { encounterId: patient.encounterId },
      undefined,
      404,
    );
  });

  it('rolls back execution, audit, outbox and claim together and serializes matching requests', async () => {
    const row = await requestWork();
    const attemptId = await start(row);
    const itemId = await requiredItem(row);
    const path = taskPath(row) + '/attempts/' + attemptId + '/items/' + itemId;
    const key = randomUUID();
    const version = (await work(row.requestId)).taskVersion;
    const body = { version, outcome: 'PASS' };
    const snapshot = async () =>
      (
        await owner.query(
          `
      SELECT
        (SELECT count(*)::int FROM hospitalflow_cleaning.item_results WHERE attempt_id=$1) AS items,
        (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events WHERE request_id=$2 AND event_type='cleaning.checklist.recorded') AS events,
        (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'requestId'=$2::uuid::text AND event_type='cleaning.checklist.recorded') AS publications,
        (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE key=$3) AS claims`,
          [attemptId, row.requestId, key],
        )
      ).rows[0];
    const empty = { items: 0, events: 0, publications: 0, claims: 0 };
    expect(await snapshot()).toEqual(empty);
    await owner.query(`CREATE FUNCTION hospitalflow_meta.p10_outbox_fixture_failure()
      RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
      BEGIN
        IF NEW.event_type='cleaning.checklist.recorded' THEN
          RAISE EXCEPTION 'Synthetic failure in outbox' USING ERRCODE='23514';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER p10_outbox_fixture_failure BEFORE INSERT ON hospitalflow_workflow.outbox
      FOR EACH ROW EXECUTE FUNCTION hospitalflow_meta.p10_outbox_fixture_failure()`);
    try {
      expect(
        errorCode(await post(path, data.worker, body, itemTemplate, 409, key)),
      ).toBe('BUSINESS_STATE_CONFLICT');
      expect((await work(row.requestId)).taskVersion).toBe(version);
      expect(await snapshot()).toEqual(empty);
    } finally {
      await owner.query(`DROP TRIGGER p10_outbox_fixture_failure ON hospitalflow_workflow.outbox;
        DROP FUNCTION hospitalflow_meta.p10_outbox_fixture_failure()`);
    }
    const results = await Promise.all([
      post(path, data.worker, body, itemTemplate, 200, key),
      post(path, data.worker, body, itemTemplate, 200, key),
    ]);
    expect(results[0].body.data).toEqual(results[1].body.data);
    expect(await snapshot()).toEqual({
      items: 1,
      events: 1,
      publications: 1,
      claims: 1,
    });
    expect((await work(row.requestId)).taskVersion).toBe(version + 1);
    expect(
      errorCode(
        await post(
          path,
          data.worker,
          { ...body, outcome: 'FAILED' },
          itemTemplate,
          409,
          key,
        ),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    expect(
      errorCode(await post(path, data.worker, body, itemTemplate, 409)),
    ).toBe('EXPECTED_VERSION_CONFLICT');
  });

  async function blockedBy(client: Client) {
    const pid = (
      await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
    ).rows[0].pid;
    for (let round = 0; round < 80; round++) {
      const state = await owner.query<{ blocked: boolean }>(
        `
        SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE $1::int=ANY(pg_blocking_pids(a.pid))) AS blocked`,
        [pid],
      );
      if (state.rows[0].blocked) return;
      await delay(25);
    }
    throw new Error(
      'The protected HTTP operation did not reach the expected live database lock.',
    );
  }

  it('rechecks active staff scope after context guards when a department assignment is revoked in flight', async () => {
    const departing = await data.actor(['CLEANER'], data.department);
    const row = await requestWork();
    const attempt = await start(row, departing);
    const item = await requiredItem(row, departing);
    const blocker = await fixture.connect(roles.migration);
    await blocker.query('BEGIN');
    let response: Promise<Response> | undefined;
    try {
      await blocker.query(
        `UPDATE hospitalflow_care.staff_department_assignments
        SET ended_at=GREATEST(started_at,clock_timestamp()) WHERE staff_id=$1 AND ended_at IS NULL`,
        [departing.staffId],
      );
      response = Promise.resolve(
        post(
          taskPath(row) + '/attempts/' + attempt + '/items/' + item,
          departing,
          { version: (await work(row.requestId)).taskVersion, outcome: 'PASS' },
          itemTemplate,
          404,
        ),
      );
      void response.catch(() => undefined);
      await blockedBy(blocker);
      await blocker.query('COMMIT');
      expect(errorCode(await response)).toBe('RESOURCE_NOT_FOUND');
    } finally {
      await blocker.query('ROLLBACK');
      if (response) await Promise.allSettled([response]);
    }
    const stored = await owner.query(
      'SELECT id FROM hospitalflow_cleaning.item_results WHERE attempt_id=$1',
      [attempt],
    );
    expect(stored.rowCount).toBe(0);
  });

  it('rechecks assignment ownership when a protected checklist read waits on native reassignment', async () => {
    const freshWorker = await data.actor(['CLEANER'], data.department);
    const row = await requestWork();
    const attempt = await start(row, freshWorker);
    const blocker = await fixture.connect(roles.runtime);
    const version = (await work(row.requestId)).taskVersion;
    await blocker.query('BEGIN');
    let response: Promise<Response> | undefined;
    try {
      await blocker.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [data.supervisor.subject],
      );
      await blocker.query(
        'SELECT hospitalflow_cleaning.assign_task($1,$2,$3,true,$4,$5)',
        [
          data.hospital,
          row.taskId,
          data.colleague.staffId,
          version,
          randomUUID(),
        ],
      );
      response = Promise.resolve(
        checklist(row, freshWorker, 'worker', attempt, 404),
      );
      void response.catch(() => undefined);
      await blockedBy(blocker);
      await blocker.query('COMMIT');
      expect(errorCode(await response)).toBe('RESOURCE_NOT_FOUND');
    } finally {
      await blocker.query('ROLLBACK');
      if (response) await Promise.allSettled([response]);
    }
    const current = (await task(row, data.colleague, 'worker')).body.data;
    expect(current).toMatchObject({ taskStatus: 'ASSIGNED', attemptId: null });
    await checklist(row, data.colleague, 'worker', attempt, 404);
  });

  it('exercises every Cleaning production operation and preserves isolated runtime health semantics', async () => {
    const reference = JSON.parse(
      await readFile('../docs/architecture/openapi.json', 'utf8'),
    ) as OpenApiDocument;
    const expected = Object.entries(reference.paths)
      .filter(([path]) => path.startsWith(cleaningPath + '/'))
      .flatMap(([path, operations]) =>
        Object.keys(operations).map(
          (method) => method.toUpperCase() + ' ' + path,
        ),
      );
    expect(expected).toHaveLength(36);
    expect([...verifiedOperations].sort()).toEqual(expected.sort());
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    await http.get('/docs').expect(404);
    await http.get('/openapi.json').expect(404);
    await http.get('/api/v1/hospitals/contract-probe').expect(404);
    if (production) {
      await fixture.stop();
      databaseStopped = true;
      await http.get('/health/ready').expect(503);
      await http.get('/health').expect(200);
    }
  });
});
