import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import {
  buildOpenApiDocument,
  type OpenApiDocument,
} from '../../src/http/openapi-document.js';
import { internalTransportPath } from '../../src/modules/internal-transport/internal-transport-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import {
  seedCleaningData,
  type CleaningActor,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { transportDestinationOperations } from '../support/internal-transport-operations.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  internalTransportContractsMigration,
  roles,
  runPrisma,
  startPostgres,
  transportDestinationReservationsMigration,
} from './postgres-fixture.js';

type RequestState = { planId: string; version: number };
type PatientContext = {
  patientId: string;
  encounterId: string;
  encounterLocationId: string;
  bedId: string;
  roomId: string;
};
type Transfer = { requestId: string; patient: PatientContext; bedId: string };
const holdRoute = '/destination/reservation';
const requestRoute = internalTransportPath + '/requests/{requestId}';
const teamRoute = '/api/v1/hospitals/emergency-team/cases/{incomingId}';
const careRoute = '/api/v1/hospitals/encounters/{encounterId}/transfer';
const id = (response: Response) =>
  (response.body as { data: { id: string } }).data.id;
const touchedReservations = new Set<string>();

describe('P14.01.01 destination reservation on the compiled Transport API', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let provider: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let http: ReturnType<typeof request>;
  let verify: ReturnType<typeof createResponseValidator>;
  let coordinator: CleaningActor;
  let recipient: CleaningActor;
  let targetRoom: string;
  let walkMode: string;
  let legacy: Transfer;
  let previousHistory: Awaited<ReturnType<typeof migrations>>;
  let serial = 0;
  const code = () => 'P140101-' + ++serial;

  async function scalar<T>(sql: string, values: unknown[] = []) {
    return (await owner.query<{ value: T }>(sql, values)).rows[0].value;
  }
  const sqlId = (sql: string, args: unknown[]) => scalar<string>(sql, args);
  async function native(actor: CleaningActor, sql: string, args: unknown[]) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [actor.subject],
      );
      const { rows } = await runtime.query<{ id: string }>(sql, args);
      await runtime.query('COMMIT');
      return rows[0].id;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }
  async function migrations() {
    const { rows } = await owner.query<{
      migration_name: string;
      checksum: string;
    }>(`
      SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
    `);
    return rows;
  }

  function makeBed(roomId = targetRoom) {
    return sqlId(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id AS value',
      [data.hospital, roomId, code()],
    );
  }

  async function person(): Promise<PatientContext> {
    const h = data.hospital;
    const roomId = data.patient.roomId;
    const patientId = await sqlId(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',CURRENT_TIMESTAMP) RETURNING id AS value",
      [h, code()],
    );
    const encounterId = await sqlId(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id AS value",
      [h, patientId, data.nurse.staffId, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounterId],
    );
    const bedId = await makeBed(roomId);
    const encounterLocationId = await sqlId(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id AS value',
      [h, encounterId, data.department, roomId, bedId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE'),($1,$2,$4,'NURSE')",
      [h, encounterId, data.nurse.staffId, recipient.staffId],
    );
    return { patientId, encounterId, encounterLocationId, bedId, roomId };
  }

  async function legacyPickup(): Promise<Transfer> {
    const patient = await person();
    const bedId = await makeBed();
    const h = data.hospital;
    const requestId = await native(
      data.nurse,
      "SELECT hospitalflow_transport.create_request($1,$2,$3,$4,$5,$6,$7,'PERMANENT','CARE_RELOCATION',NULL,$8) AS id",
      [
        h,
        patient.patientId,
        patient.encounterId,
        patient.encounterLocationId,
        targetRoom,
        bedId,
        walkMode,
        randomUUID(),
      ],
    );
    const worker = await data.actor(['TRANSPORT_STAFF'], data.department);
    const assignment = await native(
      coordinator,
      'SELECT hospitalflow_transport.assign_task($1,$2,$3,false,0,$4) AS id',
      [h, requestId, worker.staffId, randomUUID()],
    );
    await native(
      worker,
      'SELECT hospitalflow_transport.respond_assignment($1,$2,$3,true,1,$4) AS id',
      [h, requestId, assignment, randomUUID()],
    );
    const planId = await sqlId(
      'SELECT id AS value FROM hospitalflow_transport.plans WHERE request_id=$1',
      [requestId],
    );
    await native(
      data.nurse,
      'SELECT hospitalflow_transport.confirm_pickup($1,$2,$3,2,$4) AS id',
      [h, requestId, planId, randomUUID()],
    );
    return { requestId, patient, bedId };
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p140101_destination_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const config = await fixture.stageMigrations(
      'internal-transport-contracts',
    );
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    previousHistory = await migrations();
    data = await seedCleaningData(owner, runtime);
    coordinator = await data.actor(['TRANSPORT_COORDINATOR'], data.department);
    recipient = await data.actor(['NURSE'], data.otherDepartment);
    targetRoom = await sqlId(
      'SELECT room_id AS value FROM hospitalflow_cleaning.locations WHERE id=$1',
      [data.otherLocationId],
    );
    walkMode = await native(
      data.auditor,
      "SELECT hospitalflow_transport.configure_mode($1,'WALKING_ASSISTANCE',true,0,$2) AS id",
      [data.hospital, randomUUID()],
    );
    legacy = await legacyPickup();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);

    provider = await startTlsSyntheticAuthProvider();
    let document: OpenApiDocument;
    const artifact = process.env.HOSPITALFLOW_P1401_RUNTIME_ARTIFACT;
    if (artifact) {
      production = await startCompiledApiRuntime(
        'p1401',
        artifact,
        fixture.urlFor(roles.runtime),
        provider.config,
        provider.certificate,
      );
      http = request(production.origin);
      document = JSON.parse(
        await readFile('../docs/architecture/openapi.json', 'utf8'),
      ) as OpenApiDocument;
    } else {
      const testing = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(AppConfig)
        .useValue({
          settings: validateConfig({
            NODE_ENV: 'test',
            TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
            ...provider.config,
          }),
        })
        .compile();
      app = await startApiTestApp(testing);
      http = request(app.app.getHttpServer());
      document = buildOpenApiDocument(app.app);
    }
    verify = createResponseValidator(document);
  });

  afterAll(async () => {
    try {
      await production?.stop();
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
    params: Record<string, string>,
    actor: CleaningActor,
    options: { key?: string; body?: object; hospital?: string } = {},
  ) {
    const url = path.replace(/\{(\w+)\}/g, (_whole, name: string) =>
      encodeURIComponent(params[name]),
    );
    const result = http[method](url)
      .auth(provider.token(actor.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? data.hospital)
      .expect((response: Response) => {
        verify({
          method,
          path,
          status: response.status,
          headers: response.headers,
          body: response.body,
        });
        if (path.endsWith(holdRoute) && response.status < 300)
          touchedReservations.add(method.toUpperCase() + ' ' + path);
      });
    if (method === 'post')
      result
        .set('Idempotency-Key', options.key ?? randomUUID())
        .send(options.body ?? {});
    return result;
  }

  function read(
    requestId: string,
    suffix = '',
    actor = coordinator,
    hospital?: string,
  ) {
    return call('get', requestRoute + suffix, { requestId }, actor, {
      hospital,
    });
  }

  async function state(
    requestId: string,
    actor = coordinator,
  ): Promise<RequestState> {
    const { planId, version } = (await read(requestId, '', actor).expect(200))
      .body.data as RequestState;
    return { planId, version };
  }

  function command(
    requestId: string,
    suffix: string,
    actor: CleaningActor,
    body: object,
    key?: string,
    params = {},
  ) {
    return call(
      'post',
      requestRoute + suffix,
      { requestId, ...params },
      actor,
      { body, key },
    );
  }

  async function step(
    requestId: string,
    suffix: string,
    actor: CleaningActor,
    body = {},
    status = 200,
  ) {
    return command(requestId, suffix, actor, {
      version: (await state(requestId)).version,
      ...body,
    }).expect(status);
  }

  async function create(
    patient: PatientContext,
    bedId?: string,
    destinationRoomId = targetRoom,
  ) {
    return id(
      await call('post', internalTransportPath + '/requests', {}, data.nurse, {
        body: {
          patientId: patient.patientId,
          encounterId: patient.encounterId,
          expectedLocationId: patient.encounterLocationId,
          destinationRoomId,
          destinationBedId: bedId ?? null,
          modeId: walkMode,
          kind: bedId ? 'PERMANENT' : 'TEMPORARY',
          purpose: bedId ? 'CARE_RELOCATION' : 'EXAMINATION',
        },
      }).expect(201),
    );
  }

  async function transfer(
    bedId?: string,
    roomId = targetRoom,
  ): Promise<Transfer> {
    const patient = await person();
    const destination = bedId ?? (await makeBed(roomId));
    return {
      requestId: await create(patient, destination, roomId),
      patient,
      bedId: destination,
    };
  }

  async function newDestinationRoom() {
    const h = data.hospital;
    const roomId = await sqlId(
      `
      INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type)
      SELECT hospital_id,floor_id,$2,'INPATIENT' FROM hospitalflow_org.rooms WHERE id=$1 RETURNING id AS value
    `,
      [targetRoom, code()],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
      [h, roomId, data.otherDepartment],
    );
    return roomId;
  }

  async function assignWorker(
    requestId: string,
    who: CleaningActor,
    dispatch = coordinator,
    replace = false,
  ) {
    return id(
      await command(requestId, '/assignments', dispatch, {
        workerStaffId: who.staffId,
        replace,
        version: (await state(requestId, dispatch)).version,
      }).expect(200),
    );
  }

  async function accept(
    requestId: string,
    worker: CleaningActor,
    dispatch = coordinator,
  ) {
    const assignmentId = await assignWorker(requestId, worker, dispatch);
    await command(
      requestId,
      '/assignments/{assignmentId}/response',
      worker,
      {
        decision: 'ACCEPT',
        version: (await state(requestId, dispatch)).version,
      },
      undefined,
      { assignmentId },
    ).expect(200);
  }

  async function receive(
    requestId: string,
    worker: CleaningActor,
    to = recipient,
    roomId = targetRoom,
    dispatch = coordinator,
  ) {
    const plan = await state(requestId, dispatch);
    await command(requestId, '/start', worker, {
      version: plan.version,
    }).expect(200);
    await command(requestId, '/arrival', worker, {
      ...(await state(requestId, dispatch)),
      roomId,
    }).expect(200);
    const submissionId = id(
      await command(requestId, '/handover/submission', worker, {
        version: (await state(requestId, dispatch)).version,
        receivingStaffId: to.staffId,
      }).expect(200),
    );
    await command(requestId, '/handover/confirmation', to, {
      version: (await state(requestId, dispatch)).version,
      submissionId,
    }).expect(200);
  }

  async function handOver(requestId: string) {
    const worker = await data.actor(['TRANSPORT_STAFF'], data.department);
    await accept(requestId, worker);
    await command(
      requestId,
      '/pickup',
      data.nurse,
      await state(requestId),
    ).expect(200);
    await receive(requestId, worker);
  }

  const hold = (trip: Transfer, current: RequestState, key?: string) =>
    command(trip.requestId, holdRoute, coordinator, current, key);
  const placement = (patient: PatientContext) =>
    scalar<string>(
      `
    SELECT id AS value FROM hospitalflow_care.encounter_locations
    WHERE encounter_id=$1 AND ended_at IS NULL
  `,
      [patient.encounterId],
    );
  const claimCount = (key: string) =>
    scalar<number>(
      `
    SELECT count(*)::int AS value FROM hospitalflow_workflow.idempotency WHERE hospital_id=$1 AND key=$2
  `,
      [data.hospital, key],
    );
  const cancel = (trip: Transfer, status = 200) =>
    step(trip.requestId, '/cancel', coordinator, {}, status);

  it('deploys migration 35 on populated migration 34, retains attributable custody and repeats deployment', async () => {
    const applied = await migrations();
    expect(previousHistory).toHaveLength(34);
    expect(previousHistory[33]).toEqual({
      migration_name: internalTransportContractsMigration,
      checksum:
        '3f8c34ef022d0ca43fedac94604e9b6a613b42e819a05a23738860cf62e70236',
    });
    expect(applied).toHaveLength(42);
    expect(applied.slice(0, 34)).toEqual(previousHistory);
    expect(applied[34].migration_name).toBe(
      transportDestinationReservationsMigration,
    );
    for (const row of applied) {
      const sql = await readFile(
        'prisma/migrations/' + row.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(sql).digest('hex')).toBe(row.checksum);
    }
    expect(
      (await read(legacy.requestId, holdRoute).expect(200)).body.data,
    ).toMatchObject({
      reservation: { bedId: legacy.bedId, legacy: true, endedAt: null },
    });
    expect((await read(legacy.requestId).expect(200)).body.data).toMatchObject({
      phase: 'PICKUP_CONFIRMED',
      custodyActive: true,
      originalLocationId: legacy.patient.encounterLocationId,
    });
    expect(await placement(legacy.patient)).toBe(
      legacy.patient.encounterLocationId,
    );
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(await migrations()).toEqual(applied);
  });

  it('A — reserves a bed for only one of two authorized planned trips before either pickup', async () => {
    const bedId = await makeBed();
    const candidates = [await transfer(bedId), await transfer(bedId)];
    const states = await Promise.all(candidates.map((p) => state(p.requestId)));
    const keys = [randomUUID(), randomUUID()];
    const results = await Promise.all(
      candidates.map((trip, index) => hold(trip, states[index], keys[index])),
    );
    expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    const winner = results.findIndex(({ status }) => status === 200);
    const loser = 1 - winner;
    const reservationId = id(results[winner]);
    expect(
      id(
        await hold(candidates[winner], states[winner], keys[winner]).expect(
          200,
        ),
      ),
    ).toBe(reservationId);
    expect(await claimCount(keys[loser])).toBe(0);
    expect(
      (await read(candidates[winner].requestId, holdRoute).expect(200)).body
        .data,
    ).toMatchObject({
      reservation: {
        reservationId,
        planId: states[winner].planId,
        bedId,
        endedAt: null,
        legacy: false,
      },
    });
    expect(
      (await read(candidates[loser].requestId, holdRoute).expect(200)).body
        .data,
    ).toEqual({ reservation: null });
    const losingTrip = candidates[loser];
    await accept(
      losingTrip.requestId,
      await data.actor(['TRANSPORT_STAFF'], data.department),
    );
    await command(
      losingTrip.requestId,
      '/pickup',
      data.nurse,
      await state(losingTrip.requestId),
    ).expect(409);
    expect(
      (await read(losingTrip.requestId).expect(200)).body.data,
    ).toMatchObject({ phase: 'REQUESTED', custodyActive: false });
    expect(await placement(losingTrip.patient)).toBe(
      losingTrip.patient.encounterLocationId,
    );
  });

  function moveCare(patient: PatientContext, bedId: string) {
    return call(
      'post',
      careRoute,
      { encounterId: patient.encounterId },
      recipient,
      {
        body: { bedId, expectedLocationId: patient.encounterLocationId },
      },
    );
  }

  it('B — blocks independent Care placement and rejects older snapshots at the same room fence', async () => {
    const holdingTrip = await transfer();
    const unrelated = await person();
    const oldSnapshot = await fixture.connect(roles.runtime);
    const key = randomUUID();
    await oldSnapshot.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await oldSnapshot.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [recipient.subject],
      );
      await oldSnapshot.query('SELECT pg_current_snapshot()');
      await hold(holdingTrip, await state(holdingTrip.requestId), key).expect(
        200,
      );
      await expect(
        oldSnapshot.query(
          'SELECT hospitalflow_care.move_encounter($1,$2,NULL,NULL,NULL,$3,$4)',
          [
            data.hospital,
            unrelated.encounterId,
            holdingTrip.bedId,
            unrelated.encounterLocationId,
          ],
        ),
      ).rejects.toMatchObject({ code: '40001' });
    } finally {
      await oldSnapshot.query('ROLLBACK');
    }
    await moveCare(unrelated, holdingTrip.bedId).expect(409);
    await moveCare(holdingTrip.patient, await makeBed()).expect(409);
    expect(await placement(unrelated)).toBe(unrelated.encounterLocationId);
    expect(await placement(holdingTrip.patient)).toBe(
      holdingTrip.patient.encounterLocationId,
    );

    const simultaneous = await transfer();
    const current = await state(simultaneous.requestId);
    const race = await Promise.all([
      hold(simultaneous, current),
      moveCare(unrelated, simultaneous.bedId),
    ]);
    expect(race.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    const reservation = await read(simultaneous.requestId, holdRoute).expect(
      200,
    );
    const occupied = await scalar<number>(
      `
      SELECT count(*)::int AS value FROM hospitalflow_care.encounter_locations WHERE bed_id=$1 AND ended_at IS NULL
    `,
      [simultaneous.bedId],
    );
    expect(occupied).toBe(race[1].status === 200 ? 1 : 0);
    expect(Boolean(reservation.body.data.reservation)).toBe(
      race[0].status === 200,
    );
  });

  async function emergencyCase() {
    const h = data.hospital;
    const senderHospital = data.foreignHospital;
    const dispatcher = await data.actor(
      ['EMERGENCY_DISPATCHER'],
      undefined,
      senderHospital,
    );
    const doctor = await data.actor(['EMERGENCY_DOCTOR'], data.otherDepartment);
    await native(
      data.auditor,
      "SELECT hospitalflow_emergency.configure_receiver($1,$2,'INPATIENT',false,$3) AS id",
      [h, data.otherDepartment, randomUUID()],
    );
    const caseId = await sqlId(
      'INSERT INTO hospitalflow_emergency.cases(hospital_id,reference,opened_by_staff_id) VALUES($1,$2,$3) RETURNING id AS value',
      [senderHospital, code(), dispatcher.staffId],
    );
    const locationId = await sqlId(
      "INSERT INTO hospitalflow_emergency.incident_locations(hospital_id,case_id,staff_id,revision,source) VALUES($1,$2,$3,0,'UNKNOWN') RETURNING id AS value",
      [senderHospital, caseId, dispatcher.staffId],
    );
    const missionId = await sqlId(
      'INSERT INTO hospitalflow_ambulance.missions(hospital_id,reference,created_by_staff_id) VALUES($1,$2,$3) RETURNING id AS value',
      [senderHospital, code(), dispatcher.staffId],
    );
    await owner.query(
      'INSERT INTO hospitalflow_emergency.case_missions(mission_id,hospital_id,case_id,location_id,staff_id) VALUES($1,$2,$3,$4,$5)',
      [missionId, senderHospital, caseId, locationId, dispatcher.staffId],
    );
    const destination = await sqlId(
      'INSERT INTO hospitalflow_ambulance.destinations(hospital_id,mission_id,receiving_hospital_id,staff_id,mission_version) VALUES($1,$2,$3,$4,1) RETURNING id AS value',
      [senderHospital, missionId, h, dispatcher.staffId],
    );
    const incomingId = await native(
      dispatcher,
      'SELECT hospitalflow_emergency.offer_incoming($1,$2,$3,$4,0,0,$5) AS id',
      [senderHospital, caseId, missionId, destination, randomUUID()],
    );
    await native(
      doctor,
      'SELECT hospitalflow_emergency.change_incoming($1,$2,true,0,$3) AS id',
      [h, incomingId, randomUUID()],
    );
    return { incomingId, doctor };
  }

  it('C — enforces Emergency room holds in both orders and serializes a simultaneous room claim', async () => {
    const { incomingId, doctor } = await emergencyCase();
    const roomId = await newDestinationRoom();
    const version = () =>
      scalar<number>(
        'SELECT version AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
        [incomingId],
      );
    const reserveRoom = (v: number, key?: string) =>
      call('post', teamRoute + '/room-reservations', { incomingId }, doctor, {
        key,
        body: { roomId, replace: false, version: v },
      });
    const roomHold = id(await reserveRoom(await version()).expect(200));
    const trip = await transfer(undefined, roomId);
    const deniedKey = randomUUID();
    await hold(trip, await state(trip.requestId), deniedKey).expect(409);
    expect(await claimCount(deniedKey)).toBe(0);
    expect(
      await scalar<boolean>(
        'SELECT released_at IS NULL AS value FROM hospitalflow_emergency.room_reservations WHERE id=$1',
        [roomHold],
      ),
    ).toBe(true);

    await call(
      'post',
      teamRoute + '/resource-releases',
      { incomingId },
      doctor,
      {
        body: { resource: 'ROOM', version: await version() },
      },
    ).expect(200);
    await hold(trip, await state(trip.requestId)).expect(200);
    await reserveRoom(await version()).expect(409);
    await cancel(trip);

    const contender = await transfer(undefined, roomId);
    const expected = await state(contender.requestId);
    const emergencyVersion = await version();
    const race = await Promise.all([
      hold(contender, expected),
      reserveRoom(emergencyVersion),
    ]);
    expect(race.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    const emergencyActive = await scalar<number>(
      `
      SELECT count(*)::int AS value FROM hospitalflow_emergency.room_reservations WHERE incoming_id=$1 AND released_at IS NULL
    `,
      [incomingId],
    );
    expect(emergencyActive).toBe(race[1].status === 200 ? 1 : 0);
    if (emergencyActive) {
      await call(
        'post',
        teamRoute + '/resource-releases',
        { incomingId },
        doctor,
        {
          body: { resource: 'ROOM', version: await version() },
        },
      ).expect(200);
    } else {
      await cancel(contender);
    }
  });

  it('D — rolls back a failed replacement and replaces the plan and hold together on success', async () => {
    const planned = await transfer();
    const competing = await transfer();
    const originalId = id(
      await hold(planned, await state(planned.requestId)).expect(200),
    );
    await hold(competing, await state(competing.requestId)).expect(200);
    const baseline = await state(planned.requestId);
    const key = randomUUID();
    const replacement = {
      destinationRoomId: targetRoom,
      destinationBedId: competing.bedId,
      version: baseline.version,
    };
    await command(
      planned.requestId,
      '/reschedule',
      coordinator,
      replacement,
      key,
    ).expect(409);
    expect(await claimCount(key)).toBe(0);
    expect(await state(planned.requestId)).toEqual(baseline);
    expect(
      (await read(planned.requestId, holdRoute).expect(200)).body.data,
    ).toMatchObject({
      reservation: {
        reservationId: originalId,
        bedId: planned.bedId,
        endedAt: null,
      },
    });
    await cancel(competing);
    await command(
      planned.requestId,
      '/reschedule',
      coordinator,
      replacement,
      key,
    ).expect(200);
    expect(await claimCount(key)).toBe(1);
    expect((await state(planned.requestId)).planId).not.toBe(baseline.planId);
    expect(
      (await read(planned.requestId, holdRoute).expect(200)).body.data,
    ).toMatchObject({
      reservation: { bedId: competing.bedId, endedAt: null },
    });
    expect(
      await scalar<string>(
        'SELECT end_reason AS value FROM hospitalflow_transport.destination_reservations WHERE id=$1',
        [originalId],
      ),
    ).toBe('REPLACED');
  });

  it('E — releases only on successful pre-pickup cancellation and retains unresolved custody', async () => {
    const early = await transfer();
    const holdId = id(
      await hold(early, await state(early.requestId)).expect(200),
    );
    await cancel(early);
    expect(
      (await read(early.requestId, holdRoute).expect(200)).body.data,
    ).toMatchObject({
      reservation: {
        reservationId: holdId,
        endedAt: expect.any(String),
        endReason: 'CANCELLED',
      },
    });
    const next = await transfer(early.bedId);
    const newHold = id(
      await hold(next, await state(next.requestId)).expect(200),
    );
    await accept(
      next.requestId,
      await data.actor(['TRANSPORT_STAFF'], data.department),
    );
    await command(
      next.requestId,
      '/pickup',
      data.nurse,
      await state(next.requestId),
    ).expect(200);
    await cancel(next, 409);
    await step(
      next.requestId,
      '/reschedule',
      coordinator,
      { destinationRoomId: targetRoom, destinationBedId: await makeBed() },
      409,
    );
    expect(
      (await read(next.requestId, holdRoute).expect(200)).body.data,
    ).toMatchObject({
      reservation: { reservationId: newHold, endedAt: null },
    });
    expect((await read(next.requestId).expect(200)).body.data).toMatchObject({
      phase: 'PICKUP_CONFIRMED',
      custodyActive: true,
    });
  });

  async function careTransfer(trip: Transfer, key: string, status = 200) {
    return command(
      trip.requestId,
      '/care-transfer',
      recipient,
      {
        expectedLocationId: trip.patient.encounterLocationId,
        version: (await state(trip.requestId)).version,
      },
      key,
    ).expect(status);
  }

  it('F — consumes the hold and creates exactly one active Care placement in the transfer transaction', async () => {
    const trip = await transfer();
    await handOver(trip.requestId);
    const ownHold = (await read(trip.requestId, holdRoute).expect(200)).body
      .data.reservation;
    expect(ownHold).toMatchObject({
      bedId: trip.bedId,
      legacy: false,
      endedAt: null,
    });
    expect(await placement(trip.patient)).toBe(
      trip.patient.encounterLocationId,
    );
    const key = randomUUID();
    const result = await careTransfer(trip, key);
    expect(await placement(trip.patient)).toBe(id(result));
    expect(
      await scalar<string[]>(
        `
      SELECT array_agg(id ORDER BY id) AS value FROM hospitalflow_care.encounter_locations
      WHERE bed_id=$1 AND ended_at IS NULL
    `,
        [trip.bedId],
      ),
    ).toEqual([id(result)]);
    expect(
      (await read(trip.requestId, holdRoute).expect(200)).body.data,
    ).toMatchObject({
      reservation: {
        reservationId: ownHold.reservationId,
        endReason: 'CONSUMED',
        endedAt: expect.any(String),
      },
    });
    expect(await claimCount(key)).toBe(1);
    await step(trip.requestId, '/complete', coordinator);
    const events = await read(trip.requestId, '/history').expect(200);
    expect(events.body.data).toContainEqual(
      expect.objectContaining({
        eventType: 'transport.destination.reservation.consumed',
        resourceId: ownHold.reservationId,
      }),
    );
  });

  function snapshot(trip: Transfer) {
    return scalar<object>(
      `
      SELECT jsonb_build_object(
        'request',to_jsonb(d),'journey',to_jsonb(j),
        'location',(SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id)
          FROM hospitalflow_care.encounter_locations l WHERE l.encounter_id=d.encounter_id),
        'holds',(SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id)
          FROM hospitalflow_transport.destination_reservations r WHERE r.request_id=d.request_id),
        'events',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id)
          FROM hospitalflow_workflow.workflow_events e WHERE e.request_id=d.request_id),
        'outbox',(SELECT jsonb_agg(to_jsonb(o) ORDER BY o.event_id)
          FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id
          WHERE e.request_id=d.request_id)
      ) AS value
      FROM hospitalflow_transport.requests d JOIN hospitalflow_transport.journeys j ON j.id=d.journey_id
      WHERE d.request_id=$1
    `,
      [trip.requestId],
    );
  }

  it('G — rolls back a deferred transfer failure with the original placement, hold, audit, outbox and claim', async () => {
    const trip = await transfer();
    await handOver(trip.requestId);
    const before = await snapshot(trip);
    const key = randomUUID();
    await owner.query(`
      CREATE FUNCTION hospitalflow_care.test_destination_transfer_rollback() RETURNS trigger
      LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
      BEGIN
        RAISE EXCEPTION 'Synthetic deferred Care placement failure.' USING ERRCODE='23514';
      END;
      $$;
      CREATE CONSTRAINT TRIGGER test_destination_transfer_rollback AFTER INSERT ON hospitalflow_care.encounter_locations
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      EXECUTE FUNCTION hospitalflow_care.test_destination_transfer_rollback();
    `);
    try {
      const failed = await careTransfer(trip, key, 500);
      expect(failed.body).toMatchObject({
        error: { code: 'HOSPITAL_TRANSACTION_FAILED' },
      });
      expect(JSON.stringify(failed.body)).not.toContain(
        'Synthetic deferred Care placement failure',
      );
      expect(await snapshot(trip)).toEqual(before);
      expect(await claimCount(key)).toBe(0);
      expect(await placement(trip.patient)).toBe(
        trip.patient.encounterLocationId,
      );
      expect((await read(trip.requestId).expect(200)).body.data).toMatchObject({
        phase: 'HANDED_OVER',
        custodyActive: true,
        appliedLocationId: null,
      });
    } finally {
      await owner.query(`
        DROP TRIGGER test_destination_transfer_rollback ON hospitalflow_care.encounter_locations;
        DROP FUNCTION hospitalflow_care.test_destination_transfer_rollback();
      `);
    }
    await careTransfer(trip, key);
    expect(await claimCount(key)).toBe(1);
  });

  it('H — scopes reservation reads, commands, replay and eligibility to the current plan and actor', async () => {
    const trip = await transfer();
    const other = await transfer();
    const current = await state(trip.requestId);
    const holdId = id(await hold(trip, current).expect(200));
    await hold(trip, current).expect(409);
    const wrongPlan = await hold(trip, {
      planId: (await state(other.requestId)).planId,
      version: (await state(trip.requestId)).version,
    }).expect(409);
    expect(wrongPlan.body).toMatchObject({
      error: { code: 'BUSINESS_STATE_CONFLICT' },
    });
    await read(trip.requestId, holdRoute, data.unrelatedNurse).expect(404);
    await command(
      trip.requestId,
      holdRoute,
      data.unrelatedNurse,
      await state(trip.requestId),
    ).expect(403);
    const remoteActor = await data.actor(
      ['TRANSPORT_COORDINATOR'],
      undefined,
      data.foreignHospital,
    );
    await read(
      trip.requestId,
      holdRoute,
      remoteActor,
      data.foreignHospital,
    ).expect(404);
    await call(
      'post',
      requestRoute + holdRoute,
      { requestId: trip.requestId },
      remoteActor,
      {
        hospital: data.foreignHospital,
        body: await state(trip.requestId),
      },
    ).expect(404);

    const worker = await data.actor(['TRANSPORT_STAFF'], data.department);
    await accept(trip.requestId, worker);
    await read(trip.requestId, holdRoute, worker).expect(200);
    const replacementWorker = await data.actor(
      ['TRANSPORT_STAFF'],
      data.department,
    );
    const replacementAssignment = await assignWorker(
      trip.requestId,
      replacementWorker,
      coordinator,
      true,
    );
    await read(trip.requestId, holdRoute, worker).expect(404);

    const peer = await data.actor(['TRANSPORT_COORDINATOR'], data.department);
    const peerKey = randomUUID();
    const peerBody = await state(trip.requestId);
    await command(trip.requestId, holdRoute, peer, peerBody, peerKey).expect(
      200,
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [peer.membershipId],
    );
    await command(trip.requestId, holdRoute, peer, peerBody, peerKey).expect(
      403,
    );
    await read(trip.requestId, holdRoute, peer).expect(403);
    expect(await claimCount(peerKey)).toBe(1);

    await command(
      trip.requestId,
      '/assignments/{assignmentId}/response',
      replacementWorker,
      {
        decision: 'ACCEPT',
        version: (await state(trip.requestId)).version,
      },
      undefined,
      { assignmentId: replacementAssignment },
    ).expect(200);
    await owner.query(
      "UPDATE hospitalflow_org.beds SET status='INACTIVE' WHERE id=$1",
      [trip.bedId],
    );
    try {
      await command(
        trip.requestId,
        '/pickup',
        data.nurse,
        await state(trip.requestId),
      ).expect(409);
      expect(
        (await read(trip.requestId, holdRoute).expect(200)).body.data,
      ).toMatchObject({
        reservation: { reservationId: holdId, endedAt: null },
      });
    } finally {
      await owner.query(
        "UPDATE hospitalflow_org.beds SET status='ACTIVE' WHERE id=$1",
        [trip.bedId],
      );
    }
  });

  it('I — keeps the original Care placement and bed through temporary transport and return', async () => {
    const patient = await person();
    const requestId = await create(patient);
    await command(
      requestId,
      holdRoute,
      coordinator,
      await state(requestId),
    ).expect(409);
    expect((await read(requestId, holdRoute).expect(200)).body.data).toEqual({
      reservation: null,
    });
    await handOver(requestId);
    await step(requestId, '/complete', coordinator);
    expect(await placement(patient)).toBe(patient.encounterLocationId);

    const response = await step(
      requestId,
      '/return',
      recipient,
      { modeId: walkMode },
      201,
    );
    const returnId = id(response);
    const returnDispatch = await data.actor(
      ['TRANSPORT_COORDINATOR'],
      data.otherDepartment,
    );
    const worker = await data.actor(['TRANSPORT_STAFF'], data.otherDepartment);
    await accept(returnId, worker, returnDispatch);
    await command(
      returnId,
      '/pickup',
      recipient,
      await state(returnId, returnDispatch),
    ).expect(200);
    await receive(returnId, worker, data.nurse, patient.roomId, returnDispatch);
    await command(returnId, '/complete', returnDispatch, {
      version: (await state(returnId, returnDispatch)).version,
    }).expect(200);
    expect(
      (await read(returnId, holdRoute, returnDispatch).expect(200)).body.data,
    ).toEqual({ reservation: null });
    expect(await placement(patient)).toBe(patient.encounterLocationId);
    expect((await read(requestId).expect(200)).body.data).toMatchObject({
      custodyActive: false,
      awaitingReturn: false,
    });
  });

  it('covers the two new production operations and protects storage and private write fences', async () => {
    expect([...touchedReservations].sort()).toEqual(
      transportDestinationOperations
        .map(([method, route]) => method + ' ' + internalTransportPath + route)
        .sort(),
    );
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    await http.get('/swagger').expect(404);
    await http.get('/api/docs').expect(404);
    await http.get('/api/v1/hospitals/workflow/contract-probe').expect(404);
    await expect(
      runtime.query(
        'SELECT * FROM hospitalflow_transport.destination_reservations',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT * FROM hospitalflow_transport.destination_room_fences',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_transport.fence_destination_room(NULL,NULL)',
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
