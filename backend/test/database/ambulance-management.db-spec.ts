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
import { startApiTestApp } from '../support/api-http.js';
import { transportOperations } from '../support/ambulance-transport-operations.js';
import {
  seedCleaningData,
  type CleaningActor,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  ambulanceManagementMigration,
  ambulanceTransportMigration,
  cleaningManagementMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const runtimeArtifact = process.env.HOSPITALFLOW_P1101_RUNTIME_ARTIFACT;
const vehicleRoute = '/vehicles/{vehicleId}';
const crewRoute = '/crews/{crewId}';
const shiftRoute = '/shifts/{shiftId}';
const missionRoute = '/missions/{missionId}';

type Actor = CleaningActor;
type Unit = {
  vehicleId: string;
  crewId: string;
  shiftId: string;
  lead: Actor;
  driver: Actor;
};

async function history(owner: Client) {
  return (
    await owner.query<{ migration_name: string; checksum: string }>(
      'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
}

describe('P11.01 Ambulance Management against the restricted PostgreSQL runtime', () => {
  let database: Awaited<ReturnType<typeof startPostgres>>;
  let databaseStopped = false;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let before: Awaited<ReturnType<typeof history>>;
  let previousState: Awaited<ReturnType<typeof data.seedRelatedState>>;
  let previousRows: Awaited<ReturnType<typeof previousState>>;
  let dispatch: Actor;
  let otherDispatch: Actor;
  let foreignAdmin: Actor;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let http: ReturnType<typeof request>;
  let document: OpenApiDocument;
  let validate: ReturnType<typeof createResponseValidator>;
  let typeId: string;
  let requirementId: string;
  let serial = 0;
  const verified = new Set<string>();
  const code = (resource: string) => 'P1101-' + resource + '-' + ++serial;

  beforeAll(async () => {
    database = await startPostgres('hospitalflow_p1101_ambulance_test');
    owner = await database.connect(roles.migration);
    runtime = await database.connect(roles.runtime);
    const stage = await database.stageMigrations('cleaning-management');
    await runPrisma(database, owner, ['migrate', 'deploy', '--config', stage]);
    before = await history(owner);
    data = await seedCleaningData(owner, runtime);
    previousState = await data.seedRelatedState();
    previousRows = await previousState();
    await runPrisma(database, owner, ['migrate', 'deploy']);
    dispatch = await data.actor(['EMERGENCY_DISPATCHER']);
    otherDispatch = await data.actor(['EMERGENCY_DISPATCHER']);
    foreignAdmin = await data.actor(
      ['HOSPITAL_ADMIN'],
      undefined,
      data.foreignHospital,
    );
    auth = await startTlsSyntheticAuthProvider();
    if (runtimeArtifact) {
      production = await startCompiledApiRuntime(
        'p1101',
        runtimeArtifact,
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

  function call(
    method: 'get' | 'post',
    template: string,
    who: Actor,
    options: {
      params?: Record<string, string>;
      query?: Record<string, string>;
      hospital?: string;
      key?: string;
    } = {},
  ) {
    const correlation = randomUUID();
    const path = template.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = options.params?.[name];
      if (!value) throw new Error('Missing synthetic path parameter ' + name);
      return value;
    });
    const test = http[method](ambulancePath + path)
      .auth(auth.token(who.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? data.hospital)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, body, headers }: Response) => {
        const operation = method.toUpperCase() + ' ' + ambulancePath + template;
        validate({
          method: method.toUpperCase(),
          path: ambulancePath + template,
          status,
          body,
          headers,
        });
        if (status === 200) verified.add(operation);
      });
    if (options.query) test.query(options.query);
    return method === 'post'
      ? test.set('Idempotency-Key', options.key ?? randomUUID())
      : test;
  }

  const get = (
    route: string,
    who: Actor,
    options?: Parameters<typeof call>[3],
    status = 200,
  ) => call('get', route, who, options).expect(status);
  const post = (
    route: string,
    who: Actor,
    body: object,
    options?: Parameters<typeof call>[3],
    status = 200,
  ) => call('post', route, who, options).send(body).expect(status);
  const idOf = (response: Response) => response.body.data.id as string;
  const failure = (response: Response) => response.body.error.code as string;

  async function scalar<T>(
    client: Client,
    sql: string,
    values: unknown[] = [],
  ): Promise<T> {
    return (await client.query<{ value: T }>(sql, values)).rows[0].value;
  }
  async function native(who: Actor, sql: string, values: unknown[]) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [who.subject],
      );
      const result = await scalar<string>(runtime, sql, values);
      await runtime.query('COMMIT');
      return result;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }

  const vehicle = (vehicleId: string, who = data.auditor) =>
    get(vehicleRoute, who, { params: { vehicleId } });
  const vehicleVersion = async (vehicleId: string) =>
    (await vehicle(vehicleId)).body.data.version as number;
  const mission = (missionId: string, who = dispatch) =>
    get(missionRoute, who, { params: { missionId } });
  const missionVersion = async (missionId: string) =>
    (await mission(missionId)).body.data.version as number;

  async function registerVehicle(
    who = data.auditor,
    hospital?: string,
    type = typeId,
  ) {
    return idOf(
      await post(
        '/vehicles',
        who,
        { typeId: type, code: code('VEH'), label: 'Synthetic vehicle' },
        { hospital },
      ),
    );
  }
  async function createCrew() {
    return idOf(
      await post('/crews', data.auditor, {
        code: code('CREW'),
        label: 'Synthetic crew',
      }),
    );
  }
  function member(
    crewId: string,
    staffId: string,
    duty: 'DRIVER' | 'CLINICIAN',
    lead: boolean,
    status = 200,
  ) {
    return post(
      crewRoute + '/members',
      data.auditor,
      { action: 'ASSIGN', staffId, duty, lead },
      { params: { crewId } },
      status,
    );
  }
  function start(
    crewId: string,
    vehicleId: string,
    version: number,
    who = data.auditor,
    status = 200,
  ) {
    return post(
      '/shifts',
      who,
      { crewId, vehicleId, version },
      undefined,
      status,
    );
  }
  function shiftAction(
    unit: Unit,
    action: string,
    who: Actor,
    body: object,
    status = 200,
    key?: string,
  ) {
    return post(
      shiftRoute + action,
      who,
      body,
      { params: { shiftId: unit.shiftId }, key },
      status,
    );
  }
  function inspect(
    unit: Unit,
    version: number,
    cleaned = true,
    restocked = true,
    checks = { [requirementId]: 'PASS' },
  ) {
    return shiftAction(unit, '/inspections', unit.driver, {
      cleaned,
      restocked,
      checks,
      version,
    });
  }
  async function confirm(unit: Unit, status = 200) {
    return shiftAction(
      unit,
      '/readiness',
      unit.lead,
      { version: await vehicleVersion(unit.vehicleId) },
      status,
    );
  }
  async function rig(ready = false): Promise<Unit> {
    const lead = await data.actor(['PARAMEDIC'], data.department);
    const driver = await data.actor(['AMBULANCE_DRIVER'], data.department);
    const crewId = await createCrew();
    const vehicleId = await registerVehicle();
    await member(crewId, lead.staffId, 'CLINICIAN', true);
    await member(crewId, driver.staffId, 'DRIVER', false);
    const shiftId = idOf(await start(crewId, vehicleId, 0, lead));
    const unit = { lead, driver, crewId, vehicleId, shiftId };
    if (ready) {
      await inspect(unit, 1);
      await confirm(unit);
    }
    return unit;
  }
  const assign = (
    shiftId: string,
    reference = code('MIS'),
    status = 200,
    key?: string,
  ) => post('/missions', dispatch, { shiftId, reference }, { key }, status);
  const transition = (
    missionId: string,
    action: string,
    who: Actor,
    body: object,
    status = 200,
    key?: string,
  ) =>
    post(
      missionRoute + action,
      who,
      body,
      { params: { missionId }, key },
      status,
    );

  it('deploys migration 29 over populated P10, repeats deployment and preserves historical bytes and records', async () => {
    const applied = await history(owner);
    expect(before).toHaveLength(28);
    expect(before.at(-1)).toEqual({
      migration_name: cleaningManagementMigration,
      checksum:
        'f8b3625df660f0b2b15981bd2add7a5e99fbfcf9f20a44e5605c6abc1cadeab4',
    });
    expect(applied).toHaveLength(30);
    expect(applied.slice(0, 28)).toEqual(before);
    expect(applied[28]?.migration_name).toBe(ambulanceManagementMigration);
    expect(applied.at(-1)?.migration_name).toBe(ambulanceTransportMigration);
    for (const row of applied) {
      const bytes = await readFile(
        'prisma/migrations/' + row.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        row.checksum,
      );
    }
    expect(
      (await runPrisma(database, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await history(owner)).toEqual(applied);
    expect(await previousState()).toEqual(previousRows);
  });

  it('A registers fleet data, verifies driver and clinician eligibility and opens an exclusive UTC shift', async () => {
    typeId = idOf(
      await post('/fleet-types', data.auditor, {
        code: code('TYPE'),
        label: 'Synthetic type',
      }),
    );
    const type = { params: { typeId } };
    const req = '/fleet-types/{typeId}/requirements';
    requirementId = idOf(
      await post(
        req,
        data.auditor,
        {
          code: code('REQ'),
          label: 'Mandatory synthetic item',
          mandatory: true,
        },
        type,
      ),
    );
    await post(
      req,
      data.auditor,
      { code: code('REQ'), label: 'Optional synthetic item', mandatory: false },
      type,
    );
    expect((await get('/fleet-types', dispatch)).body.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ typeId })]),
    );
    const crewId = await createCrew();
    const vehicleId = await registerVehicle();
    const inactive = await data.actor(['AMBULANCE_DRIVER']);
    const driver = await data.actor(['AMBULANCE_DRIVER'], data.department);
    const lead = await data.actor(['PARAMEDIC'], data.department);
    const crewParams = { params: { crewId } };
    await owner.query(
      "UPDATE hospitalflow_care.staff SET status='INACTIVE' WHERE id=$1",
      [inactive.staffId],
    );
    await member(crewId, inactive.staffId, 'DRIVER', false, 404);
    await member(crewId, data.nurse.staffId, 'CLINICIAN', true, 404);
    await member(crewId, driver.staffId, 'DRIVER', false);
    expect(failure(await start(crewId, vehicleId, 0, data.auditor, 409))).toBe(
      'BUSINESS_STATE_CONFLICT',
    );
    await member(crewId, lead.staffId, 'CLINICIAN', true);
    const otherCrew = await createCrew();
    await member(otherCrew, driver.staffId, 'DRIVER', false, 409);
    const shiftId = idOf(await start(crewId, vehicleId, 0, lead));
    const deniedVehicle = await registerVehicle();
    await start(crewId, deniedVehicle, 0, lead, 409);
    expect((await vehicle(deniedVehicle)).body.data).toMatchObject({
      availability: 'OFF_DUTY',
      version: 0,
    });
    await post(
      crewRoute + '/members',
      data.auditor,
      { action: 'REMOVE', staffId: driver.staffId },
      crewParams,
      409,
    );
    expect((await get('/personnel/me', driver)).body.data).toMatchObject({
      staffId: driver.staffId,
      eligibleDriver: true,
      eligibleClinician: false,
      currentCrewId: crewId,
      currentShiftId: shiftId,
      operationalRoles: ['AMBULANCE_DRIVER'],
    });
    expect((await get('/personnel/me', lead)).body.data).toMatchObject({
      staffId: lead.staffId,
      eligibleDriver: false,
      eligibleClinician: true,
      currentCrewId: crewId,
      currentShiftId: shiftId,
      operationalRoles: ['PARAMEDIC'],
    });
    const directory = await get('/personnel', data.auditor, {
      query: { duty: 'DRIVER' },
    });
    expect(directory.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ staffId: driver.staffId }),
      ]),
    );
    expect(directory.body.data).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ staffId: inactive.staffId }),
      ]),
    );
    const crew = await get('/crews', driver);
    expect(crew.body.data).toEqual([
      expect.objectContaining({ crewId, eligible: true }),
    ]);
    const members = await get(crewRoute + '/members', lead, crewParams);
    expect(members.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          staffId: driver.staffId,
          duty: 'DRIVER',
          lead: false,
        }),
        expect.objectContaining({
          staffId: lead.staffId,
          duty: 'CLINICIAN',
          lead: true,
        }),
      ]),
    );
    expect(Object.keys(members.body.data[0]).sort()).toEqual([
      'crewId',
      'duty',
      'eligible',
      'endedAt',
      'joinedAt',
      'lead',
      'membershipId',
      'staffCode',
      'staffId',
    ]);
    const shift = await get(shiftRoute, lead, { params: { shiftId } });
    expect(shift.body.data).toMatchObject({
      shiftId,
      vehicleId,
      crewId,
      timeZone: 'Europe/Berlin',
      closedAt: null,
      vehicleVersion: 1,
    });
    const persisted = await scalar<Date>(
      owner,
      'SELECT opened_at AS value FROM hospitalflow_ambulance.shifts WHERE id=$1',
      [shiftId],
    );
    expect(shift.body.data.openedAt).toBe(persisted.toISOString());
    expect(
      (
        await get('/shifts', dispatch, {
          query: { vehicleId, state: 'CURRENT' },
        })
      ).body.data,
    ).toEqual([shift.body.data]);
    expect((await vehicle(vehicleId, driver)).body.data).toMatchObject({
      availability: 'INSPECTION_REQUIRED',
      currentMissionId: null,
      currentShiftId: shiftId,
    });
  });

  it('B denies readiness without all three prerequisites and keeps bounded inspection evidence', async () => {
    const unit = await rig();
    const shift = { params: { shiftId: unit.shiftId } };
    expect(failure(await confirm(unit, 409))).toBe('BUSINESS_STATE_CONFLICT');
    await shiftAction(unit, '/readiness', unit.driver, { version: 1 }, 403);
    const checklist = await get(shiftRoute + '/checklist', unit.driver, {
      ...shift,
      query: { limit: '1' },
    });
    expect(checklist.body.meta.pagination.hasMore).toBe(true);
    const second = await get(shiftRoute + '/checklist', unit.driver, {
      ...shift,
      query: {
        limit: '1',
        cursor: checklist.body.meta.pagination.nextCursor as string,
      },
    });
    expect([...checklist.body.data, ...second.body.data]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ requirementId, mandatory: true }),
        expect.objectContaining({ mandatory: false }),
      ]),
    );
    await shiftAction(
      unit,
      '/inspections',
      unit.driver,
      {
        version: 1,
        cleaned: true,
        restocked: true,
        checks: { [randomUUID()]: 'PASS' },
      },
      409,
    );
    await inspect(unit, 1, false);
    await confirm(unit, 409);
    await inspect(unit, 2, true, false);
    await confirm(unit, 409);
    const missing = idOf(await inspect(unit, 3, true, true, {}));
    await confirm(unit, 409);
    const passed = idOf(await inspect(unit, 4));
    expect(idOf(await confirm(unit))).toBe(unit.vehicleId);
    expect((await vehicle(unit.vehicleId)).body.data.availability).toBe(
      'AVAILABLE',
    );
    const items = (inspectionId: string) =>
      get(shiftRoute + '/inspections/{inspectionId}/items', unit.lead, {
        params: { shiftId: unit.shiftId, inspectionId },
      });
    expect((await items(missing)).body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ requirementId, result: 'MISSING' }),
      ]),
    );
    expect((await items(passed)).body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ requirementId, result: 'PASS' }),
      ]),
    );
    const evidence = await get(shiftRoute + '/inspections', unit.driver, {
      ...shift,
      query: { limit: '1' },
    });
    expect(evidence.body.data).toEqual([
      expect.objectContaining({
        inspectionId: passed,
        shiftId: unit.shiftId,
        cleaned: true,
        restocked: true,
        vehicleVersion: 5,
      }),
    ]);
    await post(
      vehicleRoute + '/operational-restriction',
      unit.lead,
      {
        version: await vehicleVersion(unit.vehicleId),
        state: 'UNAVAILABLE',
      },
      { params: { vehicleId: unit.vehicleId } },
    );
    await post(
      vehicleRoute + '/operational-restriction',
      unit.lead,
      {
        version: await vehicleVersion(unit.vehicleId),
        state: 'INSPECTION_REQUIRED',
      },
      { params: { vehicleId: unit.vehicleId } },
    );
    await confirm(unit, 409);
  });

  it('C reserves, accepts and departs without implying arrival, custody or handover', async () => {
    const unit = await rig(true);
    const missionId = idOf(await assign(unit.shiftId));
    const reserved = (await vehicle(unit.vehicleId)).body.data;
    expect(reserved).toMatchObject({
      availability: 'RESERVED',
      currentMissionId: null,
    });
    expect(
      (await vehicle(unit.vehicleId, unit.driver)).body.data.currentMissionId,
    ).toBe(missionId);
    const initial = (await mission(missionId, unit.lead)).body.data;
    expect(initial).toMatchObject({
      status: 'ASSIGNED',
      version: 0,
      assignment: {
        vehicleId: unit.vehicleId,
        shiftId: unit.shiftId,
        crewId: unit.crewId,
      },
    });
    expect(
      (
        await get('/missions', unit.driver, {
          query: { current: 'true', status: 'ASSIGNED' },
        })
      ).body.data,
    ).toEqual([initial]);
    await transition(missionId, '/depart', unit.driver, { version: 0 }, 409);
    await transition(missionId, '/accept', unit.driver, { version: 0 }, 403);
    await transition(missionId, '/accept', unit.lead, { version: 0 });
    expect((await mission(missionId)).body.data.status).toBe('ACCEPTED');
    await shiftAction(
      unit,
      '/complete',
      data.auditor,
      { version: await vehicleVersion(unit.vehicleId) },
      409,
    );
    await transition(missionId, '/depart', unit.driver, { version: 1 });
    expect((await mission(missionId, unit.lead)).body.data).toMatchObject({
      status: 'EN_ROUTE_TO_SCENE',
      version: 2,
      closedAt: null,
    });
    expect((await vehicle(unit.vehicleId)).body.data.availability).toBe(
      'ON_MISSION',
    );
    await transition(
      missionId,
      '/cancel',
      dispatch,
      { version: 2, reason: 'DISPATCH_WITHDRAWN' },
      409,
    );
    const timeline = await get(missionRoute + '/history', unit.driver, {
      params: { missionId },
    });
    expect(
      timeline.body.data.map((event: { eventType: string }) => event.eventType),
    ).toEqual([
      'ambulance.mission.en_route_to_scene',
      'ambulance.mission.accepted',
      'ambulance.mission.assigned',
    ]);
    expect(Object.keys(timeline.body.data[0]).sort()).toEqual([
      'eventId',
      'eventType',
      'occurredAt',
    ]);
    const boundaries = await scalar<object>(
      owner,
      `SELECT jsonb_build_object(
      'scenes',(SELECT count(*) FROM hospitalflow_ambulance.scene_locations WHERE mission_id=$1),
      'encounters',(SELECT count(*) FROM hospitalflow_ambulance.prehospital_encounters WHERE mission_id=$1),
      'handovers',(SELECT count(*) FROM hospitalflow_ambulance.handovers WHERE mission_id=$1),
      'cases',(SELECT count(*) FROM hospitalflow_emergency.case_missions WHERE mission_id=$1)
    ) AS value`,
      [missionId],
    );
    expect(boundaries).toEqual({
      scenes: 0,
      encounters: 0,
      handovers: 0,
      cases: 0,
    });
  });

  it('D serializes competing shifts and mission allocations with one active assignment and no losing effects', async () => {
    const vehicleId = await registerVehicle();
    const crewIds = await Promise.all([createCrew(), createCrew()]);
    for (const crewId of crewIds) {
      await member(
        crewId,
        (await data.actor(['AMBULANCE_DRIVER'])).staffId,
        'DRIVER',
        false,
      );
      await member(
        crewId,
        (await data.actor(['PARAMEDIC'])).staffId,
        'CLINICIAN',
        true,
      );
    }
    const shiftResults = await Promise.all(
      crewIds.map((crewId) =>
        call('post', '/shifts', data.auditor).send({
          crewId,
          vehicleId,
          version: 0,
        }),
      ),
    );
    expect(
      shiftResults
        .map((response) => response.status)
        .sort((left, right) => left - right),
    ).toEqual([200, 409]);
    expect(
      await scalar<number>(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_ambulance.shifts WHERE vehicle_id=$1 AND closed_at IS NULL',
        [vehicleId],
      ),
    ).toBe(1);

    const unit = await rig(true);
    const refs = [code('RACE'), code('RACE')];
    const keys = [randomUUID(), randomUUID()];
    const results = await Promise.all(
      refs.map((reference, index) =>
        call('post', '/missions', dispatch, { key: keys[index] }).send({
          reference,
          shiftId: unit.shiftId,
        }),
      ),
    );
    expect(
      results
        .map((response) => response.status)
        .sort((left, right) => left - right),
    ).toEqual([200, 409]);
    const winner = results.findIndex((response) => response.status === 200);
    const missionId = idOf(results[winner]);
    const evidence = await scalar<object>(
      owner,
      `SELECT jsonb_build_object(
      'missions',(SELECT count(*) FROM hospitalflow_ambulance.missions WHERE reference=ANY($1::text[])),
      'assignments',(SELECT count(*) FROM hospitalflow_ambulance.mission_assignments WHERE vehicle_id=$2 AND ended_at IS NULL),
      'events',(SELECT count(*) FROM hospitalflow_workflow.workflow_events WHERE details->>'missionId'=$3),
      'outbox',(SELECT count(*) FROM hospitalflow_workflow.outbox WHERE payload->>'missionId'=$3),
      'claims',(SELECT count(*) FROM hospitalflow_workflow.idempotency WHERE key=ANY($4::uuid[]))
    ) AS value`,
      [refs, unit.vehicleId, missionId, keys],
    );
    expect(evidence).toEqual({
      missions: 1,
      assignments: 1,
      events: 1,
      outbox: 1,
      claims: 1,
    });
    expect((await mission(missionId)).body.data.assignment.shiftId).toBe(
      unit.shiftId,
    );
  });

  it('E isolates hospital and crew resources, enforces permission and scopes cursor continuation', async () => {
    const home = await rig(true);
    const unrelated = await rig();
    const missionId = idOf(await assign(home.shiftId));
    await get(
      vehicleRoute,
      foreignAdmin,
      { params: { vehicleId: home.vehicleId }, hospital: data.foreignHospital },
      404,
    );
    await get(
      vehicleRoute,
      unrelated.lead,
      { params: { vehicleId: home.vehicleId } },
      404,
    );
    await get(
      shiftRoute,
      unrelated.driver,
      { params: { shiftId: home.shiftId } },
      404,
    );
    await get(
      crewRoute + '/members',
      unrelated.lead,
      { params: { crewId: home.crewId } },
      404,
    );
    await get(
      shiftRoute + '/checklist',
      unrelated.driver,
      { params: { shiftId: home.shiftId } },
      404,
    );
    await get(
      missionRoute + '/history',
      unrelated.lead,
      { params: { missionId } },
      404,
    );
    await get(missionRoute, otherDispatch, { params: { missionId } }, 404);
    await get('/personnel', home.driver, undefined, 403);
    await transition(missionId, '/accept', unrelated.lead, { version: 0 }, 404);
    await transition(
      missionId,
      '/cancel',
      otherDispatch,
      { version: 0, reason: 'DISPATCH_WITHDRAWN' },
      404,
    );
    const page = await get('/vehicles', data.auditor, {
      query: { limit: '1' },
    });
    const cursor = page.body.meta.pagination.nextCursor as string;
    expect(typeof cursor).toBe('string');
    const next = await get('/vehicles', data.auditor, {
      query: { limit: '1', cursor },
    });
    expect(next.body.data[0].vehicleId).not.toBe(page.body.data[0].vehicleId);
    for (const response of [
      await get('/vehicles', dispatch, { query: { cursor } }, 400),
      await get(
        '/vehicles',
        foreignAdmin,
        { hospital: data.foreignHospital, query: { cursor } },
        400,
      ),
      await get(
        '/vehicles',
        data.auditor,
        { query: { cursor, state: 'ALL' } },
        400,
      ),
      await get('/fleet-types', data.auditor, { query: { cursor } }, 400),
    ])
      expect(failure(response)).toBe('CURSOR_INVALID');
    expect(
      Object.keys((await mission(missionId, home.driver)).body.data).sort(),
    ).toEqual([
      'assignment',
      'closedAt',
      'createdAt',
      'missionId',
      'reason',
      'reference',
      'status',
      'updatedAt',
      'version',
    ]);
    expect(
      Object.keys((await get('/personnel/me', home.driver)).body.data).sort(),
    ).toEqual([
      'currentCrewId',
      'currentShiftId',
      'eligibleClinician',
      'eligibleDriver',
      'operationalRoles',
      'staffCode',
      'staffId',
    ]);
  });

  async function waitForBlocker(pid: number) {
    for (let attempt = 0; attempt < 150; attempt++) {
      const waiting = await scalar<boolean>(
        owner,
        'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) AS value',
        [pid],
      );
      if (waiting) return;
      await delay(10);
    }
    throw new Error(
      'Expected a PostgreSQL writer to wait on the test transaction.',
    );
  }

  it('E rechecks revocation during a blocked mission mutation and before replay', async () => {
    const unit = await rig(true);
    const missionId = idOf(await assign(unit.shiftId));
    const key = randomUUID();
    const locker = await database.connect(roles.migration);
    const pid = await scalar<number>(
      locker,
      'SELECT pg_backend_pid() AS value',
    );
    await locker.query('BEGIN');
    try {
      await locker.query(
        'SELECT hospital_id FROM hospitalflow_ambulance.operating_revisions WHERE hospital_id=$1 FOR UPDATE',
        [data.hospital],
      );
      const response = call('post', missionRoute + '/accept', unit.lead, {
        params: { missionId },
        key,
      })
        .send({ version: 0 })
        .then((result) => result);
      try {
        await waitForBlocker(pid);
        await locker.query(
          'UPDATE hospitalflow_iam.membership_roles SET revoked_at=GREATEST(created_at,clock_timestamp()) WHERE membership_id=$1',
          [unit.lead.membershipId],
        );
        await locker.query('COMMIT');
      } finally {
        await locker.query('ROLLBACK');
      }
      expect((await response).status).toBe(404);
      expect((await mission(missionId)).body.data).toMatchObject({
        status: 'ASSIGNED',
        version: 0,
      });
      expect(
        await scalar<number>(
          owner,
          'SELECT count(*)::int AS value FROM hospitalflow_workflow.idempotency WHERE key=$1',
          [key],
        ),
      ).toBe(0);
    } finally {
      await locker.end();
    }

    const assigned = await rig(true);
    const assignedMission = idOf(await assign(assigned.shiftId));
    const acceptKey = randomUUID();
    await transition(
      assignedMission,
      '/accept',
      assigned.lead,
      { version: 0 },
      200,
      acceptKey,
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [assigned.lead.membershipId],
    );
    await transition(
      assignedMission,
      '/accept',
      assigned.lead,
      { version: 0 },
      403,
      acceptKey,
    );
    await get(
      missionRoute,
      assigned.lead,
      { params: { missionId: assignedMission } },
      403,
    );
    expect((await mission(assignedMission)).body.data).toMatchObject({
      status: 'ACCEPTED',
      version: 1,
    });
  });

  it('F rolls back unsuccessful reallocation, then guards obsolete assignments and stale mission versions', async () => {
    const a = await rig(true);
    const b = await rig(true);
    const first = idOf(await assign(a.shiftId));
    const second = idOf(await assign(b.shiftId));
    const before = (await mission(first)).body.data;
    await transition(
      first,
      '/reassign',
      dispatch,
      { shiftId: b.shiftId, version: 0 },
      409,
    );
    expect((await mission(first)).body.data).toEqual(before);
    expect((await vehicle(a.vehicleId)).body.data.availability).toBe(
      'RESERVED',
    );
    expect((await vehicle(b.vehicleId)).body.data.availability).toBe(
      'RESERVED',
    );
    await transition(second, '/cancel', dispatch, {
      version: 0,
      reason: 'DISPATCH_WITHDRAWN',
    });
    await transition(first, '/reassign', dispatch, {
      shiftId: b.shiftId,
      version: 0,
    });
    expect((await vehicle(a.vehicleId)).body.data.availability).toBe(
      'AVAILABLE',
    );
    expect((await vehicle(b.vehicleId)).body.data.availability).toBe(
      'RESERVED',
    );
    expect((await mission(first)).body.data).toMatchObject({
      version: 1,
      assignment: { shiftId: b.shiftId },
    });
    await transition(first, '/accept', a.lead, { version: 0 }, 404);
    expect(
      failure(await transition(first, '/accept', b.lead, { version: 0 }, 409)),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    const contested = await Promise.all([
      call('post', missionRoute + '/accept', b.lead, {
        params: { missionId: first },
      }).send({ version: 1 }),
      call('post', missionRoute + '/accept', b.lead, {
        params: { missionId: first },
      }).send({ version: 1 }),
    ]);
    expect(
      contested
        .map((result) => result.status)
        .sort((left, right) => left - right),
    ).toEqual([200, 409]);
    expect((await mission(first)).body.data.version).toBe(2);

    const declinedUnit = await rig(true);
    const declined = idOf(await assign(declinedUnit.shiftId));
    const declineKey = randomUUID();
    const reason = { version: 0, reason: 'CREW_UNAVAILABLE' };
    expect(
      idOf(
        await transition(
          declined,
          '/decline',
          declinedUnit.lead,
          reason,
          200,
          declineKey,
        ),
      ),
    ).toBe(declined);
    expect(
      idOf(
        await transition(
          declined,
          '/decline',
          declinedUnit.lead,
          reason,
          200,
          declineKey,
        ),
      ),
    ).toBe(declined);
    expect(
      (await mission(declined, declinedUnit.driver)).body.data,
    ).toMatchObject({ status: 'DECLINED', assignment: null });
    expect(
      (
        await get(missionRoute + '/history', declinedUnit.driver, {
          params: { missionId: declined },
        })
      ).body.data,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventType: 'ambulance.mission.declined' }),
      ]),
    );
    expect((await vehicle(declinedUnit.vehicleId)).body.data.availability).toBe(
      'AVAILABLE',
    );
  });

  it('F rolls back a failed outbox insert and commits only one audit, outbox and native claim on replay', async () => {
    const unit = await rig(true);
    const reference = code('ATOMIC');
    const key = randomUUID();
    const before = (await vehicle(unit.vehicleId)).body.data;
    await owner.query(`
      CREATE FUNCTION hospitalflow_workflow.p1101_synthetic_outbox_failure() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'Synthetic outbox failure'; END; $$;
      CREATE TRIGGER p1101_synthetic_outbox_failure BEFORE INSERT ON hospitalflow_workflow.outbox
      FOR EACH ROW WHEN (NEW.event_type='ambulance.mission.assigned') EXECUTE FUNCTION hospitalflow_workflow.p1101_synthetic_outbox_failure()
    `);
    try {
      await assign(unit.shiftId, reference, 500, key);
    } finally {
      await owner.query(
        'DROP TRIGGER p1101_synthetic_outbox_failure ON hospitalflow_workflow.outbox; DROP FUNCTION hospitalflow_workflow.p1101_synthetic_outbox_failure()',
      );
    }
    expect((await vehicle(unit.vehicleId)).body.data).toEqual(before);
    expect(
      await scalar<number>(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_ambulance.missions WHERE reference=$1',
        [reference],
      ),
    ).toBe(0);
    expect(
      await scalar<number>(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_workflow.idempotency WHERE key=$1',
        [key],
      ),
    ).toBe(0);
    const missionId = idOf(await assign(unit.shiftId, reference, 200, key));
    expect(idOf(await assign(unit.shiftId, reference, 200, key))).toBe(
      missionId,
    );
    expect(failure(await assign(unit.shiftId, code('CHANGED'), 409, key))).toBe(
      'IDEMPOTENCY_CONFLICT',
    );
    const evidence = await scalar<object>(
      owner,
      `
      SELECT jsonb_build_object('event',e.event_type,'actor',e.actor_auth_user_id,'version',o.schema_version,
        'payload',o.payload,'count',count(*) OVER ()) AS value
      FROM hospitalflow_workflow.workflow_events e JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
      WHERE o.payload->>'missionId'=$1`,
      [missionId],
    );
    expect(evidence).toEqual({
      event: 'ambulance.mission.assigned',
      actor: dispatch.subject,
      version: 1,
      payload: { missionId, resourceId: expect.any(String) },
      count: 1,
    });
  });

  it('A retains off-duty maintenance, closed shift, former crew and retired-vehicle history', async () => {
    const unit = await rig(true);
    const vehicleParams = { params: { vehicleId: unit.vehicleId } };
    const crewParams = { params: { crewId: unit.crewId } };
    await post(
      vehicleRoute + '/retire',
      data.auditor,
      { version: await vehicleVersion(unit.vehicleId) },
      vehicleParams,
      409,
    );
    await post(
      vehicleRoute + '/maintenance',
      data.auditor,
      {
        version: await vehicleVersion(unit.vehicleId),
        state: 'MAINTENANCE',
      },
      vehicleParams,
      409,
    );
    const version = await vehicleVersion(unit.vehicleId);
    expect(
      idOf(await shiftAction(unit, '/complete', unit.lead, { version })),
    ).toBe(unit.shiftId);
    expect(
      failure(
        await post(
          vehicleRoute + '/maintenance',
          data.auditor,
          { version, state: 'MAINTENANCE' },
          vehicleParams,
          409,
        ),
      ),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    await post(
      vehicleRoute + '/maintenance',
      data.auditor,
      {
        version: await vehicleVersion(unit.vehicleId),
        state: 'MAINTENANCE',
      },
      vehicleParams,
    );
    expect((await vehicle(unit.vehicleId)).body.data.availability).toBe(
      'MAINTENANCE',
    );
    await start(
      unit.crewId,
      unit.vehicleId,
      await vehicleVersion(unit.vehicleId),
      data.auditor,
      409,
    );
    await post(
      vehicleRoute + '/maintenance',
      data.auditor,
      {
        version: await vehicleVersion(unit.vehicleId),
        state: 'OFF_DUTY',
      },
      vehicleParams,
    );
    await post(
      vehicleRoute + '/retire',
      data.auditor,
      { version: await vehicleVersion(unit.vehicleId) },
      vehicleParams,
    );
    const retired = await get('/vehicles', data.auditor, {
      query: { state: 'RETIRED', typeId, availability: 'OFF_DUTY' },
    });
    expect(retired.body.data).toEqual([
      expect.objectContaining({
        vehicleId: unit.vehicleId,
        retiredAt: expect.any(String),
      }),
    ]);
    const shifts = await get('/shifts', dispatch, {
      query: {
        state: 'CLOSED',
        vehicleId: unit.vehicleId,
        crewId: unit.crewId,
      },
    });
    expect(shifts.body.data).toEqual([
      expect.objectContaining({
        shiftId: unit.shiftId,
        closedAt: expect.any(String),
      }),
    ]);
    expect(
      (await get(vehicleRoute + '/history', dispatch, vehicleParams)).body.data,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: 'ambulance.fleet.vehicle_retired',
        }),
      ]),
    );
    await post(crewRoute + '/retire', data.auditor, {}, crewParams, 409);
    for (const who of [unit.driver, unit.lead]) {
      await post(
        crewRoute + '/members',
        data.auditor,
        { action: 'REMOVE', staffId: who.staffId },
        crewParams,
      );
    }
    await get(crewRoute + '/members', unit.lead, crewParams, 404);
    await post(crewRoute + '/retire', data.auditor, {}, crewParams);
    expect(
      (
        await get(crewRoute + '/members', data.auditor, {
          ...crewParams,
          query: { state: 'HISTORY' },
        })
      ).body.data,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          staffId: unit.driver.staffId,
          endedAt: expect.any(String),
        }),
        expect.objectContaining({
          staffId: unit.lead.staffId,
          endedAt: expect.any(String),
        }),
      ]),
    );
    expect(
      (await get('/personnel/me', unit.driver)).body.data.currentCrewId,
    ).toBeNull();
  });

  it('G completes an actual P10 cleaning request without changing ambulance readiness', async () => {
    const unit = await rig();
    const before = (await vehicle(unit.vehicleId)).body.data;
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
    const p10 = '/api/v1/hospitals/cleaning';
    const clean = (route: string, who: Actor, body?: object) => {
      const call = http[body ? 'post' : 'get'](p10 + route)
        .auth(auth.token(who.subject), { type: 'bearer' })
        .set('X-Hospital-Id', data.hospital);
      return body
        ? call.set('Idempotency-Key', randomUUID()).send(body).expect(200)
        : call.expect(200);
    };
    const work = '/tasks/' + taskId;
    await clean('/assignments/' + assignment + '/respond', data.worker, {
      accept: true,
      version: await taskVersion(),
    });
    const start = await clean(work + '/start', data.worker, {
      version: await taskVersion(),
    });
    const attemptId = start.body.data.attemptId as string;
    const checks = await clean(
      work + '/checklist?perspective=worker',
      data.worker,
    );
    for (const item of checks.body.data.items as Array<{
      itemId: string;
      mandatory: boolean;
    }>) {
      if (item.mandatory) {
        await clean(
          work + '/attempts/' + attemptId + '/items/' + item.itemId,
          data.worker,
          {
            outcome: 'PASS',
            version: await taskVersion(),
          },
        );
      }
    }
    await clean(work + '/submit', data.worker, {
      version: await taskVersion(),
    });
    await clean(work + '/inspection', data.supervisor, {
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
    expect((await vehicle(unit.vehicleId)).body.data).toEqual(before);
    await confirm(unit, 409);
  });

  const registerCase = () =>
    native(
      dispatch,
      "SELECT hospitalflow_emergency.register_case($1,$2,'NORMAL',$3) AS value",
      [data.hospital, code('CASE'), randomUUID()],
    );
  const caseState = (caseId: string) =>
    scalar<object>(
      owner,
      "SELECT jsonb_build_object('status',status,'version',version,'closedAt',closed_at) AS value FROM hospitalflow_emergency.cases WHERE id=$1",
      [caseId],
    );

  it('G preserves linked Emergency dispatch authority while allowing assigned crew to accept and depart', async () => {
    const unit = await rig(true);
    const alternative = await rig(true);
    const caseId = await registerCase();
    const missionId = await native(
      dispatch,
      'SELECT hospitalflow_emergency.assign_mission($1,$2,$3,$4,0,$5) AS value',
      [data.hospital, caseId, code('LINKED'), unit.shiftId, randomUUID()],
    );
    const before = await caseState(caseId);
    expect(before).toEqual({
      status: 'COORDINATING',
      version: 1,
      closedAt: null,
    });
    await transition(
      missionId,
      '/reassign',
      dispatch,
      { shiftId: alternative.shiftId, version: 0 },
      404,
    );
    await transition(
      missionId,
      '/cancel',
      dispatch,
      { version: 0, reason: 'DISPATCH_WITHDRAWN' },
      404,
    );
    await transition(missionId, '/accept', unit.lead, { version: 0 });
    await transition(missionId, '/depart', unit.driver, { version: 1 });
    expect(await caseState(caseId)).toEqual(before);
    expect(
      await scalar<number>(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_ambulance.prehospital_encounters WHERE mission_id=$1',
        [missionId],
      ),
    ).toBe(0);
    expect((await mission(missionId)).body.data.assignment.shiftId).toBe(
      unit.shiftId,
    );
    expect((await vehicle(alternative.vehicleId)).body.data.availability).toBe(
      'AVAILABLE',
    );
  });

  it('G serializes standalone cancellation with a concurrent authorized Emergency link', async () => {
    const unit = await rig(true);
    const caseId = await registerCase();
    const missionId = idOf(await assign(unit.shiftId));
    const locker = await database.connect(roles.runtime);
    const pid = await scalar<number>(
      locker,
      'SELECT pg_backend_pid() AS value',
    );
    await locker.query('BEGIN');
    try {
      await locker.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [dispatch.subject],
      );
      await locker.query(
        'SELECT hospitalflow_emergency.link_mission($1,$2,$3,0,0,$4)',
        [data.hospital, caseId, missionId, randomUUID()],
      );
      const cancel = call('post', missionRoute + '/cancel', dispatch, {
        params: { missionId },
      })
        .send({ version: 0, reason: 'DISPATCH_WITHDRAWN' })
        .then((response) => response);
      try {
        await waitForBlocker(pid);
        await locker.query('COMMIT');
      } finally {
        await locker.query('ROLLBACK');
      }
      expect((await cancel).status).toBe(404);
      expect((await mission(missionId)).body.data.status).toBe('ASSIGNED');
      expect((await vehicle(unit.vehicleId)).body.data.availability).toBe(
        'RESERVED',
      );
      expect(await caseState(caseId)).toEqual({
        status: 'COORDINATING',
        version: 1,
        closedAt: null,
      });
    } finally {
      await locker.end();
    }
  });

  it('G retains actual patient custody and leaves post-mission recovery to its own lifecycle', async () => {
    const advanceNative = async (
      unit: Unit,
      missionId: string,
      status: string,
      reason: string | null = null,
    ) =>
      native(
        unit.lead,
        'SELECT hospitalflow_ambulance.advance_mission($1,$2,$3,$4,NULL,$5,$6) AS value',
        [
          data.hospital,
          missionId,
          status,
          reason,
          await missionVersion(missionId),
          randomUUID(),
        ],
      );
    const atScene = async (unit: Unit) => {
      const missionId = idOf(await assign(unit.shiftId));
      await transition(missionId, '/accept', unit.lead, { version: 0 });
      await transition(missionId, '/depart', unit.driver, { version: 1 });
      await advanceNative(unit, missionId, 'AT_SCENE');
      return missionId;
    };
    const custody = await rig(true);
    const entrusted = await atScene(custody);
    const encounter = await native(
      custody.lead,
      'SELECT hospitalflow_ambulance.register_encounter($1,$2,NULL,$3,$4) AS value',
      [data.hospital, entrusted, await missionVersion(entrusted), randomUUID()],
    );
    await native(
      custody.lead,
      'SELECT hospitalflow_ambulance.set_destination($1,$2,$3,$4,$5) AS value',
      [
        data.hospital,
        entrusted,
        data.foreignHospital,
        await missionVersion(entrusted),
        randomUUID(),
      ],
    );
    await advanceNative(custody, entrusted, 'PICKED_UP');
    await transition(
      entrusted,
      '/cancel',
      dispatch,
      {
        version: await missionVersion(entrusted),
        reason: 'DISPATCH_WITHDRAWN',
      },
      409,
    );
    expect((await mission(entrusted)).body.data).toMatchObject({
      status: 'PICKED_UP',
      assignment: { shiftId: custody.shiftId },
    });
    expect(
      await scalar<string>(
        owner,
        'SELECT id AS value FROM hospitalflow_ambulance.prehospital_encounters WHERE mission_id=$1',
        [entrusted],
      ),
    ).toBe(encounter);
    await shiftAction(
      custody,
      '/complete',
      data.auditor,
      { version: await vehicleVersion(custody.vehicleId) },
      409,
    );

    const recovery = await rig(true);
    const recovered = await atScene(recovery);
    await advanceNative(
      recovery,
      recovered,
      'NO_TRANSPORT',
      'NO_PATIENT_ASSUMED',
    );
    const before = (await vehicle(recovery.vehicleId)).body.data;
    expect(before.availability).toBe('RECOVERY_REQUIRED');
    const version = before.version as number;
    await shiftAction(recovery, '/readiness', recovery.lead, { version }, 409);
    await shiftAction(
      recovery,
      '/inspections',
      recovery.driver,
      { version, cleaned: true, restocked: true, checks: {} },
      409,
    );
    await shiftAction(recovery, '/complete', data.auditor, { version }, 409);
    await post(
      vehicleRoute + '/operational-restriction',
      recovery.lead,
      { version, state: 'UNAVAILABLE' },
      { params: { vehicleId: recovery.vehicleId } },
      409,
    );
    expect((await vehicle(recovery.vehicleId)).body.data).toEqual(before);
  });

  it('restricts all new SQL signatures to the runtime and leaves internal helpers private', async () => {
    const routines = (
      await owner.query<{
        name: string;
        runtime: boolean;
        sync: boolean;
        worker: boolean;
        public: boolean;
        secure: boolean;
      }>(
        `
      SELECT p.proname AS name,has_function_privilege($1,p.oid,'EXECUTE') AS runtime,
        has_function_privilege($2,p.oid,'EXECUTE') AS sync,has_function_privilege($3,p.oid,'EXECUTE') AS worker,
        EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS public,
        p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'] AS secure
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_ambulance' AND p.proname LIKE '%management%' ORDER BY p.proname
    `,
        [roles.runtime, roles.sync, roles.notificationWorker],
      )
    ).rows;
    expect(routines).toHaveLength(22);
    expect(routines.filter((routine) => routine.runtime)).toHaveLength(18);
    for (const routine of routines) {
      expect(routine).toMatchObject({
        public: false,
        sync: false,
        worker: false,
        secure: routine.runtime,
      });
    }
    const directDenials = [
      'SELECT * FROM hospitalflow_ambulance.vehicles',
      'SELECT * FROM hospitalflow_ambulance.mission_assignments',
      'UPDATE hospitalflow_ambulance.vehicles SET label=label',
      "SELECT hospitalflow_ambulance.management_lock_operations(NULL,'ambulance.fleet.manage')",
      'SELECT hospitalflow_ambulance.read_management_own_personnel(NULL)',
    ];
    for (const sql of directDenials)
      await expect(runtime.query(sql)).rejects.toMatchObject({ code: '42501' });
  });

  it('exercises all 35 documented operations and protects the production surface during startup and downtime', async () => {
    const operations = Object.entries(document.paths)
      .filter(([path]) => path.startsWith(ambulancePath + '/'))
      .flatMap(([path, methods]) =>
        Object.keys(methods).map((method) => method.toUpperCase() + ' ' + path),
      )
      .filter((operation) => !transportOperations.has(operation));
    expect(operations).toHaveLength(35);
    expect([...verified].sort()).toEqual(operations.sort());
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    await http.get('/docs').expect(404);
    await http.get('/swagger').expect(404);
    await http.get('/api/openapi.json').expect(404);
    for (const suffix of ['/location', '/pickup']) {
      await http
        .post(ambulancePath + '/missions/' + randomUUID() + suffix)
        .auth(auth.token(dispatch.subject), { type: 'bearer' })
        .set('X-Hospital-Id', data.hospital)
        .send({ version: 0 })
        .expect(403);
    }
    for (const suffix of ['/arrive', '/handover', '/recover', '/status']) {
      await http
        .post(ambulancePath + '/missions/' + randomUUID() + suffix)
        .auth(auth.token(dispatch.subject), { type: 'bearer' })
        .set('X-Hospital-Id', data.hospital)
        .send({ version: 0 })
        .expect(404);
    }
    if (production) {
      await http
        .post('/api/v1/hospitals/workflow/contract-probe')
        .auth(auth.token(dispatch.subject), { type: 'bearer' })
        .set('X-Hospital-Id', data.hospital)
        .expect(404);
      await database.stop();
      databaseStopped = true;
      await http.get('/health').expect(200);
      await http.get('/health/ready').expect(503);
    }
  });
});
