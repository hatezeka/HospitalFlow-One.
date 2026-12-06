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
import { emergencyTeamPath } from '../../src/modules/emergency-team/team-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import {
  seedCleaningData,
  type CleaningActor,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { emergencyTeamOperations } from '../support/emergency-team-operations.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  emergencyDispatchMigration,
  emergencyTeamMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = CleaningActor;
type Keys = Record<string, string>;
type CallOptions = {
  body?: object;
  query?: Record<string, string>;
  key?: string;
};
type Receiver = {
  hospital: string;
  department: string;
  admin: Actor;
  doctor: Actor;
  nurse: Actor;
  unrelated: Actor;
  ordinaryNurse: Actor;
  rooms: string[];
};
type Trip = {
  caseId: string;
  missionId: string;
  driver: Actor;
  lead: Actor;
  destinationId: string;
  incomingId: string;
};

const runtimeArtifact = process.env.HOSPITALFLOW_P1301_RUNTIME_ARTIFACT;
const onCase = '/cases/{incomingId}';
const mission = '/missions/{missionId}';
const dispatchMission = '/cases/{caseId}' + mission;
const resultId = ({ body }: Response) =>
  (body as { data: { id: string } }).data.id;
const errorCode = ({ body }: Response) =>
  (body as { error: { code: string } }).error.code;
const pageCursor = ({ body }: Response) =>
  (body as { meta: { pagination: { nextCursor: string | null } } }).meta
    .pagination.nextCursor;

async function history(owner: Client) {
  return (
    await owner.query<{ migration_name: string; checksum: string }>(`
    SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
  `)
  ).rows;
}

describe('P13.01 Emergency Team Connect through synthetic HTTPS and PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let previous: Awaited<ReturnType<typeof history>>;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let http: ReturnType<typeof request>;
  let validate: ReturnType<typeof createResponseValidator>;
  let dispatcher: Actor;
  let primary: Receiver;
  let alternate: Receiver;
  let fleetType: string;
  let requirement: string;
  let serial = 0;
  const checked = new Set<string>();
  const code = (name: string) => 'P1301-' + name + '-' + ++serial;

  async function scalar<T>(
    sql: string,
    values: unknown[] = [],
    client = owner,
  ) {
    const {
      rows: [row],
    } = await client.query<{ value: T }>(sql, values);
    return row.value;
  }

  function call(
    method: 'get' | 'post',
    prefix: string,
    template: string,
    keys: Keys,
    who: Actor,
    hospital: string,
    { body, query, key }: CallOptions = {},
  ) {
    const path = template.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = keys[name];
      if (!value) throw new Error('Missing synthetic route parameter ' + name);
      return value;
    });
    const correlation = randomUUID();
    const verb = method.toUpperCase();
    const inventoryKey = verb + ' ' + prefix + template;
    const response = http[method](prefix + path)
      .auth(auth.token(who.subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospital)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, body: payload, headers }: Response) => {
        validate({
          method: verb,
          path: prefix + template,
          status,
          body: payload,
          headers,
        });
        if (status < 300 && emergencyTeamOperations.has(inventoryKey))
          checked.add(inventoryKey);
      });
    if (query) response.query(query);
    if (method === 'post')
      response.set('Idempotency-Key', key ?? randomUUID()).send(body ?? {});
    return response;
  }

  const receive = (
    method: 'get' | 'post',
    path: string,
    keys: Keys = {},
    options: CallOptions = {},
    target = primary,
    who = target.doctor,
  ) =>
    call(method, emergencyTeamPath, path, keys, who, target.hospital, options);
  const dispatch = (
    method: 'get' | 'post',
    path: string,
    keys: Keys = {},
    options: CallOptions = {},
  ) =>
    call(method, dispatchPath, path, keys, dispatcher, data.hospital, options);
  const ambulance = (path: string, keys: Keys, who: Actor, body: object) =>
    call('post', ambulancePath, path, keys, who, data.hospital, {
      body,
    }).expect(200);

  async function receivingHospital(
    hospital: string,
    specialistRequired = false,
  ): Promise<Receiver> {
    const department = await scalar<string>(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic emergency department') RETURNING id AS value",
      [hospital, code('DEPT')],
    );
    const otherDepartment = await scalar<string>(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic unrelated department') RETURNING id AS value",
      [hospital, code('OTHER')],
    );
    const building = await scalar<string>(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id AS value",
      [hospital, code('BUILDING')],
    );
    const floor = await scalar<string>(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id AS value",
      [hospital, building],
    );
    const rooms: string[] = [];
    for (let i = 0; i < 4; i++) {
      const room = await scalar<string>(
        "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'EMERGENCY_TREATMENT') RETURNING id AS value",
        [hospital, floor, code('ROOM')],
      );
      await owner.query(
        'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
        [hospital, room, department],
      );
      rooms.push(room);
    }
    const admin = await data.actor(['HOSPITAL_ADMIN'], undefined, hospital);
    const doctor = await data.actor(['EMERGENCY_DOCTOR'], department, hospital);
    const nurse = await data.actor(['EMERGENCY_NURSE'], department, hospital);
    const unrelated = await data.actor(
      ['EMERGENCY_DOCTOR'],
      otherDepartment,
      hospital,
    );
    const ordinaryNurse = await data.actor(['NURSE'], department, hospital);
    await call('post', emergencyTeamPath, '/unit', {}, admin, hospital, {
      body: {
        departmentId: department,
        roomType: 'EMERGENCY_TREATMENT',
        specialistRequired,
      },
    }).expect(200);
    return {
      hospital,
      department,
      admin,
      doctor,
      nurse,
      unrelated,
      ordinaryNurse,
      rooms,
    };
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p1301_team_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const stage = await fixture.stageMigrations('emergency-dispatch');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage]);
    previous = await history(owner);
    data = await seedCleaningData(owner, runtime);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    dispatcher = await data.actor(['EMERGENCY_DISPATCHER'], data.department);
    auth = await startTlsSyntheticAuthProvider();
    let doc: OpenApiDocument;
    if (runtimeArtifact) {
      production = await startCompiledApiRuntime(
        'p1301',
        runtimeArtifact,
        fixture.urlFor(roles.runtime),
        auth.config,
        auth.certificate,
      );
      http = request(production.origin);
      doc = JSON.parse(
        await readFile('../docs/architecture/openapi.json', 'utf8'),
      ) as OpenApiDocument;
    } else {
      const testing = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(AppConfig)
        .useValue({
          settings: validateConfig({
            NODE_ENV: 'test',
            TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
            DATABASE_POOL_MAX: '5',
            ...auth.config,
          }),
        })
        .compile();
      app = await startApiTestApp(testing);
      http = request(app.app.getHttpServer());
      doc = buildOpenApiDocument(app.app);
    }
    validate = createResponseValidator(doc);
    primary = await receivingHospital(data.foreignHospital, true);
    const second = await scalar<string>(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P1301-ALTERNATE','Synthetic alternate hospital','UTC') RETURNING id AS value",
    );
    alternate = await receivingHospital(second);
    fleetType = resultId(
      await ambulance('/fleet-types', {}, data.auditor, {
        code: code('TYPE'),
        label: 'Synthetic fleet type',
      }),
    );
    requirement = resultId(
      await ambulance(
        '/fleet-types/{typeId}/requirements',
        { typeId: fleetType },
        data.auditor,
        {
          code: code('CHECK'),
          label: 'Synthetic inspection item',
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

  const caseVersion = (caseId: string) =>
    scalar<number>(
      'SELECT version AS value FROM hospitalflow_emergency.cases WHERE id=$1',
      [caseId],
    );
  const missionVersion = (missionId: string) =>
    scalar<number>(
      'SELECT version AS value FROM hospitalflow_ambulance.missions WHERE id=$1',
      [missionId],
    );
  const incomingVersion = (incomingId: string) =>
    scalar<number>(
      'SELECT version AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
      [incomingId],
    );

  const step = (
    trip: Pick<Trip, 'missionId'>,
    suffix: string,
    who: Actor,
    body: object,
  ) => ambulance(mission + suffix, { missionId: trip.missionId }, who, body);
  async function chooseDestination(
    trip: Pick<Trip, 'missionId' | 'lead'>,
    target: Receiver,
  ) {
    return resultId(
      await step(trip, '/destination', trip.lead, {
        receivingHospitalId: target.hospital,
        version: await missionVersion(trip.missionId),
      }),
    );
  }

  async function offer(
    trip: Pick<Trip, 'missionId' | 'caseId'>,
    destinationId: string,
  ) {
    const { caseId, missionId } = trip;
    return resultId(
      await dispatch(
        'post',
        dispatchMission + '/sharing',
        { caseId, missionId },
        {
          body: {
            destinationId,
            caseVersion: await caseVersion(caseId),
            missionVersion: await missionVersion(missionId),
          },
        },
      ).expect(200),
    );
  }

  async function approach(target = primary): Promise<Trip> {
    const driver = await data.actor(['AMBULANCE_DRIVER'], data.department);
    const lead = await data.actor(['PARAMEDIC'], data.department);
    const crewId = resultId(
      await ambulance('/crews', {}, data.auditor, {
        code: code('CREW'),
        label: 'Synthetic crew',
      }),
    );
    const vehicleId = resultId(
      await ambulance('/vehicles', {}, data.auditor, {
        typeId: fleetType,
        code: code('VEHICLE'),
        label: 'Synthetic ambulance',
      }),
    );
    for (const [actor, duty, isLead] of [
      [driver, 'DRIVER', false],
      [lead, 'CLINICIAN', true],
    ] as const)
      await ambulance('/crews/{crewId}/members', { crewId }, data.auditor, {
        action: 'ASSIGN',
        staffId: actor.staffId,
        duty,
        lead: isLead,
      });
    const shiftId = resultId(
      await ambulance('/shifts', {}, lead, { crewId, vehicleId, version: 0 }),
    );
    await ambulance('/shifts/{shiftId}/inspections', { shiftId }, driver, {
      version: 1,
      cleaned: true,
      restocked: true,
      checks: { [requirement]: 'PASS' },
    });
    await ambulance('/shifts/{shiftId}/readiness', { shiftId }, lead, {
      version: 2,
    });
    const caseId = resultId(
      await dispatch(
        'post',
        '/cases',
        {},
        { body: { reference: code('CASE') } },
      ).expect(201),
    );
    const missionId = resultId(
      await dispatch(
        'post',
        '/cases/{caseId}/missions',
        { caseId },
        {
          body: { caseVersion: 0, shiftId, reference: code('MISSION') },
        },
      ).expect(201),
    );
    const trip = { caseId, missionId, driver, lead };
    await step(trip, '/accept', lead, { version: 0 });
    await step(trip, '/depart', driver, { version: 1 });
    await step(trip, '/scene/arrive', driver, { version: 2 });
    await step(trip, '/patient-encounter', lead, {
      version: 3,
      patientId: null,
    });
    const destinationId = await chooseDestination(trip, target);
    const incomingId = await offer(trip, destinationId);
    await step(trip, '/pickup', lead, {
      version: await missionVersion(missionId),
    });
    await step(trip, '/transport/start', driver, {
      version: await missionVersion(missionId),
    });
    return { ...trip, destinationId, incomingId };
  }

  async function acknowledge(incomingId: string, target = primary) {
    return receive(
      'post',
      onCase + '/offer-response',
      { incomingId },
      {
        body: {
          decision: 'ACKNOWLEDGE',
          version: await incomingVersion(incomingId),
        },
      },
      target,
    ).expect(200);
  }

  async function change(
    incomingId: string,
    suffix: string,
    delta: object,
    who = primary.doctor,
    keys: Keys = {},
    status = 200,
  ) {
    return receive(
      'post',
      onCase + suffix,
      { incomingId, ...keys },
      {
        body: { version: await incomingVersion(incomingId), ...delta },
      },
      primary,
      who,
    ).expect(status);
  }

  async function roster(
    members: readonly (readonly [Actor, 'PHYSICIAN' | 'NURSE'])[],
  ) {
    const teamId = resultId(
      await receive(
        'post',
        '/teams',
        {},
        { body: { code: code('TEAM') } },
        primary,
        primary.admin,
      ).expect(200),
    );
    for (const [actor, duty] of members)
      await receive(
        'post',
        '/teams/{teamId}/members',
        { teamId },
        {
          body: { action: 'ADD', staffId: actor.staffId, duty, required: true },
        },
        primary,
        primary.admin,
      ).expect(200);
    return teamId;
  }

  const availability = (
    who: Actor,
    until = new Date(Date.now() + 60 * 60_000).toISOString(),
  ) =>
    receive(
      'post',
      '/availability',
      {},
      { body: { availableUntil: until } },
      primary,
      who,
    );

  it('deploys migration 32 over populated P12, preserves all historical checksums and repeats deployment', async () => {
    const applied = await history(owner);
    expect(previous).toHaveLength(31);
    expect(previous[30]).toEqual({
      migration_name: emergencyDispatchMigration,
      checksum:
        'b101be3a04f8a1f6d966b78995ae1e33b02237dedbda8737a631c1aee5022cff',
    });
    expect(applied).toHaveLength(33);
    expect(applied.slice(0, 31)).toEqual(previous);
    expect(applied[31].migration_name).toBe(emergencyTeamMigration);
    for (const { migration_name, checksum } of applied) {
      const bytes = await readFile(
        'prisma/migrations/' + migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(checksum);
    }
    expect(
      await scalar<boolean>(
        'SELECT EXISTS (SELECT 1 FROM hospitalflow_cleaning.request_details WHERE request_id=$1) AS value',
        [data.historicRequestId],
      ),
    ).toBe(true);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(await history(owner)).toEqual(applied);
  });

  it('A — reveals the exact granted case, effective GPS and ETA and records human alert receipts', async () => {
    const trip = await approach();
    const { incomingId, caseId, missionId, destinationId } = trip;
    await receive('get', '/cases', {}, {}, primary, primary.unrelated).expect(
      404,
    );
    await receive('get', onCase, { incomingId }, {}, alternate).expect(404);
    await receive('get', onCase + '/tracking', { incomingId }).expect(404);
    const queued = await receive('get', '/cases').expect(200);
    expect(queued.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          incomingId,
          departmentId: primary.department,
          status: 'OFFERED',
        }),
      ] as object[]),
    });
    const offered = await receive('get', onCase, { incomingId }).expect(200);
    expect(offered.body).toMatchObject({
      data: { incomingId, mission: null, ready: false },
    });
    await acknowledge(incomingId);
    await receive(
      'get',
      onCase,
      { incomingId },
      {},
      primary,
      primary.nurse,
    ).expect(404);

    const now = Date.now();
    const measuredAt = new Date(now - 1_000).toISOString();
    const estimatedArrival = new Date(now + 60_000).toISOString();
    await step(trip, '/location', trip.driver, {
      measuredAt,
      latitude: 1,
      longitude: 2,
      accuracyMeters: 24,
    });
    await step(trip, '/location', trip.driver, {
      measuredAt: new Date(now - 2_000).toISOString(),
      latitude: 2,
      longitude: 3,
      accuracyMeters: 20,
    });
    await step(trip, '/eta', trip.driver, {
      destinationSelectionId: destinationId,
      arrivalEstimate: estimatedArrival,
      uncertaintySeconds: 45,
      version: await missionVersion(missionId),
    });
    const details = await receive('get', onCase, { incomingId }).expect(200);
    expect(details.body).toMatchObject({
      data: {
        status: 'ACKNOWLEDGED',
        mission: {
          caseId,
          missionId,
          destinationId,
          senderHospitalId: data.hospital,
          phase: 'TRANSPORTING',
          sharingScope: 'EMERGENCY_COORDINATION_V1',
        },
        latestArrival: null,
      },
    });
    const tracking = await receive('get', onCase + '/tracking', {
      incomingId,
    }).expect(200);
    expect(tracking.body).toMatchObject({
      data: {
        position: {
          latitude: 1,
          longitude: 2,
          accuracyMeters: 24,
          measuredAt,
          stale: false,
        },
        eta: {
          estimatedArrival,
          uncertaintySeconds: 45,
          source: 'CREW_ESTIMATE',
        },
      },
    });

    const reportId = resultId(
      await step(trip, '/prearrival', trip.lead, {
        destinationSelectionId: destinationId,
        kind: 'PRE_ARRIVAL',
        version: await missionVersion(missionId),
      }),
    );
    const nearbyId = resultId(
      await step(trip, '/prearrival', trip.lead, {
        destinationSelectionId: destinationId,
        kind: 'NEARBY',
        version: await missionVersion(missionId),
      }),
    );
    const alerts = await receive('get', onCase + '/alerts', {
      incomingId,
    }).expect(200);
    expect(alerts.body).toMatchObject({
      data: {
        items: expect.arrayContaining([
          expect.objectContaining({
            reportId,
            kind: 'PRE_ARRIVAL',
            receivedAt: null,
            acknowledgedAt: null,
          }),
          expect.objectContaining({ reportId: nearbyId, kind: 'NEARBY' }),
        ] as object[]),
      },
    });
    await change(
      incomingId,
      '/alerts/{reportId}/receipt',
      { action: 'ACKNOWLEDGE' },
      primary.doctor,
      { reportId },
      409,
    );
    await change(
      incomingId,
      '/alerts/{reportId}/receipt',
      { action: 'RECEIVE' },
      primary.doctor,
      { reportId },
    );
    await change(
      incomingId,
      '/alerts/{reportId}/receipt',
      { action: 'ACKNOWLEDGE' },
      primary.doctor,
      { reportId },
    );
    const after = await receive('get', onCase + '/alerts', {
      incomingId,
    }).expect(200);
    expect(after.body).toMatchObject({
      data: {
        items: expect.arrayContaining([
          expect.objectContaining({
            reportId,
            receivedAt: expect.any(String),
            acknowledgedAt: expect.any(String),
          }),
        ] as object[]),
      },
    });
  });

  it('B — enforces departmental staffing, individual acknowledgement, exclusive responsibility and replacement history', async () => {
    const { incomingId } = await approach();
    const conflicting = await approach();
    await acknowledge(incomingId);
    await acknowledge(conflicting.incomingId);
    await availability(primary.doctor).expect(200);
    await availability(primary.nurse).expect(200);
    await availability(primary.unrelated).expect(404);
    await availability(primary.ordinaryNurse).expect(403);
    const staff = await receive('get', '/personnel').expect(200);
    expect(staff.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          staffId: primary.doctor.staffId,
          emergencyDoctor: true,
          assigned: false,
        }),
        expect.objectContaining({
          staffId: primary.nurse.staffId,
          emergencyNurse: true,
          assigned: false,
        }),
      ] as object[]),
    });
    const teamId = await roster([
      [primary.doctor, 'PHYSICIAN'],
      [primary.nurse, 'NURSE'],
    ]);
    const replacementTeamId = await roster([[primary.doctor, 'PHYSICIAN']]);
    for (const actor of [primary.ordinaryNurse, primary.unrelated])
      await receive(
        'post',
        '/teams/{teamId}/members',
        { teamId },
        {
          body: {
            action: 'ADD',
            staffId: actor.staffId,
            duty: 'NURSE',
            required: true,
          },
        },
        primary,
        primary.admin,
      ).expect(404);
    await change(
      incomingId,
      '/team-assignments',
      { teamId },
      primary.admin,
      {},
      403,
    );
    const firstId = resultId(
      await change(incomingId, '/team-assignments', { teamId }),
    );
    await change(
      conflicting.incomingId,
      '/team-assignments',
      { teamId: replacementTeamId },
      primary.doctor,
      {},
      409,
    );
    await change(
      incomingId,
      '/team-acknowledgements',
      {},
      primary.unrelated,
      {},
      404,
    );
    await change(incomingId, '/team-acknowledgements', {});
    await change(incomingId, '/team-acknowledgements', {}, primary.nurse);
    const members = await receive(
      'get',
      onCase + '/team-assignments/{assignmentId}/members',
      { incomingId, assignmentId: firstId },
    ).expect(200);
    expect(members.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          staffId: primary.doctor.staffId,
          duty: 'PHYSICIAN',
          required: true,
          acknowledgedAt: expect.any(String),
          releasedAt: null,
        }),
        expect.objectContaining({
          staffId: primary.nurse.staffId,
          duty: 'NURSE',
          required: true,
          acknowledgedAt: expect.any(String),
          releasedAt: null,
        }),
      ] as object[]),
    });
    await receive('get', onCase + '/team-assignments/{assignmentId}/members', {
      incomingId: conflicting.incomingId,
      assignmentId: firstId,
    }).expect(404);
    const replacementId = resultId(
      await change(incomingId, '/team-assignments', {
        teamId: replacementTeamId,
      }),
    );
    const assignments = await receive('get', onCase + '/team-assignments', {
      incomingId,
    }).expect(200);
    expect(assignments.body).toMatchObject({
      data: [
        expect.objectContaining({
          assignmentId: replacementId,
          releasedAt: null,
        }),
        expect.objectContaining({
          assignmentId: firstId,
          releasedAt: expect.any(String),
        }),
      ],
    });
    const teams = await receive(
      'get',
      onCase + '/resources',
      { incomingId },
      { query: { kind: 'TEAM' } },
    ).expect(200);
    expect(teams.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          resourceId: replacementTeamId,
          reserved: true,
        }),
        expect.objectContaining({ resourceId: teamId, reserved: false }),
      ] as object[]),
    });
    await change(incomingId, '/resource-releases', { resource: 'TEAM' });
    expect(
      await scalar<number>(
        'SELECT count(*)::int AS value FROM hospitalflow_emergency.assigned_members WHERE hospital_id=$1 AND released_at IS NULL',
        [primary.hospital],
      ),
    ).toBe(0);
  });

  const roomEffects = (incomingId: string) =>
    scalar<{
      events: number;
      outbox: number;
      claims: number;
    }>(
      `
    SELECT jsonb_build_object(
      'events',count(e.id),'outbox',count(o.event_id),
      'claims',(SELECT count(*) FROM hospitalflow_workflow.idempotency r
        WHERE r.hospital_id=$1 AND r.operation='em_receiving_room')
    ) AS value FROM hospitalflow_emergency.incoming_cases i
    LEFT JOIN hospitalflow_workflow.workflow_events e
      ON e.hospital_id=i.hospital_id AND e.details->>'caseId'=i.case_id::text
      AND e.event_type IN ('emergency.room.reserved','emergency.room.released')
    LEFT JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id
    WHERE i.id=$2
  `,
      [primary.hospital, incomingId],
    );

  const availabilityOfRooms = (
    incomingId: string,
    query: Record<string, string>,
  ) =>
    receive(
      'get',
      onCase + '/resources',
      { incomingId },
      { query: { kind: 'ROOM', ...query } },
    );

  it('C — grants exactly one concurrent room allocation and rolls back all effects of a failed replacement', async () => {
    const a = await approach();
    const b = await approach();
    await acknowledge(a.incomingId);
    await acknowledge(b.incomingId);
    const [roomId, secondRoom, freeRoom] = primary.rooms;
    const versionA = await incomingVersion(a.incomingId);
    const versionB = await incomingVersion(b.incomingId);
    const [first, second] = await Promise.all([
      receive(
        'post',
        onCase + '/room-reservations',
        { incomingId: a.incomingId },
        { body: { roomId, version: versionA } },
      ),
      receive(
        'post',
        onCase + '/room-reservations',
        { incomingId: b.incomingId },
        { body: { roomId, version: versionB } },
      ),
    ]);
    expect(
      [first.status, second.status].sort((left, right) => left - right),
    ).toEqual([200, 409]);
    const winner = first.status === 200 ? a : b;
    const loser = first.status === 409 ? a : b;
    const winnerId = resultId(first.status === 200 ? first : second);
    const losing = first.status === 409 ? first : second;
    expect(errorCode(losing)).toBe('BUSINESS_STATE_CONFLICT');
    expect(await incomingVersion(loser.incomingId)).toBe(
      first.status === 409 ? versionA : versionB,
    );
    const winnerEffects = await roomEffects(winner.incomingId);
    expect(winnerEffects).toMatchObject({ events: 1, outbox: 1 });
    expect(await roomEffects(loser.incomingId)).toMatchObject({
      events: 0,
      outbox: 0,
    });
    expect(
      await scalar<number>(
        'SELECT count(*)::int AS value FROM hospitalflow_emergency.room_reservations WHERE room_id=$1 AND released_at IS NULL',
        [roomId],
      ),
    ).toBe(1);

    await change(loser.incomingId, '/room-reservations', {
      roomId: secondRoom,
    });
    const failedKey = randomUUID();
    const before = await roomEffects(winner.incomingId);
    const beforeVersion = await incomingVersion(winner.incomingId);
    await receive(
      'post',
      onCase + '/room-reservations',
      { incomingId: winner.incomingId },
      {
        key: failedKey,
        body: { roomId: secondRoom, replace: true, version: beforeVersion },
      },
    ).expect(409);
    expect(await roomEffects(winner.incomingId)).toEqual(before);
    expect(await incomingVersion(winner.incomingId)).toBe(beforeVersion);
    expect(
      await scalar<boolean>(
        'SELECT released_at IS NULL AS value FROM hospitalflow_emergency.room_reservations WHERE id=$1',
        [winnerId],
      ),
    ).toBe(true);

    const replacement = resultId(
      await change(winner.incomingId, '/room-reservations', {
        roomId: freeRoom,
        replace: true,
      }),
    );
    const after = await receive('get', onCase + '/room-reservations', {
      incomingId: winner.incomingId,
    }).expect(200);
    expect(after.body).toMatchObject({
      data: [
        expect.objectContaining({
          reservationId: replacement,
          roomId: freeRoom,
          releasedAt: null,
        }),
        expect.objectContaining({
          reservationId: winnerId,
          roomId,
          releasedAt: expect.any(String),
        }),
      ],
    });
    expect(await roomEffects(winner.incomingId)).toMatchObject({
      events: 3,
      outbox: 3,
    });
    const rooms = await availabilityOfRooms(winner.incomingId, {}).expect(200);
    expect(rooms.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          resourceId: freeRoom,
          reserved: true,
          occupied: false,
        }),
        expect.objectContaining({
          resourceId: roomId,
          reserved: false,
          occupied: false,
        }),
      ] as object[]),
    });
    await change(winner.incomingId, '/resource-releases', { resource: 'ROOM' });
    await change(loser.incomingId, '/resource-releases', { resource: 'ROOM' });
  });

  it('D — derives readiness from current staff, room and equipment evidence and specialist contributions', async () => {
    const { incomingId } = await approach();
    await acknowledge(incomingId);
    await availability(primary.doctor).expect(200);
    await availability(primary.nurse).expect(200);
    const teamId = await roster([
      [primary.doctor, 'PHYSICIAN'],
      [primary.nurse, 'NURSE'],
    ]);
    await change(incomingId, '/team-assignments', { teamId });
    await change(incomingId, '/team-acknowledgements', {});
    await change(incomingId, '/readiness', {}, primary.doctor, {}, 409);
    await change(incomingId, '/team-acknowledgements', {}, primary.nurse);
    await change(incomingId, '/room-reservations', {
      roomId: primary.rooms[0],
    });
    for (const kind of ['ROOM', 'EQUIPMENT'] as const) {
      const definitionId = resultId(
        await receive(
          'post',
          '/preparation-definitions',
          {},
          {
            body: { code: code(kind), kind, mandatory: true },
          },
          primary,
          primary.admin,
        ).expect(200),
      );
      await change(
        incomingId,
        '/preparations',
        { definitionId, staffId: primary.unrelated.staffId },
        primary.doctor,
        {},
        404,
      );
      const preparationId = resultId(
        await change(incomingId, '/preparations', {
          definitionId,
          staffId: primary.nurse.staffId,
        }),
      );
      await change(
        incomingId,
        '/preparations/{preparationId}/evidence',
        { result: 'PASS' },
        primary.doctor,
        { preparationId },
        404,
      );
      if (kind === 'EQUIPMENT') {
        await change(
          incomingId,
          '/preparations/{preparationId}/evidence',
          { result: 'FAILED' },
          primary.nurse,
          { preparationId },
        );
        await change(incomingId, '/readiness', {}, primary.doctor, {}, 409);
        const corrected = resultId(
          await change(incomingId, '/preparations', {
            definitionId,
            staffId: primary.nurse.staffId,
          }),
        );
        await change(
          incomingId,
          '/preparations/{preparationId}/evidence',
          { result: 'PASS' },
          primary.nurse,
          { preparationId: corrected },
        );
      } else {
        await change(
          incomingId,
          '/preparations/{preparationId}/evidence',
          { result: 'PASS' },
          primary.nurse,
          { preparationId },
        );
      }
    }
    await change(incomingId, '/readiness', {}, primary.doctor, {}, 409);
    const specializationId = await scalar<string>(
      "INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name) VALUES($1,$2,'Synthetic specialization') RETURNING id AS value",
      [primary.hospital, code('SPECIALIZATION')],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) VALUES($1,$2,$3)',
      [primary.hospital, primary.nurse.staffId, specializationId],
    );
    const specialization = await receive(
      'get',
      onCase + '/resources',
      { incomingId },
      { query: { kind: 'SPECIALIZATION' } },
    ).expect(200);
    expect(specialization.body).toMatchObject({
      data: [expect.objectContaining({ resourceId: specializationId })],
    });
    const requestId = resultId(
      await change(incomingId, '/specialist-requests', { specializationId }),
    );
    await change(
      incomingId,
      '/specialist-requests/{requestId}/assignment',
      { staffId: primary.doctor.staffId, version: 0 },
      primary.doctor,
      { requestId },
      409,
    );
    await change(
      incomingId,
      '/specialist-requests/{requestId}/assignment',
      { staffId: primary.nurse.staffId, version: 0 },
      primary.doctor,
      { requestId },
    );
    await change(
      incomingId,
      '/specialist-requests/{requestId}/response',
      { status: 'ACCEPTED', version: 1 },
      primary.doctor,
      { requestId },
      404,
    );
    await change(
      incomingId,
      '/specialist-requests/{requestId}/response',
      { status: 'ACCEPTED', version: 1 },
      primary.nurse,
      { requestId },
    );
    const specialist = await receive(
      'get',
      onCase + '/resources',
      { incomingId },
      { query: { kind: 'SPECIALIST_REQUEST' } },
    ).expect(200);
    expect(specialist.body).toMatchObject({
      data: [
        expect.objectContaining({
          resourceId: requestId,
          assignedStaffId: primary.nurse.staffId,
          status: 'ACCEPTED',
          version: 2,
        }),
      ],
    });
    await change(
      incomingId,
      '/specialist-requests/{requestId}/response',
      { status: 'RESOLVED', version: 2 },
      primary.nurse,
      { requestId },
    );
    const extraId = resultId(
      await change(incomingId, '/specialist-requests', { specializationId }),
    );
    await change(
      incomingId,
      '/specialist-requests/{requestId}/cancellation',
      { version: 0 },
      primary.doctor,
      { requestId: extraId },
    );
    const prep = await receive(
      'get',
      onCase + '/resources',
      { incomingId },
      { query: { kind: 'PREPARATION' } },
    ).expect(200);
    expect(prep.body).toMatchObject({
      data: expect.arrayContaining(
        ['ROOM', 'EQUIPMENT'].map(
          (kind) =>
            expect.objectContaining({
              preparationKind: kind,
              mandatory: true,
              evidence: expect.objectContaining({
                result: 'PASS',
                assignedStaffId: primary.nurse.staffId,
              }),
            }) as object,
        ),
      ),
    });
    const readiness = resultId(await change(incomingId, '/readiness', {}));
    const ready = await receive('get', onCase, { incomingId }).expect(200);
    expect(ready.body).toMatchObject({ data: { ready: true } });
    const timeline = await receive('get', onCase + '/history', {
      incomingId,
    }).expect(200);
    expect(timeline.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          resourceId: readiness,
          eventType: 'emergency.readiness.confirmed',
        }),
      ] as object[]),
    });
    await change(incomingId, '/room-reservations', {
      roomId: primary.rooms[1],
      replace: true,
    });
    expect(
      (await receive('get', onCase, { incomingId }).expect(200)).body,
    ).toMatchObject({ data: { ready: false } });
    await change(incomingId, '/resource-releases', { resource: 'BOTH' });
  });

  it('E — uses P11/P12 diversion and explicit revocation without deleting allocation evidence', async () => {
    const trip = await approach();
    const { incomingId, caseId, missionId } = trip;
    await acknowledge(incomingId);
    await availability(primary.doctor).expect(200);
    const teamId = await roster([[primary.doctor, 'PHYSICIAN']]);
    const assignmentId = resultId(
      await change(incomingId, '/team-assignments', { teamId }),
    );
    const reserve = {
      body: {
        roomId: primary.rooms[0],
        version: await incomingVersion(incomingId),
      },
      key: randomUUID(),
    };
    const holdId = resultId(
      await receive(
        'post',
        onCase + '/room-reservations',
        { incomingId },
        reserve,
      ).expect(200),
    );
    await receive('get', onCase, { incomingId }).expect(200);
    const next = await chooseDestination(trip, alternate);
    await receive('get', onCase, { incomingId }).expect(404);
    await receive('get', onCase + '/tracking', { incomingId }).expect(404);
    await receive('get', onCase + '/history', { incomingId }).expect(404);
    await receive(
      'post',
      onCase + '/room-reservations',
      { incomingId },
      reserve,
    ).expect(404);
    await change(
      incomingId,
      '/resource-releases',
      { resource: 'BOTH' },
      primary.doctor,
      {},
      404,
    );
    const firstQueue = await receive('get', '/cases').expect(200);
    expect(firstQueue.body).toMatchObject({
      data: expect.not.arrayContaining([
        expect.objectContaining({ incomingId }),
      ] as object[]),
    });
    expect(
      await scalar<string>(
        'SELECT status AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
        [incomingId],
      ),
    ).toBe('SUPERSEDED');
    expect(
      await scalar<boolean>(
        `
      SELECT a.released_at IS NOT NULL AND r.released_at IS NOT NULL AS value
      FROM hospitalflow_emergency.team_assignments a
      JOIN hospitalflow_emergency.room_reservations r ON r.incoming_id=a.incoming_id
      WHERE a.id=$1 AND r.id=$2
    `,
        [assignmentId, holdId],
      ),
    ).toBe(true);
    const grantId = await offer(trip, next);
    await receive('get', onCase, { incomingId: grantId }).expect(404);
    await acknowledge(grantId, alternate);
    const secondCase = await receive(
      'get',
      onCase,
      { incomingId: grantId },
      {},
      alternate,
    ).expect(200);
    expect(secondCase.body).toMatchObject({
      data: {
        roomReservationId: null,
        teamAssignmentId: null,
        mission: { caseId, missionId, destinationId: next },
      },
    });
    expect(
      (
        await receive(
          'get',
          onCase + '/history',
          { incomingId: grantId },
          {},
          alternate,
        ).expect(200)
      ).body,
    ).toMatchObject({
      data: expect.not.arrayContaining([
        expect.objectContaining({ resourceId: assignmentId }),
        expect.objectContaining({ resourceId: holdId }),
      ] as object[]),
    });
    await dispatch(
      'post',
      dispatchMission + '/sharing/{grantId}/revoke',
      { caseId, missionId, grantId },
      {
        body: { version: await incomingVersion(grantId) },
      },
    ).expect(200);
    await receive('get', onCase, { incomingId: grantId }, {}, alternate).expect(
      404,
    );
    expect(
      await scalar<string>(
        'SELECT status AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
        [grantId],
      ),
    ).toBe('REVOKED');
    expect(
      (
        await dispatch('get', dispatchMission, { caseId, missionId }).expect(
          200,
        )
      ).body,
    ).toMatchObject({
      data: { custody: 'IN_AMBULANCE_CUSTODY', transferredAt: null },
    });
  });

  it('F — attributes a human arrival while preserving crew custody, encounters, handover and case lifecycle', async () => {
    const trip = await approach(alternate);
    const { incomingId, missionId, caseId, destinationId } = trip;
    await acknowledge(incomingId, alternate);
    await step(trip, '/destination/arrive', trip.driver, {
      destinationSelectionId: destinationId,
      version: await missionVersion(missionId),
    });
    const beforeVersion = await missionVersion(missionId);
    const crossDomain = () =>
      scalar<object>(
        `
      SELECT jsonb_build_object(
        'transfers',(SELECT count(*) FROM hospitalflow_emergency.responsibility_transfers WHERE mission_id=$1),
        'reviews',(SELECT count(*) FROM hospitalflow_emergency.handover_reviews WHERE incoming_id=$2),
        'encounters',(SELECT count(*) FROM hospitalflow_care.encounters WHERE hospital_id=$3),
        'patients',(SELECT count(*) FROM hospitalflow_care.patients WHERE hospital_id=$3),
        'agencyMission',(SELECT to_jsonb(m) FROM hospitalflow_ambulance.missions m WHERE m.id=$1),
        'emergencyCase',(SELECT to_jsonb(c) FROM hospitalflow_emergency.cases c WHERE c.id=$4)
      ) AS value
    `,
        [missionId, incomingId, alternate.hospital, caseId],
      );
    const before = await crossDomain();
    const body = {
      observation: 'OBSERVED',
      version: await incomingVersion(incomingId),
    };
    await receive(
      'post',
      onCase + '/arrivals',
      { incomingId },
      { body },
      alternate,
      alternate.nurse,
    ).expect(404);
    await receive(
      'post',
      onCase + '/arrivals',
      { incomingId },
      { body },
    ).expect(404);
    const id = resultId(
      await receive(
        'post',
        onCase + '/arrivals',
        { incomingId },
        { body },
        alternate,
      ).expect(200),
    );
    expect(
      (await receive('get', onCase, { incomingId }, {}, alternate).expect(200))
        .body,
    ).toMatchObject({
      data: {
        mission: { phase: 'AT_HOSPITAL', version: beforeVersion },
        latestArrival: {
          observationId: id,
          staffId: alternate.doctor.staffId,
          observation: 'OBSERVED',
          declaredPhase: 'AT_HOSPITAL',
          observedAt: expect.stringMatching(/\.\d{3}Z$/),
          readyAtObservation: false,
        },
      },
    });
    expect(await crossDomain()).toEqual(before);
    expect(
      (
        await dispatch('get', dispatchMission, { caseId, missionId }).expect(
          200,
        )
      ).body,
    ).toMatchObject({
      data: {
        custody: 'IN_AMBULANCE_CUSTODY',
        transferredAt: null,
        status: 'AT_HOSPITAL',
      },
    });
    await dispatch(
      'post',
      '/cases/{caseId}/close',
      { caseId },
      {
        body: {
          version: await caseVersion(caseId),
          outcome: 'COORDINATION_FINISHED',
        },
      },
    ).expect(409);
    await receive(
      'post',
      onCase + '/arrivals',
      { incomingId },
      {
        body: { ...body, version: await incomingVersion(incomingId) },
      },
      alternate,
    ).expect(409);
  });

  it('G — rejects substituted cursors and keys, replays a live command once, and denies replay after membership suspension', async () => {
    const a = await approach();
    const b = await approach();
    await acknowledge(a.incomingId);
    await acknowledge(b.incomingId);
    const first = await availabilityOfRooms(a.incomingId, {
      limit: '1',
    }).expect(200);
    const cursor = pageCursor(first);
    expect(cursor).toEqual(expect.any(String));
    const next = await availabilityOfRooms(a.incomingId, {
      limit: '1',
      cursor: cursor ?? '',
    }).expect(200);
    expect(next.body).not.toMatchObject({
      data: (first.body as { data: object[] }).data,
    });
    const suspect = await availabilityOfRooms(b.incomingId, {
      limit: '1',
      cursor: cursor ?? '',
    }).expect(400);
    expect(errorCode(suspect)).toBe('CURSOR_INVALID');
    await receive(
      'get',
      onCase + '/resources',
      { incomingId: a.incomingId },
      { query: { kind: 'TEAM', limit: '1', cursor: cursor ?? '' } },
    ).expect(400);
    await receive(
      'get',
      onCase + '/resources',
      { incomingId: a.incomingId },
      { query: { kind: 'ROOM', limit: '1', cursor: cursor ?? '' } },
      alternate,
    ).expect(400);
    await receive(
      'get',
      onCase + '/resources',
      { incomingId: a.incomingId },
      { query: { kind: 'ROOM', limit: '1', cursor: cursor ?? '' } },
      primary,
      primary.nurse,
    ).expect(400);
    await receive(
      'get',
      onCase,
      { incomingId: a.incomingId },
      {},
      primary,
      primary.ordinaryNurse,
    ).expect(403);
    await receive('get', '/cases', {}, {}, primary, primary.admin).expect(403);

    const key = randomUUID();
    const version = await incomingVersion(a.incomingId);
    const request = { body: { roomId: primary.rooms[0], version }, key };
    const route = onCase + '/room-reservations';
    const keys = { incomingId: a.incomingId };
    const before = await roomEffects(a.incomingId);
    const [one, two] = await Promise.all([
      receive('post', route, keys, request).expect(200),
      receive('post', route, keys, request).expect(200),
    ]);
    expect(resultId(one)).toBe(resultId(two));
    expect(await roomEffects(a.incomingId)).toEqual({
      events: before.events + 1,
      outbox: before.outbox + 1,
      claims: before.claims + 1,
    });
    expect(
      errorCode(
        await receive('post', route, keys, {
          body: { roomId: primary.rooms[1], version },
          key,
        }).expect(409),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    expect(
      errorCode(
        await receive('post', route, keys, {
          body: {
            roomId: primary.rooms[1],
            replace: true,
            version,
          },
        }).expect(409),
      ),
    ).toBe('EXPECTED_VERSION_CONFLICT');
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [primary.doctor.membershipId],
    );
    try {
      await receive('post', route, keys, request).expect(403);
      await availabilityOfRooms(a.incomingId, {
        limit: '1',
        cursor: cursor ?? '',
      }).expect(403);
    } finally {
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='ACTIVE' WHERE id=$1",
        [primary.doctor.membershipId],
      );
    }
    await change(a.incomingId, '/resource-releases', { resource: 'ROOM' });
  });

  it('records bounded structured receiving messages only for acknowledged active team members', async () => {
    const trip = await approach();
    const { incomingId, caseId, missionId } = trip;
    await acknowledge(incomingId);
    await availability(primary.doctor).expect(200);
    const teamId = await roster([[primary.doctor, 'PHYSICIAN']]);
    await change(incomingId, '/team-assignments', { teamId });
    const message = {
      caseId,
      missionId,
      missionVersion: await missionVersion(missionId),
      kind: 'CONTACT_REQUESTED',
    };
    await receive(
      'post',
      onCase + '/messages',
      { incomingId },
      { body: message },
    ).expect(404);
    await change(incomingId, '/team-acknowledgements', {});
    await receive(
      'post',
      onCase + '/messages',
      { incomingId },
      { body: { ...message, caseId: randomUUID() } },
    ).expect(404);
    const outbound = resultId(
      await receive(
        'post',
        onCase + '/messages',
        { incomingId },
        { body: message },
      ).expect(200),
    );
    // The receiving operation consumes existing native inbound messages; the crew HTTP surface stays in P11/P12 scope.
    await runtime.query('BEGIN');
    let inbound: string;
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [trip.lead.subject],
      );
      inbound = await scalar<string>(
        `
        SELECT hospitalflow_emergency.send_message($1,$2,$3,$4,'CREW','RECEIVING','STATUS_REQUESTED',$5,$6) AS value
      `,
        [
          data.hospital,
          caseId,
          missionId,
          incomingId,
          message.missionVersion,
          randomUUID(),
        ],
        runtime,
      );
      await runtime.query('COMMIT');
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
    const query = { caseId, missionId, limit: '10' };
    await receive(
      'get',
      onCase + '/messages',
      { incomingId },
      { query },
      primary,
      primary.nurse,
    ).expect(404);
    const feed = await receive(
      'get',
      onCase + '/messages',
      { incomingId },
      { query },
    ).expect(200);
    expect(feed.body).toMatchObject({
      data: {
        items: expect.arrayContaining([
          expect.objectContaining({
            messageId: outbound,
            origin: 'RECEIVING',
            audience: 'CREW',
          }),
          expect.objectContaining({
            messageId: inbound,
            origin: 'CREW',
            audience: 'RECEIVING',
            acknowledgedAt: null,
          }),
        ] as object[]),
      },
    });
    await receive('post', onCase + '/messages/{messageId}/acknowledge', {
      incomingId,
      messageId: outbound,
    }).expect(404);
    const ackKey = randomUUID();
    const ack = resultId(
      await receive(
        'post',
        onCase + '/messages/{messageId}/acknowledge',
        { incomingId, messageId: inbound },
        { key: ackKey },
      ).expect(200),
    );
    expect(
      resultId(
        await receive(
          'post',
          onCase + '/messages/{messageId}/acknowledge',
          { incomingId, messageId: inbound },
          { key: ackKey },
        ).expect(200),
      ),
    ).toBe(ack);
    expect(
      (
        await receive(
          'get',
          onCase + '/messages',
          { incomingId },
          { query },
        ).expect(200)
      ).body,
    ).toMatchObject({
      data: {
        items: expect.arrayContaining([
          expect.objectContaining({
            messageId: inbound,
            acknowledgedAt: expect.any(String),
          }),
        ] as object[]),
      },
    });
    await change(incomingId, '/resource-releases', { resource: 'TEAM' });
    await receive(
      'get',
      onCase + '/messages',
      { incomingId },
      { query },
    ).expect(404);
  });

  it('H — refuses a room while Care records occupancy and preserves Hygiene, Equipment and Ambulance evidence', async () => {
    const existing = await data.seedRelatedState();
    const preserved = await existing();
    const hygiene = () =>
      scalar<object>(
        `
      SELECT jsonb_build_object('detail',to_jsonb(d),'task',to_jsonb(t)) AS value
      FROM hospitalflow_cleaning.request_details d
      JOIN hospitalflow_workflow.tasks t ON t.id=d.task_id WHERE d.request_id=$1
    `,
        [data.historicRequestId],
      );
    const hygienicBefore = await hygiene();
    const trip = await approach();
    const { incomingId, missionId, caseId } = trip;
    await acknowledge(incomingId);
    const [roomId] = primary.rooms;
    const clinician = await data.actor(
      ['DOCTOR'],
      primary.department,
      primary.hospital,
    );
    const patient = await scalar<string>(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id AS value',
      [primary.hospital, code('PATIENT')],
    );
    // Seed the unrelated registered encounter and use the production Care lifecycle and location operations.
    const encounter = await scalar<string>(
      `
      INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type)
      VALUES($1,$2,$3,$4,'EMERGENCY') RETURNING id AS value
    `,
      [primary.hospital, patient, clinician.staffId, code('ENCOUNTER')],
    );
    await owner.query(
      `
      INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind)
      VALUES($1,$2,$3,'PHYSICIAN')
    `,
      [primary.hospital, encounter, clinician.staffId],
    );
    const version = await incomingVersion(incomingId);
    await runtime.query('BEGIN');
    let occupiedBy: string;
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [clinician.subject],
      );
      await runtime.query(
        "SELECT hospitalflow_care.transition_encounter($1,$2,'ACTIVE')",
        [primary.hospital, encounter],
      );
      occupiedBy = await scalar<string>(
        `
        SELECT hospitalflow_care.move_encounter($1,$2,$3,NULL,$4,NULL,NULL) AS value
      `,
        [primary.hospital, encounter, primary.department, roomId],
        runtime,
      );
      const competing = receive(
        'post',
        onCase + '/room-reservations',
        { incomingId },
        {
          body: { roomId, version },
        },
      ).then((res) => res);
      try {
        await vi.waitFor(
          async () => {
            const blocked = await scalar<boolean>(`
            SELECT EXISTS (
              SELECT 1 FROM pg_catalog.pg_locks l
              WHERE NOT l.granted AND (SELECT pg_backend_pid())<>l.pid
            ) AS value
          `);
            expect(blocked).toBe(true);
          },
          { timeout: 3_000, interval: 25 },
        );
      } finally {
        await runtime.query('COMMIT');
        const conflict = await competing;
        expect(conflict.status).toBe(409);
        expect(errorCode(conflict)).toBe('BUSINESS_STATE_CONFLICT');
      }
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
    expect(await incomingVersion(incomingId)).toBe(version);
    expect(
      (await availabilityOfRooms(incomingId, {}).expect(200)).body,
    ).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          resourceId: roomId,
          occupied: true,
          reserved: false,
        }),
      ] as object[]),
    });
    expect(
      await scalar<string>(
        `
      SELECT encounter_id AS value FROM hospitalflow_care.encounter_locations
      WHERE id=$1 AND room_id=$2 AND ended_at IS NULL
    `,
        [occupiedBy, roomId],
      ),
    ).toBe(encounter);
    expect(await roomEffects(incomingId)).toMatchObject({
      events: 0,
      outbox: 0,
    });
    expect(await existing()).toEqual(preserved);
    expect(await hygiene()).toEqual(hygienicBefore);
    expect(
      (
        await dispatch('get', dispatchMission, { caseId, missionId }).expect(
          200,
        )
      ).body,
    ).toMatchObject({
      data: {
        status: 'TRANSPORTING',
        custody: 'IN_AMBULANCE_CUSTODY',
        transferredAt: null,
      },
    });
  });

  it('exercises every production operation with OpenAPI responses and excludes test and handover routes', async () => {
    expect([...checked].sort()).toEqual([...emergencyTeamOperations].sort());
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    await http.get('/swagger').expect(404);
    await http.get('/api/docs').expect(404);
    await http.get('/api/v1/hospitals/workflow/contract-probe').expect(404);
    await http
      .get(emergencyTeamPath + '/cases/' + randomUUID() + '/handover')
      .expect(404);
    await expect(
      runtime.query('SELECT * FROM hospitalflow_emergency.room_reservations'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_emergency.receiving_room_occupied(NULL,NULL)',
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
