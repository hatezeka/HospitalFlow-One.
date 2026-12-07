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
import { emergencyHandoverOperations } from '../support/emergency-handover-operations.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  emergencyHandoverMigration,
  emergencyTeamMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = CleaningActor;
type Keys = Record<string, string>;
type Options = { body?: object; key?: string; query?: Record<string, string> };
type Unit = {
  hospital: string;
  department: string;
  admin: Actor;
  floorId: string;
  preparationId: string;
};
type Trip = {
  caseId: string;
  missionId: string;
  shiftId: string;
  vehicleId: string;
  destinationId: string;
  incomingId: string;
  sourceEncounterId: string;
  unit: Unit;
  lead: Actor;
  driver: Actor;
};
type Assigned = Trip & { doctor: Actor; nurse: Actor; roomId: string };

const runtimeArtifact = process.env.HOSPITALFLOW_P1302_RUNTIME_ARTIFACT;
const incomingRoute = '/cases/{incomingId}';
const handoverRoute = incomingRoute + '/handover';
const missionRoute = '/missions/{missionId}';
const dispatchMission = '/cases/{caseId}' + missionRoute;
const id = (res: Response) => (res.body as { data: { id: string } }).data.id;
const errorCode = (res: Response) =>
  (res.body as { error: { code: string } }).error.code;
const cursor = (res: Response) =>
  (res.body as { meta: { pagination: { nextCursor: string | null } } }).meta
    .pagination.nextCursor;

async function migrationHistory(owner: Client) {
  return (
    await owner.query<{ migration_name: string; checksum: string }>(`
    SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
  `)
  ).rows;
}

describe('P13.02 receiving handover through synthetic HTTPS and PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let previous: Awaited<ReturnType<typeof migrationHistory>>;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let http: ReturnType<typeof request>;
  let verify: ReturnType<typeof createResponseValidator>;
  let dispatcher: Actor;
  let sourceUnit: Unit;
  let receivingUnit: Unit;
  let typeId: string;
  let requirementId: string;
  let serial = 0;
  const exercised = new Set<string>();
  const code = (name: string) => 'P1302-' + name + '-' + ++serial;

  async function scalar<T>(sql: string, values: unknown[] = []) {
    const {
      rows: [row],
    } = await owner.query<{ value: T }>(sql, values);
    return row.value;
  }

  function call(
    method: 'get' | 'post',
    prefix: string,
    template: string,
    keys: Keys,
    actor: Actor,
    hospital: string,
    { body, key, query }: Options = {},
  ) {
    const operation = method.toUpperCase() + ' ' + prefix + template;
    const path = template.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = keys[name];
      if (!value) throw new Error('Missing synthetic path parameter ' + name);
      return value;
    });
    const requestId = randomUUID();
    const response = http[method](prefix + path)
      .auth(auth.token(actor.subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospital)
      .set('X-Request-Id', requestId)
      .expect('X-Request-Id', requestId)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, body: payload, headers }: Response) => {
        verify({
          method: method.toUpperCase(),
          path: prefix + template,
          status,
          body: payload,
          headers,
        });
        if (status < 300 && emergencyHandoverOperations.has(operation))
          exercised.add(operation);
      });
    if (method === 'post')
      response.set('Idempotency-Key', key ?? randomUUID()).send(body ?? {});
    if (query) response.query(query);
    return response;
  }

  const dispatch = (
    method: 'get' | 'post',
    template: string,
    keys: Keys = {},
    options?: Options,
  ) =>
    call(
      method,
      dispatchPath,
      template,
      keys,
      dispatcher,
      data.hospital,
      options,
    );
  const ambulance = (
    method: 'get' | 'post',
    template: string,
    keys: Keys,
    actor: Actor,
    options?: Options,
  ) =>
    call(method, ambulancePath, template, keys, actor, data.hospital, options);
  const receiving = (
    method: 'get' | 'post',
    template: string,
    keys: Keys,
    actor: Actor,
    unit: Unit,
    options?: Options,
  ) =>
    call(
      method,
      emergencyTeamPath,
      template,
      keys,
      actor,
      unit.hospital,
      options,
    );

  async function configureUnit(hospital: string): Promise<Unit> {
    const department = await scalar<string>(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id AS value",
      [hospital, code('DEPT')],
    );
    const building = await scalar<string>(
      "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id AS value",
      [hospital, code('BUILDING')],
    );
    const floorId = await scalar<string>(
      "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id AS value",
      [hospital, building],
    );
    const admin = await data.actor(['HOSPITAL_ADMIN'], undefined, hospital);
    const context = { hospital, department, admin, floorId };
    await call('post', emergencyTeamPath, '/unit', {}, admin, hospital, {
      body: {
        departmentId: department,
        roomType: 'EMERGENCY_TREATMENT',
        specialistRequired: false,
      },
    }).expect(200);
    const preparationId = id(
      await call(
        'post',
        emergencyTeamPath,
        '/preparation-definitions',
        {},
        admin,
        hospital,
        {
          body: { code: code('PREP'), kind: 'ROOM', mandatory: true },
        },
      ).expect(200),
    );
    return { ...context, preparationId };
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p1302_handover_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const staged = await fixture.stageMigrations('emergency-team');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', staged]);
    previous = await migrationHistory(owner);
    data = await seedCleaningData(owner, runtime);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    dispatcher = await data.actor(['EMERGENCY_DISPATCHER'], data.department);
    auth = await startTlsSyntheticAuthProvider();

    let document: OpenApiDocument;
    if (runtimeArtifact) {
      production = await startCompiledApiRuntime(
        'p1302',
        runtimeArtifact,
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
            TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
            DATABASE_POOL_MAX: '5',
            ...auth.config,
          }),
        })
        .compile();
      app = await startApiTestApp(testing);
      http = request(app.app.getHttpServer());
      document = buildOpenApiDocument(app.app);
    }
    verify = createResponseValidator(document);
    sourceUnit = await configureUnit(data.hospital);
    receivingUnit = await configureUnit(data.foreignHospital);
    typeId = id(
      await ambulance('post', '/fleet-types', {}, data.auditor, {
        body: { code: code('FLEET'), label: 'Synthetic fleet' },
      }).expect(200),
    );
    requirementId = id(
      await ambulance(
        'post',
        '/fleet-types/{typeId}/requirements',
        { typeId },
        data.auditor,
        {
          body: {
            code: code('CHECK'),
            label: 'Synthetic inspection item',
            mandatory: true,
          },
        },
      ).expect(200),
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

  function step(
    trip: Pick<Trip, 'missionId'>,
    suffix: string,
    actor: Actor,
    body: object,
    status = 200,
    key?: string,
  ) {
    return ambulance(
      'post',
      missionRoute + suffix,
      { missionId: trip.missionId },
      actor,
      { body, key },
    ).expect(status);
  }

  async function select(trip: Pick<Trip, 'missionId' | 'lead'>, unit: Unit) {
    return id(
      await step(trip, '/destination', trip.lead, {
        receivingHospitalId: unit.hospital,
        version: await missionVersion(trip.missionId),
      }),
    );
  }

  async function offer(
    trip: Pick<Trip, 'caseId' | 'missionId'>,
    destinationId: string,
  ) {
    const { caseId, missionId } = trip;
    return id(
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

  async function launch(
    unit = receivingUnit,
    patientId: string | null = null,
  ): Promise<Trip> {
    const post = (
      route: string,
      body: object,
      keys: Keys = {},
      actor = data.auditor,
    ) => ambulance('post', route, keys, actor, { body }).expect(200);
    const lead = await data.actor(
      patientId ? ['PARAMEDIC', 'DOCTOR'] : ['PARAMEDIC'],
      data.department,
    );
    if (patientId)
      await owner.query(
        `
      INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind)
      SELECT hospital_id,id,$2,'PHYSICIAN' FROM hospitalflow_care.encounters
      WHERE hospital_id=$1 AND id=$3 AND patient_id=$4
    `,
        [data.hospital, lead.staffId, data.patient.encounterId, patientId],
      );
    const driver = await data.actor(['AMBULANCE_DRIVER'], data.department);
    const vehicleId = id(
      await post('/vehicles', {
        typeId,
        code: code('VEHICLE'),
        label: 'Synthetic vehicle',
      }),
    );
    const crewId = id(
      await post('/crews', { code: code('CREW'), label: 'Synthetic crew' }),
    );
    for (const [actor, duty, isLead] of [
      [driver, 'DRIVER', false],
      [lead, 'CLINICIAN', true],
    ] as const)
      await post(
        '/crews/{crewId}/members',
        { action: 'ASSIGN', staffId: actor.staffId, duty, lead: isLead },
        { crewId },
      );
    const shiftId = id(
      await post('/shifts', { crewId, vehicleId, version: 0 }, {}, lead),
    );
    await post(
      '/shifts/{shiftId}/inspections',
      {
        version: 1,
        cleaned: true,
        restocked: true,
        checks: { [requirementId]: 'PASS' },
      },
      { shiftId },
      driver,
    );
    await post(
      '/shifts/{shiftId}/readiness',
      { version: 2 },
      { shiftId },
      lead,
    );
    const caseId = id(
      await dispatch(
        'post',
        '/cases',
        {},
        { body: { reference: code('CASE') } },
      ).expect(201),
    );
    const missionId = id(
      await dispatch(
        'post',
        '/cases/{caseId}/missions',
        { caseId },
        {
          body: { caseVersion: 0, shiftId, reference: code('MISSION') },
        },
      ).expect(201),
    );
    const trip = { caseId, missionId, lead, driver, shiftId, vehicleId };
    await step(trip, '/accept', lead, { version: 0 });
    await step(trip, '/depart', driver, { version: 1 });
    await step(trip, '/scene/arrive', driver, { version: 2 });
    const sourceEncounterId = id(
      await step(trip, '/patient-encounter', lead, { version: 3, patientId }),
    );
    const destinationId = await select(trip, unit);
    const incomingId = await offer(trip, destinationId);
    await step(trip, '/pickup', lead, {
      version: await missionVersion(missionId),
    });
    await step(trip, '/transport/start', driver, {
      version: await missionVersion(missionId),
    });
    return { ...trip, unit, destinationId, incomingId, sourceEncounterId };
  }

  async function team(
    unit: Unit,
    members: readonly (readonly [Actor, 'PHYSICIAN' | 'NURSE'])[],
  ) {
    const { admin } = unit;
    const teamId = id(
      await receiving('post', '/teams', {}, admin, unit, {
        body: { code: code('TEAM') },
      }).expect(200),
    );
    for (const [actor, duty] of members) {
      await receiving(
        'post',
        '/teams/{teamId}/members',
        { teamId },
        admin,
        unit,
        {
          body: {
            action: 'ADD',
            staffId: actor.staffId,
            duty,
            required: true,
          },
        },
      ).expect(200);
      await receiving('post', '/availability', {}, actor, unit, {
        body: {
          availableUntil: new Date(Date.now() + 3_600_000).toISOString(),
        },
      }).expect(200);
    }
    return teamId;
  }

  async function teamCommand(
    trip: Trip,
    suffix: string,
    actor: Actor,
    rest: object = {},
    keys: Keys = {},
    status = 200,
  ) {
    return receiving(
      'post',
      incomingRoute + suffix,
      { incomingId: trip.incomingId, ...keys },
      actor,
      trip.unit,
      {
        body: { version: await incomingVersion(trip.incomingId), ...rest },
      },
    ).expect(status);
  }

  async function assign(trip: Trip): Promise<Assigned> {
    const { unit } = trip;
    const doctor = await data.actor(
      ['EMERGENCY_DOCTOR'],
      unit.department,
      unit.hospital,
    );
    const nurse = await data.actor(
      ['EMERGENCY_NURSE'],
      unit.department,
      unit.hospital,
    );
    await teamCommand(trip, '/offer-response', doctor, {
      decision: 'ACKNOWLEDGE',
    });
    const teamId = await team(unit, [
      [doctor, 'PHYSICIAN'],
      [nurse, 'NURSE'],
    ]);
    await teamCommand(trip, '/team-assignments', doctor, { teamId });
    await teamCommand(trip, '/team-acknowledgements', doctor);
    await teamCommand(trip, '/team-acknowledgements', nurse);
    const roomId = await scalar<string>(
      "INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,'EMERGENCY_TREATMENT') RETURNING id AS value",
      [unit.hospital, unit.floorId, code('ROOM')],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
      [unit.hospital, roomId, unit.department],
    );
    await teamCommand(trip, '/room-reservations', doctor, { roomId });
    const preparationId = id(
      await teamCommand(trip, '/preparations', doctor, {
        definitionId: unit.preparationId,
        staffId: nurse.staffId,
      }),
    );
    await teamCommand(
      trip,
      '/preparations/{preparationId}/evidence',
      nurse,
      { result: 'PASS' },
      { preparationId },
    );
    await teamCommand(trip, '/readiness', doctor);
    return { ...trip, doctor, nurse, roomId };
  }

  async function submit(trip: Assigned, observe = true) {
    const { missionId, destinationId, doctor, driver, lead } = trip;
    await step(trip, '/destination/arrive', driver, {
      destinationSelectionId: destinationId,
      version: await missionVersion(missionId),
    });
    if (observe)
      await teamCommand(trip, '/arrivals', doctor, { observation: 'OBSERVED' });
    const handoverId = id(
      await step(trip, '/handover/prepare', lead, {
        version: await missionVersion(missionId),
      }),
    );
    await step(trip, '/handover/submit', lead, {
      handoverId,
      version: await missionVersion(missionId),
    });
    return handoverId;
  }

  function handover(
    method: 'get' | 'post',
    trip: Assigned,
    suffix: string,
    options?: Options,
    actor = trip.doctor,
    unit = trip.unit,
  ) {
    return receiving(
      method,
      handoverRoute + suffix,
      { incomingId: trip.incomingId },
      actor,
      unit,
      options,
    );
  }
  async function review(
    trip: Assigned,
    handoverVersion = 1,
    details: object = { action: 'REVIEWED' },
    actor = trip.doctor,
    opts: Options = {},
    status = 200,
  ) {
    return handover(
      'post',
      trip,
      '/reviews',
      {
        ...opts,
        body: {
          handoverVersion,
          version: await incomingVersion(trip.incomingId),
          ...details,
          ...opts.body,
        },
      },
      actor,
    ).expect(status);
  }
  async function accept(
    trip: Assigned,
    handoverVersion = 1,
    status = 200,
    opts: Options = {},
    actor = trip.doctor,
  ) {
    return handover(
      'post',
      trip,
      '/acceptance',
      {
        ...opts,
        body: {
          handoverVersion,
          version: await incomingVersion(trip.incomingId),
          ...opts.body,
        },
      },
      actor,
    ).expect(status);
  }
  const linked = (trip: Trip) => ({
    caseId: trip.caseId,
    missionId: trip.missionId,
  });
  const transport = (trip: Trip) =>
    ambulance(
      'get',
      missionRoute + '/transport',
      { missionId: trip.missionId },
      trip.lead,
    ).expect(200);
  const readTransfer = (trip: Assigned, status = 200, actor = trip.doctor) =>
    handover('get', trip, '/transfer', {}, actor).expect(status);

  it('deploys migration 33 over populated P13.01, preserves all historical bytes and repeats deployment', async () => {
    const applied = await migrationHistory(owner);
    expect(previous).toHaveLength(32);
    expect(previous[31]).toEqual({
      migration_name: emergencyTeamMigration,
      checksum:
        'a8abb58077bf9fd4d016308ac1a38d7af49476969d3a7366dd98220cd9906402',
    });
    expect(applied).toHaveLength(42);
    expect(applied.slice(0, 32)).toEqual(previous);
    expect(applied[32].migration_name).toBe(emergencyHandoverMigration);
    for (const row of applied) {
      const bytes = await readFile(
        'prisma/migrations/' + row.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        row.checksum,
      );
    }
    expect(
      await scalar<boolean>(
        'SELECT EXISTS(SELECT 1 FROM hospitalflow_cleaning.request_details WHERE request_id=$1) AS value',
        [data.historicRequestId],
      ),
    ).toBe(true);
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(await migrationHistory(owner)).toEqual(applied);
  });

  it('A — carries P12 intake, P11 transport and P13.01 readiness through the receiving inbox to independent handover', async () => {
    const trip = await assign(await launch());
    const {
      incomingId,
      caseId,
      missionId,
      destinationId,
      unit,
      doctor,
      nurse,
    } = trip;
    const inbox = (actor: Actor) =>
      receiving('get', '/handovers', {}, actor, unit).expect(200);
    expect((await inbox(doctor)).body).toMatchObject({ data: [] });
    await handover('get', trip, '/evidence').expect(404);
    const assessment = (
      occurredAt: string,
      supersedesId: string | null,
      status = 200,
    ) =>
      missionVersion(missionId).then((version) =>
        step(
          trip,
          '/prehospital-evidence/assessments',
          trip.lead,
          { occurredAt, supersedesId, retracted: false, version },
          status,
        ),
      );
    const previousAt = new Date().toISOString();
    const assessmentId = id(await assessment(previousAt, null));
    const correctedAt = new Date().toISOString();
    expect(correctedAt).not.toBe(previousAt);
    await assessment(correctedAt, assessmentId);
    const handoverId = await submit(trip);
    await assessment(new Date().toISOString(), assessmentId, 409);
    const localVersion = await incomingVersion(incomingId);
    expect((await inbox(doctor)).body).toMatchObject({
      data: [
        {
          incomingId,
          caseId,
          missionId,
          destinationId,
          handoverId,
          hospitalId: unit.hospital,
          senderHospitalId: data.hospital,
          version: localVersion,
          handoverVersion: 1,
          clarificationRequired: false,
          submittedAt: expect.stringMatching(/\.\d{3}Z$/),
        },
      ],
    });
    expect((await inbox(nurse)).body).toMatchObject({ data: [{ incomingId }] });
    const view = await handover('get', trip, '/evidence').expect(200);
    expect(view.body).toMatchObject({
      data: {
        incomingId,
        caseId,
        missionId,
        destinationId,
        handoverId,
        ready: true,
        effectiveReview: null,
        latestArrival: {
          observation: 'OBSERVED',
          staffId: doctor.staffId,
          readyAtObservation: true,
        },
        careEvidence: [{ kind: 'ASSESSMENT', occurredAt: correctedAt }],
      },
    });
    expect((await transport(trip)).body).toMatchObject({
      data: { status: 'HANDOVER_PENDING', custody: 'IN_AMBULANCE_CUSTODY' },
    });
    await readTransfer(trip, 404);
    await accept(trip, 1, 409);
    await review(trip, 1, { action: 'REVIEWED' }, nurse);
    await accept(trip, 1, 403, {}, nurse);
    await accept(trip, 1, 409);
    const reviewId = id(await review(trip));
    expect(
      (await handover('get', trip, '/evidence').expect(200)).body,
    ).toMatchObject({
      data: {
        effectiveReview: {
          reviewId,
          reviewerStaffId: doctor.staffId,
          handoverVersion: 1,
          action: 'REVIEWED',
          reason: null,
        },
      },
    });
    const transferId = id(await accept(trip));
    expect((await readTransfer(trip)).body).toMatchObject({
      data: { transferId, encounterId: expect.any(String) },
    });
    expect((await inbox(doctor)).body).toMatchObject({ data: [] });
    await handover('get', trip, '/evidence').expect(404);
    expect(
      (await dispatch('get', dispatchMission, linked(trip)).expect(200)).body,
    ).toMatchObject({
      data: {
        status: 'HANDOVER_PENDING',
        custody: 'TRANSFERRED',
        transferredAt: expect.any(String),
      },
    });
    expect(
      (await handover('get', trip, '/reviews').expect(200)).body,
    ).toMatchObject({
      data: [
        { reviewId, action: 'REVIEWED', reviewerStaffId: doctor.staffId },
        { action: 'REVIEWED', reviewerStaffId: nurse.staffId },
      ],
    });
    await handover('get', trip, '/reviews', {}, nurse).expect(404);
  });

  it('B — preserves review and clarification revisions and refuses missing arrival or obsolete or unresolved evidence', async () => {
    const trip = await assign(await launch());
    await submit(trip, false);
    await review(trip);
    await accept(trip, 1, 409);
    expect(
      (await handover('get', trip, '/evidence').expect(200)).body,
    ).toMatchObject({
      data: { ready: true, latestArrival: null },
    });
    await teamCommand(trip, '/arrivals', trip.doctor, {
      observation: 'OBSERVED',
    });
    await review(trip, 1, {
      action: 'DEFERRED',
      reason: 'RECIPIENT_UNAVAILABLE',
    });
    await accept(trip, 1, 409);
    const requestId = id(
      await review(trip, 1, {
        action: 'CLARIFICATION_REQUIRED',
        reason: 'EVIDENCE_INCONSISTENT',
      }),
    );
    await review(trip);
    await accept(trip, 1, 409);
    const reply = (
      handoverVersion: number,
      incomingVersion: number,
      answer: string,
      status = 200,
    ) =>
      step(
        trip,
        '/handover/clarifications',
        trip.lead,
        { handoverVersion, incomingVersion, answer },
        status,
      );
    await reply(1, 0, 'EVIDENCE_REVIEWED', 409);
    const rev2 = id(
      await reply(
        1,
        await incomingVersion(trip.incomingId),
        'UNABLE_TO_CLARIFY',
      ),
    );
    await review(
      trip,
      1,
      {},
      trip.doctor,
      { body: { action: 'REVIEWED' } },
      409,
    );
    await accept(trip, 1, 409);
    await review(trip, 2);
    await accept(trip, 2, 409);
    await review(trip, 2, {
      action: 'CLARIFICATION_REQUIRED',
      reason: 'INFORMATION_INCOMPLETE',
    });
    const rev3 = id(
      await reply(
        2,
        await incomingVersion(trip.incomingId),
        'EVIDENCE_REVIEWED',
      ),
    );
    expect(
      (await handover('get', trip, '/evidence').expect(200)).body,
    ).toMatchObject({
      data: {
        handoverVersion: 3,
        clarificationRequired: false,
        effectiveReview: null,
      },
    });
    await accept(trip, 3, 409);
    const reviewId = id(await review(trip, 3));
    const revisions = await handover('get', trip, '/revisions', {
      query: { limit: '1' },
    }).expect(200);
    expect(revisions.body).toMatchObject({
      data: [
        {
          revisionId: rev3,
          handoverVersion: 3,
          senderStaffId: trip.lead.staffId,
          answer: 'EVIDENCE_REVIEWED',
        },
      ],
    });
    const next = cursor(revisions);
    expect(next).toEqual(expect.any(String));
    expect(
      (
        await handover('get', trip, '/revisions', {
          query: { cursor: next ?? '', limit: '2' },
        }).expect(200)
      ).body,
    ).toMatchObject({
      data: [
        { revisionId: rev2, handoverVersion: 2, answer: 'UNABLE_TO_CLARIFY' },
        { handoverVersion: 1, answer: null },
      ],
    });
    expect(
      errorCode(
        await handover('get', trip, '/reviews', {
          query: { cursor: next ?? '' },
        }).expect(400),
      ),
    ).toBe('CURSOR_INVALID');
    await handover(
      'get',
      trip,
      '/revisions',
      { query: { cursor: next ?? '' } },
      trip.nurse,
    ).expect(400);
    const previous = await handover('get', trip, '/reviews').expect(200);
    expect(previous.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          reviewId: requestId,
          handoverVersion: 1,
          action: 'CLARIFICATION_REQUIRED',
        }),
        expect.objectContaining({
          reviewId,
          handoverVersion: 3,
          action: 'REVIEWED',
        }),
      ] as object[]),
    });
    await accept(trip, 3);
    expect(
      (await handover('get', trip, '/revisions').expect(200)).body,
    ).toMatchObject({
      data: [
        { handoverVersion: 3 },
        { handoverVersion: 2 },
        { handoverVersion: 1 },
      ],
    });
  });

  const identityReceipt = (transferId: string) =>
    scalar<
      {
        sourcePatientId: string;
        receivingPatientId: string;
        encounterId: string;
        receivingHospitalId: string;
      } & Record<string, unknown>
    >(
      `
    SELECT jsonb_build_object('sourcePatientId',t.source_patient_id,'receivingPatientId',t.patient_id,
      'encounterId',e.id,'receivingHospitalId',e.hospital_id,'encounterStatus',e.status,'encounterType',e.encounter_type,
      'identityStatus',p.identity_status,'verifiedAt',hospitalflow_ambulance.utc_text(p.verified_at),
      'registrar',e.registered_by_staff_id,
      'links',(SELECT count(*) FROM hospitalflow_care.patient_account_links a WHERE a.patient_id=t.patient_id),
      'locations',(SELECT count(*) FROM hospitalflow_care.encounter_locations l WHERE l.encounter_id=e.id)) AS value
    FROM hospitalflow_emergency.responsibility_transfers t
    JOIN hospitalflow_care.encounters e ON e.hospital_id=t.hospital_id AND e.id=t.encounter_id
    JOIN hospitalflow_care.patients p ON p.hospital_id=t.hospital_id AND p.id=t.patient_id
    WHERE t.id=$1
  `,
      [transferId],
    );

  it('C — reuses the authorized existing patient identity for a same-hospital transfer and registers a new Care encounter', async () => {
    const patientId = data.patient.patientId;
    const trip = await assign(await launch(sourceUnit, patientId));
    await submit(trip);
    await review(trip);
    const count = () =>
      scalar<number>(
        'SELECT count(*)::int AS value FROM hospitalflow_care.patients WHERE hospital_id=$1',
        [sourceUnit.hospital],
      );
    const before = await count();
    const transferId = id(await accept(trip));
    const receipt = await identityReceipt(transferId);
    expect(receipt).toMatchObject({
      sourcePatientId: patientId,
      receivingPatientId: patientId,
      receivingHospitalId: sourceUnit.hospital,
      encounterStatus: 'REGISTERED',
      encounterType: 'EMERGENCY',
      identityStatus: 'VERIFIED',
      registrar: trip.doctor.staffId,
      locations: 0,
    });
    expect(receipt.encounterId).not.toBe(data.patient.encounterId);
    expect(await count()).toBe(before);
    expect((await readTransfer(trip)).body).toMatchObject({
      data: {
        transferId,
        patientId,
        encounterId: receipt.encounterId,
      },
    });
  });

  it('D — creates only a local temporary identity across hospitals and discloses only the accepting doctor’s receipt', async () => {
    const trip = await assign(await launch());
    await submit(trip);
    const before = await handover('get', trip, '/evidence').expect(200);
    await review(trip);
    const transferId = id(await accept(trip));
    const receipt = await identityReceipt(transferId);
    expect(receipt).toMatchObject({
      receivingHospitalId: receivingUnit.hospital,
      identityStatus: 'TEMPORARY',
      verifiedAt: null,
      encounterStatus: 'REGISTERED',
      encounterType: 'EMERGENCY',
      registrar: trip.doctor.staffId,
      links: 0,
      locations: 0,
    });
    expect(receipt.sourcePatientId).not.toBe(receipt.receivingPatientId);
    expect((await readTransfer(trip)).body).toMatchObject({
      data: {
        transferId,
        patientId: receipt.receivingPatientId,
        encounterId: receipt.encounterId,
      },
    });
    expect(JSON.stringify(before.body)).not.toContain(receipt.sourcePatientId);
    expect(JSON.stringify(before.body)).not.toContain(trip.sourceEncounterId);
    const other = await data.actor(
      ['EMERGENCY_DOCTOR'],
      trip.unit.department,
      trip.unit.hospital,
    );
    await readTransfer(trip, 404, other);
    const foreign = await data.actor(
      ['EMERGENCY_DOCTOR'],
      sourceUnit.department,
      sourceUnit.hospital,
    );
    await handover('get', trip, '/transfer', {}, foreign, sourceUnit).expect(
      404,
    );
  });

  it('E — serializes competing accepts and shares only a single transfer, encounter, audit pair and outbox pair', async () => {
    const trip = await assign(await launch());
    await submit(trip);
    await review(trip);
    const body = {
      handoverVersion: 1,
      version: await incomingVersion(trip.incomingId),
    };
    const a = { body, key: randomUUID() };
    const b = { body, key: randomUUID() };
    const attempts = await Promise.all([
      handover('post', trip, '/acceptance', a),
      handover('post', trip, '/acceptance', b),
    ]);
    expect(attempts.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      200, 409,
    ]);
    const won = attempts[0].status === 200 ? 0 : 1;
    const transferId = id(attempts[won]);
    expect(errorCode(attempts[1 - won])).toBe('EXPECTED_VERSION_CONFLICT');
    const duplicate = await handover(
      'post',
      trip,
      '/acceptance',
      won === 0 ? a : b,
    ).expect(200);
    expect(id(duplicate)).toBe(transferId);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [trip.doctor.membershipId],
    );
    try {
      await handover('post', trip, '/acceptance', won === 0 ? a : b).expect(403);
      await readTransfer(trip, 403);
    } finally {
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='ACTIVE' WHERE id=$1",
        [trip.doctor.membershipId],
      );
    }
    expect(
      await scalar<object>(
        `
      SELECT jsonb_build_object('transfers',(SELECT count(*) FROM hospitalflow_emergency.responsibility_transfers WHERE incoming_id=$1),
          'encounters',(SELECT count(DISTINCT t.encounter_id) FROM hospitalflow_emergency.responsibility_transfers t
              JOIN hospitalflow_care.encounters e ON e.id=t.encounter_id WHERE t.incoming_id=$1),
          'accepted',count(*) FILTER (WHERE e.event_type='emergency.handover.accepted'),
          'transferred',count(*) FILTER (WHERE e.event_type='emergency.responsibility.transferred'),
          'outbox',count(o.event_id),
          'claims',(SELECT count(*) FROM hospitalflow_workflow.idempotency r WHERE r.operation='em_transfer' AND r.key=ANY($3::uuid[]))) AS value
      FROM hospitalflow_workflow.workflow_events e
      LEFT JOIN hospitalflow_workflow.outbox o ON o.event_id=e.id WHERE e.resource_id=$2
    `,
        [trip.incomingId, transferId, [a.key, b.key]],
      ),
    ).toEqual({
      transfers: 1,
      encounters: 1,
      accepted: 1,
      transferred: 2,
      outbox: 3,
      claims: 1,
    });
  });

  it('F — rolls back transfer, patient, encounter, audit, outbox and the claim after a deferred commit rejection', async () => {
    const trip = await assign(await launch());
    await submit(trip);
    await review(trip);
    const key = randomUUID();
    const options = {
      key,
      body: {
        handoverVersion: 1,
        version: await incomingVersion(trip.incomingId),
      },
    };
    const snapshot = () =>
      scalar<object>(
        `
      SELECT jsonb_build_object(
        'incoming',(SELECT to_jsonb(i) FROM hospitalflow_emergency.incoming_cases i WHERE id=$1),
        'reviews',(SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM hospitalflow_emergency.handover_reviews r WHERE incoming_id=$1),
        'versions',(SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM hospitalflow_emergency.handover_versions v WHERE incoming_id=$1),
        'transfers',(SELECT count(*) FROM hospitalflow_emergency.responsibility_transfers WHERE incoming_id=$1),
        'patients',(SELECT count(*) FROM hospitalflow_care.patients WHERE hospital_id=$2),
        'encounters',(SELECT count(*) FROM hospitalflow_care.encounters WHERE hospital_id=$2),
        'audit',(SELECT count(*) FROM hospitalflow_workflow.workflow_events WHERE details->>'missionId'=$3),
        'outbox',(SELECT count(*) FROM hospitalflow_workflow.outbox o
                  JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id WHERE e.details->>'missionId'=$3),
        'claim',(SELECT count(*) FROM hospitalflow_workflow.idempotency WHERE operation='em_transfer' AND key=$4)
      ) AS value
    `,
        [trip.incomingId, trip.unit.hospital, trip.missionId, key],
      );
    const before = await snapshot();
    await owner.query(`
      CREATE FUNCTION hospitalflow_emergency.test_p1302_transfer_commit_failure() RETURNS trigger
      LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
      BEGIN
        RAISE EXCEPTION 'Synthetic deferred transfer test failure.' USING ERRCODE='23514';
      END;
      $$;
      CREATE CONSTRAINT TRIGGER test_p1302_transfer_commit_failure
      AFTER INSERT ON hospitalflow_emergency.responsibility_transfers DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION hospitalflow_emergency.test_p1302_transfer_commit_failure();
    `);
    try {
      const denied = await handover(
        'post',
        trip,
        '/acceptance',
        options,
      ).expect(500);
      expect(errorCode(denied)).toBe('HOSPITAL_TRANSACTION_FAILED');
      expect(JSON.stringify(denied.body)).not.toContain(
        'Synthetic deferred transfer test failure',
      );
      expect(await snapshot()).toEqual(before);
      await readTransfer(trip, 404);
      expect((await transport(trip)).body).toMatchObject({
        data: { custody: 'IN_AMBULANCE_CUSTODY', status: 'HANDOVER_PENDING' },
      });
    } finally {
      await owner.query(`
        DROP TRIGGER test_p1302_transfer_commit_failure ON hospitalflow_emergency.responsibility_transfers;
        DROP FUNCTION hospitalflow_emergency.test_p1302_transfer_commit_failure();
      `);
    }
    const transferId = id(
      await handover('post', trip, '/acceptance', options).expect(200),
    );
    expect((await readTransfer(trip)).body).toMatchObject({
      data: { transferId },
    });
  });

  it('G — revalidates destination, current assignment and membership during reads, commands and replay', async () => {
    const old = await assign(await launch());
    const nextDestinationId = await select(old, sourceUnit);
    const nextIncomingId = await offer(old, nextDestinationId);
    await handover('get', old, '/evidence').expect(404);
    await handover('get', old, '/reviews').expect(404);
    await accept(old, 1, 404);
    expect(
      await scalar<string>(
        'SELECT status AS value FROM hospitalflow_emergency.incoming_cases WHERE id=$1',
        [old.incomingId],
      ),
    ).toBe('SUPERSEDED');
    const trip = await assign({
      ...old,
      unit: sourceUnit,
      destinationId: nextDestinationId,
      incomingId: nextIncomingId,
    });
    await submit(trip);
    await handover(
      'get',
      trip,
      '/evidence',
      {},
      old.doctor,
      receivingUnit,
    ).expect(404);
    const options = {
      key: randomUUID(),
      body: {
        version: await incomingVersion(trip.incomingId),
        handoverVersion: 1,
        action: 'REVIEWED',
      },
    };
    const first = id(
      await handover('post', trip, '/reviews', options).expect(200),
    );
    expect(
      id(await handover('post', trip, '/reviews', options).expect(200)),
    ).toBe(first);
    const changed = await handover('post', trip, '/reviews', {
      key: options.key,
      body: {
        ...options.body,
        action: 'DEFERRED',
        reason: 'RECIPIENT_UNAVAILABLE',
      },
    }).expect(409);
    expect(errorCode(changed)).toBe('IDEMPOTENCY_CONFLICT');
    const replacement = await data.actor(
      ['EMERGENCY_DOCTOR'],
      trip.unit.department,
      trip.unit.hospital,
    );
    const teamId = await team(trip.unit, [[replacement, 'PHYSICIAN']]);
    await teamCommand(trip, '/team-assignments', trip.doctor, { teamId });
    await handover('get', trip, '/evidence').expect(404);
    await handover('post', trip, '/reviews', options).expect(404);
    await handover('get', trip, '/evidence', {}, replacement).expect(404);
    await teamCommand(trip, '/team-acknowledgements', replacement);
    await handover('get', trip, '/evidence', {}, replacement).expect(200);
    await accept(trip, 1, 409, {}, replacement);
    const reauthor = {
      key: randomUUID(),
      body: {
        version: await incomingVersion(trip.incomingId),
        handoverVersion: 1,
        action: 'REVIEWED',
      },
    };
    await handover('post', trip, '/reviews', reauthor, replacement).expect(200);
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [replacement.membershipId],
    );
    try {
      await handover('get', trip, '/revisions', {}, replacement).expect(403);
      await handover('post', trip, '/reviews', reauthor, replacement).expect(
        403,
      );
      await accept(trip, 1, 403, {}, replacement);
    } finally {
      await owner.query(
        "UPDATE hospitalflow_iam.hospital_memberships SET status='ACTIVE' WHERE id=$1",
        [replacement.membershipId],
      );
    }
    await dispatch(
      'post',
      dispatchMission + '/sharing/{grantId}/revoke',
      { ...linked(trip), grantId: trip.incomingId },
      { body: { version: await incomingVersion(trip.incomingId) } },
    ).expect(200);
    await handover('get', trip, '/evidence', {}, replacement).expect(404);
    await handover('post', trip, '/reviews', reauthor, replacement).expect(404);
    expect((await transport(trip)).body).toMatchObject({
      data: { custody: 'IN_AMBULANCE_CUSTODY' },
    });
  });

  it('H — completes the mission only after transfer and resolved support and closes the case independently of recovery', async () => {
    const trip = await assign(await launch());
    const { caseId, missionId, shiftId, vehicleId } = trip;
    const supportRequestId = id(
      await step(trip, '/support', trip.driver, {
        kind: 'RECEIVING_COORDINATION',
        version: await missionVersion(missionId),
      }),
    );
    await submit(trip);
    await review(trip);
    const complete = async (status = 200) =>
      step(
        trip,
        '/complete',
        trip.lead,
        { version: await missionVersion(missionId) },
        status,
      );
    const close = async (status = 200) =>
      dispatch(
        'post',
        '/cases/{caseId}/close',
        { caseId },
        {
          body: {
            version: await caseVersion(caseId),
            outcome: 'COORDINATION_FINISHED',
          },
        },
      ).expect(status);
    const vehicleVersion = () =>
      scalar<number>(
        'SELECT version AS value FROM hospitalflow_ambulance.vehicles WHERE id=$1',
        [vehicleId],
      );
    const recovery = () =>
      ambulance(
        'get',
        '/shifts/{shiftId}/recovery',
        { shiftId },
        trip.lead,
      ).expect(200);
    await complete(409);
    await close(409);
    await accept(trip);
    await complete(409);
    await close(409);
    await ambulance(
      'post',
      '/support-requests/{supportRequestId}/withdraw',
      { supportRequestId },
      trip.driver,
      {
        body: { version: await missionVersion(missionId) },
      },
    ).expect(200);
    await complete();
    expect((await transport(trip)).body).toMatchObject({
      data: {
        status: 'COMPLETED',
        custody: 'TRANSFERRED',
        openSupportRequests: 0,
      },
    });
    expect(
      await scalar<string>(
        'SELECT status AS value FROM hospitalflow_emergency.cases WHERE id=$1',
        [caseId],
      ),
    ).toBe('COORDINATING');
    expect((await recovery()).body).toMatchObject({
      data: {
        vehicleId,
        recoveryRequired: true,
        readyForConfirmation: false,
      },
    });
    await close();
    expect((await recovery()).body).toMatchObject({
      data: { recoveryRequired: true, readyForConfirmation: false },
    });
    const confirm = async (status = 200) =>
      ambulance(
        'post',
        '/shifts/{shiftId}/recovery/confirm',
        { shiftId },
        trip.lead,
        {
          body: { version: await vehicleVersion() },
        },
      ).expect(status);
    await confirm(409);
    await ambulance(
      'post',
      '/shifts/{shiftId}/recovery/inspections',
      { shiftId },
      trip.driver,
      {
        body: {
          version: await vehicleVersion(),
          cleaned: true,
          restocked: true,
          checks: { [requirementId]: 'PASS' },
        },
      },
    ).expect(200);
    await confirm();
    expect(
      await scalar<string>(
        'SELECT availability AS value FROM hospitalflow_ambulance.vehicles WHERE id=$1',
        [vehicleId],
      ),
    ).toBe('AVAILABLE');
    expect(
      await scalar<string>(
        'SELECT status AS value FROM hospitalflow_emergency.cases WHERE id=$1',
        [caseId],
      ),
    ).toBe('CLOSED');
    await readTransfer(trip);
  });

  it('exercises every P13.02 production operation and excludes test and public Swagger routes', async () => {
    expect([...exercised].sort()).toEqual(
      [...emergencyHandoverOperations].sort(),
    );
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    await http.get('/swagger').expect(404);
    await http.get('/api/docs').expect(404);
    await http.get('/api/v1/hospitals/workflow/contract-probe').expect(404);
    await expect(
      runtime.query('SELECT * FROM hospitalflow_emergency.handover_reviews'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_emergency.receiving_handover_scope(NULL,NULL,false)',
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
