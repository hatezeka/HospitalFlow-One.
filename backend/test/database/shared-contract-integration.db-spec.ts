import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import type { OpenApiDocument } from '../../src/http/openapi-document.js';
import { appointmentsPath } from '../../src/modules/appointment-management/appointment-contracts.js';
import { cleaningPath } from '../../src/modules/cleaning-management/cleaning-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import {
  type CleaningActor,
  seedCleaningData,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  roles,
  runPrisma,
  sharedContextContractsMigration,
  equipmentManagementContractsMigration,
  startPostgres,
  transportDestinationReservationsMigration,
} from './postgres-fixture.js';

const metadataPath = '/hospitals/context/metadata';
const supervisorPath = cleaningPath + '/supervisors/me/departments';
const priorityPath = cleaningPath + '/tasks/{taskId}/priority';
const cleaningPriority = 'cleaning.priority.manage';
const requestPriority = 'workflow.request.priority.manage';
const taskPriority = 'workflow.task.priority.manage';
const priorityCodes = [cleaningPriority, requestPriority, taskPriority];
const prioritySql =
  'SELECT hospitalflow_cleaning.set_priority($1,$2,$3,$4,$5,$6) AS id';
const sqlDenied = { code: '42501' };

async function asSubject<T>(
  client: Client,
  subject: string,
  work: () => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query(
      "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
      [subject],
    );
    const result = await work();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function migrationHistory(owner: Client) {
  return (
    await owner.query<{ migration_name: string; checksum: string }>(`
      SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)
  ).rows;
}

describe('INT-01 shared contracts through the restricted PostgreSQL runtime', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let http: ReturnType<typeof request>;
  let openapi: OpenApiDocument;
  let validate: ReturnType<typeof createResponseValidator>;
  let previous: Awaited<ReturnType<typeof migrationHistory>>;
  let fixtureStopped = false;

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_int01_contracts_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const baseline = await fixture.stageMigrations(
      'transport-destination-reservations',
    );
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      baseline,
    ]);
    previous = await migrationHistory(owner);
    data = await seedCleaningData(owner, runtime);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    auth = await startTlsSyntheticAuthProvider();
    const artifact = process.env.HOSPITALFLOW_INT01_RUNTIME_ARTIFACT;
    if (artifact) {
      production = await startCompiledApiRuntime(
        'int01',
        artifact,
        fixture.urlFor(roles.runtime),
        auth.config,
        auth.certificate,
      );
      http = request(production.origin);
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
    }
    openapi = JSON.parse(
      await readFile('../docs/architecture/openapi.json', 'utf8'),
    ) as OpenApiDocument;
    validate = createResponseValidator(openapi);
  });

  afterAll(async () => {
    try {
      await app?.app.close();
      await production?.stop();
    } finally {
      try {
        await auth?.close();
      } finally {
        if (!fixtureStopped) await fixture?.stop();
      }
    }
  });

  function call(
    method: 'get' | 'post',
    path: string,
    actor: CleaningActor,
    options: {
      template?: string;
      hospital?: string;
      status?: number;
      key?: string;
    } = {},
  ) {
    const correlation = randomUUID();
    const operation = http[method](path)
      .auth(auth.token(actor.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? data.hospital)
      .set('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect('X-Request-Id', correlation)
      .expect(options.status ?? 200)
      .expect(({ body, headers, status }: Response) => {
        validate({
          method: method.toUpperCase(),
          path: options.template ?? path.split('?')[0],
          body,
          headers,
          status,
        });
      });
    return method === 'post'
      ? operation.set('Idempotency-Key', options.key ?? randomUUID())
      : operation;
  }

  const metadata = (actor: CleaningActor, hospital?: string, status?: number) =>
    call('get', metadataPath, actor, { hospital, status });
  const departments = (actor: CleaningActor, query = '', status?: number) =>
    call('get', supervisorPath + query, actor, { status });

  it('deploys migration 36 over stored records, verifies historical bytes and limits the new grants', async () => {
    expect(previous).toHaveLength(35);
    expect(previous.at(-1)).toEqual({
      migration_name: transportDestinationReservationsMigration,
      checksum:
        '8b6bf3b7812a15559413190c45da96cf157a5d1544dccba9be2bf83f1bf04306',
    });
    const applied = await migrationHistory(owner);
    expect(applied).toHaveLength(42);
    expect(applied.slice(0, 35)).toEqual(previous);
    expect(applied[35].migration_name).toBe(sharedContextContractsMigration);
    expect(applied[36].migration_name).toBe(equipmentManagementContractsMigration);
    for (const { migration_name, checksum } of applied) {
      const bytes = await readFile(
        'prisma/migrations/' + migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(checksum);
    }
    expect(
      (await runPrisma(fixture, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await migrationHistory(owner)).toEqual(applied);
    expect(
      (
        await owner.query(
          'SELECT task_id FROM hospitalflow_cleaning.request_details WHERE request_id=$1',
          [data.historicRequestId],
        )
      ).rows,
    ).toEqual([{ task_id: data.historicTask }]);

    const functions = await owner.query(
      `
      SELECT p.proname,p.prosecdef,p.proconfig,
             pg_catalog.has_function_privilege($1,p.oid,'EXECUTE') AS runtime,
             ARRAY(SELECT principal FROM unnest($2::text[]) principal
                   WHERE pg_catalog.has_function_privilege(principal,p.oid,'EXECUTE')) AS other_roles,
             EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0) AS public_grant
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE (n.nspname,p.proname) IN (
        ('hospitalflow_iam','own_hospital_metadata'),
        ('hospitalflow_cleaning','read_supervisor_departments')
      )
      ORDER BY p.proname`,
      [
        roles.runtime,
        [
          roles.sync,
          roles.notificationWorker,
          roles.anon,
          roles.authenticated,
          roles.outsider,
        ],
      ],
    );
    expect(functions.rows).toEqual(
      ['own_hospital_metadata', 'read_supervisor_departments'].map(
        (proname) => ({
          proname,
          prosecdef: true,
          proconfig: ['search_path=pg_catalog, pg_temp'],
          runtime: true,
          other_roles: [],
          public_grant: false,
        }),
      ),
    );
    await expect(
      runtime.query('SELECT name,timezone FROM hospitalflow.hospitals'),
    ).rejects.toMatchObject(sqlDenied);
    await expect(
      runtime.query(
        'SELECT hospitalflow_cleaning.lock_staff_department(NULL,NULL,NULL)',
      ),
    ).rejects.toMatchObject(sqlDenied);
  });

  it('returns only the selected hospital metadata and preserves the older identity response shapes', async () => {
    const expected = {
      hospitalId: data.hospital,
      membershipId: data.supervisor.membershipId,
    };
    const membership = await http
      .get('/identity/hospitals')
      .auth(auth.token(data.supervisor.subject), { type: 'bearer' })
      .expect(200);
    expect(membership.body).toEqual({ hospitals: [expected] });
    expect(
      (await call('get', '/hospitals/context', data.supervisor)).body,
    ).toEqual({ context: expected });

    await owner.query(
      "UPDATE hospitalflow.hospitals SET name='Second synthetic hospital' WHERE id=$1",
      [data.foreignHospital],
    );
    expect((await metadata(data.supervisor)).body).toEqual({
      hospital: {
        hospitalId: data.hospital,
        name: 'Synthetic hospital',
        timeZone: 'Europe/Berlin',
      },
    });
    const other = await data.actor(
      ['RECEPTIONIST'],
      undefined,
      data.foreignHospital,
    );
    expect((await metadata(other, data.foreignHospital)).body).toEqual({
      hospital: {
        hospitalId: data.foreignHospital,
        name: 'Second synthetic hospital',
        timeZone: 'UTC',
      },
    });

    await http
      .get(metadataPath)
      .set('X-Hospital-Id', data.hospital)
      .expect(401);
    await http
      .get(metadataPath)
      .auth(auth.token(data.supervisor.subject), { type: 'bearer' })
      .expect(400);
    expect(
      (await metadata(data.supervisor, data.foreignHospital, 403)).body,
    ).toMatchObject({ code: 'HOSPITAL_ACCESS_DENIED' });
    expect(
      (
        await call(
          'get',
          metadataPath + '?hospitalId=' + data.foreignHospital,
          data.supervisor,
          { status: 400 },
        )
      ).body,
    ).toMatchObject({ code: 'HOSPITAL_CONTEXT_AMBIGUOUS' });

    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [other.membershipId],
    );
    expect(
      (await metadata(other, data.foreignHospital, 403)).body,
    ).toMatchObject({ code: 'HOSPITAL_ACCESS_DENIED' });
    await asSubject(runtime, data.supervisor.subject, async () => {
      expect(
        (
          await runtime.query(
            'SELECT * FROM hospitalflow_iam.own_hospital_metadata(NULL)',
          )
        ).rows,
      ).toEqual([]);
      expect(
        (
          await runtime.query(
            'SELECT * FROM hospitalflow_iam.own_hospital_metadata($1)',
            [data.foreignHospital],
          )
        ).rows,
      ).toEqual([]);
    });
  });

  it('associates the Appointment directory, calendar and DST availability with the selected hospital', async () => {
    const doctor = await data.actor(['DOCTOR'], data.department);
    const receptionist = await data.actor(['RECEPTIONIST'], data.department);
    const provider = (
      await owner.query<{ id: string }>(
        `
      INSERT INTO hospitalflow_appointments.providers(hospital_id,staff_id,public_name)
      VALUES($1,$2,'INT01 synthetic provider') RETURNING id`,
        [data.hospital, doctor.staffId],
      )
    ).rows[0].id;
    const appointmentType = (
      await owner.query<{ id: string }>(
        `
      INSERT INTO hospitalflow_appointments.appointment_types(hospital_id,department_id,code,name,duration_minutes)
      VALUES($1,$2,'INT01','Synthetic consultation',30) RETURNING id`,
        [data.hospital, data.department],
      )
    ).rows[0].id;

    const hospital = (await metadata(receptionist)).body.hospital;
    expect(hospital).toEqual({
      hospitalId: data.hospital,
      timeZone: 'Europe/Berlin',
      name: 'Synthetic hospital',
    });
    const directory = appointmentsPath + '/departments/' + data.department;
    const directoryTemplate = appointmentsPath + '/departments/{departmentId}';
    expect(
      (
        await call('get', directory + '/doctors', data.patient, {
          template: directoryTemplate + '/doctors',
        })
      ).body.data,
    ).toEqual([
      {
        providerId: provider,
        departmentId: data.department,
        professionalName: 'INT01 synthetic provider',
        specializations: [],
      },
    ]);
    expect(
      (
        await call('get', directory + '/types', receptionist, {
          template: directoryTemplate + '/types',
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({ appointmentTypeId: appointmentType }),
    ]);
    await call('get', directory + '/doctors', receptionist, {
      template: directoryTemplate + '/doctors',
      hospital: data.foreignHospital,
      status: 403,
    });

    const calendar =
      appointmentsPath +
      '/calendars/' +
      provider +
      '/departments/' +
      data.department;
    const calendarTemplate =
      appointmentsPath + '/calendars/{providerId}/departments/{departmentId}';
    const initial = (
      await call('get', calendar, doctor, { template: calendarTemplate })
    ).body.data;
    expect(initial).toMatchObject({
      providerId: provider,
      departmentId: data.department,
      timeZone: hospital.timeZone,
    });

    const year = new Date().getUTCFullYear() + 1;
    const lastSunday = (month: number) => {
      const day = new Date(Date.UTC(year, month + 1, 0));
      day.setUTCDate(day.getUTCDate() - day.getUTCDay());
      return day.toISOString().slice(0, 10);
    };
    const rule = {
      calendarRevision: initial.calendarRevision,
      weekday: 7,
      startMinute: 0,
      endMinute: 1440,
      validFrom: year + '-01-01',
      validUntil: year + '-12-31',
    };
    await call('post', calendar + '/schedules', doctor, {
      template: calendarTemplate + '/schedules',
    }).send(rule);
    const updated = (
      await call('get', calendar, doctor, { template: calendarTemplate })
    ).body.data;
    expect(BigInt(updated.calendarRevision)).toBeGreaterThan(
      BigInt(initial.calendarRevision),
    );
    await call('post', calendar + '/schedules', doctor, {
      template: calendarTemplate + '/schedules',
      status: 409,
    }).send({ ...rule, weekday: 1 });

    const availability = appointmentsPath + '/availability';
    const search = (
      from: string,
      until: string,
      extra: Record<string, string> = {},
    ) =>
      availability +
      '?' +
      new URLSearchParams({
        providerId: provider,
        appointmentTypeId: appointmentType,
        from,
        until,
        ...extra,
      });
    const spring = lastSunday(2);
    await call(
      'get',
      search(spring + 'T02:15:00+01:00', spring + 'T04:00:00+02:00'),
      data.patient,
      { status: 400 },
    );
    const autumn = lastSunday(9);
    const from = autumn + 'T02:00:00+02:00';
    const until = autumn + 'T03:35:00+01:00';
    const fold = await call(
      'get',
      search(from, until, { limit: '100' }),
      data.patient,
    );
    expect(
      fold.body.data.map((slot: { startsAt: string }) => slot.startsAt),
    ).toEqual(
      expect.arrayContaining([
        autumn + 'T00:00:00.000Z',
        autumn + 'T01:00:00.000Z',
      ]),
    );
    const page = await call(
      'get',
      search(from, until, { limit: '1' }),
      data.patient,
    );
    const cursor = page.body.meta.pagination.nextCursor as string;
    expect(cursor).toEqual(expect.any(String));
    expect(
      (
        await call(
          'get',
          search(from, until, { limit: '1', cursor }),
          data.patient,
        )
      ).body.data,
    ).not.toEqual(page.body.data);
    await call(
      'get',
      search(from, until, { limit: '1', cursor }),
      receptionist,
      { status: 400 },
    );
    expect(
      (await call('get', calendar, doctor, { template: calendarTemplate })).body
        .data.calendarRevision,
    ).toBe(updated.calendarRevision);
  });

  it('exposes supervisor departments without a worker role and preserves checklist and schedule boundaries', async () => {
    const assigned = await departments(data.supervisor);
    const onlyDepartment = assigned.body.data[0].departmentId as string;
    expect(assigned.body.data).toEqual([
      {
        departmentId: data.department,
        code: expect.any(String),
        name: 'Synthetic department',
      },
    ]);
    expect(assigned.body.meta.pagination).toEqual({
      limit: 20,
      hasMore: false,
      nextCursor: null,
    });
    await call('get', cleaningPath + '/workers/me', data.supervisor, {
      status: 403,
    });
    expect(
      (await call('get', cleaningPath + '/workers/me', data.worker)).body.data,
    ).toEqual([
      expect.objectContaining({
        staffId: data.worker.staffId,
        departmentId: onlyDepartment,
      }),
    ]);
    for (const actor of [data.worker, data.patient, data.nurse, data.auditor]) {
      await departments(actor, '', 403);
    }

    const checklist =
      cleaningPath +
      '/tasks/' +
      data.historicTask +
      '/checklist?perspective=supervisor';
    const checklistTemplate = cleaningPath + '/tasks/{taskId}/checklist';
    expect(
      (
        await call('get', checklist, data.supervisor, {
          template: checklistTemplate,
        })
      ).body.data,
    ).toMatchObject({ revisionId: data.revisionId, revision: 1 });
    await call('get', checklist, data.nurse, {
      template: checklistTemplate,
      status: 403,
    });

    const catalog = cleaningPath + '/checklists';
    const revisionPath = catalog + '/' + data.templateId + '/revisions';
    const revisionTemplate = catalog + '/{templateId}/revisions';
    const revision = {
      version: 1,
      items: [{ code: 'INT01', label: 'Synthetic step', mandatory: true }],
    };
    await call('get', catalog, data.supervisor, { status: 403 });
    await call('post', revisionPath, data.supervisor, {
      template: revisionTemplate,
      status: 403,
    }).send(revision);
    const dual = await data.actor(
      ['CLEANING_SUPERVISOR', 'HOSPITAL_ADMIN'],
      onlyDepartment,
    );
    expect((await departments(dual)).body.data).toEqual(assigned.body.data);
    expect((await call('get', catalog, dual)).body.data).toContainEqual(
      expect.objectContaining({ templateId: data.templateId }),
    );
    await call('post', revisionPath, dual, { template: revisionTemplate }).send(
      revision,
    );
    expect(
      (
        await call('get', checklist, data.supervisor, {
          template: checklistTemplate,
        })
      ).body.data,
    ).toMatchObject({ revisionId: data.revisionId, revision: 1 });

    const schedule = {
      locationId: data.locationId,
      categoryId: data.categoryId,
      active: true,
      effectiveFrom: '2025-10-01',
      effectiveTo: '2025-12-01',
      localTime: '07:30:00',
      weekday: null,
    };
    await call('post', cleaningPath + '/schedules', data.supervisor, {
      status: 404,
    }).send({ ...schedule, locationId: data.otherLocationId });
    const created = await call(
      'post',
      cleaningPath + '/schedules',
      data.supervisor,
    ).send(schedule);
    const scheduleId = created.body.data.scheduleId as string;
    const scheduleTemplate =
      cleaningPath + '/departments/{departmentId}/schedules';
    const deptSchedule = (id: string) =>
      cleaningPath + '/departments/' + id + '/schedules';
    expect(
      (
        await call('get', deptSchedule(onlyDepartment), data.supervisor, {
          template: scheduleTemplate,
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        scheduleId,
        departmentId: onlyDepartment,
        timeZone: 'Europe/Berlin',
      }),
    ]);
    await call('get', deptSchedule(data.otherDepartment), data.supervisor, {
      template: scheduleTemplate,
      status: 404,
    });

    const occurrence =
      cleaningPath + '/schedules/' + scheduleId + '/occurrences';
    const occurrenceTemplate =
      cleaningPath + '/schedules/{scheduleId}/occurrences';
    const key = randomUUID();
    const input = { version: 1, localDate: '2025-10-26' };
    const first = await call('post', occurrence, data.supervisor, {
      key,
      template: occurrenceTemplate,
    }).send(input);
    const retry = await call('post', occurrence, data.supervisor, {
      key,
      template: occurrenceTemplate,
    }).send(input);
    expect(retry.body.data).toEqual(first.body.data);
    expect(
      (
        await call('get', occurrence, data.supervisor, {
          template: occurrenceTemplate,
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        localDate: input.localDate,
        dueAt: '2025-10-26T06:30:00.000Z',
      }),
    ]);
    const unrelated = await data.actor(
      ['CLEANING_SUPERVISOR'],
      data.otherDepartment,
    );
    await call('get', occurrence, unrelated, {
      template: occurrenceTemplate,
      status: 404,
    });
  });

  it('bounds supervisor pages and rechecks subject, department, suspension and effective permission', async () => {
    const actor = await data.actor(['CLEANING_SUPERVISOR'], data.department);
    const secondDepartment = (
      await owner.query<{ id: string }>(
        `
      INSERT INTO hospitalflow_org.departments(hospital_id,code,name)
      VALUES($1,'INT01-PAGE','Other authorized synthetic department') RETURNING id`,
        [data.hospital],
      )
    ).rows[0].id;
    await owner.query(
      `INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id)
      VALUES($1,$2,$3)`,
      [data.hospital, actor.staffId, secondDepartment],
    );
    const first = await departments(actor, '?limit=1');
    const cursor = first.body.meta.pagination.nextCursor as string;
    expect(first.body.meta.pagination.hasMore).toBe(true);
    const next = '?limit=1&cursor=' + encodeURIComponent(cursor);
    const second = await departments(actor, next);
    expect(second.body.meta.pagination.nextCursor).toBeNull();
    expect([
      first.body.data[0].departmentId,
      second.body.data[0].departmentId,
    ]).toEqual([data.department, secondDepartment].sort());
    await departments(data.supervisor, next, 400);
    await departments(actor, '?limit=101', 400);
    await departments(actor, '?departmentId=' + data.otherDepartment, 400);
    await expect(
      asSubject(runtime, actor.subject, () =>
        runtime.query(
          'SELECT * FROM hospitalflow_cleaning.read_supervisor_departments($1,NULL,102)',
          [data.hospital],
        ),
      ),
    ).rejects.toMatchObject({ code: '22023' });

    await owner.query(
      'UPDATE hospitalflow_care.staff_department_assignments SET ended_at=clock_timestamp() WHERE staff_id=$1 AND department_id=$2',
      [actor.staffId, secondDepartment],
    );
    expect((await departments(actor)).body.data).toEqual([
      expect.objectContaining({ departmentId: data.department }),
    ]);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [actor.membershipId],
    );
    await departments(actor, next, 403);
    await expect(
      asSubject(runtime, actor.subject, () =>
        runtime.query(
          'SELECT * FROM hospitalflow_cleaning.read_supervisor_departments($1,NULL,2)',
          [data.hospital],
        ),
      ),
    ).rejects.toMatchObject(sqlDenied);

    const suspended = await data.actor(
      ['CLEANING_SUPERVISOR'],
      data.department,
    );
    const selectGrant = `SELECT r.id AS role_id,p.id AS permission_id FROM hospitalflow_iam.roles r
        CROSS JOIN hospitalflow_iam.permissions p WHERE r.code='CLEANING_SUPERVISOR' AND p.code='cleaning.schedule.manage'`;
    try {
      await owner.query(`DELETE FROM hospitalflow_iam.role_permissions rp USING (${selectGrant}) g
        WHERE (rp.role_id,rp.permission_id)=(g.role_id,g.permission_id)`);
      await departments(suspended, '', 403);
      await expect(
        asSubject(runtime, suspended.subject, () =>
          runtime.query(
            'SELECT * FROM hospitalflow_cleaning.read_supervisor_departments($1,NULL,2)',
            [data.hospital],
          ),
        ),
      ).rejects.toMatchObject(sqlDenied);
    } finally {
      await owner.query(
        'INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id) ' +
          selectGrant +
          ' ON CONFLICT DO NOTHING',
      );
    }
  });

  async function selectPriorityGrants(codes: string[]) {
    await owner.query(
      `DELETE FROM hospitalflow_iam.role_permissions rp USING hospitalflow_iam.roles r,hospitalflow_iam.permissions p
      WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='CLEANING_SUPERVISOR' AND p.code=ANY($1::text[])`,
      [priorityCodes],
    );
    await owner.query(
      `INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
      SELECT r.id,p.id FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
      WHERE r.code='CLEANING_SUPERVISOR' AND p.code=ANY($1::text[])`,
      [codes],
    );
  }

  async function priorityState() {
    return (
      await owner.query<{
        requestId: string;
        requestVersion: number;
        taskVersion: number;
        requestPriority: string;
        taskPriority: string;
      }>(
        `SELECT r.id AS "requestId", r.version AS "requestVersion", t.version AS "taskVersion",
            r.priority AS "requestPriority",t.priority AS "taskPriority"
      FROM hospitalflow_workflow.tasks t JOIN hospitalflow_workflow.service_requests r
        ON (r.hospital_id,r.id)=(t.hospital_id,t.request_id)
      WHERE t.id=$1`,
        [data.historicTask],
      )
    ).rows[0];
  }

  const changePriority = (
    actor: CleaningActor,
    args: { priority: string; requestVersion: number; taskVersion: number },
    key: string,
    status = 200,
  ) =>
    call('post', priorityPath.replace('{taskId}', data.historicTask), actor, {
      template: priorityPath,
      key,
      status,
    }).send(args);

  it('enforces all three priority permissions in OpenAPI, HTTP and SQL for fresh and retained results', async () => {
    expect(
      openapi.paths[priorityPath].post['x-authorization'].requirements,
    ).toEqual([{ mode: 'ALL', codes: priorityCodes }]);
    expect(
      openapi.paths[supervisorPath].get['x-authorization'].requirements,
    ).toEqual([{ mode: 'ALL', codes: ['cleaning.schedule.manage'] }]);

    const before = await priorityState();
    const payload = {
      priority: 'URGENT',
      requestVersion: before.requestVersion,
      taskVersion: before.taskVersion,
    };
    const raw = (actor: CleaningActor, key: string) =>
      asSubject(runtime, actor.subject, () =>
        runtime.query(prioritySql, [
          data.hospital,
          data.historicTask,
          payload.priority,
          payload.requestVersion,
          payload.taskVersion,
          key,
        ]),
      );
    try {
      for (const granted of [
        [cleaningPriority],
        [cleaningPriority, taskPriority],
        [cleaningPriority, requestPriority],
        [requestPriority, taskPriority],
      ]) {
        const distinct = await data.actor(
          ['CLEANING_SUPERVISOR'],
          data.department,
        );
        await selectPriorityGrants(granted);
        const key = randomUUID();
        expect(
          (await changePriority(distinct, payload, key, 403)).body.error.code,
        ).toBe('PERMISSION_DENIED');
        await expect(raw(distinct, key)).rejects.toMatchObject(sqlDenied);
        expect(await priorityState()).toEqual(before);
      }
      await selectPriorityGrants(priorityCodes);
      const outside = await data.actor(
        ['CLEANING_SUPERVISOR'],
        data.otherDepartment,
      );
      await changePriority(outside, payload, randomUUID(), 404);
      await expect(raw(outside, randomUUID())).rejects.toMatchObject(sqlDenied);
      await expect(
        asSubject(runtime, data.supervisor.subject, () =>
          runtime.query(
            "SELECT hospitalflow_workflow.set_priority($1,$2,$3,'URGENT',$4,$5)",
            [
              data.hospital,
              before.requestId,
              data.historicTask,
              before.taskVersion,
              randomUUID(),
            ],
          ),
        ),
      ).rejects.toMatchObject(sqlDenied);

      const key = randomUUID();
      const applied = await changePriority(data.supervisor, payload, key);
      expect(applied.body.data).toEqual({ taskId: data.historicTask });
      expect(
        (await changePriority(data.supervisor, payload, key)).body.data,
      ).toEqual(applied.body.data);
      expect((await raw(data.supervisor, key)).rows).toEqual([
        { id: data.historicTask },
      ]);
      const retained = await priorityState();
      expect(retained).toMatchObject({
        requestPriority: 'URGENT',
        taskPriority: 'URGENT',
        requestVersion: before.requestVersion + 1,
        taskVersion: before.taskVersion + 1,
      });
      await selectPriorityGrants([cleaningPriority, requestPriority]);
      expect(
        (await changePriority(data.supervisor, payload, key, 403)).body.error
          .code,
      ).toBe('PERMISSION_DENIED');
      await expect(raw(data.supervisor, key)).rejects.toMatchObject(sqlDenied);
      expect(await priorityState()).toEqual(retained);
    } finally {
      await selectPriorityGrants(priorityCodes);
    }
  });

  it('rolls back the request update and the retained key when the paired priority write fails', async () => {
    const before = await priorityState();
    const key = randomUUID();
    const payload = {
      priority: 'LOW',
      requestVersion: before.requestVersion,
      taskVersion: before.taskVersion,
    };
    const effects = async () =>
      (
        await owner.query(
          `
      SELECT
        (SELECT count(*)::integer FROM hospitalflow_workflow.workflow_events WHERE request_id=$1) AS events,
        (SELECT count(*)::integer FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id
          WHERE e.request_id=$1) AS outbox,
        (SELECT count(*)::integer FROM hospitalflow_workflow.idempotency WHERE key=$2 AND operation='clean_priority') AS retained`,
          [before.requestId, key],
        )
      ).rows;
    const originalEffects = await effects();
    await owner.query(`CREATE FUNCTION hospitalflow_meta.int01_reject_priority() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic second-write rejection' USING ERRCODE='23514'; END; $$;
      CREATE TRIGGER int01_reject_priority BEFORE UPDATE OF priority ON hospitalflow_workflow.tasks
      FOR EACH ROW WHEN (NEW.priority = 'LOW') EXECUTE FUNCTION hospitalflow_meta.int01_reject_priority();`);
    try {
      expect(
        (await changePriority(data.supervisor, payload, key, 409)).body.error
          .code,
      ).toBe('BUSINESS_STATE_CONFLICT');
      expect(await priorityState()).toEqual(before);
      expect(await effects()).toEqual(originalEffects);
    } finally {
      await owner.query(`DROP TRIGGER int01_reject_priority ON hospitalflow_workflow.tasks;
        DROP FUNCTION hospitalflow_meta.int01_reject_priority();`);
    }
    await changePriority(data.supervisor, payload, key);
    expect(await priorityState()).toMatchObject({
      requestPriority: 'LOW',
      taskPriority: 'LOW',
    });
    expect((await effects())[0].retained).toBe(1);
  });

  it('exposes runtime health without test routes or a public OpenAPI or Swagger endpoint', async () => {
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    for (const path of [
      '/swagger',
      '/api/docs',
      '/openapi.json',
      '/api/v1/hospitals/workflow/contract-probe',
    ]) {
      await http.get(path).expect(404);
    }
    if (production) {
      await fixture.stop();
      fixtureStopped = true;
      await http.get('/health/ready').expect(503);
      await http.get('/health').expect(200);
    }
  });
});
