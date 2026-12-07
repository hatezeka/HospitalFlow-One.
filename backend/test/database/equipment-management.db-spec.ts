import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request, { type Response } from 'supertest';
import type * as z from 'zod';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import type { OpenApiDocument } from '../../src/http/openapi-document.js';
import {
  equipmentPath,
  type assetDetailView,
  type maintenanceView,
} from '../../src/modules/equipment-management/equipment-contracts.js';
import { internalTransportPath } from '../../src/modules/internal-transport/internal-transport-contracts.js';
import { startApiTestApp } from '../support/api-http.js';
import {
  type CleaningActor,
  seedCleaningData,
} from '../support/cleaning-fixture.js';
import { startCompiledApiRuntime } from '../support/compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from '../support/synthetic-auth-tls.js';
import {
  equipmentManagementContractsMigration,
  roles,
  runPrisma,
  sharedContextContractsMigration,
  startPostgres,
} from './postgres-fixture.js';

type Asset = z.output<typeof assetDetailView>;
type Maintenance = z.output<typeof maintenanceView>;
type Options = {
  actor?: CleaningActor;
  hospital?: string;
  ids?: string[];
  query?: Record<string, string>;
  key?: string;
  status?: number | 'conflict-race';
  base?: string;
};

async function migrationHistory(owner: Client) {
  return (
    await owner.query<{ migration_name: string; checksum: string }>(`
      SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)
  ).rows;
}

describe('P14.02 equipment and maintenance through restricted PostgreSQL and HTTP', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let data: Awaited<ReturnType<typeof seedCleaningData>>;
  let auth: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let production:
    Awaited<ReturnType<typeof startCompiledApiRuntime>> | undefined;
  let app: Awaited<ReturnType<typeof startApiTestApp>> | undefined;
  let http: ReturnType<typeof request>;
  let document: OpenApiDocument;
  let validate: ReturnType<typeof createResponseValidator>;
  let previous: Awaited<ReturnType<typeof migrationHistory>>;
  let worker: CleaningActor;
  let verifier: CleaningActor;
  let outsider: CleaningActor;
  let manager: CleaningActor;
  let coordinator: CleaningActor;
  let foreignAdmin: CleaningActor;
  let category: string;
  let revision: string;
  let transportCategory: string;
  let transportRevision: string;
  let transportMode: string;
  let legacy: string;
  let transportAsset: string;
  let fixtureStopped = false;
  const observed = new Set<string>();

  async function asSubject<T>(
    actor: CleaningActor,
    work: () => Promise<T>,
  ): Promise<T> {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [actor.subject],
      );
      const result = await work();
      await runtime.query('COMMIT');
      return result;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }

  async function native(actor: CleaningActor, sql: string, args: unknown[]) {
    return asSubject(
      actor,
      async () => (await runtime.query<{ id: string }>(sql, args)).rows[0].id,
    );
  }

  async function scalar<T>(statement: string, values: unknown[] = []) {
    return (await owner.query<{ value: T }>(statement, values)).rows[0].value;
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p1402_equipment_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const config = await fixture.stageMigrations('shared-context-contracts');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    previous = await migrationHistory(owner);
    data = await seedCleaningData(owner, runtime);
    worker = await data.actor(['MAINTENANCE_STAFF'], data.department);
    verifier = await data.actor(['MAINTENANCE_STAFF'], data.department);
    outsider = await data.actor(['MAINTENANCE_STAFF'], data.otherDepartment);
    manager = await data.actor(['DEPARTMENT_ADMIN'], data.department);
    coordinator = await data.actor(['TRANSPORT_COORDINATOR'], data.department);
    foreignAdmin = await data.actor(
      ['HOSPITAL_ADMIN'],
      undefined,
      data.foreignHospital,
    );
    const h = data.hospital;
    category = await native(
      data.auditor,
      "SELECT hospitalflow_equipment.configure_category($1,'GENERAL_HOSPITAL_EQUIPMENT','Synthetic equipment',true,0,$2) AS id",
      [h, randomUUID()],
    );
    const items = JSON.stringify([
      {
        code: 'SYNTHETIC_CHECK',
        label: 'Synthetic observation',
        mandatory: true,
      },
    ]);
    revision = await native(
      data.auditor,
      'SELECT hospitalflow_equipment.publish_checklist($1,$2,$3::jsonb,0,$4) AS id',
      [h, category, items, randomUUID()],
    );
    const configureTransport = (code: string, available: boolean) =>
      native(
        data.auditor,
        "SELECT hospitalflow_transport.configure_equipment($1,$2,'WHEELCHAIR',true,$3,0,$4) AS id",
        [h, code, available, randomUUID()],
      );
    legacy = await configureTransport('P1402-LEGACY-DISABLED', false);
    transportAsset = await configureTransport('P1402-SHARED-WHEELCHAIR', true);
    transportCategory = await scalar(
      'SELECT category_id AS value FROM hospitalflow_equipment.assets WHERE id=$1',
      [transportAsset],
    );
    transportRevision = await native(
      data.auditor,
      'SELECT hospitalflow_equipment.publish_checklist($1,$2,$3::jsonb,0,$4) AS id',
      [h, transportCategory, items, randomUUID()],
    );
    transportMode = await native(
      data.auditor,
      "SELECT hospitalflow_transport.configure_mode($1,'WHEELCHAIR',true,0,$2) AS id",
      [h, randomUUID()],
    );
    await runPrisma(fixture, owner, ['migrate', 'deploy']);

    auth = await startTlsSyntheticAuthProvider();
    const artifact = process.env.HOSPITALFLOW_P1402_RUNTIME_ARTIFACT;
    if (artifact) {
      production = await startCompiledApiRuntime(
        'p1402',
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
            DATABASE_POOL_MAX: '6',
          }),
        })
        .compile();
      app = await startApiTestApp(module);
      http = request(app.app.getHttpServer());
    }
    document = JSON.parse(
      await readFile('../docs/architecture/openapi.json', 'utf8'),
    ) as OpenApiDocument;
    validate = createResponseValidator(document);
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

  function call(method: 'get' | 'post', template: string, options: Options) {
    const base = options.base ?? equipmentPath;
    let index = 0;
    const path =
      base +
      template.replace(/\{[^}]+\}/g, () => {
        const id = options.ids?.[index++];
        if (!id) throw new Error('Missing HTTP test path identifier.');
        return id;
      });
    const correlation = randomUUID();
    const actor = options.actor ?? data.auditor;
    const response = http[method](path)
      .query(options.query ?? {})
      .auth(auth.token(actor.subject), { type: 'bearer' })
      .set('X-Hospital-Id', options.hospital ?? data.hospital)
      .set('X-Request-Id', correlation)
      .expect('X-Request-Id', correlation)
      .expect('Cache-Control', 'no-store')
      .expect(({ status, body, headers }: Response) => {
        const route = method.toUpperCase() + ' ' + base + template;
        validate({
          method: method.toUpperCase(),
          path: base + template,
          status,
          body,
          headers,
        });
        if (base === equipmentPath && status === 200) observed.add(route);
      });
    if (options.status !== 'conflict-race')
      response.expect(options.status ?? 200);
    return method === 'post'
      ? response.set('Idempotency-Key', options.key ?? randomUUID())
      : response;
  }

  const get = (template: string, options: Options = {}) =>
    call('get', template, options);
  const post = (template: string, body: object, options: Options = {}) =>
    call('post', template, options).send(body);
  const assetPath = '/assets/{assetId}';
  const workPath = '/maintenance/{requestId}';
  const asset = async (id: string, actor?: CleaningActor) =>
    (await get(assetPath, { ids: [id], actor })).body.data as Asset;
  const job = async (id: string, actor?: CleaningActor) =>
    (await get(workPath, { ids: [id], actor })).body.data as Maintenance;

  async function register(
    code: string,
    options: Options = {},
    categoryId = category,
  ) {
    return (
      await post(
        '/assets',
        {
          categoryId,
          assetCode: code,
          displayName: 'Synthetic asset',
          manufacturer: 'Synthetic manufacturer',
          model: 'Synthetic model',
          serialNumber: code,
          stewardDepartmentId: data.department,
        },
        options,
      )
    ).body.data.assetId as string;
  }

  async function inspectAndRelease(id: string, inspectionRevision = revision) {
    const first = await asset(id, worker);
    const hold = (
      await post(
        assetPath + '/reservations',
        { purpose: 'INSPECTION', version: first.version },
        { ids: [id], actor: worker },
      )
    ).body.data.reservationId as string;
    const next = await asset(id, worker);
    const inspection = (
      await post(
        assetPath + '/inspections',
        {
          reservationId: hold,
          revisionId: inspectionRevision,
          results: { SYNTHETIC_CHECK: 'PASS' },
          version: next.version,
        },
        { ids: [id], actor: worker },
      )
    ).body.data.inspectionId as string;
    const inspected = await asset(id);
    await post(
      assetPath + '/reservations/{reservationId}/release',
      { version: inspected.version },
      { ids: [id, hold], actor: worker },
    );
    const inspectedAndReleased = await asset(id);
    await post(
      assetPath + '/return-to-service',
      { inspectionId: inspection, version: inspectedAndReleased.version },
      { ids: [id] },
    );
    return asset(id);
  }

  it('deploys migration 37 incrementally, preserves all migration bytes and retains existing transport identity', async () => {
    expect(previous).toHaveLength(36);
    expect(previous.at(-1)).toEqual({
      migration_name: sharedContextContractsMigration,
      checksum:
        '5a01345db97ed40e00c81c127316a7404a4f2e2057d8dcee4a80bd669954317f',
    });
    const history = await migrationHistory(owner);
    expect(history).toHaveLength(43);
    expect(history.slice(0, 36)).toEqual(previous);
    expect(history[36]?.migration_name).toBe(
      equipmentManagementContractsMigration,
    );
    for (const migration of history) {
      const bytes = await readFile(
        'prisma/migrations/' + migration.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        migration.checksum,
      );
    }
    expect(
      (await runPrisma(fixture, owner, ['migrate', 'deploy'])).stdout,
    ).toContain('No pending migrations');
    expect(await migrationHistory(owner)).toEqual(history);

    expect(await asset(legacy)).toMatchObject({
      assetId: legacy,
      transportReference: 'P1402-LEGACY-DISABLED',
      technicalCondition: 'UNKNOWN',
      operationalEnabled: false,
      eligible: false,
      available: false,
    });
    expect(
      await scalar(
        'SELECT id AS value FROM hospitalflow_transport.equipment_refs WHERE id=$1',
        [legacy],
      ),
    ).toBe(legacy);
    const availablePage = await get('/assets', {
      query: { onlyAvailable: 'true', category: 'WHEELCHAIR' },
    });
    expect(availablePage.body.data).toEqual([]);

    const grants = await owner.query(
      `SELECT p.proname,p.prosecdef,p.proconfig,
      has_function_privilege($1,p.oid,'EXECUTE') AS runtime,
      ARRAY(SELECT principal FROM unnest($2::text[]) principal WHERE has_function_privilege(principal,p.oid,'EXECUTE')) AS other_roles,
      EXISTS(SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0) AS public_grant
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_equipment' AND starts_with(p.proname,'read_management_') ORDER BY p.proname`,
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
    expect(grants.rows.map((row) => row.proname)).toEqual([
      'read_management_asset_history',
      'read_management_assets',
      'read_management_preventive',
      'read_management_reservations',
      'read_management_work',
      'read_management_work_history',
      'read_management_workers',
    ]);
    for (const row of grants.rows) {
      expect(row).toMatchObject({
        prosecdef: true,
        proconfig: ['search_path=pg_catalog, pg_temp'],
        runtime: true,
        other_roles: [],
        public_grant: false,
      });
    }
    for (const relation of [
      'assets',
      'reservations',
      'maintenance_submissions',
      'preventive_occurrences',
    ]) {
      await expect(
        runtime.query('SELECT 1 FROM hospitalflow_equipment.' + relation),
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('A — registers, classifies and locates equipment without treating registration as readiness', async () => {
    const configured = await post('/categories', {
      code: 'EMERGENCY_EQUIPMENT',
      name: 'Synthetic emergency equipment',
      active: true,
      version: 0,
    });
    const emergency = configured.body.data.categoryId as string;
    const published = await post(
      '/categories/{categoryId}/checklist-revisions',
      {
        items: [
          {
            code: 'SYNTHETIC_CHECK',
            label: 'Synthetic observation',
            mandatory: true,
          },
        ],
        version: 0,
      },
      { ids: [emergency] },
    );
    const emergencyRevision = published.body.data.revisionId as string;
    expect((await get('/categories')).body.data.categories).toContainEqual(
      expect.objectContaining({
        categoryId: emergency,
        code: 'EMERGENCY_EQUIPMENT',
        revisionId: emergencyRevision,
      }),
    );
    expect(
      (
        await get('/categories/{categoryId}/checklist', {
          ids: [emergency],
          actor: worker,
        })
      ).body.data.checklist,
    ).toEqual({
      revisionId: emergencyRevision,
      revision: 1,
      items: [
        {
          code: 'SYNTHETIC_CHECK',
          label: 'Synthetic observation',
          mandatory: true,
        },
      ],
    });
    await get('/categories/{categoryId}/checklist', {
      ids: [randomUUID()],
      status: 404,
    });
    const key = randomUUID();
    const id = await register(
      'P1402-REGISTRY',
      { actor: manager, key },
      emergency,
    );
    expect(
      await register('P1402-REGISTRY', { actor: manager, key }, emergency),
    ).toBe(id);
    await post(
      '/assets',
      {
        categoryId: emergency,
        assetCode: 'OTHER-P1402',
        displayName: 'Synthetic',
        stewardDepartmentId: data.department,
      },
      { actor: manager, key, status: 409 },
    );
    await post(
      '/assets',
      {
        categoryId: emergency,
        assetCode: 'P1402-LABEL',
        displayName: 'Synthetic',
        stewardDepartmentId: data.department,
        hospitalId: data.foreignHospital,
      },
      { actor: manager, status: 400 },
    );
    expect(await asset(id)).toMatchObject({
      lifecycle: 'ACTIVE',
      technicalCondition: 'UNKNOWN',
      eligible: false,
      available: false,
      manufacturer: 'Synthetic manufacturer',
      category: 'EMERGENCY_EQUIPMENT',
      capabilities: ['EMERGENCY_SUPPORT'],
      location: null,
      version: 0,
    });
    const relocated = await post(
      assetPath + '/location',
      { location: { roomId: data.patient.roomId }, version: 0 },
      { ids: [id], actor: manager },
    );
    expect(await asset(id)).toMatchObject({
      location: {
        locationId: relocated.body.data.locationId,
        roomId: data.patient.roomId,
        departmentId: data.department,
      },
      version: 1,
    });
    await post(
      assetPath + '/location',
      {
        location: {
          roomId: data.patient.roomId,
          departmentId: data.otherDepartment,
        },
        version: 1,
      },
      { ids: [id], status: 409 },
    );
    expect(await asset(id)).toMatchObject({ version: 1 });
    await post(
      assetPath + '/location',
      { location: null, version: 1 },
      { ids: [id], actor: manager },
    );
    await post(
      assetPath + '/steward',
      { departmentId: data.otherDepartment, version: 2 },
      { ids: [id] },
    );
    await get(assetPath, { ids: [id], actor: manager, status: 404 });
    expect(await asset(id, outsider)).toMatchObject({
      location: null,
      stewardDepartmentId: data.otherDepartment,
      version: 3,
    });
    await post(
      assetPath + '/activation',
      { active: false, version: 3 },
      { ids: [id] },
    );
    expect(await asset(id)).toMatchObject({
      lifecycle: 'INACTIVE',
      eligible: false,
    });
    await post(
      assetPath + '/activation',
      { active: true, version: 4 },
      { ids: [id] },
    );
    expect(await asset(id)).toMatchObject({
      lifecycle: 'ACTIVE',
      technicalCondition: 'UNKNOWN',
      eligible: false,
    });
    await post(assetPath + '/retire', { version: 5 }, { ids: [id] });
    expect(await asset(id)).toMatchObject({
      lifecycle: 'RETIRED',
      eligible: false,
    });
    await post(
      assetPath + '/activation',
      { active: true, version: 6 },
      { ids: [id], status: 409 },
    );
  });

  it('B — serializes competing equipment allocations and permits release only by the current owner', async () => {
    const id = await register('P1402-EXCLUSIVE');
    const active = await inspectAndRelease(id);
    expect(active).toMatchObject({
      technicalCondition: 'SERVICEABLE',
      eligible: true,
      available: true,
      reserved: false,
    });
    const actors = [data.auditor, manager];
    const start = await Promise.all(
      actors.map((actor) =>
        post(
          assetPath + '/reservations',
          {
            purpose: 'OPERATIONS',
            version: active.version,
          },
          { ids: [id], actor, status: 'conflict-race' },
        ),
      ),
    );
    expect(start.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    const winner = start.findIndex((r) => r.status === 200);
    const seat = start[winner].body.data.reservationId as string;
    const occupied = await asset(id);
    expect(occupied).toMatchObject({
      eligible: true,
      available: false,
      reserved: true,
      version: active.version + 1,
    });
    expect(
      await scalar(
        'SELECT count(*)::int AS value FROM hospitalflow_equipment.reservations WHERE asset_id=$1 AND released_at IS NULL',
        [id],
      ),
    ).toBe(1);
    expect(
      await scalar(
        `SELECT count(*)::int AS value FROM hospitalflow_workflow.outbox
      WHERE event_type='equipment.reservation.created' AND payload->>'resourceId'=$1`,
        [seat],
      ),
    ).toBe(1);

    const listed = await get(assetPath + '/reservations', {
      ids: [id],
      actor: actors[winner],
      query: { limit: '1' },
    });
    expect(listed.body.data).toEqual([
      expect.objectContaining({
        reservationId: seat,
        phase: 'ACTIVE',
        purpose: 'OPERATIONS',
        heldByCaller: true,
      }),
    ]);
    const cursor = listed.body.meta.pagination.nextCursor as string;
    expect(cursor).toBeTypeOf('string');
    await get(assetPath + '/reservations', {
      ids: [id],
      actor: actors[1 - winner],
      query: { cursor },
      status: 400,
    });
    await post(
      assetPath + '/reservations/{reservationId}/release',
      { version: occupied.version },
      { ids: [id, seat], actor: actors[1 - winner], status: 404 },
    );
    const key = randomUUID();
    const release = await post(
      assetPath + '/reservations/{reservationId}/release',
      { version: occupied.version },
      { ids: [id, seat], actor: actors[winner], key },
    );
    const replay = await post(
      assetPath + '/reservations/{reservationId}/release',
      { version: occupied.version },
      { ids: [id, seat], actor: actors[winner], key },
    );
    expect(replay.body.data).toEqual(release.body.data);
    expect(await asset(id)).toMatchObject({
      available: true,
      reserved: false,
      version: occupied.version + 1,
    });
  });

  it('C — uses a single canonical reservation boundary in Transport and Equipment', async () => {
    expect(await asset(transportAsset)).toMatchObject({
      assetId: transportAsset,
      transportReference: 'P1402-SHARED-WHEELCHAIR',
      eligible: false,
    });
    await post(
      assetPath + '/steward',
      { departmentId: data.department, version: 0 },
      { ids: [transportAsset] },
    );
    const serviceable = await inspectAndRelease(
      transportAsset,
      transportRevision,
    );
    expect(serviceable).toMatchObject({
      assetId: transportAsset,
      transportReference: 'P1402-SHARED-WHEELCHAIR',
      available: true,
    });
    const target = await scalar<string>(
      'SELECT room_id AS value FROM hospitalflow_cleaning.locations WHERE id=$1',
      [data.otherLocationId],
    );
    const created = await post(
      '/requests',
      {
        patientId: data.patient.patientId,
        encounterId: data.patient.encounterId,
        expectedLocationId: data.patient.encounterLocationId,
        destinationRoomId: target,
        modeId: transportMode,
        kind: 'TEMPORARY',
        purpose: 'EXAMINATION',
      },
      { base: internalTransportPath, actor: data.nurse, status: 201 },
    );
    const trip = created.body.data.id as string;
    const transportReserve = '/requests/{requestId}/equipment-reservations';
    const transportOptions = {
      base: internalTransportPath,
      actor: coordinator,
      ids: [trip],
    };
    const reserved = await post(
      transportReserve,
      { version: 0, equipmentId: transportAsset },
      transportOptions,
    );
    const shared = reserved.body.data.id as string;
    const reservations = (
      await get(assetPath + '/reservations', { ids: [transportAsset] })
    ).body.data;
    expect(reservations).toContainEqual(
      expect.objectContaining({
        reservationId: shared,
        purpose: 'TRANSPORT',
        phase: 'IMMEDIATE_HELD',
        heldByCaller: false,
      }),
    );
    expect(reservations[0]).not.toHaveProperty('requestId');
    const held = await asset(transportAsset);
    await post(
      assetPath + '/reservations',
      { purpose: 'OPERATIONS', version: held.version },
      { ids: [transportAsset], status: 409 },
    );
    await post(
      assetPath + '/reservations/{reservationId}/release',
      { version: held.version },
      { ids: [transportAsset, shared], status: 404 },
    );
    await post(
      '/requests/{requestId}/equipment-releases',
      { version: 1 },
      transportOptions,
    );
    const freed = await asset(transportAsset);
    expect(freed).toMatchObject({ available: true, reserved: false });
    const equipmentHold = (
      await post(
        assetPath + '/reservations',
        { purpose: 'OPERATIONS', version: freed.version },
        { ids: [transportAsset] },
      )
    ).body.data.reservationId as string;
    await post(
      transportReserve,
      { version: 2, equipmentId: transportAsset },
      { ...transportOptions, status: 409 },
    );
    expect(
      await scalar(
        'SELECT id AS value FROM hospitalflow_equipment.reservations WHERE asset_id=$1 AND released_at IS NULL',
        [transportAsset],
      ),
    ).toBe(equipmentHold);
    expect(
      await scalar(
        'SELECT count(*)::int AS value FROM hospitalflow_transport.equipment_reservations WHERE equipment_id=$1 AND released_at IS NULL',
        [transportAsset],
      ),
    ).toBe(0);
    await post(
      assetPath + '/reservations/{reservationId}/release',
      { version: (await asset(transportAsset)).version },
      { ids: [transportAsset, equipmentHold] },
    );
  });

  async function createWork(id: string, defectId?: string) {
    const current = await asset(id);
    const created = await post(
      '/maintenance',
      {
        assetId: id,
        departmentId: data.department,
        ...(defectId
          ? { kind: 'CORRECTIVE', defectId }
          : { kind: 'INSPECTION' }),
        version: current.version,
      },
      { actor: manager },
    );
    return created.body.data.requestId as string;
  }

  async function assignWork(req: string, technician = worker) {
    const offered = await post(
      workPath + '/assignments',
      {
        staffId: technician.staffId,
        replaceActive: false,
        version: (await job(req)).version,
      },
      { ids: [req], actor: manager },
    );
    const id = offered.body.data.assignmentId as string;
    await post(
      workPath + '/assignments/{assignmentId}/response',
      { accept: true, version: (await job(req)).version },
      {
        ids: [req, id],
        actor: technician,
      },
    );
    return id;
  }

  const record = async (
    req: string,
    description: string,
    technician = worker,
  ) =>
    post(
      workPath + '/work-records',
      { description, version: (await job(req)).version },
      { ids: [req], actor: technician },
    );
  const inspectWork = async (
    id: string,
    slot: string,
    outcome: 'PASS' | 'FAILED',
    technician = worker,
  ) =>
    (
      await post(
        assetPath + '/inspections',
        {
          reservationId: slot,
          revisionId: revision,
          results: { SYNTHETIC_CHECK: outcome },
          version: (await asset(id)).version,
        },
        { ids: [id], actor: technician },
      )
    ).body.data.inspectionId as string;
  const submit = async (req: string, inspectionId: string) =>
    (
      await post(
        workPath + '/submissions',
        { inspectionId, version: (await job(req)).version },
        { ids: [req], actor: worker },
      )
    ).body.data.submissionId as string;

  it('D — protects active-use responsibility through a fault and blocks maintenance until release', async () => {
    const id = await register('P1402-ACTIVE-FAULT');
    const ready = await inspectAndRelease(id);
    const hold = (
      await post(
        assetPath + '/reservations',
        { purpose: 'OPERATIONS', version: ready.version },
        { ids: [id] },
      )
    ).body.data.reservationId as string;
    const held = await asset(id);
    const defect = (
      await post(
        assetPath + '/defects',
        {
          severity: 'URGENT',
          description: 'Synthetic defect during use',
          version: held.version,
        },
        { ids: [id], actor: data.nurse },
      )
    ).body.data.defectId as string;
    const restricted = await asset(id);
    expect(restricted).toMatchObject({
      technicalCondition: 'DEFECT_REPORTED',
      eligible: false,
      available: false,
      reserved: true,
    });
    await post(
      assetPath + '/restrictions',
      { reason: 'SAFETY_CONCERN', version: restricted.version },
      { ids: [id], actor: manager },
    );
    expect(await asset(id)).toMatchObject({
      technicalCondition: 'OUT_OF_SERVICE',
      available: false,
      reserved: true,
    });
    expect(
      (
        await get(assetPath + '/history', {
          ids: [id],
          query: { kind: 'defect' },
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        defectId: defect,
        severity: 'URGENT',
        resolvedAt: null,
      }),
    ]);
    expect(
      (
        await get(assetPath + '/history', {
          ids: [id],
          query: { kind: 'event' },
        })
      ).body.data,
    ).toContainEqual(
      expect.objectContaining({
        eventType: 'equipment.restriction.recorded',
        facts: expect.objectContaining({ reservationState: 'IN_USE' }),
      }),
    );
    await post(
      assetPath + '/reservations',
      { purpose: 'OPERATIONS', version: (await asset(id)).version },
      { ids: [id], actor: manager, status: 409 },
    );
    const req = await createWork(id, defect);
    await assignWork(req);
    const accepted = await job(req);
    await post(
      workPath + '/start',
      { version: accepted.version },
      { ids: [req], actor: worker, status: 409 },
    );
    expect(await job(req)).toEqual(accepted);
    expect(
      (await get(assetPath + '/reservations', { ids: [id] })).body.data,
    ).toContainEqual(
      expect.objectContaining({ reservationId: hold, phase: 'ACTIVE' }),
    );
    await post(
      assetPath + '/reservations/{reservationId}/release',
      { version: (await asset(id)).version },
      { ids: [id, hold] },
    );
    const serviceHold = (
      await post(
        workPath + '/start',
        { version: accepted.version },
        { ids: [req], actor: worker },
      )
    ).body.data.reservationId as string;
    expect(
      (await get(assetPath + '/reservations', { ids: [id] })).body.data,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reservationId: hold, phase: 'RELEASED' }),
        expect.objectContaining({
          reservationId: serviceHold,
          phase: 'ACTIVE',
          purpose: 'MAINTENANCE',
        }),
      ]),
    );
    expect(await asset(id)).toMatchObject({
      technicalCondition: 'UNDER_MAINTENANCE',
      eligible: false,
    });
  });

  it('E, F and H — records corrective work, preserves rejection and requires verified return to service', async () => {
    const id = await register('P1402-REPAIR');
    const created = await asset(id);
    const defect = (
      await post(
        assetPath + '/defects',
        {
          severity: 'OBSERVED',
          description: 'Synthetic defect before repair',
          version: created.version,
        },
        { ids: [id], actor: worker },
      )
    ).body.data.defectId as string;
    const req = await createWork(id, defect);
    expect(
      (
        await get('/maintenance', {
          actor: manager,
          query: { assetId: id, departmentId: data.department },
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        assetId: id,
        requestId: req,
        defectId: defect,
        taskStatus: 'PENDING',
      }),
    ]);
    expect(
      (
        await get('/departments/{departmentId}/workers', {
          ids: [data.department],
          actor: manager,
        })
      ).body.data,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ staffId: worker.staffId }),
        expect.objectContaining({ staffId: verifier.staffId }),
      ]),
    );
    await post(
      workPath + '/priority',
      { priority: 'HIGH', version: 0 },
      { ids: [req], actor: manager },
    );
    expect(await job(req)).toMatchObject({ priority: 'HIGH', version: 1 });
    await assignWork(req);

    const slot = (
      await post(
        workPath + '/start',
        { version: (await job(req)).version },
        { ids: [req], actor: worker },
      )
    ).body.data.reservationId as string;
    const firstWork = (await record(req, 'Synthetic first repair')).body.data
      .workId as string;
    const failed = await inspectWork(id, slot, 'FAILED');
    const first = await submit(req, failed);
    const pending = await job(req);
    const current = await asset(id);
    expect(current).toMatchObject({
      technicalCondition: 'PENDING_VERIFICATION',
      reserved: true,
      available: false,
    });
    await post(
      assetPath + '/return-to-service',
      { inspectionId: failed, version: current.version },
      { ids: [id], status: 409 },
    );

    const verification = workPath + '/submissions/{submissionId}/verification';
    await post(
      verification,
      { decision: 'APPROVE', version: pending.version },
      { ids: [req, first], actor: verifier, status: 409 },
    );
    await post(
      verification,
      {
        decision: 'REJECT',
        reason: 'FAILED_INSPECTION',
        version: pending.version,
      },
      { ids: [req, first], actor: worker, status: 404 },
    );
    await post(
      verification,
      {
        decision: 'REJECT',
        reason: 'FAILED_INSPECTION',
        version: pending.version,
      },
      { ids: [req, first], actor: verifier },
    );
    expect(await job(req)).toMatchObject({
      attempt: 2,
      taskStatus: 'IN_PROGRESS',
      reservationId: slot,
    });
    expect(
      (
        await get(workPath + '/history', {
          ids: [req],
          query: { kind: 'verification' },
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        submissionId: first,
        status: 'REJECTED',
        rejectionReason: 'FAILED_INSPECTION',
        inspectionId: failed,
        attempt: 1,
      }),
    ]);
    await record(req, 'Synthetic corrected repair');
    const passing = await inspectWork(id, slot, 'PASS');
    const second = await submit(req, passing);
    await post(
      verification,
      { decision: 'APPROVE', version: (await job(req)).version },
      { ids: [req, second], actor: verifier },
    );
    expect(await asset(id)).toMatchObject({
      technicalCondition: 'VERIFIED',
      eligible: false,
      available: false,
      reserved: true,
    });
    await post(
      assetPath + '/return-to-service',
      { inspectionId: passing, version: (await asset(id)).version },
      { ids: [id], status: 409 },
    );
    await post(
      workPath + '/finish',
      { cancel: false, version: (await job(req)).version },
      { ids: [req], actor: manager },
    );
    const completed = await asset(id);
    expect(completed).toMatchObject({
      technicalCondition: 'VERIFIED',
      eligible: false,
      reserved: false,
    });
    expect(await job(req)).toMatchObject({
      taskStatus: 'COMPLETED',
      requestStatus: 'COMPLETED',
    });
    await post(
      assetPath + '/return-to-service',
      { inspectionId: failed, version: completed.version },
      { ids: [id], status: 409 },
    );
    await post(
      assetPath + '/return-to-service',
      { inspectionId: passing, version: completed.version },
      { ids: [id], actor: manager },
    );
    expect(await asset(id)).toMatchObject({
      technicalCondition: 'SERVICEABLE',
      eligible: true,
      available: true,
    });
    expect(
      (
        await get(assetPath + '/history', {
          ids: [id],
          query: { kind: 'inspection' },
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        inspectionId: passing,
        passed: true,
        items: [
          {
            code: 'SYNTHETIC_CHECK',
            label: 'Synthetic observation',
            mandatory: true,
            outcome: 'PASS',
          },
        ],
      }),
      expect.objectContaining({ inspectionId: failed, passed: false }),
    ]);
    expect(
      (
        await get(workPath + '/history', {
          ids: [req],
          query: { kind: 'work' },
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({ attempt: 2 }),
      expect.objectContaining({ workId: firstWork, attempt: 1 }),
    ]);
    expect(
      (
        await get(workPath + '/history', {
          ids: [req],
          query: { kind: 'verification' },
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        submissionId: second,
        attempt: 2,
        status: 'APPROVED',
      }),
      expect.objectContaining({ submissionId: first, status: 'REJECTED' }),
    ]);
    expect(
      (
        await get(assetPath + '/history', {
          ids: [id],
          query: { kind: 'defect' },
        })
      ).body.data,
    ).toEqual([
      expect.objectContaining({
        defectId: defect,
        resolvedAt: expect.any(String),
      }),
    ]);
  });

  it('G — generates one preventive occurrence for a hospital-local date with revision and authorization checks', async () => {
    const id = await register('P1402-PREVENTIVE');
    const today = await scalar<string>(
      `SELECT to_char(timezone(timezone,statement_timestamp()),'YYYY-MM-DD') AS value
      FROM hospitalflow.hospitals WHERE id=$1`,
      [data.hospital],
    );
    const day = (offset: number) =>
      new Date(Date.parse(today + 'T00:00:00Z') + offset * 86_400_000)
        .toISOString()
        .slice(0, 10);
    const schedulePath = assetPath + '/preventive-schedule';
    const terms = {
      departmentId: data.department,
      active: true,
      startDate: day(-4),
      endDate: day(1),
      intervalDays: 2,
      version: 0,
    };
    await post(schedulePath, terms, { ids: [id], actor: worker, status: 403 });
    const response = await post(schedulePath, terms, {
      ids: [id],
      actor: manager,
    });
    const schedule = response.body.data.scheduleId as string;
    const metadata = await get('/hospitals/context/metadata', {
      base: '',
      actor: manager,
    });
    const current = await get(schedulePath, { ids: [id], actor: manager });
    expect(current.body.data).toMatchObject({
      scheduleId: schedule,
      timeZone: metadata.body.hospital.timeZone,
      version: 1,
      startDate: terms.startDate,
      endDate: terms.endDate,
    });
    const occurrences = '/preventive-schedules/{scheduleId}/occurrences';
    const generate = { ids: [schedule], actor: manager };
    await post(
      occurrences,
      { dueDate: day(-1), version: 1 },
      { ...generate, status: 409 },
    );
    await post(
      occurrences,
      { dueDate: today, version: 1 },
      { ...generate, actor: worker, status: 403 },
    );
    const key = randomUUID();
    const [a, b] = await Promise.all([
      post(occurrences, { dueDate: today, version: 1 }, { ...generate, key }),
      post(occurrences, { dueDate: today, version: 1 }, generate),
    ]);
    expect(a.body.data).toEqual(b.body.data);
    const req = a.body.data.requestId as string;
    expect(await job(req)).toMatchObject({ assetId: id, kind: 'PREVENTIVE' });
    expect((await get(occurrences, generate)).body.data).toEqual([
      expect.objectContaining({
        dueDate: today,
        requestId: req,
        revisionId: current.body.data.revisionId,
      }),
    ]);
    expect(
      await scalar(
        'SELECT count(*)::int AS value FROM hospitalflow_equipment.preventive_occurrences WHERE schedule_id=$1',
        [schedule],
      ),
    ).toBe(1);
    await post(
      occurrences,
      { dueDate: day(-2), version: 1 },
      { ...generate, key, status: 409 },
    );

    await post(
      schedulePath,
      { ...terms, active: false, version: 1 },
      { ids: [id], actor: manager },
    );
    const stale = await post(
      occurrences,
      { dueDate: day(-2), version: 1 },
      { ...generate, status: 409 },
    );
    expect(stale.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    await post(
      occurrences,
      { dueDate: day(-2), version: 2 },
      { ...generate, status: 409 },
    );
    expect(
      (await get('/preventive-schedules/{scheduleId}/revisions', generate)).body
        .data,
    ).toEqual([
      expect.objectContaining({ version: 2, active: false }),
      expect.objectContaining({ version: 1, active: true }),
    ]);
    await get(occurrences, {
      ids: [schedule],
      actor: foreignAdmin,
      hospital: data.foreignHospital,
      status: 404,
    });
  });

  it('preserves the planner and authorizes only the accepted technician to inspect an active planned slot', async () => {
    const id = await register('P1402-PLANNED-SLOT');
    await post(
      '/maintenance',
      {
        assetId: id,
        departmentId: data.department,
        kind: 'CORRECTIVE',
        version: 0,
      },
      { actor: manager, status: 400 },
    );
    const defect = await post(
      assetPath + '/defects',
      {
        severity: 'OBSERVED',
        description: 'Synthetic scheduled repair',
        version: 0,
      },
      { actor: worker, ids: [id] },
    );
    const req = await createWork(id, defect.body.data.defectId as string);
    await assignWork(req);
    const plan = workPath + '/plans';
    const startsAt = Date.now() + 4700;
    const planned = await post(
      plan,
      {
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(startsAt + 120_000).toISOString(),
        version: (await job(req)).version,
      },
      { ids: [req], actor: manager },
    );
    const slot = planned.body.data.reservationId as string;
    expect((await job(req)).reservationId).toBe(slot);
    expect(
      (await get(assetPath + '/reservations', { ids: [id] })).body.data,
    ).toEqual([
      expect.objectContaining({
        reservationId: slot,
        phase: 'PLANNED',
        purpose: 'MAINTENANCE',
      }),
    ]);
    const confirmPath = workPath + '/plans/{reservationId}/decision';
    await post(
      confirmPath,
      { decision: 'CONFIRM', version: (await job(req)).version },
      { ids: [req, slot], actor: manager },
    );
    await delay(Math.max(0, startsAt - Date.now() + 110));
    expect(
      (
        await post(
          workPath + '/start',
          { version: (await job(req)).version },
          { ids: [req], actor: worker },
        )
      ).body.data.reservationId,
    ).toBe(slot);
    const staged = await asset(id);
    await post(
      assetPath + '/inspections',
      {
        reservationId: slot,
        revisionId: revision,
        results: { SYNTHETIC_CHECK: 'PASS' },
        version: staged.version,
      },
      { ids: [id], actor: verifier, status: 404 },
    );
    await record(req, 'Synthetic repair in the scheduled slot');
    const evidence = await inspectWork(id, slot, 'PASS');
    expect(
      await scalar(
        'SELECT reserved_by_staff_id AS value FROM hospitalflow_equipment.reservations WHERE id=$1',
        [slot],
      ),
    ).toBe(manager.staffId);
    expect(
      await scalar(
        'SELECT inspector_staff_id AS value FROM hospitalflow_equipment.inspections WHERE id=$1',
        [evidence],
      ),
    ).toBe(worker.staffId);
    expect(
      (await get(assetPath + '/reservations', { ids: [id] })).body.data,
    ).toEqual([
      expect.objectContaining({ reservationId: slot, phase: 'ACTIVE' }),
    ]);
    await post(
      confirmPath,
      { decision: 'CANCEL', version: (await job(req)).version },
      { ids: [req, slot], actor: manager, status: 409 },
    );
    await post(
      workPath + '/finish',
      { cancel: true, version: (await job(req)).version },
      { ids: [req], actor: manager, status: 409 },
    );
  });

  it('I — revalidates tenants, departments, signed cursor scope, memberships and revoked assignments', async () => {
    const id = await register('P1402-ISOLATION');
    await register('P1402-CURSOR');
    await http
      .get(equipmentPath + '/assets')
      .set('X-Hospital-Id', data.hospital)
      .expect(401);
    await get(assetPath, {
      ids: [id],
      actor: worker,
      hospital: data.foreignHospital,
      status: 403,
    });
    await get(assetPath, {
      ids: [id],
      actor: foreignAdmin,
      hospital: data.foreignHospital,
      status: 404,
    });
    await get(assetPath, { ids: [id], actor: outsider, status: 404 });
    await get(assetPath + '/history', {
      ids: [id],
      actor: outsider,
      query: { kind: 'defect' },
      status: 404,
    });
    await get('/departments/{departmentId}/workers', {
      ids: [data.otherDepartment],
      actor: manager,
      status: 404,
    });
    const first = await get('/assets', {
      actor: worker,
      query: { limit: '1', departmentId: data.department },
    });
    const cursor = first.body.meta.pagination.nextCursor as string;
    expect(cursor).toBeTypeOf('string');
    const second = await get('/assets', {
      actor: worker,
      query: { limit: '1', departmentId: data.department, cursor },
    });
    expect(second.body.data[0].assetId).not.toBe(first.body.data[0].assetId);
    await get('/assets', {
      actor: worker,
      query: { limit: '101' },
      status: 400,
    });
    await get('/assets', {
      actor: worker,
      query: { departmentId: data.department, onlyAvailable: 'true', cursor },
      status: 400,
    });
    await get('/assets', {
      actor: verifier,
      query: { departmentId: data.department, cursor },
      status: 400,
    });
    await get('/assets', {
      actor: outsider,
      query: { departmentId: data.department },
      status: 404,
    });

    const assigned = await data.actor(['MAINTENANCE_STAFF'], data.department);
    const req = await createWork(id);
    const firstOffer = (
      await post(
        workPath + '/assignments',
        { staffId: assigned.staffId, replaceActive: false, version: 0 },
        { ids: [req], actor: manager },
      )
    ).body.data.assignmentId as string;
    const acceptPath = workPath + '/assignments/{assignmentId}/response';
    const accepted = { accept: true, version: 1 };
    const key = randomUUID();
    await post(acceptPath, accepted, {
      ids: [req, firstOffer],
      actor: assigned,
      key,
    });
    const replaced = (
      await post(
        workPath + '/assignments',
        { staffId: worker.staffId, replaceActive: true, version: 2 },
        { ids: [req], actor: manager },
      )
    ).body.data.assignmentId as string;
    expect(replaced).not.toBe(firstOffer);
    await post(acceptPath, accepted, {
      ids: [req, firstOffer],
      actor: assigned,
      key,
      status: 404,
    });
    await post(
      workPath + '/start',
      { version: 3 },
      { ids: [req], actor: assigned, status: 404 },
    );
    await owner.query(
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      [assigned.membershipId],
    );
    await get(assetPath, { ids: [id], actor: assigned, status: 403 });
    await post(acceptPath, accepted, {
      ids: [req, firstOffer],
      actor: assigned,
      key,
      status: 403,
    });
    await post(
      workPath + '/finish',
      { cancel: true, version: 3 },
      { ids: [req], actor: manager },
    );
    expect(await job(req)).toMatchObject({
      requestStatus: 'CANCELLED',
      taskStatus: 'CANCELLED',
    });
  });

  it('I — rolls back defects, restrictions, claims, audit and outbox when a late write fails', async () => {
    const id = await register('P1402-ATOMIC');
    const before = await asset(id);
    const key = randomUUID();
    const body = {
      severity: 'OBSERVED',
      description: 'Synthetic failure test',
      version: before.version,
    };
    const evidence = () =>
      owner.query(
        `SELECT
      (SELECT count(*)::int FROM hospitalflow_equipment.defects WHERE asset_id=$1) AS defects,
      (SELECT count(*)::int FROM hospitalflow_workflow.workflow_events
        WHERE hospital_id=$2 AND (resource_id=$1 OR details->>'assetId'=$1::text)) AS events,
      (SELECT count(*)::int FROM hospitalflow_workflow.outbox o
        JOIN hospitalflow_workflow.workflow_events e ON e.id=o.event_id
        WHERE e.hospital_id=$2 AND (e.resource_id=$1 OR e.details->>'assetId'=$1::text)) AS outbox,
      (SELECT count(*)::int FROM hospitalflow_workflow.idempotency WHERE hospital_id=$2 AND key=$3) AS claims`,
        [id, data.hospital, key],
      );
    const original = (await evidence()).rows[0];
    await owner.query(`
      CREATE FUNCTION hospitalflow_meta.p1402_reject_outbox() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic late outbox rejection' USING ERRCODE='23514'; END; $$;
      CREATE TRIGGER p1402_reject_outbox BEFORE INSERT ON hospitalflow_workflow.outbox
      FOR EACH ROW WHEN (NEW.event_type='equipment.defect.reported')
      EXECUTE FUNCTION hospitalflow_meta.p1402_reject_outbox();`);
    try {
      const denied = await post(assetPath + '/defects', body, {
        ids: [id],
        key,
        actor: data.nurse,
        status: 409,
      });
      expect(denied.body.error.code).toBe('BUSINESS_STATE_CONFLICT');
      expect(await asset(id)).toEqual(before);
      expect((await evidence()).rows[0]).toEqual(original);
    } finally {
      await owner.query(`DROP TRIGGER p1402_reject_outbox ON hospitalflow_workflow.outbox;
        DROP FUNCTION hospitalflow_meta.p1402_reject_outbox();`);
    }
    const saved = await post(assetPath + '/defects', body, {
      ids: [id],
      actor: data.nurse,
      key,
    });
    expect(
      (
        await post(assetPath + '/defects', body, {
          ids: [id],
          actor: data.nurse,
          key,
        })
      ).body.data,
    ).toEqual(saved.body.data);
    const conflict = await post(
      assetPath + '/defects',
      { ...body, severity: 'URGENT' },
      { ids: [id], actor: data.nurse, key, status: 409 },
    );
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    const final = (await evidence()).rows[0];
    expect(final).toEqual({
      defects: 1,
      events: original.events + 2,
      outbox: original.outbox + 2,
      claims: 1,
    });
  });

  it('J — validates every Equipment operation against OpenAPI and checks production health and route exclusions', async () => {
    const expected = Object.entries(document.paths)
      .filter(([path]) => path.startsWith(equipmentPath + '/'))
      .flatMap(([path, operations]) =>
        Object.keys(operations).map(
          (method) => method.toUpperCase() + ' ' + path,
        ),
      );
    expect(expected).toHaveLength(39);
    expect([...observed].sort()).toEqual(expected.sort());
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
