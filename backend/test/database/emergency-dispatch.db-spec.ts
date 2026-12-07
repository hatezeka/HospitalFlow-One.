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
import { ambulancePath } from '../../src/modules/ambulance-management/ambulance-contracts.js';
import { dispatchPath } from '../../src/modules/emergency-dispatch/dispatch-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import {
  seedCleaningData,
  type CleaningActor,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { dispatchOperations } from '../support/emergency-dispatch-operations.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  ambulanceTransportMigration,
  emergencyDispatchMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = CleaningActor;
type Unit = {
  shiftId: string;
  vehicleId: string;
  crewId: string;
  lead: Actor;
  driver: Actor;
};
type Trip = Unit & { caseId: string; missionId: string };
type Options = {
  body?: object;
  query?: Record<string, string>;
  key?: string;
  hospital?: string;
};
const artifact = process.env.HOSPITALFLOW_P12_RUNTIME_ARTIFACT;
const caseRoute = '/cases/{caseId}';
const missionRoute = caseRoute + '/missions/{missionId}';
const ambulanceMission = '/missions/{missionId}';
const id = (res: Response) => (res.body as { data: { id: string } }).data.id;
const codeOf = (res: Response) =>
  (res.body as { error: { code: string } }).error.code;

async function scalar<T>(client: Client, sql: string, values: unknown[] = []) {
  const {
    rows: [row],
  } = await client.query<{ value: T }>(sql, values);
  return row.value;
}

async function migrations(client: Client) {
  return (
    await client.query<{ migration_name: string; checksum: string }>(
      'SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
}

describe('P12 Emergency Dispatch Connect with synthetic HTTPS and PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let prior: Awaited<ReturnType<typeof migrations>>;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let http: ReturnType<typeof request>;
  let validate: ReturnType<typeof createResponseValidator>;
  let dispatcher: Actor;
  let otherDispatcher: Actor;
  let classifier: Actor;
  let receiving: Actor;
  let receivingSecond: Actor;
  let secondHospital: string;
  let typeId: string;
  let requirementId: string;
  let serial = 0;
  const exercised = new Set<string>();
  const reference = (kind: string) => 'P12-' + kind + '-' + ++serial;

  async function asActor<T>(who: Actor, sql: string, values: unknown[]) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [who.subject],
      );
      const value = await scalar<T>(runtime, sql, values);
      await runtime.query('COMMIT');
      return value;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }

  async function configureRecipient(hospitalId: string) {
    const department = await scalar<string>(
      owner,
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic receiving department') RETURNING id AS value",
      [hospitalId, reference('DEPT')],
    );
    const admin = await data.actor(['HOSPITAL_ADMIN'], undefined, hospitalId);
    await asActor(
      admin,
      'SELECT hospitalflow_emergency.configure_receiver($1,$2,NULL,false,$3) AS value',
      [hospitalId, department, randomUUID()],
    );
    return data.actor(['EMERGENCY_DOCTOR'], department, hospitalId);
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p12_dispatch_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const stage = await fixture.stageMigrations('ambulance-transport');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage]);
    prior = await migrations(owner);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    data = await seedCleaningData(owner, runtime);
    dispatcher = await data.actor(['EMERGENCY_DISPATCHER'], data.department);
    otherDispatcher = await data.actor(
      ['EMERGENCY_DISPATCHER'],
      data.department,
    );
    classifier = await data.actor(['EMERGENCY_DOCTOR'], data.department);
    secondHospital = await scalar(
      owner,
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P12-RECEIVER','Synthetic receiver','UTC') RETURNING id AS value",
    );
    receiving = await configureRecipient(data.foreignHospital);
    receivingSecond = await configureRecipient(secondHospital);
    auth = await startTlsSyntheticAuthProvider();

    let document: OpenApiDocument;
    if (artifact) {
      production = await startCompiledApiRuntime(
        'p12',
        artifact,
        fixture.urlFor(roles.runtime),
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
            TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
            DATABASE_POOL_MAX: '5',
          }),
        })
        .compile();
      app = await startApiTestApp(testing);
      http = request(app.app.getHttpServer());
      document = buildOpenApiDocument(app.app);
    }
    validate = createResponseValidator(document);
    typeId = id(
      await crewCall('/fleet-types', {}, data.auditor, {
        code: reference('FLEET'),
        label: 'Synthetic dispatch type',
      }),
    );
    requirementId = id(
      await crewCall(
        '/fleet-types/{typeId}/requirements',
        { typeId },
        data.auditor,
        {
          code: reference('READY'),
          label: 'Synthetic readiness check',
          mandatory: true,
        },
      ),
    );
  }, 180_000);

  afterAll(async () => {
    try {
      await app?.app.close();
      await production?.stop();
    } finally {
      try {
        await auth?.close();
      } finally {
        await fixture?.stop();
      }
    }
  });

  function call(
    method: 'get' | 'post' | 'patch',
    prefix: string,
    template: string,
    keys: Record<string, string>,
    who: Actor,
    options: Options = {},
  ) {
    const path = template.replace(/\{(\w+)\}/g, (_match, parameter: string) => {
      const value = keys[parameter];
      if (!value)
        throw new Error('Missing fixture path parameter ' + parameter);
      return value;
    });
    const correlation = randomUUID();
    const operation = method.toUpperCase() + ' ' + prefix + template;
    const test = http[method](prefix + path)
      .auth(auth.token(who.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? data.hospital)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, body, headers }: Response) => {
        validate({
          method: method.toUpperCase(),
          path: prefix + template,
          status,
          body,
          headers,
        });
        if (status >= 200 && status < 300 && dispatchOperations.has(operation))
          exercised.add(operation);
      });
    if (options.query) test.query(options.query);
    if (method !== 'get')
      test
        .set('Idempotency-Key', options.key ?? randomUUID())
        .send(options.body ?? {});
    return test;
  }
  const dispatch = (
    method: 'get' | 'post' | 'patch',
    route: string,
    path: Record<string, string>,
    who = dispatcher,
    options?: Options,
  ) => call(method, dispatchPath, route, path, who, options);
  const crewCall = (
    route: string,
    path: Record<string, string>,
    who: Actor,
    body: object,
    status = 200,
  ) => call('post', ambulancePath, route, path, who, { body }).expect(status);
  const version = (table: 'cases' | 'missions', resourceId: string) =>
    scalar<number>(
      owner,
      table === 'cases'
        ? 'SELECT version AS value FROM hospitalflow_emergency.cases WHERE id=$1'
        : 'SELECT version AS value FROM hospitalflow_ambulance.missions WHERE id=$1',
      [resourceId],
    );

  async function readyUnit(): Promise<Unit> {
    const driver = await data.actor(['AMBULANCE_DRIVER'], data.department);
    const lead = await data.actor(['PARAMEDIC'], data.department);
    const crewId = id(
      await crewCall('/crews', {}, data.auditor, {
        code: reference('CREW'),
        label: 'Synthetic crew',
      }),
    );
    const vehicleId = id(
      await crewCall('/vehicles', {}, data.auditor, {
        typeId,
        code: reference('VEHICLE'),
        label: 'Synthetic vehicle',
      }),
    );
    for (const [who, duty, isLead] of [
      [driver, 'DRIVER', false],
      [lead, 'CLINICIAN', true],
    ] as const) {
      await crewCall('/crews/{crewId}/members', { crewId }, data.auditor, {
        action: 'ASSIGN',
        staffId: who.staffId,
        duty,
        lead: isLead,
      });
    }
    const shiftId = id(
      await crewCall('/shifts', {}, lead, { crewId, vehicleId, version: 0 }),
    );
    await crewCall('/shifts/{shiftId}/inspections', { shiftId }, driver, {
      version: 1,
      cleaned: true,
      restocked: true,
      checks: { [requirementId]: 'PASS' },
    });
    await crewCall('/shifts/{shiftId}/readiness', { shiftId }, lead, {
      version: 2,
    });
    return { shiftId, crewId, vehicleId, lead, driver };
  }

  async function report(who = dispatcher) {
    const created = await dispatch('post', '/cases', {}, who, {
      body: { reference: reference('CASE') },
    }).expect(201);
    const caseId = id(created);
    expect(created.headers.location).toBe(dispatchPath + '/cases/' + caseId);
    return { caseId };
  }

  async function assign(unit: Unit, who = dispatcher): Promise<Trip> {
    const { caseId } = await report(who);
    const response = await dispatch(
      'post',
      caseRoute + '/missions',
      { caseId },
      who,
      {
        body: {
          caseVersion: 0,
          shiftId: unit.shiftId,
          reference: reference('MISSION'),
        },
      },
    ).expect(201);
    const missionId = id(response);
    expect(response.headers.location).toBe(
      dispatchPath + '/cases/' + caseId + '/missions/' + missionId,
    );
    return { ...unit, caseId, missionId };
  }

  const keys = (trip: Trip) => ({
    caseId: trip.caseId,
    missionId: trip.missionId,
  });
  const missionStep = (
    trip: Trip,
    suffix: string,
    who: Actor,
    body: object,
    status = 200,
  ) => crewCall(ambulanceMission + suffix, keys(trip), who, body, status);
  async function depart(trip: Trip) {
    await missionStep(trip, '/accept', trip.lead, {
      version: await version('missions', trip.missionId),
    });
    await missionStep(trip, '/depart', trip.driver, {
      version: await version('missions', trip.missionId),
    });
  }
  const versions = async ({ caseId, missionId }: Trip) => ({
    caseVersion: await version('cases', caseId),
    missionVersion: await version('missions', missionId),
  });
  const select = async (trip: Trip, receivingHospitalId: string) =>
    id(
      await missionStep(trip, '/destination', trip.lead, {
        receivingHospitalId,
        version: await version('missions', trip.missionId),
      }),
    );
  const offer = async (trip: Trip, destinationId: string, status = 200) =>
    dispatch('post', missionRoute + '/sharing', keys(trip), dispatcher, {
      body: { destinationId, ...(await versions(trip)) },
    }).expect(status);

  it('deploys migration 31 over exactly P11, preserves bytes and repeats migration deployment', async () => {
    expect(prior).toHaveLength(30);
    expect(prior.at(-1)?.migration_name).toBe(ambulanceTransportMigration);
    const deployed = await migrations(owner);
    expect(deployed).toHaveLength(43);
    expect(deployed.slice(0, 30)).toEqual(prior);
    expect(deployed[30]?.migration_name).toBe(emergencyDispatchMigration);
    for (const row of deployed) {
      const bytes = await readFile(
        'prisma/migrations/' + row.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        row.checksum,
      );
    }
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(await migrations(owner)).toEqual(deployed);
  });

  it('A — registers unknown identity and separates location, human assessment and operational priority', async () => {
    const registered = await report();
    const { caseId } = registered;
    const key = randomUUID();
    const location = {
      version: 0,
      source: 'REPORT',
      latitude: -73.123456,
      longitude: 19.818954,
      accuracyMeters: 30,
    };
    const recorded = await dispatch(
      'post',
      caseRoute + '/locations',
      registered,
      dispatcher,
      { body: location, key },
    ).expect(200);
    expect(
      id(
        await dispatch(
          'post',
          caseRoute + '/locations',
          registered,
          dispatcher,
          { body: location, key },
        ).expect(200),
      ),
    ).toBe(id(recorded));
    expect(
      codeOf(
        await dispatch(
          'post',
          caseRoute + '/locations',
          registered,
          dispatcher,
          {
            body: { ...location, accuracyMeters: 40 },
            key,
          },
        ).expect(409),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    expect(
      codeOf(
        await dispatch(
          'post',
          caseRoute + '/locations',
          registered,
          dispatcher,
          {
            body: { version: 0, source: 'UNKNOWN' },
          },
        ).expect(409),
      ),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    await dispatch('post', caseRoute + '/locations', registered, dispatcher, {
      body: {
        version: 1,
        source: 'DISPATCH_VERIFICATION',
        description: 'Synthetic revised access point',
      },
    }).expect(200);
    await dispatch(
      'patch',
      caseRoute + '/coordination',
      registered,
      dispatcher,
      {
        body: {
          version: 2,
          priority: 'URGENT',
          classifierStaffId: classifier.staffId,
        },
      },
    ).expect(200);
    await dispatch(
      'post',
      caseRoute + '/classifications',
      registered,
      dispatcher,
      {
        body: { version: 3, attestation: 'HUMAN_ASSESSMENT_RECORDED' },
      },
    ).expect(403);
    const uninvolved = await data.actor(['EMERGENCY_DOCTOR'], data.department);
    await dispatch(
      'post',
      caseRoute + '/classifications',
      registered,
      uninvolved,
      {
        body: { version: 3, attestation: 'HUMAN_ASSESSMENT_RECORDED' },
      },
    ).expect(404);
    await dispatch(
      'post',
      caseRoute + '/classifications',
      registered,
      classifier,
      { body: { version: 3, attestation: 'UNKNOWN' } },
    ).expect(200);
    expect(
      (await dispatch('get', caseRoute, registered).expect(200)).body,
    ).toMatchObject({
      data: { classification: { revision: 4, attestation: 'UNKNOWN' } },
    });
    await dispatch(
      'post',
      caseRoute + '/classifications',
      registered,
      classifier,
      { body: { version: 4, attestation: 'HUMAN_ASSESSMENT_RECORDED' } },
    ).expect(200);
    expect(
      (await dispatch('get', caseRoute, registered).expect(200)).body,
    ).toMatchObject({
      data: {
        caseId,
        version: 5,
        priority: 'URGENT',
        classification: {
          revision: 5,
          attestation: 'HUMAN_ASSESSMENT_RECORDED',
        },
      },
    });
    expect(
      (await dispatch('get', caseRoute + '/locations', registered).expect(200))
        .body,
    ).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({ revision: 0, source: 'UNKNOWN' }),
        expect.objectContaining({
          locationId: id(recorded),
          revision: 1,
          source: 'REPORT',
          latitude: -73.123456,
          longitude: 19.818954,
          accuracyMeters: 30,
        }),
        expect.objectContaining({
          revision: 2,
          source: 'DISPATCH_VERIFICATION',
          latitude: null,
        }),
      ]),
    });
    const latestLocation = await dispatch(
      'get',
      caseRoute + '/locations',
      registered,
      dispatcher,
      {
        query: { limit: '1' },
      },
    ).expect(200);
    expect(latestLocation.body).toMatchObject({ data: [{ revision: 2 }] });
    const { nextCursor } = (
      latestLocation.body as { meta: { pagination: { nextCursor: string } } }
    ).meta.pagination;
    expect(
      (
        await dispatch(
          'get',
          caseRoute + '/locations',
          registered,
          dispatcher,
          {
            query: { limit: '1', cursor: nextCursor },
          },
        ).expect(200)
      ).body,
    ).toMatchObject({ data: [{ revision: 1 }] });
    expect(
      (await dispatch('get', '/cases', {}).expect(200)).body,
    ).toMatchObject({
      data: expect.arrayContaining([expect.objectContaining({ caseId })]),
    });
    expect(
      await scalar(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_emergency.case_missions WHERE case_id=$1',
        [caseId],
      ),
    ).toBe(0);
  });

  it('B — allocates an eligible shift and preserves crew acceptance, progress and communication', async () => {
    const unit = await readyUnit();
    expect(
      (await dispatch('get', '/available-ambulances', {}).expect(200)).body,
    ).toMatchObject({
      data: {
        items: expect.arrayContaining([
          expect.objectContaining({
            shiftId: unit.shiftId,
            vehicleId: unit.vehicleId,
            crewId: unit.crewId,
          }),
        ]),
      },
    });
    expect(
      (
        await dispatch('get', '/available-ambulances', {}, dispatcher, {
          query: { capabilityId: randomUUID() },
        }).expect(200)
      ).body,
    ).toMatchObject({ data: { items: [] } });
    const trip = await assign(unit);
    expect(
      (await dispatch('get', missionRoute, keys(trip)).expect(200)).body,
    ).toMatchObject({
      data: {
        status: 'ASSIGNED',
        custody: 'NONE',
        allocation: { shiftId: unit.shiftId },
      },
    });
    await missionStep(trip, '/accept', trip.driver, { version: 0 }, 403);
    const unrelatedLead = await data.actor(['PARAMEDIC'], data.department);
    await missionStep(trip, '/accept', unrelatedLead, { version: 0 }, 404);
    await depart(trip);
    const messageId = id(
      await dispatch(
        'post',
        missionRoute + '/messages',
        keys(trip),
        dispatcher,
        {
          body: { version: 2, context: 'DISPATCH', kind: 'STATUS_REQUESTED' },
        },
      ).expect(200),
    );
    await dispatch(
      'post',
      missionRoute + '/messages/{messageId}/acknowledge',
      { ...keys(trip), messageId },
      dispatcher,
    ).expect(404);
    await dispatch(
      'post',
      missionRoute + '/messages/{messageId}/acknowledge',
      { ...keys(trip), messageId },
      trip.lead,
    ).expect(200);
    expect(
      (
        await dispatch(
          'get',
          missionRoute + '/messages',
          keys(trip),
          dispatcher,
          {
            query: { context: 'DISPATCH' },
          },
        ).expect(200)
      ).body,
    ).toMatchObject({
      data: {
        items: [
          expect.objectContaining({
            messageId,
            audience: 'CREW',
            acknowledgedAt: expect.any(String),
          }),
        ],
      },
    });
    expect(
      (await dispatch('get', caseRoute + '/missions', keys(trip)).expect(200))
        .body,
    ).toMatchObject({
      data: [
        expect.objectContaining({
          missionId: trip.missionId,
          status: 'EN_ROUTE_TO_SCENE',
          patientIdentity: 'UNKNOWN',
          activeAllocation: {
            vehicleId: unit.vehicleId,
            shiftId: unit.shiftId,
            crewId: unit.crewId,
          },
        }),
      ],
    });
    expect(
      (await dispatch('get', caseRoute + '/history', keys(trip)).expect(200))
        .body,
    ).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({ eventType: 'ambulance.mission.accepted' }),
        expect.objectContaining({
          eventType: 'emergency.communication.acknowledged',
        }),
      ]),
    });
  });

  it('C — serializes concurrent allocation to one eligible vehicle without orphaned effects', async () => {
    const unit = await readyUnit();
    const candidates = [
      { who: dispatcher, path: await report(), reference: reference('RACE') },
      {
        who: otherDispatcher,
        path: await report(otherDispatcher),
        reference: reference('RACE'),
      },
    ];
    const results = await Promise.all(
      candidates.map(({ who, path, reference }) =>
        dispatch('post', caseRoute + '/missions', path, who, {
          body: { caseVersion: 0, reference, shiftId: unit.shiftId },
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const rejected =
      candidates[results.findIndex(({ status }) => status === 409)];
    expect(await version('cases', rejected.path.caseId)).toBe(0);
    expect(
      await scalar(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_ambulance.missions WHERE reference=$1',
        [rejected.reference],
      ),
    ).toBe(0);
    expect(
      await scalar(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_ambulance.mission_assignments WHERE vehicle_id=$1 AND ended_at IS NULL',
        [unit.vehicleId],
      ),
    ).toBe(1);
    const sideEffects = await scalar<number[]>(
      owner,
      `
      SELECT ARRAY[count(*)::int,count(o.event_id)::int] AS value
      FROM hospitalflow_workflow.workflow_events e
      LEFT JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
      WHERE e.details->>'caseId'=ANY($1::text[]) AND e.event_type IN ('emergency.mission.assigned','emergency.mission.linked')`,
      [candidates.map(({ path }) => path.caseId)],
    );
    expect(sideEffects).toEqual([2, 2]);
  });

  it('links a standalone mission, rolls back failed reallocation and closes only after authorized cancellation', async () => {
    const unit = await readyUnit();
    const reserved = await assign(await readyUnit());
    const replacement = await readyUnit();
    const registered = await report();
    const missionId = id(
      await crewCall('/missions', {}, dispatcher, {
        shiftId: unit.shiftId,
        reference: reference('LINK'),
      }),
    );
    const trip = { ...unit, ...registered, missionId };
    await dispatch(
      'post',
      caseRoute + '/missions/link',
      registered,
      dispatcher,
      {
        body: { missionId, caseVersion: 0, missionVersion: 0 },
      },
    ).expect(200);
    await missionStep(
      trip,
      '/cancel',
      dispatcher,
      { reason: 'DISPATCH_WITHDRAWN', version: 0 },
      404,
    );
    const before = await versions(trip);
    const retryKey = randomUUID();
    const body = { shiftId: reserved.shiftId, ...before };
    await dispatch('post', missionRoute + '/reassign', keys(trip), dispatcher, {
      body,
      key: retryKey,
    }).expect(409);
    expect(await versions(trip)).toEqual(before);
    const assignments = () =>
      owner.query<{ shift_id: string; disposition: string | null }>(
        'SELECT shift_id,disposition FROM hospitalflow_ambulance.mission_assignments WHERE mission_id=$1 ORDER BY assigned_at,id',
        [missionId],
      );
    expect((await assignments()).rows).toEqual([
      { shift_id: unit.shiftId, disposition: null },
    ]);
    expect(
      await scalar(
        owner,
        `SELECT count(*)::int AS value FROM hospitalflow_workflow.workflow_events
      WHERE event_type='emergency.mission.reassigned' AND resource_id=$1`,
        [missionId],
      ),
    ).toBe(0);
    await dispatch('post', missionRoute + '/reassign', keys(trip), dispatcher, {
      body: { ...body, shiftId: replacement.shiftId },
      key: retryKey,
    }).expect(200);
    expect((await assignments()).rows).toEqual([
      { shift_id: unit.shiftId, disposition: 'REASSIGNED' },
      { shift_id: replacement.shiftId, disposition: null },
    ]);
    await dispatch('post', missionRoute + '/support', keys(trip), dispatcher, {
      body: { ...(await versions(trip)), kind: 'EQUIPMENT', resolve: false },
    }).expect(200);
    await dispatch('post', missionRoute + '/cancel', keys(trip), dispatcher, {
      body: { ...(await versions(trip)), reason: 'DISPATCH_WITHDRAWN' },
    }).expect(409);
    await dispatch('post', missionRoute + '/support', keys(trip), dispatcher, {
      body: { ...(await versions(trip)), kind: 'EQUIPMENT', resolve: true },
    }).expect(200);
    const cancellation = {
      body: { ...(await versions(trip)), reason: 'DISPATCH_WITHDRAWN' },
      key: randomUUID(),
    };
    const closedMission = await dispatch(
      'post',
      missionRoute + '/cancel',
      keys(trip),
      dispatcher,
      cancellation,
    ).expect(200);
    expect(
      id(
        await dispatch(
          'post',
          missionRoute + '/cancel',
          keys(trip),
          dispatcher,
          cancellation,
        ).expect(200),
      ),
    ).toBe(id(closedMission));
    await dispatch('post', caseRoute + '/close', registered, dispatcher, {
      body: {
        version: await version('cases', trip.caseId),
        outcome: 'REPORT_WITHDRAWN',
      },
    }).expect(200);
    expect(
      (await dispatch('get', caseRoute, registered).expect(200)).body,
    ).toMatchObject({
      data: { status: 'CANCELLED', outcome: 'REPORT_WITHDRAWN' },
    });
    expect(
      (await dispatch('get', missionRoute, keys(trip)).expect(200)).body,
    ).toMatchObject({
      data: { status: 'CANCELLED', custody: 'NONE' },
    });
  });

  it('D — honors destination-specific sharing, supersedes it on diversion and revokes the new sender grant', async () => {
    const trip = await assign(await readyUnit());
    await depart(trip);
    await missionStep(trip, '/scene/arrive', trip.driver, { version: 2 });
    await missionStep(
      trip,
      '/destination',
      dispatcher,
      {
        receivingHospitalId: data.foreignHospital,
        version: 3,
      },
      403,
    );
    await missionStep(trip, '/patient-encounter', trip.lead, {
      patientId: null,
      version: 3,
    });
    const first = await select(trip, data.foreignHospital);
    const incoming = id(await offer(trip, first));
    const progress = (recipient: Actor, hospitalId: string, grant: string) =>
      asActor<number>(
        recipient,
        'SELECT count(*)::int AS value FROM hospitalflow_emergency.incoming_progress($1,$2)',
        [hospitalId, grant],
      );
    const acknowledge = (recipient: Actor, hospitalId: string, grant: string) =>
      asActor(
        recipient,
        'SELECT hospitalflow_emergency.change_incoming($1,$2,true,0,$3) AS value',
        [hospitalId, grant, randomUUID()],
      );
    await expect(
      progress(receiving, data.foreignHospital, incoming),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      progress(receivingSecond, secondHospital, incoming),
    ).rejects.toMatchObject({ code: '42501' });
    expect(
      (await dispatch('get', missionRoute + '/sharing', keys(trip)).expect(200))
        .body,
    ).toMatchObject({
      data: {
        destination: {
          destinationId: first,
          receivingHospitalId: data.foreignHospital,
        },
        grant: {
          grantId: incoming,
          status: 'OFFERED',
          scope: 'EMERGENCY_COORDINATION_V1',
        },
      },
    });
    await acknowledge(receiving, data.foreignHospital, incoming);
    expect(await progress(receiving, data.foreignHospital, incoming)).toBe(1);
    await missionStep(trip, '/pickup', trip.lead, {
      version: await version('missions', trip.missionId),
    });
    await missionStep(trip, '/transport/start', trip.driver, {
      version: await version('missions', trip.missionId),
    });
    const alternate = await select(trip, secondHospital);
    await expect(
      progress(receiving, data.foreignHospital, incoming),
    ).rejects.toMatchObject({ code: '42501' });
    await offer(trip, first, 404);
    expect(
      await scalar(
        owner,
        'SELECT status AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
        [incoming],
      ),
    ).toBe('SUPERSEDED');
    expect(
      (await dispatch('get', missionRoute + '/sharing', keys(trip)).expect(200))
        .body,
    ).toMatchObject({
      data: {
        destination: {
          destinationId: alternate,
          receivingHospitalId: secondHospital,
        },
        grant: null,
      },
    });
    const grantId = id(await offer(trip, alternate));
    await acknowledge(receivingSecond, secondHospital, grantId);
    expect(await progress(receivingSecond, secondHospital, grantId)).toBe(1);
    await dispatch(
      'post',
      missionRoute + '/sharing/{grantId}/revoke',
      { ...keys(trip), grantId },
      otherDispatcher,
      {
        body: { version: 0 },
      },
    ).expect(404);
    await dispatch(
      'post',
      missionRoute + '/sharing/{grantId}/revoke',
      { ...keys(trip), grantId },
      dispatcher,
      {
        body: { version: 1 },
      },
    ).expect(200);
    await expect(
      progress(receivingSecond, secondHospital, grantId),
    ).rejects.toMatchObject({ code: '42501' });
    expect(
      (await dispatch('get', missionRoute + '/sharing', keys(trip)).expect(200))
        .body,
    ).toMatchObject({
      data: {
        grant: { grantId, status: 'REVOKED', endedAt: expect.any(String) },
      },
    });
    expect(
      (await dispatch('get', missionRoute, keys(trip)).expect(200)).body,
    ).toMatchObject({
      data: {
        custody: 'IN_AMBULANCE_CUSTODY',
        transferredAt: null,
        destination: { arrived: false },
      },
    });
  });

  it('E — reuses effective GPS ordering, measurement time, receipt, freshness and crew ETA evidence', async () => {
    const trip = await assign(await readyUnit());
    await depart(trip);
    await missionStep(trip, '/scene/arrive', trip.driver, { version: 2 });
    const destination = await select(trip, data.foreignHospital);
    const anchor = Date.now();
    const measured = new Date(anchor - 1_000).toISOString();
    const older = new Date(anchor - 5_000).toISOString();
    const publish = (measuredAt: string, longitude: number) =>
      missionStep(trip, '/location', trip.driver, {
        measuredAt,
        latitude: 1,
        longitude,
        accuracyMeters: 30,
      });
    await publish(new Date(anchor - 70_000).toISOString(), 4);
    expect(
      (
        await dispatch('get', missionRoute + '/location', keys(trip)).expect(
          200,
        )
      ).body,
    ).toMatchObject({ data: { position: { stale: true } } });
    const newest = id(await publish(measured, 2));
    await publish(older, 3);
    const position = await dispatch(
      'get',
      missionRoute + '/location',
      keys(trip),
    ).expect(200);
    expect(position.body).toMatchObject({
      data: {
        position: {
          observationId: newest,
          measuredAt: measured,
          receivedAt: expect.any(String),
          stale: false,
          accuracyMeters: 30,
        },
      },
    });
    const query = {
      from: new Date(anchor - 10_000).toISOString(),
      to: new Date(anchor + 1_000).toISOString(),
      limit: '1',
    };
    const first = await dispatch(
      'get',
      missionRoute + '/trajectory',
      keys(trip),
      dispatcher,
      { query },
    ).expect(200);
    expect(first.body).toMatchObject({
      data: [{ observationId: newest }],
      meta: { pagination: { nextCursor: expect.any(String) } },
    });
    const cursor = (
      first.body as { meta: { pagination: { nextCursor: string } } }
    ).meta.pagination.nextCursor;
    expect(
      (
        await dispatch(
          'get',
          missionRoute + '/trajectory',
          keys(trip),
          dispatcher,
          {
            query: { ...query, cursor },
          },
        ).expect(200)
      ).body,
    ).toMatchObject({ data: [{ measuredAt: older }] });
    await dispatch(
      'get',
      missionRoute + '/location',
      keys(trip),
      otherDispatcher,
    ).expect(404);
    await dispatch('get', missionRoute + '/location', {
      ...(await report()),
      missionId: trip.missionId,
    }).expect(404);
    await missionStep(trip, '/patient-encounter', trip.lead, {
      patientId: null,
      version: await version('missions', trip.missionId),
    });
    await missionStep(trip, '/pickup', trip.lead, {
      version: await version('missions', trip.missionId),
    });
    await missionStep(trip, '/transport/start', trip.driver, {
      version: await version('missions', trip.missionId),
    });
    const eta = new Date(anchor + 60_000).toISOString();
    await missionStep(trip, '/eta', trip.driver, {
      destinationSelectionId: destination,
      arrivalEstimate: eta,
      uncertaintySeconds: 45,
      version: await version('missions', trip.missionId),
    });
    expect(
      (await dispatch('get', missionRoute, keys(trip)).expect(200)).body,
    ).toMatchObject({
      data: {
        destination: {
          etaStatus: 'CURRENT',
          estimateSource: 'CREW_ESTIMATE',
          arrivalEstimate: eta,
          uncertaintySeconds: 45,
          arrived: false,
        },
      },
    });
  });

  it('F — preserves temporary identity and prevents abandonment or premature closure during custody', async () => {
    const trip = await assign(await readyUnit());
    await depart(trip);
    await missionStep(trip, '/scene/arrive', trip.driver, { version: 2 });
    await missionStep(trip, '/patient-encounter', trip.lead, {
      patientId: null,
      version: 3,
    });
    const selection = await select(trip, data.foreignHospital);
    await offer(trip, selection);
    await missionStep(trip, '/pickup', trip.lead, {
      version: await version('missions', trip.missionId),
    });
    await missionStep(trip, '/transport/start', trip.driver, {
      version: await version('missions', trip.missionId),
    });
    const before = await versions(trip);
    await dispatch('post', missionRoute + '/cancel', keys(trip), dispatcher, {
      body: { ...before, reason: 'DISPATCH_WITHDRAWN' },
    }).expect(409);
    await dispatch('post', caseRoute + '/close', keys(trip), dispatcher, {
      body: { version: before.caseVersion, outcome: 'COORDINATION_FINISHED' },
    }).expect(409);
    expect(await versions(trip)).toEqual(before);
    expect(
      (await dispatch('get', missionRoute, keys(trip)).expect(200)).body,
    ).toMatchObject({
      data: {
        custody: 'IN_AMBULANCE_CUSTODY',
        transferredAt: null,
        status: 'TRANSPORTING',
      },
    });
    expect(
      (await dispatch('get', caseRoute + '/missions', keys(trip)).expect(200))
        .body,
    ).toMatchObject({
      data: [{ patientIdentity: 'TEMPORARY' }],
    });
    expect(
      await scalar(
        owner,
        `SELECT count(*)::int AS value FROM hospitalflow_emergency.responsibility_transfers
      WHERE sender_hospital_id=$1 AND mission_id=$2`,
        [data.hospital, trip.missionId],
      ),
    ).toBe(0);
  });

  it('G — scopes cursors to actor and filters and revalidates permissions before replay', async () => {
    await report();
    const registered = await report();
    await dispatch('get', caseRoute, registered, otherDispatcher).expect(404);
    const foreignDispatcher = await data.actor(
      ['EMERGENCY_DISPATCHER'],
      undefined,
      data.foreignHospital,
    );
    await dispatch('get', caseRoute, registered, foreignDispatcher, {
      hospital: data.foreignHospital,
    }).expect(404);
    await dispatch('get', caseRoute, registered, dispatcher, {
      hospital: data.foreignHospital,
    }).expect(403);
    await dispatch('get', caseRoute, registered, data.worker).expect(403);
    const first = await dispatch('get', '/cases', {}, dispatcher, {
      query: { limit: '1' },
    }).expect(200);
    const pagination = (
      first.body as { meta: { pagination: { nextCursor: string } } }
    ).meta.pagination;
    expect(pagination.nextCursor).toEqual(expect.any(String));
    await dispatch('get', '/cases', {}, dispatcher, {
      query: { limit: '1', state: 'ALL', cursor: pagination.nextCursor },
    }).expect(400);
    await dispatch('get', '/cases', {}, otherDispatcher, {
      query: { limit: '1', cursor: pagination.nextCursor },
    }).expect(400);
    await dispatch('get', '/cases', {}, dispatcher, {
      query: { limit: '1', cursor: pagination.nextCursor },
    }).expect(200);

    const revoked = await data.actor(['EMERGENCY_DISPATCHER']);
    const body = { reference: reference('REPLAY') };
    const options = { body, key: randomUUID() };
    const created = await dispatch(
      'post',
      '/cases',
      {},
      revoked,
      options,
    ).expect(201);
    expect(
      id(await dispatch('post', '/cases', {}, revoked, options).expect(201)),
    ).toBe(id(created));
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [revoked.membershipId],
    );
    await dispatch('post', '/cases', {}, revoked, options).expect(403);
    expect(
      await scalar(
        owner,
        'SELECT count(*)::int AS value FROM hospitalflow_emergency.cases WHERE reference=$1',
        [body.reference],
      ),
    ).toBe(1);
    await expect(
      runtime.query('SELECT * FROM hospitalflow_emergency.cases LIMIT 1'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_emergency.require_dispatch_page(NULL,NULL,1)',
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('validates all 25 production dispatch operations and excludes test and documentation routes', async () => {
    expect([...exercised].sort()).toEqual([...dispatchOperations].sort());
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    for (const path of [
      '/openapi.json',
      '/swagger',
      '/api/docs',
      '/api/v1/hospitals/emergency-dispatch/receiving',
    ]) {
      await http.get(path).expect(404);
    }
  });
});
