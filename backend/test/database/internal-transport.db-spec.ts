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
  type CleaningActor as Actor,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { internalTransportOperations } from '../support/internal-transport-operations.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  internalTransportContractsMigration,
  transportDestinationReservationsMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type PatientContext = {
  patientId: string;
  encounterId: string;
  encounterLocationId: string;
  bedId: string;
};
type RequestState = {
  version: number;
  planId: string;
  phase: string;
  custodyActive: boolean;
  appliedLocationId: string | null;
};
type IdEnvelope = { data: { id: string } };

const id = (response: Response) => (response.body as IdEnvelope).data.id;

describe('P14.01 Internal Transport with PostgreSQL 18 and synthetic HTTPS identity', () => {
  const runtimeArtifact = process.env.HOSPITALFLOW_P1401_RUNTIME_ARTIFACT;
  const covered = new Set<string>();
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let http: ReturnType<typeof request>;
  let verify: ReturnType<typeof createResponseValidator>;
  let h: string;
  let coordinator: Actor;
  let returnCoordinator: Actor;
  let recipient: Actor;
  let unrelatedReceiver: Actor;
  let foreign: Actor;
  let targetRoom: string;
  let emergencyRoom: string;
  let walkMode: string;
  let chairMode: string;
  let equipmentId: string;
  let existingRequest: string;
  let transportBaselineConfig: string;
  let prior: Awaited<ReturnType<typeof migrationHistory>>;
  let existingBefore: Awaited<ReturnType<typeof snapshot>>;
  let serial = 0;
  const code = () => 'P1401-' + ++serial;

  async function scalar<T>(sql: string, args: unknown[] = []) {
    return (await owner.query<{ value: T }>(sql, args)).rows[0].value;
  }

  async function native(actor: Actor, sql: string, args: unknown[]) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [actor.subject],
      );
      const result = (await runtime.query<{ id: string }>(sql, args)).rows[0]
        .id;
      await runtime.query('COMMIT');
      return result;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }

  function migrationHistory() {
    return owner
      .query<{ migration_name: string; checksum: string }>(
        `
      SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
    `,
      )
      .then(({ rows }) => rows);
  }

  function snapshot(requestId: string) {
    return scalar<{
      request: object;
      journey: object;
      locations: { id: string; bed_id: string; ended_at: string | null }[];
      steps: object[];
      events: object[];
      outbox: object[];
    }>(
      `
      SELECT jsonb_build_object(
        'request',to_jsonb(d),'journey',to_jsonb(j),
        'locations',(SELECT jsonb_agg(to_jsonb(l) ORDER BY l.started_at,l.id)
          FROM hospitalflow_care.encounter_locations l WHERE (l.hospital_id,l.encounter_id)=(d.hospital_id,d.encounter_id)),
        'steps',COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.recorded_at,s.id)
          FROM hospitalflow_transport.steps s WHERE (s.hospital_id,s.request_id)=(d.hospital_id,d.request_id)),'[]'::jsonb),
        'events',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id)
          FROM hospitalflow_workflow.workflow_events e WHERE (e.hospital_id,e.request_id)=(d.hospital_id,d.request_id)),
        'outbox',(SELECT jsonb_agg(to_jsonb(o) ORDER BY o.created_at,o.event_id)
          FROM hospitalflow_workflow.outbox o
          JOIN hospitalflow_workflow.workflow_events e ON (e.hospital_id,e.id)=(o.hospital_id,o.event_id)
          WHERE (e.hospital_id,e.request_id)=(d.hospital_id,d.request_id))
      ) AS value
      FROM hospitalflow_transport.requests d
      JOIN hospitalflow_transport.journeys j ON (j.hospital_id,j.id)=(d.hospital_id,d.journey_id)
      WHERE d.request_id=$1
    `,
      [requestId],
    );
  }

  function bed(roomId: string) {
    return scalar<string>(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id AS value',
      [h, roomId, code()],
    );
  }

  async function assignCare(person: PatientContext) {
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
      [h, person.encounterId, recipient.staffId],
    );
  }

  async function patient(): Promise<PatientContext> {
    const patientId = await scalar<string>(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',CURRENT_TIMESTAMP) RETURNING id AS value",
      [h, code()],
    );
    const encounterId = await scalar<string>(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id AS value",
      [h, patientId, data.nurse.staffId, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounterId],
    );
    const bedId = await bed(data.patient.roomId);
    const encounterLocationId = await scalar<string>(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id AS value',
      [h, encounterId, data.department, data.patient.roomId, bedId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
      [h, encounterId, data.nurse.staffId],
    );
    const person = { patientId, encounterId, encounterLocationId, bedId };
    await assignCare(person);
    return person;
  }

  const newWorker = (department = data.department) =>
    data.actor(['TRANSPORT_STAFF'], department);

  async function commissionWheelchair() {
    const asset = await native(
      data.auditor,
      `
      SELECT hospitalflow_transport.configure_equipment($1,'P1401-CHAIR','WHEELCHAIR',true,true,0,$2) AS id
    `,
      [h, randomUUID()],
    );
    const category = await scalar<string>(
      'SELECT category_id AS value FROM hospitalflow_equipment.assets WHERE id=$1',
      [asset],
    );
    const checklist = await native(
      data.auditor,
      `
      SELECT hospitalflow_equipment.publish_checklist($1,$2,$3::jsonb,0,$4) AS id
    `,
      [
        h,
        category,
        JSON.stringify([
          {
            code: 'SYNTHETIC_CHECK',
            label: 'Synthetic check',
            mandatory: true,
          },
        ]),
        randomUUID(),
      ],
    );
    const technician = await data.actor(['MAINTENANCE_STAFF'], data.department);
    await native(
      data.auditor,
      'SELECT hospitalflow_equipment.assign_steward($1,$2,$3,0,$4) AS id',
      [h, asset, data.department, randomUUID()],
    );
    const hold = await native(
      technician,
      "SELECT hospitalflow_equipment.reserve($1,$2,'INSPECTION',1,$3) AS id",
      [h, asset, randomUUID()],
    );
    const evidence = await native(
      technician,
      'SELECT hospitalflow_equipment.record_inspection($1,$2,$3,$4,$5::jsonb,2,$6) AS id',
      [
        h,
        asset,
        hold,
        checklist,
        JSON.stringify({ SYNTHETIC_CHECK: 'PASS' }),
        randomUUID(),
      ],
    );
    await native(
      technician,
      'SELECT hospitalflow_equipment.release($1,$2,$3,3,$4) AS id',
      [h, asset, hold, randomUUID()],
    );
    await native(
      data.auditor,
      'SELECT hospitalflow_equipment.restore_service($1,$2,$3,4,$4) AS id',
      [h, asset, evidence, randomUUID()],
    );
    return asset;
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p1401_transport_test');
    owner = await fixture.connect(roles.migration);
    const stage = await fixture.stageMigrations('emergency-handover');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage]);
    prior = await migrationHistory();
    runtime = await fixture.connect(roles.runtime);
    data = await seedCleaningData(owner, runtime);
    h = data.hospital;
    targetRoom = await scalar<string>(
      'SELECT room_id AS value FROM hospitalflow_cleaning.locations WHERE id=$1',
      [data.otherLocationId],
    );
    emergencyRoom = await scalar<string>(
      'SELECT room_id AS value FROM hospitalflow_cleaning.locations WHERE id=$1',
      [data.emergencyLocationId],
    );
    coordinator = await data.actor(['TRANSPORT_COORDINATOR'], data.department);
    returnCoordinator = await data.actor(
      ['TRANSPORT_COORDINATOR'],
      data.otherDepartment,
    );
    recipient = await data.actor(['NURSE'], data.otherDepartment);
    unrelatedReceiver = await data.actor(['NURSE'], data.otherDepartment);
    foreign = await data.actor(
      ['TRANSPORT_COORDINATOR'],
      undefined,
      data.foreignHospital,
    );
    walkMode = await native(
      data.auditor,
      "SELECT hospitalflow_transport.configure_mode($1,'WALKING_ASSISTANCE',true,0,$2) AS id",
      [h, randomUUID()],
    );
    chairMode = await native(
      data.auditor,
      "SELECT hospitalflow_transport.configure_mode($1,'WHEELCHAIR',true,0,$2) AS id",
      [h, randomUUID()],
    );
    equipmentId = await commissionWheelchair();
    existingRequest = await native(
      data.nurse,
      `
      SELECT hospitalflow_transport.create_request($1,$2,$3,$4,$5,NULL,$6,'TEMPORARY','EXAMINATION',NULL,$7) AS id
    `,
      [
        h,
        data.patient.patientId,
        data.patient.encounterId,
        data.patient.encounterLocationId,
        targetRoom,
        walkMode,
        randomUUID(),
      ],
    );
    existingBefore = await snapshot(existingRequest);
    transportBaselineConfig = await fixture.stageMigrations('internal-transport-contracts');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', transportBaselineConfig]);

    auth = await startTlsSyntheticAuthProvider();
    let document: OpenApiDocument;
    if (runtimeArtifact) {
      production = await startCompiledApiRuntime(
        'p1401',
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
  });

  afterAll(async () => {
    try {
      await production?.stop();
      await app?.app.close();
    } finally {
      try {
        await auth?.close();
      } finally {
        await fixture?.stop();
      }
    }
  });

  function call(
    method: 'get' | 'post',
    route: string,
    actor: Actor,
    options: {
      params?: Record<string, string>;
      body?: object;
      query?: Record<string, string>;
      key?: string;
      hospital?: string;
    } = {},
  ) {
    const path = internalTransportPath + route;
    const url = path.replace(/\{(\w+)\}/g, (_match, name: string) => {
      const value = options.params?.[name];
      if (!value) throw new Error('Missing test route parameter ' + name);
      return encodeURIComponent(value);
    });
    const correlation = randomUUID();
    const result = http[method](url)
      .auth(auth.token(actor.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? h)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect((response: Response) => {
        verify({
          method,
          path,
          status: response.status,
          headers: response.headers,
          body: response.body,
        });
        if (response.status < 300)
          covered.add(method.toUpperCase() + ' ' + route);
      });
    if (options.query) result.query(options.query);
    if (method === 'post')
      result
        .set('Idempotency-Key', options.key ?? randomUUID())
        .send(options.body ?? {});
    return result;
  }

  function withRequest(
    method: 'get' | 'post',
    requestId: string,
    suffix: string,
    actor: Actor,
    options: Parameters<typeof call>[3] = {},
  ) {
    return call(method, '/requests/{requestId}' + suffix, actor, {
      ...options,
      params: { ...options.params, requestId },
    });
  }

  function createBody(person: PatientContext, extra: object = {}) {
    return {
      patientId: person.patientId,
      encounterId: person.encounterId,
      expectedLocationId: person.encounterLocationId,
      destinationRoomId: targetRoom,
      modeId: walkMode,
      kind: 'TEMPORARY',
      purpose: 'EXAMINATION',
      ...extra,
    };
  }

  async function create(person: PatientContext, extra: object = {}) {
    const response = await call('post', '/requests', data.nurse, {
      body: createBody(person, extra),
    }).expect(201);
    expect(response.headers.location).toBe(
      internalTransportPath + '/requests/' + id(response),
    );
    return id(response);
  }

  async function state(requestId: string, actor = coordinator) {
    const response = await withRequest('get', requestId, '', actor).expect(200);
    return (response.body as { data: RequestState }).data;
  }

  async function step(
    requestId: string,
    suffix: string,
    actor: Actor,
    body: object = {},
    status = 200,
    options: Parameters<typeof call>[3] = {},
  ) {
    const { version } = await state(requestId);
    return withRequest('post', requestId, suffix, actor, {
      ...options,
      body: { version, ...body },
    }).expect(status);
  }

  async function accept(
    requestId: string,
    worker: Actor,
    dispatcher = coordinator,
  ) {
    const { version } = await state(requestId, dispatcher);
    const assignmentId = id(
      await withRequest('post', requestId, '/assignments', dispatcher, {
        body: { version, workerStaffId: worker.staffId, replace: false },
      }).expect(200),
    );
    await withRequest(
      'post',
      requestId,
      '/assignments/{assignmentId}/response',
      worker,
      {
        params: { assignmentId },
        body: {
          version: (await state(requestId, dispatcher)).version,
          decision: 'ACCEPT',
        },
      },
    ).expect(200);
    return assignmentId;
  }

  async function arrive(
    requestId: string,
    worker: Actor,
    roomId = targetRoom,
    dispatcher = coordinator,
  ) {
    const read = () => state(requestId, dispatcher);
    const planned = await read();
    await withRequest('post', requestId, '/pickup', data.nurse, {
      body: { version: planned.version, planId: planned.planId },
    }).expect(200);
    await withRequest('post', requestId, '/start', worker, {
      body: { version: (await read()).version },
    }).expect(200);
    await withRequest('post', requestId, '/arrival', worker, {
      body: { version: (await read()).version, planId: planned.planId, roomId },
    }).expect(200);
  }

  async function handover(
    requestId: string,
    worker: Actor,
    receiver = recipient,
    dispatcher = coordinator,
  ) {
    const submissionId = id(
      await withRequest('post', requestId, '/handover/submission', worker, {
        body: {
          version: (await state(requestId, dispatcher)).version,
          receivingStaffId: receiver.staffId,
        },
      }).expect(200),
    );
    await withRequest('post', requestId, '/handover/confirmation', receiver, {
      body: {
        version: (await state(requestId, dispatcher)).version,
        submissionId,
      },
    }).expect(200);
  }

  function careTransferBody(person: PatientContext, current: RequestState) {
    return {
      expectedLocationId: person.encounterLocationId,
      version: current.version,
    };
  }

  function claim(key: string) {
    return scalar<number>(
      'SELECT count(*)::int AS value FROM hospitalflow_workflow.idempotency WHERE hospital_id=$1 AND key=$2',
      [h, key],
    );
  }

  it('deploys the single additive transport migration over P13 and preserves populated history and all checksums', async () => {
    const applied = await migrationHistory();
    expect(prior).toHaveLength(33);
    expect(applied).toHaveLength(34);
    expect(applied.slice(0, 33)).toEqual(prior);
    expect(applied[33].migration_name).toBe(
      internalTransportContractsMigration,
    );
    for (const row of applied) {
      const bytes = await readFile(
        'prisma/migrations/' + row.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        row.checksum,
      );
    }
    expect(await snapshot(existingRequest)).toEqual(existingBefore);
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', transportBaselineConfig]);
    expect(await migrationHistory()).toEqual(applied);
  });

  it('A — transports a temporary patient and returns to the original occupied Care bed', async () => {
    const person = data.patient;
    const worker = await newWorker();
    const requestId = await create(person, {
      requestedAt: '2024-10-27T02:30:00+02:00',
    });
    const initial = await state(requestId);
    expect(initial).toMatchObject({
      phase: 'REQUESTED',
      priority: 'NORMAL',
      requestedAt: '2024-10-27T00:30:00.000Z',
      originalLocationId: person.encounterLocationId,
      custodyActive: false,
      patientReference: null,
    });
    const modes = await call('get', '/modes', data.auditor).expect(200);
    expect(modes.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modeId: walkMode,
          active: true,
          equipmentKind: null,
        }),
        expect.objectContaining({
          modeId: chairMode,
          active: true,
          equipmentKind: 'WHEELCHAIR',
        }),
      ]),
    );
    const workers = await withRequest(
      'get',
      requestId,
      '/workers',
      coordinator,
    ).expect(200);
    expect(workers.body.data).toContainEqual(
      expect.objectContaining({ staffId: worker.staffId, assigned: false }),
    );
    await withRequest('get', requestId, '/workers', returnCoordinator).expect(
      404,
    );
    await step(requestId, '/reschedule', coordinator, {
      destinationRoomId: targetRoom,
      requestedAt: null,
    });
    const revised = await state(requestId);
    expect(revised.planId).not.toBe(initial.planId);
    const plans = await withRequest(
      'get',
      requestId,
      '/plans',
      coordinator,
    ).expect(200);
    expect(plans.body.data).toEqual([
      expect.objectContaining({
        planId: revised.planId,
        revision: 2,
        effective: true,
        requestedAt: null,
      }),
      expect.objectContaining({
        planId: initial.planId,
        revision: 1,
        effective: false,
        requestedAt: '2024-10-27T00:30:00.000Z',
      }),
    ]);
    const assignmentId = await accept(requestId, worker);
    const inbox = await call('get', '/requests', worker, {
      query: { view: 'ASSIGNED' },
    }).expect(200);
    expect(inbox.body.data).toEqual([
      expect.objectContaining({
        requestId,
        assignmentId,
        assignmentStatus: 'ACCEPTED',
        patientReference: expect.any(String),
      }),
    ]);
    expect(await state(requestId, data.nurse)).toMatchObject({
      patientReference: null,
      assignmentId,
    });
    await step(requestId, '/pickup', worker, { planId: revised.planId }, 403);
    await step(
      requestId,
      '/pickup',
      data.nurse,
      { planId: initial.planId },
      409,
    );
    await step(requestId, '/start', worker, {}, 409);
    await arrive(requestId, worker, targetRoom, coordinator);
    expect(await state(requestId)).toMatchObject({
      phase: 'ARRIVED',
      custodyActive: true,
    });
    await step(requestId, '/complete', coordinator, {}, 409);
    await handover(requestId, worker);
    await step(requestId, '/complete', coordinator);
    expect(await state(requestId)).toMatchObject({
      phase: 'COMPLETED',
      custodyActive: true,
      awaitingReturn: true,
    });
    expect((await snapshot(requestId)).locations).toEqual([
      expect.objectContaining({
        id: person.encounterLocationId,
        bed_id: person.bedId,
        ended_at: null,
      }),
    ]);

    await step(
      requestId,
      '/return',
      unrelatedReceiver,
      { modeId: walkMode },
      404,
    );
    const returnResponse = await step(
      requestId,
      '/return',
      recipient,
      { modeId: walkMode },
      201,
    );
    const returnId = id(returnResponse);
    expect(returnResponse.headers.location).toBe(
      internalTransportPath + '/requests/' + returnId,
    );
    // The legacy P13 projection is unchanged and omits this actor's pending return.
    // The original receiving professional can perform return pickup without a Care assignment.
    const legacySawReturn = await native(
      recipient,
      `
      SELECT count(*)::text AS id FROM hospitalflow_transport.work_queue($1,$2,10)
    `,
      [h, returnId],
    );
    expect(legacySawReturn).toBe('0');
    const returned = await state(returnId, recipient);
    await withRequest('get', returnId, '/history', recipient).expect(404);
    await withRequest('get', returnId, '', unrelatedReceiver).expect(404);
    expect(returned).toMatchObject({
      returnOf: requestId,
      purpose: 'RETURN',
      destinationRoomId: person.roomId,
      destinationBedId: person.bedId,
      originalLocationId: person.encounterLocationId,
    });
    await withRequest('post', returnId, '/reschedule', returnCoordinator, {
      body: { version: returned.version, destinationRoomId: targetRoom },
    }).expect(409);
    const returnWorker = await newWorker(data.otherDepartment);
    await accept(returnId, returnWorker, returnCoordinator);
    const planned = await state(returnId, returnCoordinator);
    await withRequest('post', returnId, '/pickup', recipient, {
      body: { version: planned.version, planId: planned.planId },
    }).expect(200);
    await withRequest('get', returnId, '', recipient).expect(404);
    await withRequest('post', returnId, '/start', returnWorker, {
      body: { version: (await state(returnId, returnCoordinator)).version },
    }).expect(200);
    await withRequest('post', returnId, '/arrival', returnWorker, {
      body: {
        version: (await state(returnId, returnCoordinator)).version,
        planId: planned.planId,
        roomId: person.roomId,
      },
    }).expect(200);
    await handover(returnId, returnWorker, data.nurse, returnCoordinator);
    await withRequest('post', returnId, '/complete', returnCoordinator, {
      body: { version: (await state(returnId, returnCoordinator)).version },
    }).expect(200);
    expect(await state(requestId)).toMatchObject({
      custodyActive: false,
      awaitingReturn: false,
      appliedLocationId: null,
    });
    expect((await snapshot(returnId)).locations).toEqual([
      expect.objectContaining({
        id: person.encounterLocationId,
        bed_id: person.bedId,
        ended_at: null,
      }),
    ]);
    expect(
      await scalar<number>(
        'SELECT count(*)::int AS value FROM hospitalflow_care.encounters WHERE patient_id=$1',
        [person.patientId],
      ),
    ).toBe(1);
  });

  it('B — commits permanent allocation through the independent Care authority and retains attributed history', async () => {
    const person = await patient();
    const worker = await newWorker();
    const targetBed = await bed(targetRoom);
    const requestId = await create(person, {
      kind: 'PERMANENT',
      purpose: 'CARE_RELOCATION',
      destinationBedId: targetBed,
    });
    const destination = await withRequest(
      'get',
      requestId,
      '/destination',
      coordinator,
    ).expect(200);
    expect(destination.body.data).toMatchObject({
      bedId: targetBed,
      topologyCurrent: true,
      bedOccupied: false,
      emergencyReserved: false,
    });
    await accept(requestId, worker);
    await arrive(requestId, worker);
    await step(
      requestId,
      '/care-transfer',
      recipient,
      { expectedLocationId: person.encounterLocationId },
      409,
    );
    await handover(requestId, worker);
    expect((await snapshot(requestId)).locations[0].ended_at).toBeNull();
    await step(
      requestId,
      '/care-transfer',
      unrelatedReceiver,
      { expectedLocationId: person.encounterLocationId },
      404,
    );
    const key = randomUUID();
    const body = careTransferBody(person, await state(requestId));
    const transfer = () =>
      withRequest('post', requestId, '/care-transfer', recipient, {
        body,
        key,
      });
    const locationId = id(await transfer().expect(200));
    expect(id(await transfer().expect(200))).toBe(locationId);
    expect(await claim(key)).toBe(1);
    expect(await state(requestId)).toMatchObject({
      phase: 'HANDED_OVER',
      appliedLocationId: locationId,
      custodyActive: true,
    });
    await step(requestId, '/complete', coordinator);
    expect(await state(requestId)).toMatchObject({
      phase: 'COMPLETED',
      custodyActive: false,
    });
    const evidence = await snapshot(requestId);
    expect(evidence.locations).toEqual([
      expect.objectContaining({
        id: person.encounterLocationId,
        bed_id: person.bedId,
        ended_at: expect.any(String),
      }),
      expect.objectContaining({
        id: locationId,
        bed_id: targetBed,
        ended_at: null,
      }),
    ]);
    expect(evidence.steps).toContainEqual(
      expect.objectContaining({
        phase: 'HANDED_OVER',
        staff_id: recipient.staffId,
      }),
    );
    expect(
      evidence.events.filter(
        (e) =>
          (e as { event_type: string }).event_type ===
          'transport.location.transferred',
      ),
    ).toHaveLength(1);
    expect(
      evidence.outbox.filter(
        (e) =>
          (e as { event_type: string }).event_type ===
          'transport.location.transferred',
      ),
    ).toHaveLength(1);
  });

  it('C — serializes exclusive Care occupancy when two confirmed plans name the same destination', async () => {
    const targetBed = await bed(targetRoom);
    const people = [await patient(), await patient()];
    const requests = [];
    for (const person of people) {
      const worker = await newWorker();
      const requestId = await create(person, {
        kind: 'PERMANENT',
        purpose: 'CARE_RELOCATION',
        destinationBedId: targetBed,
      });
      await accept(requestId, worker);
      await arrive(requestId, worker);
      await handover(requestId, worker);
      requests.push(requestId);
    }
    const proposed = await readFile(
      'prisma/migrations/' + transportDestinationReservationsMigration + '/migration.sql', 'utf8',
    );
    // Both cases currently hold physical responsibility at migration 34.
    // Migration 35 must refuse this conflict instead of choosing a patient.
    try {
      await expect(owner.query(proposed)).rejects.toMatchObject({
        code: '23514',
        message: 'Reconcile competing in-flight permanent transport for the same destination bed before migration.',
      });
    } finally {
      await owner.query('ROLLBACK');
    }
    expect(await scalar<string | null>(
      "SELECT to_regclass('hospitalflow_transport.destination_reservations')::text AS value",
    )).toBeNull();
    const keys = [randomUUID(), randomUUID()];
    const before = await Promise.all(requests.map(snapshot));
    const states = await Promise.all(
      requests.map((requestId) => state(requestId)),
    );
    const results = await Promise.all(
      requests.map((requestId, index) =>
        withRequest('post', requestId, '/care-transfer', recipient, {
          key: keys[index],
          body: careTransferBody(people[index], states[index]),
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    const winner = results.findIndex(({ status }) => status === 200);
    const loser = 1 - winner;
    expect(await snapshot(requests[loser])).toEqual(before[loser]);
    expect(await state(requests[loser])).toMatchObject({
      phase: 'HANDED_OVER',
      custodyActive: true,
      appliedLocationId: null,
    });
    expect(await claim(keys[loser])).toBe(0);
    expect(await claim(keys[winner])).toBe(1);
    expect(
      await scalar<string[]>(
        `
      SELECT coalesce(array_agg(encounter_id),'{}') AS value FROM hospitalflow_care.encounter_locations
      WHERE hospital_id=$1 AND bed_id=$2 AND ended_at IS NULL
    `,
        [h, targetBed],
      ),
    ).toEqual([people[winner].encounterId]);
    await step(requests[winner], '/complete', coordinator);
  });

  it('D — blocks two conflicting physical journeys for the same patient and rolls back the losing pickup', async () => {
    const person = await patient();
    const requests = [await create(person), await create(person)];
    for (const requestId of requests)
      await accept(requestId, await newWorker());
    const keys = [randomUUID(), randomUUID()];
    const before = await Promise.all(requests.map(snapshot));
    const plans = await Promise.all(
      requests.map((requestId) => state(requestId)),
    );
    const results = await Promise.all(
      requests.map((requestId, index) =>
        withRequest('post', requestId, '/pickup', data.nurse, {
          key: keys[index],
          body: { version: plans[index].version, planId: plans[index].planId },
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    const loser = results.findIndex(({ status }) => status === 409);
    expect(await snapshot(requests[loser])).toEqual(before[loser]);
    expect(await claim(keys[loser])).toBe(0);
    expect(
      await scalar<number>(
        `
      SELECT count(*)::int AS value FROM hospitalflow_transport.journeys
      WHERE hospital_id=$1 AND patient_id=$2 AND taken_at IS NOT NULL AND released_at IS NULL
    `,
        [h, person.patientId],
      ),
    ).toBe(1);
  });

  it('E — preserves receipt, custody and original placement on deferred confirmation and transfer failures', async () => {
    const person = await patient();
    const targetBed = await bed(targetRoom);
    const worker = await newWorker();
    const requestId = await create(person, {
      kind: 'PERMANENT',
      purpose: 'CARE_RELOCATION',
      destinationBedId: targetBed,
    });
    await accept(requestId, worker);
    await arrive(requestId, worker);
    const submissionId = id(
      await step(requestId, '/handover/submission', worker, {
        receivingStaffId: recipient.staffId,
      }),
    );
    await step(
      requestId,
      '/handover/confirmation',
      unrelatedReceiver,
      { submissionId },
      404,
    );
    await step(
      requestId,
      '/handover/confirmation',
      recipient,
      { submissionId: randomUUID() },
      404,
    );

    async function rejectAtCommit(
      send: () => ReturnType<typeof http.post>,
      key: string,
    ) {
      const before = await snapshot(requestId);
      // Isolated test fixture. The native statement succeeds and the deferred trigger rejects COMMIT.
      await owner.query(`
        CREATE FUNCTION hospitalflow_transport.test_p1401_commit_failure() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
        BEGIN
          RAISE EXCEPTION 'Synthetic deferred transport test failure.' USING ERRCODE='23514';
        END;
        $$;
        CREATE CONSTRAINT TRIGGER test_p1401_commit_failure AFTER UPDATE ON hospitalflow_transport.requests
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
        EXECUTE FUNCTION hospitalflow_transport.test_p1401_commit_failure();
      `);
      try {
        const response = await send().expect(500);
        expect(response.body).toMatchObject({
          error: { code: 'HOSPITAL_TRANSACTION_FAILED' },
        });
        expect(JSON.stringify(response.body)).not.toContain(
          'Synthetic deferred transport test failure',
        );
        expect(await snapshot(requestId)).toEqual(before);
        expect(await claim(key)).toBe(0);
      } finally {
        await owner.query(`
          DROP TRIGGER test_p1401_commit_failure ON hospitalflow_transport.requests;
          DROP FUNCTION hospitalflow_transport.test_p1401_commit_failure();
        `);
      }
    }

    const confirmationKey = randomUUID();
    const confirmation = {
      version: (await state(requestId)).version,
      submissionId,
    };
    const confirm = () =>
      withRequest('post', requestId, '/handover/confirmation', recipient, {
        body: confirmation,
        key: confirmationKey,
      });
    await rejectAtCommit(confirm, confirmationKey);
    expect(await state(requestId)).toMatchObject({
      phase: 'HANDOVER_PENDING',
      custodyActive: true,
      appliedLocationId: null,
    });
    await confirm().expect(200);
    expect(await claim(confirmationKey)).toBe(1);

    const transferKey = randomUUID();
    const body = careTransferBody(person, await state(requestId));
    const transfer = () =>
      withRequest('post', requestId, '/care-transfer', recipient, {
        body,
        key: transferKey,
      });
    await rejectAtCommit(transfer, transferKey);
    expect(await state(requestId)).toMatchObject({
      phase: 'HANDED_OVER',
      custodyActive: true,
      appliedLocationId: null,
    });
    expect((await snapshot(requestId)).locations).toEqual([
      expect.objectContaining({
        id: person.encounterLocationId,
        bed_id: person.bedId,
        ended_at: null,
      }),
    ]);
    await transfer().expect(200);
    expect(await claim(transferKey)).toBe(1);
    await step(requestId, '/complete', coordinator);
  });

  it('F — gates equipment release, resolves escalation before completion and permits only pre-pickup cancellation', async () => {
    const equipment = () => call('get', '/equipment', coordinator).expect(200);
    const prePickup = await create(await patient(), { modeId: chairMode });
    const inMovement = await create(await patient(), { modeId: chairMode });
    const readAssetVersion = () =>
      scalar<number>(
        'SELECT version AS value FROM hospitalflow_equipment.assets WHERE id=$1',
        [equipmentId],
      );
    expect((await equipment()).body.data).toContainEqual(
      expect.objectContaining({
        equipmentId,
        kind: 'WHEELCHAIR',
        operationallyAvailable: true,
        reserved: false,
      }),
    );

    const protectedHold = await native(
      data.auditor,
      "SELECT hospitalflow_equipment.reserve($1,$2,'OPERATIONS',$3,$4) AS id",
      [h, equipmentId, await readAssetVersion(), randomUUID()],
    );
    await step(
      prePickup,
      '/equipment-reservations',
      coordinator,
      { equipmentId },
      409,
    );
    expect(
      await scalar<boolean>(
        'SELECT released_at IS NULL AS value FROM hospitalflow_equipment.reservations WHERE id=$1',
        [protectedHold],
      ),
    ).toBe(true);
    await native(
      data.auditor,
      'SELECT hospitalflow_equipment.release($1,$2,$3,$4,$5) AS id',
      [h, equipmentId, protectedHold, await readAssetVersion(), randomUUID()],
    );

    const pending = [prePickup, inMovement];
    const states = await Promise.all(
      pending.map((requestId) => state(requestId)),
    );
    const reserveKeys = [randomUUID(), randomUUID()];
    const competing = await Promise.all(
      pending.map((requestId, index) =>
        withRequest('post', requestId, '/equipment-reservations', coordinator, {
          body: { version: states[index].version, equipmentId },
          key: reserveKeys[index],
        }),
      ),
    );
    expect(competing.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    const failed = competing.findIndex(({ status }) => status === 409);
    expect(await claim(reserveKeys[failed])).toBe(0);
    const holder = pending[1 - failed];
    expect((await equipment()).body.data).toContainEqual(
      expect.objectContaining({ equipmentId, reserved: true }),
    );
    await step(holder, '/equipment-releases', coordinator);
    expect((await equipment()).body.data).toContainEqual(
      expect.objectContaining({ equipmentId, reserved: false }),
    );

    await step(prePickup, '/equipment-reservations', coordinator, {
      equipmentId,
    });
    const prePickupWorker = await newWorker();
    await accept(prePickup, prePickupWorker);
    await step(prePickup, '/cancel', coordinator);
    expect(await state(prePickup)).toMatchObject({
      phase: 'CANCELLED',
      custodyActive: false,
      assignmentId: null,
    });
    expect((await equipment()).body.data).toContainEqual(
      expect.objectContaining({ equipmentId, reserved: false }),
    );

    const worker = await newWorker();
    await accept(inMovement, worker);
    await step(
      inMovement,
      '/pickup',
      data.nurse,
      { planId: (await state(inMovement)).planId },
      409,
    );
    await step(inMovement, '/equipment-reservations', coordinator, {
      equipmentId,
    });
    await arrive(inMovement, worker);
    const before = await snapshot(inMovement);
    await step(inMovement, '/cancel', coordinator, {}, 409);
    await step(inMovement, '/equipment-releases', coordinator, {}, 409);
    expect(await snapshot(inMovement)).toEqual(before);
    expect((await equipment()).body.data).toContainEqual(
      expect.objectContaining({ equipmentId, reserved: true }),
    );
    const escalationId = id(
      await step(inMovement, '/escalations', worker, { reason: 'BLOCKED' }),
    );
    await handover(inMovement, worker);
    await step(inMovement, '/complete', coordinator, {}, 409);
    expect(await state(inMovement)).toMatchObject({
      phase: 'HANDED_OVER',
      custodyActive: true,
      openEscalations: 1,
    });
    await step(
      inMovement,
      '/escalations/{escalationId}/resolution',
      coordinator,
      {},
      200,
      { params: { escalationId } },
    );
    await step(inMovement, '/complete', coordinator);
    expect(await state(inMovement)).toMatchObject({
      phase: 'COMPLETED',
      custodyActive: true,
      openEscalations: 0,
    });
    expect((await equipment()).body.data).toContainEqual(
      expect.objectContaining({ equipmentId, reserved: false }),
    );
  });

  async function verifyCleaning() {
    const supervisor = await data.actor(
      ['CLEANING_SUPERVISOR'],
      data.otherDepartment,
    );
    const cleaner = await data.actor(['CLEANER'], data.otherDepartment);
    const cleaning = (actor: Actor, sql: string, args: unknown[]) =>
      native(actor, 'SELECT hospitalflow_cleaning.' + sql + ' AS id', [
        h,
        ...args,
        randomUUID(),
      ]);
    const cleaningRequest = await cleaning(
      supervisor,
      "create_request($1,$2,$3,'OPERATIONAL',NULL,$4)",
      [data.categoryId, data.otherLocationId],
    );
    const task = await scalar<string>(
      'SELECT task_id AS value FROM hospitalflow_cleaning.request_details WHERE request_id=$1',
      [cleaningRequest],
    );
    const assignment = await cleaning(
      supervisor,
      'assign_task($1,$2,$3,false,0,$4)',
      [task, cleaner.staffId],
    );
    await cleaning(cleaner, 'respond_assignment($1,$2,true,1,$3)', [
      assignment,
    ]);
    const attempt = await cleaning(cleaner, 'start_task($1,$2,2,$3)', [task]);
    const mandatoryItem = await scalar<string>(
      'SELECT id AS value FROM hospitalflow_cleaning.checklist_items WHERE revision_id=$1 AND mandatory',
      [data.revisionId],
    );
    await cleaning(cleaner, "record_check($1,$2,$3,$4,'PASS',3,$5)", [
      task,
      attempt,
      mandatoryItem,
    ]);
    await cleaning(cleaner, 'submit_completion($1,$2,4,$3)', [task]);
    await cleaning(supervisor, 'verify_completion($1,$2,true,NULL,5,$3)', [
      task,
    ]);
    const {
      rows: [versions],
    } = await owner.query<{ requestVersion: number; taskVersion: number }>(
      `
      SELECT r.version AS "requestVersion",t.version AS "taskVersion"
      FROM hospitalflow_workflow.service_requests r JOIN hospitalflow_workflow.tasks t ON t.request_id=r.id
      WHERE r.id=$1 AND t.id=$2
    `,
      [cleaningRequest, task],
    );
    await cleaning(supervisor, 'finish_request($1,$2,false,$3,$4,$5)', [
      cleaningRequest,
      versions.requestVersion,
      versions.taskVersion,
    ]);
  }

  it('G — preserves occupied Care beds, active Emergency reservations and current Hygiene evidence', async () => {
    const occupied = await create(await patient(), {
      kind: 'PERMANENT',
      purpose: 'CARE_RELOCATION',
      destinationRoomId: data.otherPatient.roomId,
      destinationBedId: data.otherPatient.bedId,
    });
    const readiness = (id: string) =>
      withRequest('get', id, '/destination', coordinator).expect(200);
    const tryPickup = async (requestId: string, status: number) =>
      step(
        requestId,
        '/pickup',
        data.nurse,
        { planId: (await state(requestId)).planId },
        status,
      );
    await accept(occupied, await newWorker());
    expect((await readiness(occupied)).body.data).toMatchObject({
      bedOccupied: true,
    });
    await tryPickup(occupied, 409);

    // Reuse the P10 cross-domain fixture for an already valid Emergency reservation.
    const emergencySnapshot = await data.seedRelatedState();
    const emergencyBefore = await emergencySnapshot();
    const emergency = await create(await patient(), {
      destinationRoomId: emergencyRoom,
    });
    await accept(emergency, await newWorker());
    expect((await readiness(emergency)).body.data).toMatchObject({
      emergencyReserved: true,
    });
    await tryPickup(emergency, 409);
    expect(await emergencySnapshot()).toEqual(emergencyBefore);

    const policy = (version: number) =>
      native(
        data.auditor,
        'SELECT hospitalflow_transport.configure_destination($1,$2,$3,3600,$4,$5) AS id',
        [h, targetRoom, data.categoryId, version, randomUUID()],
      );
    await policy(0);
    const cleaning = await create(await patient());
    const worker = await newWorker();
    await accept(cleaning, worker);
    const first = id(
      await step(cleaning, '/destination/evaluations', coordinator),
    );
    expect((await readiness(cleaning)).body.data).toMatchObject({
      hygienePolicyVersion: 0,
      lastEvaluation: { checkId: first, satisfied: false, policyVersion: 0 },
    });
    await tryPickup(cleaning, 409);
    await verifyCleaning();
    const approved = id(
      await step(cleaning, '/destination/evaluations', coordinator),
    );
    expect((await readiness(cleaning)).body.data).toMatchObject({
      hygienePolicyVersion: 0,
      lastEvaluation: { checkId: approved, satisfied: true, policyVersion: 0 },
    });
    await tryPickup(cleaning, 200);

    await policy(0);
    expect((await readiness(cleaning)).body.data).toMatchObject({
      hygienePolicyVersion: 1,
      lastEvaluation: { satisfied: true, policyVersion: 0 },
    });
    await step(cleaning, '/start', worker, {}, 409);
    expect(await state(cleaning)).toMatchObject({
      phase: 'PICKUP_CONFIRMED',
      custodyActive: true,
    });
    await verifyCleaning();
    await step(cleaning, '/start', worker);
  });

  it('H — revalidates Care relations, hospital membership, assignment, cursor scope and replay authority', async () => {
    const person = await patient();
    const payload = createBody(person);
    await call('post', '/requests', data.nurse, {
      body: { ...payload, patientId: data.otherPatient.patientId },
    }).expect(404);
    await call('post', '/requests', data.unrelatedNurse, {
      body: payload,
    }).expect(404);
    await call('post', '/requests', data.patient, { body: payload }).expect(
      403,
    );

    const createKey = randomUUID();
    const createOnce = (body = payload) =>
      call('post', '/requests', data.nurse, { body, key: createKey });
    const requestId = id(await createOnce().expect(201));
    expect(id(await createOnce().expect(201))).toBe(requestId);
    expect(await claim(createKey)).toBe(1);
    const conflict = await createOnce({
      ...payload,
      destinationRoomId: emergencyRoom,
    }).expect(409);
    expect(conflict.body).toMatchObject({
      error: { code: 'IDEMPOTENCY_CONFLICT' },
    });
    await withRequest('get', requestId, '/history', data.unrelatedNurse).expect(
      404,
    );
    await withRequest('get', requestId, '', foreign, {
      hospital: data.foreignHospital,
    }).expect(404);
    await withRequest('get', requestId, '', data.nurse, {
      hospital: data.foreignHospital,
    }).expect(403);

    const first = await newWorker();
    const replacement = await newWorker();
    const rejected = await newWorker();
    let assignment = id(
      await step(requestId, '/assignments', coordinator, {
        workerStaffId: rejected.staffId,
        replace: false,
      }),
    );
    await step(
      requestId,
      '/assignments/{assignmentId}/response',
      rejected,
      { decision: 'DECLINE' },
      200,
      { params: { assignmentId: assignment } },
    );
    await withRequest('get', requestId, '', rejected).expect(404);
    assignment = id(
      await step(requestId, '/assignments', coordinator, {
        workerStaffId: first.staffId,
        replace: false,
      }),
    );
    const key = randomUUID();
    const decision = {
      version: (await state(requestId)).version,
      decision: 'ACCEPT',
    };
    const respond = () =>
      withRequest(
        'post',
        requestId,
        '/assignments/{assignmentId}/response',
        first,
        {
          params: { assignmentId: assignment },
          key,
          body: decision,
        },
      );
    await respond().expect(200);
    await respond().expect(200);
    expect(await claim(key)).toBe(1);
    const stale = await step(
      requestId,
      '/assignments',
      coordinator,
      {
        workerStaffId: replacement.staffId,
        replace: true,
        version: decision.version,
      },
      409,
    );
    expect(stale.body).toMatchObject({
      error: { code: 'EXPECTED_VERSION_CONFLICT' },
    });
    await step(requestId, '/assignments', coordinator, {
      workerStaffId: replacement.staffId,
      replace: true,
    });
    await respond().expect(404);
    await withRequest('get', requestId, '/history', first).expect(404);
    const inbox = await call('get', '/requests', first, {
      query: { view: 'ASSIGNED' },
    }).expect(200);
    expect(inbox.body.data).toEqual([]);

    const history = await withRequest(
      'get',
      requestId,
      '/assignments',
      coordinator,
    ).expect(200);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          staffId: rejected.staffId,
          status: 'REJECTED',
          endedAt: expect.any(String),
        }),
        expect.objectContaining({
          staffId: first.staffId,
          status: 'REVOKED',
          endedAt: expect.any(String),
        }),
        expect.objectContaining({
          staffId: replacement.staffId,
          status: 'OFFERED',
          endedAt: null,
        }),
      ]),
    );
    expect(await state(requestId, replacement)).toMatchObject({
      assignmentStatus: 'OFFERED',
      patientReference: null,
    });
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [replacement.membershipId],
    );
    await withRequest('get', requestId, '', replacement).expect(403);

    const head = await call('get', '/requests', coordinator, {
      query: { limit: '1' },
    }).expect(200);
    const cursor = head.body.meta.pagination.nextCursor as string;
    expect(cursor).toEqual(expect.any(String));
    const next = await call('get', '/requests', coordinator, {
      query: { cursor, limit: '1' },
    }).expect(200);
    expect(next.body.data).toHaveLength(1);
    expect(next.body.data[0].requestId).not.toBe(head.body.data[0].requestId);
    const peer = await data.actor(['TRANSPORT_COORDINATOR'], data.department);
    await call('get', '/requests', peer, {
      query: { cursor, limit: '1' },
    }).expect(400);
    await call('get', '/requests', foreign, {
      hospital: data.foreignHospital,
      query: { cursor },
    }).expect(400);
    await call('get', '/requests', coordinator, {
      query: { cursor, view: 'ASSIGNED' },
    }).expect(400);
    await withRequest('get', requestId, '/history', coordinator, {
      query: { cursor },
    }).expect(400);

    const events = await withRequest(
      'get',
      requestId,
      '/history',
      coordinator,
      { query: { limit: '1' } },
    ).expect(200);
    expect(events.body.data[0]).toEqual({
      eventId: expect.any(String),
      resourceId: expect.any(String),
      eventType: expect.stringMatching(/^transport\./),
      occurredAt: expect.any(String),
    });
    const historyCursor = events.body.meta.pagination.nextCursor as string;
    const continuation = await withRequest(
      'get',
      requestId,
      '/history',
      coordinator,
      { query: { cursor: historyCursor } },
    ).expect(200);
    expect(
      continuation.body.data.some(
        (e: { eventId: string }) => e.eventId === events.body.data[0].eventId,
      ),
    ).toBe(false);
    await withRequest('get', existingRequest, '/history', coordinator, {
      query: { cursor: historyCursor },
    }).expect(400);
    const projection = JSON.stringify(await state(requestId, coordinator));
    for (const privateField of [
      'patientId',
      'encounterId',
      'diagnosis',
      'contact',
      'notes',
    ]) {
      expect(projection).not.toContain('"' + privateField + '"');
    }

    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [peer.membershipId],
    );
    await call('get', '/requests', peer).expect(403);
  });

  it('exercises all 27 documented routes and preserves runtime isolation, liveness and readiness', async () => {
    expect([...covered].sort()).toEqual(
      internalTransportOperations
        .map(([method, route]) => method + ' ' + route)
        .sort(),
    );
    await http.get('/health').expect(200);
    await http.get('/health/ready').expect(200);
    await http.get('/swagger').expect(404);
    await http.get('/api/docs').expect(404);
    await http.get('/api/v1/hospitals/workflow/contract-probe').expect(404);
    await expect(
      runtime.query('SELECT * FROM hospitalflow_transport.prerequisite_checks'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        "SELECT hospitalflow_transport.transport_read_scope(NULL,NULL,'transport.request.read')",
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'UPDATE hospitalflow_care.encounter_locations SET ended_at=CURRENT_TIMESTAMP WHERE false',
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const { rows } = await owner.query<{
      definer: boolean;
      config: string[];
      runtime: boolean;
      anon: boolean;
      authenticated: boolean;
      sync: boolean;
      worker: boolean;
    }>(`
      SELECT p.prosecdef AS definer,p.proconfig AS config,has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') AS runtime,
        has_function_privilege('anon',p.oid,'EXECUTE') AS anon,has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,
        has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE') AS sync,
        has_function_privilege('hospitalflow_notification_worker',p.oid,'EXECUTE') AS worker
      FROM pg_catalog.pg_proc p
      WHERE p.pronamespace='hospitalflow_transport'::regnamespace
        AND p.proname ~ '^(list|read)_transport_'
    `);
    expect(rows).toHaveLength(8);
    for (const grant of rows) {
      expect(grant).toEqual({
        definer: true,
        config: ['search_path=pg_catalog, pg_temp'],
        runtime: true,
        anon: false,
        authenticated: false,
        sync: false,
        worker: false,
      });
    }
  });
});
