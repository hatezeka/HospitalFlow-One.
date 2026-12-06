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
import { appointmentsPath } from '../../src/modules/appointment-management/appointment-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import { startAppointmentRuntime } from '../support/appointment-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  appointmentManagementMigration,
  cleaningManagementMigration,
  ambulanceManagementMigration,
  ambulanceTransportMigration,
  doctorContractsMigration,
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
const runtimeArtifact = process.env.HOSPITALFLOW_P09_RUNTIME_ARTIFACT;
const booking = (id: string) => '/bookings/' + id;
const minute = 60_000;
const future = (days: number, start = '09:00:00Z') =>
  new Date(Date.now() + days * 24 * 60 * minute).toISOString().slice(0, 10) +
  'T' +
  start;

describe('P09 appointment integration with the restricted PostgreSQL runtime', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let databaseStopped = false;
  let owner: Client;
  let runtime: Client;
  let sync: Client;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let testApp: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let production:
    Awaited<ReturnType<typeof startAppointmentRuntime>> | undefined;
  let http: ReturnType<typeof request>;
  let validate: ReturnType<typeof createResponseValidator>;
  const operations = new Map<string, number>();
  let hospital: string;
  let foreignHospital: string;
  let department: string;
  let otherDepartment: string;
  let doctor: Actor;
  let otherDoctor: Actor;
  let receptionist: Actor;
  let outsideReception: Actor;
  let patient: Actor;
  let otherPatient: Actor;
  let provider: string;
  let otherProvider: string;
  let patientId: string;
  let otherPatientId: string;
  let assistedPatientId: string;
  let standardType: string;
  let shortType: string;
  let holdType: string;
  let historicId: string;
  let previous: Awaited<ReturnType<typeof migrationHistory>>;
  let priorRecord: Record<string, unknown>;
  let historicalGrants: string[];
  let seq = 0;

  async function id(statement: string, params: unknown[] = []) {
    return (await owner.query<{ id: string }>(statement, params)).rows[0].id;
  }

  async function actor(role: string, departmentId?: string) {
    const subject = randomUUID();
    const profileId = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'P09 synthetic profile') RETURNING id",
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
    let staffId = '';
    if (departmentId) {
      staffId = await id(
        'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
        [hospital, membershipId, 'P09-' + ++seq],
      );
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,department_id,staff_id) VALUES($1,$2,$3)',
        [hospital, departmentId, staffId],
      );
    }
    return { subject, profileId, membershipId, staffId };
  }

  async function patientRecord(code: string, who?: Actor) {
    const patientKey = await id(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [hospital, code],
    );
    if (who) {
      await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)', [
        hospital,
        patientKey,
      ]);
      await sync.query(
        'SELECT hospitalflow_care.set_patient_account($1,$2,$3,true)',
        [hospital, patientKey, who.profileId],
      );
    }
    return patientKey;
  }

  async function visitType(
    code: string,
    minutes: number,
    needsConfirmation: boolean,
  ) {
    return id(
      'INSERT INTO hospitalflow_appointments.appointment_types(hospital_id,department_id,code,name,duration_minutes,requires_confirmation) VALUES($1,$2,$3,$3,$4,$5) RETURNING id',
      [hospital, department, code, minutes, needsConfirmation],
    );
  }

  async function seedReservation(startsAt: string, status = 'CONFIRMED') {
    return id(
      `INSERT INTO hospitalflow_appointments.appointments(
      hospital_id,patient_id,provider_id,department_id,appointment_type_id,originator_membership_id,
      starts_at,ends_at,duration_minutes,time_zone,status,hold_until,created_at
    ) VALUES($1,$2,$3,$4,$5,$6,$7::timestamptz,$7::timestamptz+interval '5 minutes',5,'Europe/Berlin',
      $8::hospitalflow_appointments.appointment_status,CASE WHEN $8::hospitalflow_appointments.appointment_status='REQUESTED' THEN clock_timestamp()-interval '1 minute' END,clock_timestamp()-interval '1 hour') RETURNING id`,
      [
        hospital,
        patientId,
        provider,
        department,
        shortType,
        receptionist.membershipId,
        startsAt,
        status,
      ],
    );
  }

  async function migrationHistory() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
      )
    ).rows;
  }

  async function record(appointmentId: string) {
    return (
      await owner.query(
        'SELECT to_jsonb(a) AS record FROM hospitalflow_appointments.appointments a WHERE id=$1',
        [appointmentId],
      )
    ).rows[0];
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p09_appointments_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    sync = await fixture.connect(roles.sync);
    const config = await fixture.stageMigrations('doctor-contracts');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    previous = await migrationHistory();
    historicalGrants = [];
    for (const sql of [
      'SELECT revision FROM hospitalflow_appointments.scheduling_revisions',
      'SELECT staff_id FROM hospitalflow_appointments.providers',
      'SELECT code FROM hospitalflow_care.professional_specializations',
      'SELECT event_type FROM hospitalflow_workflow.workflow_events',
      'SELECT hospitalflow_appointments.for_reception(NULL, NULL, NULL)',
    ]) {
      try {
        await runtime.query(sql);
        historicalGrants.push('allowed');
      } catch (error) {
        historicalGrants.push((error as { code: string }).code);
      }
    }
    hospital = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P09','Synthetic hospital','Europe/Berlin') RETURNING id",
    );
    foreignHospital = await id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P09B','Synthetic hospital','UTC') RETURNING id",
    );
    department = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'P09','Synthetic department') RETURNING id",
      [hospital],
    );
    otherDepartment = await id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,'P09B','Synthetic department') RETURNING id",
      [hospital],
    );
    doctor = await actor('DOCTOR', department);
    otherDoctor = await actor('DOCTOR', department);
    receptionist = await actor('RECEPTIONIST', department);
    outsideReception = await actor('RECEPTIONIST', otherDepartment);
    patient = await actor('PATIENT');
    otherPatient = await actor('PATIENT');
    patientId = await patientRecord('P09-SELF', patient);
    otherPatientId = await patientRecord('P09-OTHER', otherPatient);
    assistedPatientId = await patientRecord('P09-ASSISTED');
    provider = await id(
      "INSERT INTO hospitalflow_appointments.providers(hospital_id,staff_id,public_name) VALUES($1,$2,'Synthetic doctor') RETURNING id",
      [hospital, doctor.staffId],
    );
    otherProvider = await id(
      "INSERT INTO hospitalflow_appointments.providers(hospital_id,staff_id,public_name) VALUES($1,$2,'Synthetic colleague') RETURNING id",
      [hospital, otherDoctor.staffId],
    );
    const specialty = await id(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,'SYNTH','Synthetic specialty') RETURNING id",
      [hospital],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
      [hospital, doctor.staffId, specialty],
    );
    standardType = await visitType('STANDARD', 30, false);
    shortType = await visitType('SHORT', 5, false);
    holdType = await visitType('HOLD', 30, true);
    await owner.query(
      `INSERT INTO hospitalflow_appointments.working_schedules(
      hospital_id,provider_id,department_id,weekday,start_minute,end_minute,valid_from,valid_until)
      SELECT $1,$2,$3,d,0,1440,CURRENT_DATE-10,CURRENT_DATE+760 FROM generate_series(1,7) AS d`,
      [hospital, provider, department],
    );
    historicId = await seedReservation(future(64));
    priorRecord = await record(historicId);

    await runPrisma(fixture, owner, ['migrate', 'deploy']);

    auth = await startTlsSyntheticAuthProvider();
    if (runtimeArtifact) {
      production = await startAppointmentRuntime(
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
      const testing = await Test.createTestingModule({ imports: [AppModule] })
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
      testApp = await startApiTestApp(testing);
      http = request(testApp.app.getHttpServer());
      validate = createResponseValidator(buildOpenApiDocument(testApp.app));
    }
  });

  afterAll(async () => {
    try {
      await testApp?.app.close();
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
    who: Actor,
    options: { template?: string; key?: string; hospitalId?: string } = {},
  ) {
    const correlation = randomUUID();
    const template =
      appointmentsPath + (options.template ?? path.split('?')[0]);
    const result = http[method](appointmentsPath + path)
      .auth(auth.token(who.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospitalId ?? hospital)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, headers, body }: Response) => {
        validate({
          method: method.toUpperCase(),
          path: template,
          status,
          headers,
          body,
        });
        if (status === 200)
          operations.set(method.toUpperCase() + ' ' + template, status);
      });
    return method === 'post'
      ? result.set('Idempotency-Key', options.key ?? randomUUID())
      : result;
  }

  const get = (path: string, who: Actor, template?: string, expected = 200) =>
    call('get', path, who, { template }).expect(expected);
  const post = (
    path: string,
    who: Actor,
    body: object,
    template?: string,
    expected = 200,
    key?: string,
  ) => call('post', path, who, { template, key }).send(body).expect(expected);
  const templateBooking = '/bookings/{appointmentId}';
  const action = (
    appointmentId: string,
    transition: string,
    who: Actor,
    body: object,
    expected = 200,
    key?: string,
  ) =>
    post(
      booking(appointmentId) + '/' + transition,
      who,
      body,
      templateBooking + '/' + transition,
      expected,
      key,
    );
  const selfBooking = async (
    start: string,
    who: Actor = patient,
    type = standardType,
  ) =>
    (
      await post('/bookings/self', who, {
        providerId: provider,
        appointmentTypeId: type,
        startsAt: start,
      })
    ).body.data.appointmentId as string;
  const error = (response: Response) => response.body.error.code as string;

  it('reproduces the missing restricted catalog and calendar contracts at migration 26', () => {
    expect(previous).toHaveLength(26);
    expect(historicalGrants).toEqual([
      '42501',
      '42501',
      '42501',
      '42501',
      '42501',
    ]);
  });

  it('upgrades populated P08, preserves every migration checksum and grants only the new runtime projections', async () => {
    const deployed = await migrationHistory();
    expect(deployed.slice(0, 26)).toEqual(previous);
    expect(deployed[25]?.migration_name).toBe(doctorContractsMigration);
    expect(deployed[26]?.migration_name).toBe(appointmentManagementMigration);
    expect(deployed[27]?.migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29]?.migration_name).toBe(ambulanceTransportMigration);
    expect(deployed).toHaveLength(33);
    for (const item of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + item.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        item.checksum,
      );
    }
    expect(await record(historicId)).toEqual(priorRecord);
    const { stdout } = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(stdout).toMatch(/No pending migrations to apply/i);
    for (const principal of [
      roles.runtime,
      roles.sync,
      roles.notificationWorker,
      roles.anon,
      roles.authenticated,
    ]) {
      const { rows } = await owner.query<{ allowed: boolean }>(
        "SELECT has_function_privilege($1,'hospitalflow_appointments.read_appointment_departments(uuid,uuid,integer)','EXECUTE') AS allowed",
        [principal],
      );
      expect(rows[0].allowed).toBe(principal === roles.runtime);
    }
  });

  it('discovers a public doctor and slot, books a verified patient, confirms, retrieves and cancels', async () => {
    const departments = await get('/departments?limit=1', patient);
    expect(departments.body.data).toHaveLength(1);
    const doctors = await get(
      '/departments/' + department + '/doctors?specialization=SYNTH',
      patient,
      '/departments/{departmentId}/doctors',
    );
    expect(doctors.body.data).toEqual([
      {
        providerId: provider,
        departmentId: department,
        professionalName: 'Synthetic doctor',
        specializations: ['SYNTH'],
      },
    ]);
    const types = await get(
      '/departments/' + department + '/types',
      patient,
      '/departments/{departmentId}/types',
    );
    expect(types.body.data).toContainEqual(
      expect.objectContaining({
        appointmentTypeId: holdType,
        requiresConfirmation: true,
      }),
    );
    const from = future(2);
    const until = future(2, '10:00:00Z');
    const url =
      '/availability?providerId=' +
      provider +
      '&appointmentTypeId=' +
      holdType +
      '&from=' +
      from +
      '&until=' +
      until +
      '&limit=1';
    const available = await get(url, patient);
    expect(available.body.data[0].startsAt).toBe(new Date(from).toISOString());
    const next = await get(
      url +
        '&cursor=' +
        encodeURIComponent(available.body.meta.pagination.nextCursor),
      patient,
    );
    expect(next.body.data[0].startsAt).toBe(future(2, '09:05:00.000Z'));
    const appointmentId = await selfBooking(
      available.body.data[0].startsAt,
      patient,
      holdType,
    );
    const resource = booking(appointmentId) + '?perspective=self';
    const requested = (await get(resource, patient, templateBooking)).body.data;
    expect(requested).toMatchObject({
      status: 'REQUESTED',
      patientId,
      version: 0,
    });
    const minutesRemaining =
      (Date.parse(requested.holdUntil) - Date.now()) / minute;
    expect(minutesRemaining).toBeGreaterThan(14);
    expect(minutesRemaining).toBeLessThanOrEqual(15);
    expect(
      error(
        await action(appointmentId, 'confirm', patient, { version: 0 }, 403),
      ),
    ).toBe('PERMISSION_DENIED');
    await action(appointmentId, 'confirm', receptionist, { version: 0 });
    expect(
      (await get(resource, patient, templateBooking)).body.data.status,
    ).toBe('CONFIRMED');
    await action(appointmentId, 'cancel', patient, {
      version: 1,
      reason: 'PATIENT_REQUEST',
    });
    const history = await get(
      booking(appointmentId) + '/history?perspective=self&limit=1',
      patient,
      templateBooking + '/history',
    );
    expect(history.body.data[0]).toMatchObject({
      eventType: 'appointment.booking.cancelled',
      changes: { to: 'CANCELLED' },
    });
    const older = await get(
      booking(appointmentId) +
        '/history?perspective=self&limit=1&cursor=' +
        encodeURIComponent(history.body.meta.pagination.nextCursor),
      patient,
      templateBooking + '/history',
    );
    expect(older.body.data[0].eventType).toBe('appointment.booking.confirmed');
    const archived = await get(
      '/bookings?perspective=self&window=history',
      patient,
    );
    expect(archived.body.data).toContainEqual(
      expect.objectContaining({ appointmentId, status: 'CANCELLED' }),
    );
  });

  it('changes calendar rules and exceptions with current revisions, replay and reservation protection', async () => {
    const calendars = await get('/calendars', otherDoctor);
    expect(calendars.body.data[0]).toMatchObject({
      providerId: otherProvider,
      departmentId: department,
      timeZone: 'Europe/Berlin',
    });
    const path = '/calendars/' + otherProvider + '/departments/' + department;
    const template = '/calendars/{providerId}/departments/{departmentId}';
    const revision = async (actor = otherDoctor, resource = path) =>
      (await get(resource, actor, template)).body.data
        .calendarRevision as string;
    const initial = await revision();
    const rule = {
      calendarRevision: initial,
      weekday: 1,
      startMinute: 480,
      endMinute: 600,
      validFrom: future(1).slice(0, 10),
      validUntil: future(70).slice(0, 10),
    };
    const key = randomUUID();
    const placed = await post(
      path + '/schedules',
      otherDoctor,
      rule,
      template + '/schedules',
      200,
      key,
    );
    const scheduleId = placed.body.data.scheduleId as string;
    expect(
      (
        await post(
          path + '/schedules',
          otherDoctor,
          rule,
          template + '/schedules',
          200,
          key,
        )
      ).body.data,
    ).toEqual(placed.body.data);
    expect(
      error(
        await post(
          path + '/schedules',
          otherDoctor,
          { ...rule, weekday: 2 },
          template + '/schedules',
          409,
        ),
      ),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    const rules = await get(
      path + '/schedules',
      otherDoctor,
      template + '/schedules',
    );
    expect(rules.body.data).toEqual([
      expect.objectContaining({ scheduleId, retiredAt: null }),
    ]);
    await post(
      path + '/schedules/' + scheduleId + '/retire',
      otherDoctor,
      { calendarRevision: await revision() },
      template + '/schedules/{scheduleId}/retire',
    );
    expect(
      (await get(path + '/schedules', otherDoctor, template + '/schedules'))
        .body.data[0].retiredAt,
    ).toMatch(/Z$/);
    const exception = await post(
      path + '/exceptions',
      otherDoctor,
      {
        calendarRevision: await revision(),
        startsAt: future(3),
        endsAt: future(3, '10:00:00Z'),
        kind: 'ADDITIONAL',
      },
      template + '/exceptions',
    );
    const exceptionId = exception.body.data.exceptionId as string;
    const exceptions = await get(
      path + '/exceptions',
      otherDoctor,
      template + '/exceptions',
    );
    expect(exceptions.body.data).toEqual([
      expect.objectContaining({ exceptionId, kind: 'ADDITIONAL' }),
    ]);
    await post(
      path + '/exceptions/' + exceptionId + '/retire',
      otherDoctor,
      { calendarRevision: await revision() },
      template + '/exceptions/{exceptionId}/retire',
    );
    expect(error(await get(path, doctor, template, 404))).toBe(
      'RESOURCE_NOT_FOUND',
    );
    await post(
      path + '/schedules',
      receptionist,
      rule,
      template + '/schedules',
      403,
    );
    const reserved = await selfBooking(future(3));
    const protectedCalendar =
      '/calendars/' + provider + '/departments/' + department;
    expect(
      error(
        await post(
          protectedCalendar + '/exceptions',
          doctor,
          {
            calendarRevision: await revision(doctor, protectedCalendar),
            startsAt: future(3),
            endsAt: future(3, '09:30:00Z'),
            kind: 'UNAVAILABLE',
          },
          template + '/exceptions',
          409,
        ),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');
    expect(
      (
        await get(
          booking(reserved) + '?perspective=self',
          patient,
          templateBooking,
        )
      ).body.data.status,
    ).toBe('CONFIRMED');
  });

  it('serializes competing reservations, allows adjacent slots and rolls back a failed reschedule', async () => {
    const payload = {
      providerId: provider,
      appointmentTypeId: standardType,
      startsAt: future(4),
    };
    const key = randomUUID();
    const otherKey = randomUUID();
    const results = await Promise.all([
      call('post', '/bookings/self', patient, { key }).send(payload),
      call('post', '/bookings/self', otherPatient, { key: otherKey }).send(
        payload,
      ),
    ]);
    expect(results.map((item) => item.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    expect(error(results.find((item) => item.status === 409)!)).toBe(
      'BUSINESS_STATE_CONFLICT',
    );
    const winner = results[0].status === 200 ? patient : otherPatient;
    const appointmentId = results.find((item) => item.status === 200)!.body.data
      .appointmentId as string;
    const winnerKey = winner === patient ? key : otherKey;
    expect(
      (await post('/bookings/self', winner, payload, undefined, 200, winnerKey))
        .body.data.appointmentId,
    ).toBe(appointmentId);
    expect(
      error(
        await post(
          '/bookings/self',
          winner,
          { ...payload, startsAt: future(5) },
          undefined,
          409,
          winnerKey,
        ),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    const occupied = await selfBooking(future(4, '09:30:00Z'), winner);
    const template = templateBooking + '/reschedule';
    const before = await record(appointmentId);
    expect(
      error(
        await post(
          booking(appointmentId) + '/reschedule',
          winner,
          {
            providerId: provider,
            startsAt: future(4, '09:30:00Z'),
            version: 0,
            reason: 'PATIENT_REQUEST',
          },
          template,
          409,
        ),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');
    expect(await record(appointmentId)).toEqual(before);
    expect((await record(occupied)).record.status).toBe('CONFIRMED');
    const replacement = await post(
      booking(appointmentId) + '/reschedule',
      winner,
      {
        providerId: provider,
        startsAt: future(5),
        version: 0,
        reason: 'PATIENT_REQUEST',
      },
      template,
    );
    expect(
      (await record(replacement.body.data.appointmentId)).record
        .rescheduled_from_id,
    ).toBe(appointmentId);
    expect((await record(appointmentId)).record.status).toBe('RESCHEDULED');
    const state = await owner.query<{ reservations: number; outbox: number }>(
      `SELECT
      (SELECT count(*)::int FROM hospitalflow_appointments.appointments WHERE provider_id=$1 AND starts_at=$2) AS reservations,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox WHERE payload->>'appointmentId'=$3 AND event_type='appointment.booking.created') AS outbox`,
      [provider, future(4), appointmentId],
    );
    expect(state.rows[0]).toEqual({ reservations: 1, outbox: 1 });
  });

  it('rejects and expires requested holds without confirming an elapsed hold', async () => {
    const appointmentId = await selfBooking(future(6), patient, holdType);
    await action(appointmentId, 'reject', receptionist, {
      version: 0,
      reason: 'SCHEDULING_CHANGE',
    });
    expect((await record(appointmentId)).record.status).toBe('REJECTED');
    const expired = await seedReservation(future(7), 'REQUESTED');
    expect(
      error(
        await action(expired, 'confirm', receptionist, { version: 0 }, 409),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');
    await selfBooking(future(7), patient, shortType);
    expect((await record(expired)).record).toMatchObject({
      status: 'EXPIRED',
      reason: 'HOLD_EXPIRED',
    });
  });

  it('preserves hospital wall time and distinguishes both offsets in the DST fold', async () => {
    const year = new Date().getUTCFullYear() + 1;
    const sunday = (month: number) => {
      const end = new Date(Date.UTC(year, month + 1, 0));
      end.setUTCDate(end.getUTCDate() - end.getUTCDay());
      return end.toISOString().slice(0, 10);
    };
    const spring = sunday(2);
    const autumn = sunday(9);
    const availability = (from: string, until: string) =>
      '/availability?providerId=' +
      provider +
      '&appointmentTypeId=' +
      standardType +
      '&limit=100&from=' +
      encodeURIComponent(from) +
      '&until=' +
      encodeURIComponent(until);
    await get(
      availability(spring + 'T02:15:00+01:00', spring + 'T04:00:00+02:00'),
      patient,
      '/availability',
      400,
    );
    const fold = await get(
      availability(autumn + 'T02:00:00+02:00', autumn + 'T03:35:00+01:00'),
      patient,
      '/availability',
    );
    const starts = fold.body.data.map(
      (slot: { startsAt: string }) => slot.startsAt,
    );
    expect(starts).toContain(autumn + 'T00:00:00.000Z');
    expect(starts).toContain(autumn + 'T01:00:00.000Z');
    const id = await selfBooking(autumn + 'T02:00:00+01:00');
    expect(
      (await get(booking(id) + '?perspective=self', patient, templateBooking))
        .body.data,
    ).toMatchObject({
      startsAt: autumn + 'T01:00:00.000Z',
      timeZone: 'Europe/Berlin',
    });
    await post(
      '/bookings/self',
      patient,
      {
        providerId: provider,
        appointmentTypeId: standardType,
        startsAt: future(8, '09:01:00Z'),
      },
      undefined,
      409,
    );
  });

  it('isolates perspectives and signed pages after role, department or patient-link revocation', async () => {
    const id = await selfBooking(future(9), otherPatient);
    const path = booking(id);
    expect(
      error(
        await get(path + '?perspective=self', patient, templateBooking, 404),
      ),
    ).toBe('RESOURCE_NOT_FOUND');
    expect(
      error(
        await get(
          path + '?perspective=doctor',
          otherDoctor,
          templateBooking,
          404,
        ),
      ),
    ).toBe('RESOURCE_NOT_FOUND');
    expect(
      error(
        await get(
          '/bookings?perspective=reception&departmentId=' + department,
          outsideReception,
          '/bookings',
          404,
        ),
      ),
    ).toBe('RESOURCE_NOT_FOUND');
    expect(
      error(
        await call('get', path + '?perspective=self', otherPatient, {
          hospitalId: foreignHospital,
          template: templateBooking,
        }).expect(403),
      ),
    ).toBe('HOSPITAL_ACCESS_DENIED');
    await get(
      path + '?perspective=reception&departmentId=' + department,
      patient,
      templateBooking,
      403,
    );
    await post(
      '/bookings/self',
      patient,
      {
        patientId: otherPatientId,
        providerId: provider,
        appointmentTypeId: standardType,
        startsAt: future(10),
      },
      undefined,
      400,
    );
    const current = await get('/bookings?perspective=self&limit=1', patient);
    const cursor = encodeURIComponent(current.body.meta.pagination.nextCursor);
    await get(
      '/bookings?perspective=self&cursor=' + cursor,
      otherPatient,
      '/bookings',
      400,
    );
    await sync.query(
      'SELECT hospitalflow_care.set_patient_account($1,$2,$3,false)',
      [hospital, otherPatientId, otherPatient.profileId],
    );
    await get(path + '?perspective=self', otherPatient, templateBooking, 404);
    await owner.query(
      'UPDATE hospitalflow_care.staff_department_assignments SET ended_at=GREATEST(started_at,clock_timestamp()) WHERE staff_id=$1',
      [otherDoctor.staffId],
    );
    expect((await get('/calendars', otherDoctor)).body.data).toEqual([]);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [outsideReception.membershipId],
    );
    await get('/departments', outsideReception, '/departments', 403);
  });

  it('books through reception, records check-in, executes the doctor visit and keeps Care independent', async () => {
    const unassignedReception = await actor('RECEPTIONIST', otherDepartment);
    const found = await get(
      '/reception/departments/' +
        department +
        '/patients?recordCode=P09-ASSISTED',
      receptionist,
      '/reception/departments/{departmentId}/patients',
    );
    expect(found.body.data).toEqual({
      patientId: assistedPatientId,
      recordCode: 'P09-ASSISTED',
    });
    await get(
      '/reception/departments/' +
        department +
        '/patients?recordCode=P09-ASSISTED',
      unassignedReception,
      '/reception/departments/{departmentId}/patients',
      404,
    );
    const start = Math.ceil((Date.now() + 3000) / (5 * minute)) * 5 * minute;
    const assisted = {
      patientId: assistedPatientId,
      providerId: provider,
      appointmentTypeId: shortType,
      startsAt: new Date(start).toISOString(),
    };
    const id = (await post('/bookings/assisted', receptionist, assisted)).body
      .data.appointmentId as string;
    expect(
      (
        await get(
          '/bookings?perspective=reception&departmentId=' + department,
          receptionist,
        )
      ).body.data,
    ).toContainEqual(expect.objectContaining({ appointmentId: id }));
    expect(error(await action(id, 'start', doctor, { version: 0 }, 409))).toBe(
      'BUSINESS_STATE_CONFLICT',
    );
    await action(id, 'check-in', receptionist, { version: 0 });
    const checkedIn = await get(
      booking(id) + '?perspective=doctor',
      doctor,
      templateBooking,
    );
    expect(checkedIn.body.data).toMatchObject({
      status: 'CHECKED_IN',
      startedAt: null,
      patientId: assistedPatientId,
    });
    await action(id, 'start', otherDoctor, { version: 1 }, 404);
    await delay(Math.max(start - Date.now() + 1500, 0));
    await action(id, 'start', doctor, { version: 1 });
    await action(id, 'complete', doctor, { version: 2 });
    const completed = await get(
      booking(id) + '?perspective=doctor',
      doctor,
      templateBooking,
    );
    expect(completed.body.data).toMatchObject({
      status: 'COMPLETED',
      version: 3,
      finishedAt: expect.any(String),
    });
    const history = await get(
      booking(id) + '/history?perspective=doctor',
      doctor,
      templateBooking + '/history',
    );
    expect(
      history.body.data.map((event: { eventType: string }) => event.eventType),
    ).toEqual([
      'appointment.booking.completed',
      'appointment.booking.started',
      'appointment.booking.checked_in',
      'appointment.booking.created',
    ]);
    const care = await owner.query<{ encounters: number; identity: string }>(
      `SELECT
      (SELECT count(*)::int FROM hospitalflow_care.encounters WHERE patient_id=$1) AS encounters,
      (SELECT identity_status::text FROM hospitalflow_care.patients WHERE id=$1) AS identity`,
      [assistedPatientId],
    );
    expect(care.rows[0]).toEqual({ encounters: 0, identity: 'TEMPORARY' });
    const elapsed = await seedReservation(
      new Date(Date.now() - 60 * minute).toISOString(),
    );
    await action(elapsed, 'no-show', receptionist, { version: 0 });
    expect((await record(elapsed)).record).toMatchObject({
      status: 'NO_SHOW',
      checked_in_at: null,
    });
  }, 330_000);

  it('covers every public appointment operation and excludes test and documentation routes', async () => {
    const OpenAPI = JSON.parse(
      await readFile('../docs/architecture/openapi.json', 'utf8'),
    ) as OpenApiDocument;
    const expected = Object.entries(OpenAPI.paths)
      .filter(([path]) => path.startsWith(appointmentsPath + '/'))
      .flatMap(([path, operations]) =>
        Object.keys(operations).map(
          (method) => method.toUpperCase() + ' ' + path,
        ),
      );
    expect(expected).toHaveLength(26);
    expect([...operations.keys()].sort()).toEqual(expected.sort());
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
