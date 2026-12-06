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
  buildOpenApiDocument,
  type OpenApiDocument,
} from '../../src/http/openapi-document.js';
import { ambulancePath } from '../../src/modules/ambulance-management/ambulance-contracts.js';
import { transportOperations } from '../support/ambulance-transport-operations.js';
import { startApiTestApp } from '../support/api-http.js';
import {
  seedCleaningData,
  type CleaningActor,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  ambulanceManagementMigration,
  ambulanceTransportMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = CleaningActor;
type Trip = {
  missionId: string;
  vehicleId: string;
  shiftId: string;
  driver: Actor;
  lead: Actor;
};
type CallOptions = {
  query?: Record<string, string>;
  key?: string;
  hospital?: string;
};
const missionTemplate = '/missions/{missionId}';
const shiftTemplate = '/shifts/{shiftId}';
const artifact = process.env.HOSPITALFLOW_P1102_RUNTIME_ARTIFACT;
const successId = (response: Response) => response.body.data.id as string;
const errorCode = (response: Response) => response.body.error.code as string;

async function appliedMigrations(owner: Client) {
  return (
    await owner.query<{ migration_name: string; checksum: string }>(
      'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
}

describe('P11.02 Ambulance transport through HTTP and the restricted PostgreSQL principal', () => {
  let database: Awaited<ReturnType<typeof startPostgres>>;
  let databaseStopped = false;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let prior: Awaited<ReturnType<typeof appliedMigrations>>;
  let priorState: Awaited<ReturnType<typeof data.seedRelatedState>>;
  let priorRows: Awaited<ReturnType<typeof priorState>>;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let http: ReturnType<typeof request>;
  let document: OpenApiDocument;
  let validate: ReturnType<typeof createResponseValidator>;
  let dispatcher: Actor;
  let outsider: Actor;
  let foreignDoctor: Actor;
  let foreignAdmin: Actor;
  let receivingDepartment: string;
  let typeId: string;
  let requirementId: string;
  let serial = 0;
  const code = (kind: string) => 'P1102-' + kind + '-' + ++serial;
  const verified = new Set<string>();

  async function scalar<T>(
    client: Client,
    sql: string,
    params: unknown[] = [],
  ): Promise<T> {
    return (await client.query<{ value: T }>(sql, params)).rows[0].value;
  }

  async function asActor<T>(who: Actor, sql: string, params: unknown[]) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [who.subject],
      );
      const value = await scalar<T>(runtime, sql, params);
      await runtime.query('COMMIT');
      return value;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }

  beforeAll(async () => {
    database = await startPostgres('hospitalflow_p1102_transport_test');
    owner = await database.connect(roles.migration);
    runtime = await database.connect(roles.runtime);
    const stage = await database.stageMigrations('ambulance-management');
    await runPrisma(database, owner, ['migrate', 'deploy', '--config', stage]);
    prior = await appliedMigrations(owner);
    data = await seedCleaningData(owner, runtime);
    priorState = await data.seedRelatedState();
    priorRows = await priorState();
    await runPrisma(database, owner, ['migrate', 'deploy']);
    dispatcher = await data.actor(['EMERGENCY_DISPATCHER']);
    outsider = await data.actor(['PARAMEDIC']);
    receivingDepartment = await scalar<string>(
      owner,
      "INSERT INTO hospitalflow_org.departments(hospital_id, code, name) VALUES($1,$2,'Synthetic receiving unit') RETURNING id AS value",
      [data.foreignHospital, code('DEPT')],
    );
    foreignAdmin = await data.actor(
      ['HOSPITAL_ADMIN'],
      undefined,
      data.foreignHospital,
    );
    foreignDoctor = await data.actor(
      ['EMERGENCY_DOCTOR'],
      receivingDepartment,
      data.foreignHospital,
    );
    await asActor(
      foreignAdmin,
      'SELECT hospitalflow_emergency.configure_receiver($1,$2,NULL,false,$3) AS value',
      [data.foreignHospital, receivingDepartment, randomUUID()],
    );
    auth = await startTlsSyntheticAuthProvider();
    if (artifact) {
      production = await startCompiledApiRuntime(
        'p1102',
        artifact,
        database.urlFor(roles.runtime),
        auth.config,
        auth.certificate,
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
            ...auth.config,
            TEST_DATABASE_URL: database.urlFor(roles.runtime),
            DATABASE_POOL_MAX: '5',
          }),
        })
        .compile();
      app = await startApiTestApp(testing);
      http = request(app.app.getHttpServer());
      document = buildOpenApiDocument(app.app);
    }
    validate = createResponseValidator(document);
    typeId = successId(
      await post('/fleet-types', '/fleet-types', data.auditor, {
        code: code('FLEET'),
        label: 'Synthetic ambulance type',
      }),
    );
    requirementId = successId(
      await post(
        '/fleet-types/{typeId}/requirements',
        '/fleet-types/' + typeId + '/requirements',
        data.auditor,
        {
          code: code('TEST'),
          label: 'Synthetic readiness requirement',
          mandatory: true,
        },
      ),
    );
  }, 150_000);

  afterAll(async () => {
    try {
      await app?.app.close();
      await production?.stop();
    } finally {
      try {
        await auth?.close();
      } finally {
        if (!databaseStopped) await database?.stop();
      }
    }
  });

  function httpCall(
    method: 'get' | 'post',
    template: string,
    path: string,
    who: Actor,
    options: CallOptions = {},
  ) {
    const correlation = randomUUID();
    const target = ambulancePath + template;
    const call = http[method](ambulancePath + path)
      .auth(auth.token(who.subject), { type: 'bearer' })
      .set('X-Request-Id', correlation)
      .set('X-Hospital-Id', options.hospital ?? data.hospital)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, body, headers }: Response) => {
        const verb = method.toUpperCase();
        validate({ method: verb, path: target, status, body, headers });
        if (status === 200 && transportOperations.has(verb + ' ' + target))
          verified.add(verb + ' ' + target);
      });
    if (options.query) call.query(options.query);
    return method === 'post'
      ? call.set('Idempotency-Key', options.key ?? randomUUID())
      : call;
  }
  const post = (
    template: string,
    path: string,
    who: Actor,
    body: object,
    status = 200,
    options?: CallOptions,
  ) => httpCall('post', template, path, who, options).send(body).expect(status);
  const read = (
    trip: Trip,
    suffix: string,
    who = trip.lead,
    status = 200,
    options?: CallOptions,
  ) =>
    httpCall(
      'get',
      missionTemplate + suffix,
      '/missions/' + trip.missionId + suffix,
      who,
      options,
    ).expect(status);
  const act = (
    trip: Trip,
    suffix: string,
    who: Actor,
    body: object,
    status = 200,
    options?: CallOptions,
  ) =>
    post(
      missionTemplate + suffix,
      '/missions/' + trip.missionId + suffix,
      who,
      body,
      status,
      options,
    );
  const shift = (
    trip: Trip,
    suffix: string,
    who: Actor,
    body: object,
    status = 200,
    options?: CallOptions,
  ) =>
    post(
      shiftTemplate + suffix,
      '/shifts/' + trip.shiftId + suffix,
      who,
      body,
      status,
      options,
    );
  const getRecovery = (trip: Trip, who = trip.lead, status = 200) =>
    httpCall(
      'get',
      shiftTemplate + '/recovery',
      '/shifts/' + trip.shiftId + '/recovery',
      who,
    ).expect(status);
  const missionVersion = (trip: Trip) =>
    scalar<number>(
      owner,
      'SELECT version AS value FROM hospitalflow_ambulance.missions WHERE id=$1',
      [trip.missionId],
    );
  const vehicleVersion = (trip: Trip) =>
    scalar<number>(
      owner,
      'SELECT version AS value FROM hospitalflow_ambulance.vehicles WHERE id=$1',
      [trip.vehicleId],
    );

  async function departed(): Promise<Trip> {
    const driver = await data.actor(['AMBULANCE_DRIVER'], data.department);
    const lead = await data.actor(['PARAMEDIC'], data.department);
    const crewId = successId(
      await post('/crews', '/crews', data.auditor, {
        code: code('CREW'),
        label: 'Synthetic crew',
      }),
    );
    const vehicleId = successId(
      await post('/vehicles', '/vehicles', data.auditor, {
        typeId,
        code: code('VEHICLE'),
        label: 'Synthetic unit',
      }),
    );
    for (const [actor, duty, isLead] of [
      [driver, 'DRIVER', false],
      [lead, 'CLINICIAN', true],
    ] as const) {
      await post(
        '/crews/{crewId}/members',
        '/crews/' + crewId + '/members',
        data.auditor,
        {
          action: 'ASSIGN',
          staffId: actor.staffId,
          duty,
          lead: isLead,
        },
      );
    }
    const shiftId = successId(
      await post('/shifts', '/shifts', lead, { crewId, vehicleId, version: 0 }),
    );
    const unit = { driver, lead, vehicleId, shiftId, missionId: '' };
    await shift(unit, '/inspections', driver, {
      version: 1,
      cleaned: true,
      restocked: true,
      checks: { [requirementId]: 'PASS' },
    });
    await shift(unit, '/readiness', lead, { version: 2 });
    const missionId = successId(
      await post('/missions', '/missions', dispatcher, {
        shiftId,
        reference: code('MISSION'),
      }),
    );
    const trip = { ...unit, missionId };
    await act(trip, '/accept', lead, { version: 0 });
    await act(trip, '/depart', driver, { version: 1 });
    return trip;
  }

  const arriveScene = async (trip: Trip) =>
    act(trip, '/scene/arrive', trip.driver, {
      version: await missionVersion(trip),
    });
  const associate = async (trip: Trip) =>
    successId(
      await act(trip, '/patient-encounter', trip.lead, {
        patientId: null,
        version: await missionVersion(trip),
      }),
    );
  const select = async (
    trip: Trip,
    receivingHospitalId = data.foreignHospital,
  ) =>
    successId(
      await act(trip, '/destination', trip.lead, {
        receivingHospitalId,
        version: await missionVersion(trip),
      }),
    );
  const pickup = async (trip: Trip) =>
    act(trip, '/pickup', trip.lead, { version: await missionVersion(trip) });
  const beginTransport = async (trip: Trip) =>
    act(trip, '/transport/start', trip.driver, {
      version: await missionVersion(trip),
    });
  const arriveDestination = async (
    trip: Trip,
    destinationSelectionId: string,
  ) =>
    act(trip, '/destination/arrive', trip.driver, {
      destinationSelectionId,
      version: await missionVersion(trip),
    });

  async function waitForBlocker(pid: number) {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (
        await scalar<boolean>(
          owner,
          'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) AS value',
          [pid],
        )
      )
        return;
      await delay(10);
    }
    throw new Error(
      'The runtime operation did not wait on the protected PostgreSQL row.',
    );
  }

  it('applies migration 30 over P11.01, retains historical bytes and repeats deployment', async () => {
    expect(prior).toHaveLength(29);
    expect(prior.at(-1)).toEqual({
      migration_name: ambulanceManagementMigration,
      checksum:
        'f511b692413089a23ea7f90937a8390f4a81765a89cec675eba7406a15fe8f68',
    });
    const deployed = await appliedMigrations(owner);
    expect(deployed).toHaveLength(33);
    expect(deployed.slice(0, 29)).toEqual(prior);
    expect(deployed[29]?.migration_name).toBe(ambulanceTransportMigration);
    for (const migration of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + migration.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        migration.checksum,
      );
    }
    expect(
      (await runPrisma(database, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await appliedMigrations(owner)).toEqual(deployed);
    expect(await priorState()).toEqual(priorRows);
  });

  it('A preserves exact GPS values, effective measurement order, and stable authorized pages', async () => {
    const trip = await departed();
    expect((await read(trip, '/location', trip.driver)).body.data).toEqual({
      missionId: trip.missionId,
      position: null,
    });
    const base = Date.now();
    const observation = (offset: number, accuracyMeters = 15) => ({
      latitude: 0,
      longitude: 0,
      accuracyMeters,
      measuredAt: new Date(base + offset).toISOString(),
    });
    await act(
      trip,
      '/location',
      trip.driver,
      { ...observation(-75_000), latitude: 91 },
      400,
    );
    await act(trip, '/location', trip.driver, observation(-180_000), 409);
    await act(trip, '/location', trip.driver, observation(180_000), 409);
    const old = successId(
      await act(trip, '/location', trip.driver, observation(-75_000)),
    );
    expect(
      (await read(trip, '/location', trip.driver)).body.data.position,
    ).toMatchObject({ observationId: old, stale: true });
    const obs = observation(-3_000);
    const key = randomUUID();
    const first = successId(
      await act(trip, '/location', trip.driver, obs, 200, { key }),
    );
    expect(
      successId(await act(trip, '/location', trip.driver, obs, 200, { key })),
    ).toBe(first);
    expect(
      errorCode(
        await act(
          trip,
          '/location',
          trip.driver,
          { ...obs, accuracyMeters: 16 },
          409,
          { key },
        ),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    await act(trip, '/location', trip.driver, obs, 409);
    const tied = successId(await act(trip, '/location', trip.lead, obs));
    await act(trip, '/location', trip.lead, observation(-30_000));
    const future = successId(
      await act(trip, '/location', trip.driver, observation(80_000)),
    );

    const stored = (
      await owner.query<{
        id: string;
        latitude: number;
        longitude: number;
        accuracy_m: number;
        measured_at: Date;
        received_at: Date;
        staff_id: string;
      }>(
        `
      SELECT id,latitude,longitude,accuracy_m,measured_at,received_at,staff_id
      FROM hospitalflow_ambulance.gps_samples WHERE hospital_id=$1 AND mission_id=$2
      ORDER BY measured_at DESC,received_at DESC,id DESC
    `,
        [data.hospital, trip.missionId],
      )
    ).rows;
    expect(stored).toHaveLength(5);
    expect(stored[0].id).toBe(future);
    expect(stored.find(({ id }) => id === first)).toMatchObject({
      latitude: 0,
      longitude: 0,
      accuracy_m: 15,
      measured_at: new Date(obs.measuredAt),
      staff_id: trip.driver.staffId,
    });
    expect(stored[1].id === first || stored[1].id === tied).toBe(true);
    const current = (await read(trip, '/location', dispatcher)).body.data
      .position;
    expect(current).toEqual({
      observationId: stored[1].id,
      latitude: 0,
      longitude: 0,
      accuracyMeters: 15,
      measuredAt: obs.measuredAt,
      receivedAt: stored[1].received_at.toISOString(),
      source: 'CREW_DEVICE',
      stale: false,
    });
    const query = {
      from: new Date(base - 110_000).toISOString(),
      to: new Date(base + 110_000).toISOString(),
      limit: '1',
    };
    const head = await read(trip, '/trajectory', trip.driver, 200, { query });
    const cursor = head.body.meta.pagination.nextCursor as string;
    const next = await read(trip, '/trajectory', trip.driver, 200, {
      query: { ...query, cursor },
    });
    const rest = await read(trip, '/trajectory', trip.driver, 200, {
      query: {
        ...query,
        limit: '10',
        cursor: next.body.meta.pagination.nextCursor as string,
      },
    });
    expect(
      [...head.body.data, ...next.body.data, ...rest.body.data].map(
        (item) => item.observationId,
      ),
    ).toEqual(stored.map((row) => row.id));
    expect(
      errorCode(
        await read(trip, '/trajectory', trip.lead, 400, {
          query: { ...query, cursor },
        }),
      ),
    ).toBe('CURSOR_INVALID');
    await read(trip, '/trajectory', trip.driver, 400, {
      query: { ...query, cursor, from: obs.measuredAt },
    });
    await read(trip, '/trajectory', outsider, 404, { query });
    await act(trip, '/location', outsider, obs, 404);
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'EN_ROUTE_TO_SCENE',
      custody: 'NONE',
    });
  });

  it('B advances explicit arrival, patient identity, pickup, transport and destination without surrendering custody', async () => {
    const trip = await departed();
    expect(
      (await read(trip, '/scene', trip.driver)).body.data.scene,
    ).toBeNull();
    const scene = {
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      address: 'Synthetic scene report',
      source: 'CREW_REPORT',
    };
    const sceneId = successId(
      await act(trip, '/scene', trip.driver, {
        ...scene,
        version: await missionVersion(trip),
      }),
    );
    expect(
      (await read(trip, '/scene', trip.lead)).body.data.scene,
    ).toMatchObject({
      locationId: sceneId,
      address: scene.address,
      source: 'CREW_REPORT',
    });
    await act(
      trip,
      '/patient-encounter',
      trip.lead,
      { patientId: null, version: await missionVersion(trip) },
      409,
    );
    await arriveScene(trip);
    expect((await read(trip, '/transport')).body.data.custody).toBe('NONE');
    await act(trip, '/scene', trip.driver, {
      ...scene,
      source: 'CREW_CONFIRMED',
      version: await missionVersion(trip),
    });
    await act(
      trip,
      '/patient-encounter',
      trip.lead,
      {
        patientId: data.patient.patientId,
        version: await missionVersion(trip),
      },
      404,
    );
    await act(
      trip,
      '/patient-encounter',
      trip.driver,
      { patientId: null, version: await missionVersion(trip) },
      403,
    );
    const encounterId = await associate(trip);
    const encounter = (await read(trip, '/patient-encounter')).body.data
      .encounter;
    expect(encounter.encounterId).toBe(encounterId);
    expect(Object.keys(encounter).sort()).toEqual([
      'encounterId',
      'patientId',
      'recordedAt',
    ]);
    expect(
      await scalar<string>(
        owner,
        'SELECT identity_status AS value FROM hospitalflow_care.patients WHERE id=$1',
        [encounter.patientId],
      ),
    ).toBe('TEMPORARY');
    expect((await read(trip, '/transport')).body.data.custody).toBe(
      'ASSOCIATED',
    );
    await read(trip, '/patient-encounter', trip.driver, 403);
    await act(
      trip,
      '/pickup',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    const destination = await select(trip);
    await act(
      trip,
      '/transport/start',
      trip.driver,
      { version: await missionVersion(trip) },
      409,
    );
    await pickup(trip);
    await beginTransport(trip);
    await act(
      trip,
      '/destination/arrive',
      trip.driver,
      {
        destinationSelectionId: randomUUID(),
        version: await missionVersion(trip),
      },
      409,
    );
    const selected = (await read(trip, '/transport', trip.driver)).body.data;
    expect(selected).toMatchObject({
      status: 'TRANSPORTING',
      custody: 'IN_AMBULANCE_CUSTODY',
      transferredAt: null,
      destination: {
        destinationSelectionId: destination,
        receivingHospitalId: data.foreignHospital,
        etaStatus: 'UNAVAILABLE',
        arrived: false,
      },
    });
    expect(selected).not.toHaveProperty('patientId');
    await arriveDestination(trip, destination);
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'AT_HOSPITAL',
      custody: 'IN_AMBULANCE_CUSTODY',
      destination: { arrived: true },
    });
    await act(
      trip,
      '/complete',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    await act(
      trip,
      '/cancel',
      dispatcher,
      { version: await missionVersion(trip), reason: 'DISPATCH_WITHDRAWN' },
      409,
    );
    await shift(
      trip,
      '/complete',
      trip.lead,
      { version: await vehicleVersion(trip) },
      409,
    );
    expect(
      await scalar<string>(
        owner,
        'SELECT patient_id AS value FROM hospitalflow_ambulance.prehospital_encounters WHERE id=$1',
        [encounterId],
      ),
    ).toBe(encounter.patientId);
    expect(
      await scalar<number>(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_ambulance.mission_assignments WHERE mission_id=$1 AND ended_at IS NULL',
        [trip.missionId],
      ),
    ).toBe(1);
  });

  it('C attributes assessment and intervention revisions, rejects wrong links and preserves immutable history', async () => {
    const trip = await departed();
    await arriveScene(trip);
    const encounterId = await associate(trip);
    const encounterTime = (id: string) =>
      scalar<string>(
        owner,
        'SELECT hospitalflow_ambulance.utc_text(created_at) AS value FROM hospitalflow_ambulance.prehospital_encounters WHERE id=$1',
        [id],
      );
    const occurredAt = await encounterTime(encounterId);
    const version = await missionVersion(trip);
    const input = { occurredAt, version, supersedesId: null, retracted: false };
    await act(
      trip,
      '/prehospital-evidence/assessments',
      trip.driver,
      input,
      403,
    );
    await act(trip, '/prehospital-evidence/assessments', outsider, input, 404);
    await act(
      trip,
      '/prehospital-evidence/assessments',
      trip.lead,
      { ...input, occurredAt: '2000-01-01T00:00:00.000Z' },
      409,
    );
    const key = randomUUID();
    const assessment = successId(
      await act(
        trip,
        '/prehospital-evidence/assessments',
        trip.lead,
        input,
        200,
        { key },
      ),
    );
    expect(
      successId(
        await act(
          trip,
          '/prehospital-evidence/assessments',
          trip.lead,
          input,
          200,
          { key },
        ),
      ),
    ).toBe(assessment);
    const intervention = successId(
      await act(trip, '/prehospital-evidence/interventions', trip.lead, {
        ...input,
        version: await missionVersion(trip),
      }),
    );
    await act(
      trip,
      '/prehospital-evidence/assessments',
      trip.lead,
      {
        ...input,
        supersedesId: intervention,
        version: await missionVersion(trip),
      },
      404,
    );
    const another = await departed();
    await arriveScene(another);
    const anotherEncounter = await associate(another);
    await act(
      another,
      '/prehospital-evidence/assessments',
      another.lead,
      {
        ...input,
        occurredAt: await encounterTime(anotherEncounter),
        supersedesId: assessment,
        version: await missionVersion(another),
      },
      404,
    );
    const correction = successId(
      await act(trip, '/prehospital-evidence/assessments', trip.lead, {
        ...input,
        supersedesId: assessment,
        version: await missionVersion(trip),
      }),
    );
    const retract = successId(
      await act(trip, '/prehospital-evidence/assessments', trip.lead, {
        ...input,
        supersedesId: correction,
        retracted: true,
        version: await missionVersion(trip),
      }),
    );
    await act(
      trip,
      '/prehospital-evidence/assessments',
      trip.lead,
      {
        ...input,
        supersedesId: assessment,
        version: await missionVersion(trip),
      },
      409,
    );
    const first = await read(trip, '/prehospital-evidence', trip.lead, 200, {
      query: { limit: '1' },
    });
    const cursor = first.body.meta.pagination.nextCursor as string;
    const remaining = await read(
      trip,
      '/prehospital-evidence',
      trip.lead,
      200,
      { query: { cursor } },
    );
    const rows = [...first.body.data, ...remaining.body.data] as Array<{
      evidenceId: string;
      encounterId: string;
      authorStaffId: string;
    }>;
    expect(rows).toHaveLength(4);
    expect(
      rows.every(
        (row) =>
          row.encounterId === encounterId &&
          row.authorStaffId === trip.lead.staffId,
      ),
    ).toBe(true);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          evidenceId: assessment,
          kind: 'ASSESSMENT',
          supersedesId: null,
          effective: false,
        }),
        expect.objectContaining({
          evidenceId: intervention,
          kind: 'INTERVENTION',
          effective: true,
        }),
        expect.objectContaining({
          evidenceId: correction,
          supersedesId: assessment,
          effective: false,
        }),
        expect.objectContaining({
          evidenceId: retract,
          supersedesId: correction,
          retracted: true,
          effective: false,
        }),
      ]),
    );
    await read(another, '/prehospital-evidence', another.lead, 400, {
      query: { cursor },
    });
    await read(trip, '/prehospital-evidence', trip.driver, 403);
    await read(trip, '/prehospital-evidence', outsider, 404);
    expect(
      await scalar<number>(
        owner,
        `
      SELECT count(*)::int AS value FROM hospitalflow_workflow.workflow_events
      WHERE resource_id=ANY($1::uuid[]) AND actor_auth_user_id=$2 AND event_type='ambulance.care.recorded'
    `,
        [[assessment, intervention, correction, retract], trip.lead.subject],
      ),
    ).toBe(4);
  });

  async function offer(trip: Trip, destinationSelectionId: string) {
    const caseId = await asActor<string>(
      dispatcher,
      "SELECT hospitalflow_emergency.register_case($1,$2,'NORMAL',$3) AS value",
      [data.hospital, code('CASE'), randomUUID()],
    );
    await asActor(
      dispatcher,
      'SELECT hospitalflow_emergency.link_mission($1,$2,$3,$4,0,$5) AS value',
      [
        data.hospital,
        caseId,
        trip.missionId,
        await missionVersion(trip),
        randomUUID(),
      ],
    );
    const incomingId = await asActor<string>(
      dispatcher,
      'SELECT hospitalflow_emergency.offer_incoming($1,$2,$3,$4,1,$5,$6) AS value',
      [
        data.hospital,
        caseId,
        trip.missionId,
        destinationSelectionId,
        await missionVersion(trip),
        randomUUID(),
      ],
    );
    await asActor(
      foreignDoctor,
      'SELECT hospitalflow_emergency.change_incoming($1,$2,true,0,$3) AS value',
      [data.foreignHospital, incomingId, randomUUID()],
    );
    return { caseId, incomingId };
  }

  const incomingVersion = (incoming: string) =>
    scalar<number>(
      owner,
      'SELECT version AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
      [incoming],
    );
  async function assignReceivingDoctor(incomingId: string) {
    const team = await asActor<string>(
      foreignAdmin,
      'SELECT hospitalflow_emergency.configure_team($1,$2,$3) AS value',
      [data.foreignHospital, code('TEAM'), randomUUID()],
    );
    await asActor(
      foreignAdmin,
      "SELECT hospitalflow_emergency.configure_member($1,$2,$3,'PHYSICIAN',true,true,$4) AS value",
      [data.foreignHospital, team, foreignDoctor.staffId, randomUUID()],
    );
    await asActor(
      foreignDoctor,
      "SELECT hospitalflow_emergency.declare_availability($1,clock_timestamp()+interval '10 minutes',$2) AS value",
      [data.foreignHospital, randomUUID()],
    );
    await asActor(
      foreignDoctor,
      'SELECT hospitalflow_emergency.assign_team($1,$2,$3,$4,$5) AS value',
      [
        data.foreignHospital,
        incomingId,
        team,
        await incomingVersion(incomingId),
        randomUUID(),
      ],
    );
    await asActor(
      foreignDoctor,
      'SELECT hospitalflow_emergency.acknowledge_team($1,$2,$3,$4) AS value',
      [
        data.foreignHospital,
        incomingId,
        await incomingVersion(incomingId),
        randomUUID(),
      ],
    );
  }

  let finishedTrip: Trip;
  it('D uses manual nearby, sender handover, independent review and transfer before mission completion', async () => {
    const trip = await departed();
    const supportId = successId(
      await act(trip, '/support', trip.driver, {
        kind: 'EQUIPMENT',
        version: await missionVersion(trip),
      }),
    );
    await arriveScene(trip);
    const encounterId = await associate(trip);
    const destinationSelectionId = await select(trip);
    await pickup(trip);
    await beginTransport(trip);
    const intake = await offer(trip, destinationSelectionId);
    await assignReceivingDoctor(intake.incomingId);

    const eta = new Date(Date.now() + 10 * 60_000).toISOString();
    await act(trip, '/eta', trip.driver, {
      destinationSelectionId,
      arrivalEstimate: eta,
      uncertaintySeconds: 120,
      version: await missionVersion(trip),
    });
    expect(
      (await read(trip, '/transport')).body.data.destination,
    ).toMatchObject({
      etaStatus: 'CURRENT',
      arrivalEstimate: eta,
      estimateSource: 'CREW_ESTIMATE',
      uncertaintySeconds: 120,
    });
    const prearrival = (kind: string, version: number, status = 200) =>
      act(
        trip,
        '/prearrival',
        trip.lead,
        { destinationSelectionId, kind, version },
        status,
      );
    await prearrival('PRE_ARRIVAL', await missionVersion(trip));
    await prearrival('NEARBY', await missionVersion(trip), 409);
    const reportPosition = (offset: number, accuracyMeters: number) =>
      act(trip, '/location', trip.driver, {
        latitude: 0,
        longitude: 0,
        accuracyMeters,
        measuredAt: new Date(Date.now() + offset).toISOString(),
      });
    await reportPosition(-77_000, 100);
    await prearrival('NEARBY', await missionVersion(trip), 409);
    await reportPosition(-9_000, 101);
    await prearrival('NEARBY', await missionVersion(trip), 409);
    await reportPosition(-4_000, 100);
    await prearrival('NEARBY', await missionVersion(trip));
    await prearrival('NEARBY', await missionVersion(trip), 409);
    expect((await read(trip, '/transport')).body.data.status).toBe(
      'TRANSPORTING',
    );

    await act(
      trip,
      '/handover/prepare',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    await arriveDestination(trip, destinationSelectionId);
    expect(
      (await read(trip, '/transport')).body.data.destination,
    ).toMatchObject({
      arrived: true,
      etaStatus: 'STALE',
      arrivalEstimate: null,
    });
    const prepVersion = await missionVersion(trip);
    const handoverId = successId(
      await act(trip, '/handover/prepare', trip.lead, { version: prepVersion }),
    );
    await act(
      trip,
      '/handover/prepare',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    expect((await read(trip, '/handover')).body.data.handover).toMatchObject({
      handoverId,
      destinationSelectionId,
      submittedAt: null,
      transferredAt: null,
      clarificationRequired: false,
    });
    const submitVersion = await missionVersion(trip);
    const submitKey = randomUUID();
    await act(
      trip,
      '/handover/submit',
      trip.lead,
      { version: submitVersion, handoverId: randomUUID() },
      409,
    );
    expect(
      successId(
        await act(
          trip,
          '/handover/submit',
          trip.lead,
          { version: submitVersion, handoverId },
          200,
          { key: submitKey },
        ),
      ),
    ).toBe(handoverId);
    expect(
      successId(
        await act(
          trip,
          '/handover/submit',
          trip.lead,
          { version: submitVersion, handoverId },
          200,
          { key: submitKey },
        ),
      ),
    ).toBe(handoverId);
    await act(
      trip,
      '/handover/submit',
      trip.lead,
      { version: await missionVersion(trip), handoverId },
      409,
    );
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'HANDOVER_PENDING',
      custody: 'IN_AMBULANCE_CUSTODY',
    });
    await act(
      trip,
      '/complete',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    await act(
      trip,
      '/complete',
      trip.driver,
      { version: await missionVersion(trip) },
      403,
    );
    await assertNoReceivingRoute(trip, trip.lead);

    const rev = (action: string, reason: string | null, version: number) =>
      (async () =>
        asActor<string>(
          foreignDoctor,
          'SELECT hospitalflow_emergency.review_handover($1,$2,$3,$4,$5,$6,$7) AS value',
          [
            data.foreignHospital,
            intake.incomingId,
            action,
            reason,
            version,
            await incomingVersion(intake.incomingId),
            randomUUID(),
          ],
        ))();
    await asActor(
      foreignDoctor,
      "SELECT hospitalflow_emergency.observe_arrival($1,$2,'OBSERVED',$3,$4) AS value",
      [
        data.foreignHospital,
        intake.incomingId,
        await incomingVersion(intake.incomingId),
        randomUUID(),
      ],
    );
    await rev('CLARIFICATION_REQUIRED', 'INFORMATION_INCOMPLETE', 1);
    const handover = (await read(trip, '/handover')).body.data.handover;
    expect(handover).toMatchObject({
      clarificationRequired: true,
      receivingRevision: { handoverVersion: 1 },
    });
    const clarification = {
      ...handover.receivingRevision,
      answer: 'EVIDENCE_REVIEWED',
    };
    expect(
      errorCode(
        await act(
          trip,
          '/handover/clarifications',
          trip.lead,
          { ...clarification, incomingVersion: 0 },
          409,
        ),
      ),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    await act(
      trip,
      '/handover/clarifications',
      trip.lead,
      { ...clarification, incomingId: randomUUID() },
      400,
    );
    await act(trip, '/handover/clarifications', outsider, clarification, 404);
    const clarificationKey = randomUUID();
    const answer = successId(
      await act(
        trip,
        '/handover/clarifications',
        trip.lead,
        clarification,
        200,
        { key: clarificationKey },
      ),
    );
    expect(
      successId(
        await act(
          trip,
          '/handover/clarifications',
          trip.lead,
          clarification,
          200,
          { key: clarificationKey },
        ),
      ),
    ).toBe(answer);
    expect((await read(trip, '/handover')).body.data.handover).toMatchObject({
      clarificationRequired: false,
      receivingRevision: { handoverVersion: 2 },
      transferredAt: null,
    });
    const first = await read(trip, '/handover/revisions', trip.lead, 200, {
      query: { limit: '1' },
    });
    const remaining = await read(trip, '/handover/revisions', trip.lead, 200, {
      query: { cursor: first.body.meta.pagination.nextCursor as string },
    });
    expect([...first.body.data, ...remaining.body.data]).toEqual([
      expect.objectContaining({
        handoverVersion: 2,
        answer: 'EVIDENCE_REVIEWED',
      }),
      expect.objectContaining({ handoverVersion: 1, answer: null }),
    ]);
    await rev('REVIEWED', null, 2);
    const transferId = await asActor<string>(
      foreignDoctor,
      'SELECT hospitalflow_emergency.accept_handover($1,$2,2,$3,$4) AS value',
      [
        data.foreignHospital,
        intake.incomingId,
        await incomingVersion(intake.incomingId),
        randomUUID(),
      ],
    );
    expect(
      await scalar<object>(
        owner,
        `
      SELECT jsonb_build_object('sourceEncounterId',x.source_encounter_id,'temporarilyLinked',x.source_patient_id<>x.patient_id,
        'recipientHospital',x.hospital_id,'receivingStaffId',x.receiving_staff_id,'identity',p.identity_status,'status',e.status) AS value
      FROM hospitalflow_emergency.responsibility_transfers x JOIN hospitalflow_care.patients p ON p.id=x.patient_id
      JOIN hospitalflow_care.encounters e ON e.id=x.encounter_id WHERE x.id=$1
    `,
        [transferId],
      ),
    ).toEqual({
      sourceEncounterId: encounterId,
      temporarilyLinked: true,
      recipientHospital: data.foreignHospital,
      receivingStaffId: foreignDoctor.staffId,
      identity: 'TEMPORARY',
      status: 'REGISTERED',
    });
    expect((await read(trip, '/handover')).body.data.handover).toMatchObject({
      transferredAt: expect.any(String),
      receivingRevision: null,
    });
    await read(trip, '/handover/revisions', trip.lead, 404);
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'HANDOVER_PENDING',
      custody: 'TRANSFERRED',
      openSupportRequests: 1,
    });
    await act(
      trip,
      '/complete',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    await post(
      '/support-requests/{supportRequestId}/withdraw',
      '/support-requests/' + supportId + '/withdraw',
      trip.driver,
      { version: await missionVersion(trip) },
    );
    const complete = { version: await missionVersion(trip) };
    const completeKey = randomUUID();
    expect(
      successId(
        await act(trip, '/complete', trip.lead, complete, 200, {
          key: completeKey,
        }),
      ),
    ).toBe(trip.missionId);
    expect(
      successId(
        await act(trip, '/complete', trip.lead, complete, 200, {
          key: completeKey,
        }),
      ),
    ).toBe(trip.missionId);
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'COMPLETED',
      custody: 'TRANSFERRED',
      closedAt: expect.any(String),
      allocation: { endedAt: expect.any(String) },
      openSupportRequests: 0,
    });
    expect((await read(trip, '/transport-history')).body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventType: 'ambulance.mission.completed' }),
        expect.objectContaining({
          eventType: 'emergency.responsibility.transferred',
        }),
      ]),
    );
    expect(
      await scalar<object>(
        owner,
        `SELECT jsonb_build_object('status',status,'closed',closed_at IS NOT NULL) AS value
      FROM hospitalflow_emergency.cases WHERE id=$1`,
        [intake.caseId],
      ),
    ).toEqual({ status: 'COORDINATING', closed: false });
    await read(trip, '/location', trip.driver, 404);
    await read(trip, '/location', dispatcher, 404);
    await read(trip, '/patient-encounter', trip.lead, 404);
    finishedTrip = trip;
  });

  function assertNoReceivingRoute(trip: Trip, who: Actor) {
    return http
      .post(ambulancePath + '/missions/' + trip.missionId + '/handover/accept')
      .auth(auth.token(who.subject), { type: 'bearer' })
      .set('X-Hospital-Id', data.hospital)
      .set('Idempotency-Key', randomUUID())
      .send({ version: 0 })
      .expect(404);
  }

  async function completeCleaning() {
    const taskId = data.historicTask;
    const requestId = data.historicRequestId;
    const assignment = await scalar<string>(
      owner,
      'SELECT id AS value FROM hospitalflow_workflow.task_assignments WHERE task_id=$1',
      [taskId],
    );
    const taskVersion = () =>
      scalar<number>(
        owner,
        'SELECT version AS value FROM hospitalflow_workflow.tasks WHERE id=$1',
        [taskId],
      );
    const requestVersion = () =>
      scalar<number>(
        owner,
        'SELECT version AS value FROM hospitalflow_workflow.service_requests WHERE id=$1',
        [requestId],
      );
    const clean = (route: string, who: Actor, body?: object) => {
      const call = http[body ? 'post' : 'get'](
        '/api/v1/hospitals/cleaning' + route,
      )
        .auth(auth.token(who.subject), { type: 'bearer' })
        .set('X-Hospital-Id', data.hospital);
      return body
        ? call.set('Idempotency-Key', randomUUID()).send(body).expect(200)
        : call.expect(200);
    };
    const task = '/tasks/' + taskId;
    await clean('/assignments/' + assignment + '/respond', data.worker, {
      accept: true,
      version: await taskVersion(),
    });
    const started = await clean(task + '/start', data.worker, {
      version: await taskVersion(),
    });
    const attempt = started.body.data.attemptId as string;
    const checklist = await clean(
      task + '/checklist?perspective=worker',
      data.worker,
    );
    for (const item of checklist.body.data.items as Array<{
      itemId: string;
      mandatory: boolean;
    }>) {
      if (item.mandatory)
        await clean(
          task + '/attempts/' + attempt + '/items/' + item.itemId,
          data.worker,
          { outcome: 'PASS', version: await taskVersion() },
        );
    }
    await clean(task + '/submit', data.worker, {
      version: await taskVersion(),
    });
    await clean(task + '/inspection', data.supervisor, {
      decision: 'APPROVE',
      version: await taskVersion(),
    });
    await clean('/requests/' + requestId + '/finish', data.supervisor, {
      cancel: false,
      taskVersion: await taskVersion(),
      requestVersion: await requestVersion(),
    });
    expect(
      await scalar<string>(
        owner,
        'SELECT status AS value FROM hospitalflow_workflow.service_requests WHERE id=$1',
        [requestId],
      ),
    ).toBe('COMPLETED');
  }

  it('E requires independent cleaning, restocking and passing new inspection before authorized return to service', async () => {
    const trip = finishedTrip;
    const baseline = (await getRecovery(trip)).body.data;
    expect(baseline).toMatchObject({
      recoveryRequired: true,
      readyForConfirmation: false,
      inspection: null,
      previousRecovery: { missionId: trip.missionId, disposition: 'COMPLETED' },
    });
    const confirm = async (status = 200) =>
      shift(
        trip,
        '/recovery/confirm',
        trip.lead,
        { version: await vehicleVersion(trip) },
        status,
      );
    await confirm(409);
    await completeCleaning();
    expect((await getRecovery(trip)).body.data).toEqual(baseline);
    await confirm(409);
    const inspect = async (
      cleaned: boolean,
      restocked: boolean,
      checks: object,
    ) =>
      shift(trip, '/recovery/inspections', trip.driver, {
        version: await vehicleVersion(trip),
        cleaned,
        restocked,
        checks,
      });
    await inspect(true, false, { [requirementId]: 'PASS' });
    await confirm(409);
    await inspect(true, true, { [requirementId]: 'FAILED' });
    await confirm(409);
    const inspection = successId(
      await inspect(true, true, { [requirementId]: 'PASS' }),
    );
    expect((await getRecovery(trip, trip.driver)).body.data).toMatchObject({
      recoveryRequired: true,
      readyForConfirmation: true,
      inspection: { inspectionId: inspection, cleaned: true, restocked: true },
    });
    const version = await vehicleVersion(trip);
    const key = randomUUID();
    await shift(trip, '/recovery/confirm', trip.driver, { version }, 403);
    await shift(trip, '/readiness', trip.lead, { version }, 409);
    expect(
      successId(
        await shift(trip, '/recovery/confirm', trip.lead, { version }, 200, {
          key,
        }),
      ),
    ).toBe(trip.vehicleId);
    expect(
      successId(
        await shift(trip, '/recovery/confirm', trip.lead, { version }, 200, {
          key,
        }),
      ),
    ).toBe(trip.vehicleId);
    await shift(
      trip,
      '/recovery/confirm',
      trip.lead,
      { version: await vehicleVersion(trip) },
      409,
    );
    expect((await getRecovery(trip)).body.data).toMatchObject({
      recoveryRequired: false,
      readyForConfirmation: false,
      inspection: { inspectionId: inspection },
    });
    expect(
      await scalar<string>(
        owner,
        'SELECT availability AS value FROM hospitalflow_ambulance.vehicles WHERE id=$1',
        [trip.vehicleId],
      ),
    ).toBe('AVAILABLE');
    await getRecovery(trip, outsider, 404);
  });

  it('F denies hospital substitution, former responsibility and revoked effective permission during locked GPS execution', async () => {
    const trip = await departed();
    await read(trip, '/location', foreignDoctor, 404, {
      hospital: data.foreignHospital,
    });
    await read(trip, '/transport', foreignDoctor, 404, {
      hospital: data.foreignHospital,
    });
    const linker = await database.connect(roles.migration);
    const blocker = await scalar<number>(
      linker,
      'SELECT pg_backend_pid() AS value',
    );
    await linker.query('BEGIN');
    try {
      await linker.query(
        'SELECT hospital_id FROM hospitalflow_ambulance.operating_revisions WHERE hospital_id=$1 FOR UPDATE',
        [data.hospital],
      );
      const key = randomUUID();
      const publication = httpCall(
        'post',
        missionTemplate + '/location',
        '/missions/' + trip.missionId + '/location',
        trip.driver,
        { key },
      )
        .send({
          latitude: 0,
          longitude: 0,
          accuracyMeters: 10,
          measuredAt: new Date().toISOString(),
        })
        .then((response) => response);
      try {
        await waitForBlocker(blocker);
        await linker.query(
          'UPDATE hospitalflow_iam.membership_roles SET revoked_at=GREATEST(created_at,clock_timestamp()) WHERE membership_id=$1',
          [trip.driver.membershipId],
        );
        await linker.query('COMMIT');
      } finally {
        await linker.query('ROLLBACK');
      }
      expect((await publication).status).toBe(404);
      expect(
        await scalar<number>(
          owner,
          'SELECT count(*)::int AS value FROM hospitalflow_ambulance.gps_samples WHERE mission_id=$1',
          [trip.missionId],
        ),
      ).toBe(0);
      expect(
        await scalar<number>(
          owner,
          'SELECT count(*)::int AS value FROM hospitalflow_workflow.idempotency WHERE key=$1',
          [key],
        ),
      ).toBe(0);
    } finally {
      await linker.end();
    }
    await read(trip, '/location', trip.driver, 403);
    const key = randomUUID();
    const observation = {
      latitude: 0,
      longitude: 0,
      accuracyMeters: 10,
      measuredAt: new Date().toISOString(),
    };
    await act(trip, '/location', trip.lead, observation, 200, { key });
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [trip.lead.membershipId],
    );
    await act(trip, '/location', trip.lead, observation, 403, { key });
    await read(trip, '/location', trip.lead, 403);
    expect(
      await scalar<number>(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_ambulance.gps_samples WHERE mission_id=$1',
        [trip.missionId],
      ),
    ).toBe(1);
  });

  it('F revokes the old destination grant atomically when the crew diverts the mission', async () => {
    const trip = await departed();
    await arriveScene(trip);
    await associate(trip);
    const initial = await select(trip);
    await pickup(trip);
    await beginTransport(trip);
    const offered = await offer(trip, initial);
    expect((await read(trip, '/handover/revisions')).body.data).toEqual([]);
    const progress = () =>
      asActor<number>(
        foreignDoctor,
        'SELECT count(*)::int AS value FROM hospitalflow_emergency.incoming_progress($1,$2)',
        [data.foreignHospital, offered.incomingId],
      );
    expect(await progress()).toBe(1);
    const redirect = await select(trip, data.hospital);
    expect(redirect).not.toBe(initial);
    expect(
      await scalar<string>(
        owner,
        'SELECT status AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
        [offered.incomingId],
      ),
    ).toBe('SUPERSEDED');
    await expect(progress()).rejects.toMatchObject({ code: '42501' });
    await read(trip, '/handover/revisions', trip.lead, 404);
    await act(
      trip,
      '/handover/clarifications',
      trip.lead,
      { handoverVersion: 1, incomingVersion: 1, answer: 'EVIDENCE_REVIEWED' },
      404,
    );
    await act(
      trip,
      '/destination/arrive',
      trip.driver,
      { destinationSelectionId: initial, version: await missionVersion(trip) },
      409,
    );
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      custody: 'IN_AMBULANCE_CUSTODY',
      destination: {
        destinationSelectionId: redirect,
        receivingHospitalId: data.hospital,
      },
    });
  });

  it('G rolls back a failed pickup outbox and commits one attributed pickup under concurrent replay', async () => {
    const trip = await departed();
    await arriveScene(trip);
    const encounterId = await associate(trip);
    await select(trip);
    const version = await missionVersion(trip);
    const key = randomUUID();
    const take = (retryKey: string) =>
      httpCall(
        'post',
        missionTemplate + '/pickup',
        '/missions/' + trip.missionId + '/pickup',
        trip.lead,
        { key: retryKey },
      ).send({ version });
    await owner.query(`
      CREATE FUNCTION hospitalflow_workflow.p1102_force_pickup_rollback() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Synthetic pickup outbox failure'; END; $$;
      CREATE TRIGGER p1102_force_pickup_rollback BEFORE INSERT ON hospitalflow_workflow.outbox
      FOR EACH ROW WHEN (NEW.event_type='ambulance.mission.picked_up')
      EXECUTE FUNCTION hospitalflow_workflow.p1102_force_pickup_rollback()
    `);
    try {
      await take(key).expect(500);
    } finally {
      await owner.query(
        'DROP TRIGGER p1102_force_pickup_rollback ON hospitalflow_workflow.outbox; DROP FUNCTION hospitalflow_workflow.p1102_force_pickup_rollback()',
      );
    }
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'PATIENT_ENCOUNTER',
      version,
      custody: 'ASSOCIATED',
    });
    expect(
      await scalar<number>(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_workflow.idempotency WHERE key=$1',
        [key],
      ),
    ).toBe(0);
    const results = await Promise.all([
      take(key).expect(200),
      take(key).expect(200),
    ]);
    expect(results.map(successId)).toEqual([trip.missionId, trip.missionId]);
    expect(errorCode(await take(randomUUID()).expect(409))).toBe(
      'EXPECTED_VERSION_CONFLICT',
    );
    const audit = await scalar<object>(
      owner,
      `
      SELECT jsonb_build_object(
        'events',(SELECT count(*) FROM hospitalflow_workflow.workflow_events WHERE resource_id=$1 AND event_type='ambulance.mission.picked_up'),
        'outbox',(SELECT count(*) FROM hospitalflow_workflow.outbox o JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id
          WHERE e.resource_id=$1 AND e.actor_auth_user_id=$2 AND e.event_type='ambulance.mission.picked_up'
            AND o.payload=jsonb_build_object('missionId',$1::uuid,'resourceId',$1::uuid)),
        'encounter',(SELECT id FROM hospitalflow_ambulance.prehospital_encounters WHERE mission_id=$1),
        'activeAssignments',(SELECT count(*) FROM hospitalflow_ambulance.mission_assignments WHERE mission_id=$1 AND ended_at IS NULL)
      ) AS value
    `,
      [trip.missionId, trip.lead.subject],
    );
    expect(audit).toEqual({
      events: 1,
      outbox: 1,
      encounter: encounterId,
      activeAssignments: 1,
    });
    await act(
      trip,
      '/no-transport',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    await shift(
      trip,
      '/recovery/confirm',
      trip.lead,
      { version: await vehicleVersion(trip) },
      409,
    );
    const runningVersion = await missionVersion(trip);
    const starts = await Promise.all(
      [1, 2].map(() =>
        httpCall(
          'post',
          missionTemplate + '/transport/start',
          '/missions/' + trip.missionId + '/transport/start',
          trip.driver,
        ).send({ version: runningVersion }),
      ),
    );
    expect(
      starts
        .map((response) => response.status)
        .sort((left, right) => left - right),
    ).toEqual([200, 409]);
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'TRANSPORTING',
      custody: 'IN_AMBULANCE_CUSTODY',
    });
  });

  it('G allows the native no-patient outcome and retains its separate recovery obligation', async () => {
    const trip = await departed();
    await act(
      trip,
      '/no-transport',
      trip.lead,
      { version: await missionVersion(trip) },
      409,
    );
    await arriveScene(trip);
    const version = await missionVersion(trip);
    const key = randomUUID();
    expect(
      successId(
        await act(trip, '/no-transport', trip.lead, { version }, 200, { key }),
      ),
    ).toBe(trip.missionId);
    expect(
      successId(
        await act(trip, '/no-transport', trip.lead, { version }, 200, { key }),
      ),
    ).toBe(trip.missionId);
    expect((await read(trip, '/transport')).body.data).toMatchObject({
      status: 'NO_TRANSPORT',
      custody: 'NONE',
      closedAt: expect.any(String),
    });
    expect((await getRecovery(trip)).body.data).toMatchObject({
      recoveryRequired: true,
      readyForConfirmation: false,
      previousRecovery: {
        missionId: trip.missionId,
        disposition: 'NO_TRANSPORT',
      },
    });
    await shift(
      trip,
      '/recovery/confirm',
      trip.lead,
      { version: await vehicleVersion(trip) },
      409,
    );
  });

  it('grants precisely the restricted P11.02 contracts while retaining protected rows and private helpers', async () => {
    const names = [
      'read_transport_position',
      'read_transport_trajectory',
      'read_transport_scene',
      'read_transport_summary',
      'read_transport_events',
      'read_transport_evidence',
      'read_transport_handover',
      'read_transport_handover_revisions',
      'clarify_transport_handover',
      'read_transport_recovery',
      'inspect_transport_recovery',
      'confirm_transport_recovery',
      'active_transport_location',
      'can_read_transport_summary',
      'transport_receiving_offer',
      'lock_transport_recovery',
    ];
    const functions = (
      await owner.query<{
        name: string;
        runtime: boolean;
        sync: boolean;
        worker: boolean;
        public: boolean;
        safe: boolean;
      }>(
        `
      SELECT p.proname AS name,has_function_privilege($1,p.oid,'EXECUTE') AS runtime,
        has_function_privilege($2,p.oid,'EXECUTE') AS sync,has_function_privilege($3,p.oid,'EXECUTE') AS worker,
        EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS public,
        p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'] AS safe
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_ambulance' AND p.proname=ANY($4::text[])`,
        [roles.runtime, roles.sync, roles.notificationWorker, names],
      )
    ).rows;
    expect(functions).toHaveLength(16);
    expect(functions.filter((routine) => routine.runtime)).toHaveLength(12);
    for (const f of functions)
      expect(f).toMatchObject({
        sync: false,
        worker: false,
        public: false,
        safe: f.runtime,
      });
    for (const query of [
      'SELECT * FROM hospitalflow_ambulance.gps_samples',
      'SELECT * FROM hospitalflow_emergency.responsibility_transfers',
      'SELECT hospitalflow_ambulance.active_transport_location(NULL,NULL)',
      "SELECT hospitalflow_ambulance.lock_transport_recovery(NULL,NULL,'ambulance.equipment.inspect',false)",
    ])
      await expect(runtime.query(query)).rejects.toMatchObject({
        code: '42501',
      });
  });

  it('exercises all 31 production operations against OpenAPI and verifies the production startup boundary', async () => {
    const documented = Object.entries(document.paths).flatMap(
      ([path, operations]) =>
        Object.keys(operations).map(
          (method) => method.toUpperCase() + ' ' + path,
        ),
    );
    expect(documented).toHaveLength(282);
    expect([...transportOperations]).toHaveLength(31);
    expect(documented).toEqual(
      expect.arrayContaining([...transportOperations]),
    );
    expect([...verified].sort()).toEqual([...transportOperations].sort());
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    await http.get('/docs').expect(404);
    await http.get('/swagger').expect(404);
    await http.get('/api/openapi.json').expect(404);
    if (production) {
      await http
        .post('/api/v1/hospitals/workflow/contract-probe')
        .auth(auth.token(dispatcher.subject), { type: 'bearer' })
        .set('X-Hospital-Id', data.hospital)
        .expect(404);
      await database.stop();
      databaseStopped = true;
      await http.get('/health').expect(200);
      await http.get('/health/ready').expect(503);
    }
  });
});
