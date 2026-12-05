import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { validateConfig } from '../../src/config/app-config.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import { hasHospitalPermission } from '../../src/modules/database/hospital-authorization.js';
import {
  foundationMigration,
  identityMigration,
  organizationMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = { id: string; email: null; membership: string };
const org = 'hospitalflow_org';
const buildingRead = 'organization.building.read';
const buildingManage = 'organization.building.manage';

describe('Hospital organizational structure on PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let service: DatabaseService;
  let hospitalA: string;
  let hospitalB: string;
  let adminA: Actor;
  let adminB: Actor;
  let cleaner: Actor;
  let a: Awaited<ReturnType<typeof tree>>;
  let b: Awaited<ReturnType<typeof tree>>;
  let initialHistory: Awaited<ReturnType<typeof history>>;
  let extendedHistory: typeof initialHistory;
  let previousState: Awaited<ReturnType<typeof protectedRecords>>;

  async function identifier(sql: string, values: (string | number)[] = []) {
    return (await owner.query<{ id: string }>(sql, values)).rows[0].id;
  }

  async function hospital(code: string) {
    return identifier(
      "INSERT INTO hospitalflow.hospitals (code, name, timezone) VALUES ($1, 'Spital testues', 'UTC') RETURNING id",
      [code],
    );
  }

  async function actor(hospitalId: string, role: string): Promise<Actor> {
    const id = randomUUID();
    const profile = await identifier(
      "INSERT INTO hospitalflow_iam.application_profiles (auth_user_id, display_name) VALUES ($1, 'Përdorues testues') RETURNING id",
      [id],
    );
    const membership = await identifier(
      "INSERT INTO hospitalflow_iam.hospital_memberships (hospital_id, profile_id, status) VALUES ($1, $2, 'ACTIVE') RETURNING id",
      [hospitalId, profile],
    );
    await owner.query(
      'INSERT INTO hospitalflow_iam.membership_roles (membership_id, role_id) SELECT $1, id FROM hospitalflow_iam.roles WHERE code = $2',
      [membership, role],
    );
    return { id, email: null, membership };
  }

  async function tree(hospitalId: string) {
    const building = await identifier(
      `INSERT INTO ${org}.buildings (hospital_id, code, name) VALUES ($1, 'MAIN', 'Ndërtesa kryesore') RETURNING id`,
      [hospitalId],
    );
    const floor = await identifier(
      `INSERT INTO ${org}.floors (hospital_id, building_id, floor_number, name) VALUES ($1, $2, 0, 'Përdhesa') RETURNING id`,
      [hospitalId, building],
    );
    const department = await identifier(
      `INSERT INTO ${org}.departments (hospital_id, code, name) VALUES ($1, 'ORG', 'Departament testues') RETURNING id`,
      [hospitalId],
    );
    const ward = await identifier(
      `INSERT INTO ${org}.wards (hospital_id, department_id, code, name) VALUES ($1, $2, 'WARD', 'Repart testues') RETURNING id`,
      [hospitalId, department],
    );
    const room = await identifier(
      `INSERT INTO ${org}.rooms (hospital_id, floor_id, code, room_type) VALUES ($1, $2, 'R1', 'INPATIENT') RETURNING id`,
      [hospitalId, floor],
    );
    const bed = await identifier(
      `INSERT INTO ${org}.beds (hospital_id, room_id, code) VALUES ($1, $2, 'BED') RETURNING id`,
      [hospitalId, room],
    );
    return { building, floor, department, ward, room, bed };
  }

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(`
      SELECT migration_name, checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)
    ).rows;
  }

  async function protectedRecords() {
    return (
      await owner.query(
        `SELECT h.id, h.tableoid::text AS hospital_oid, m.id AS membership,
      m.tableoid::text AS membership_oid, p.auth_user_id, a.role_id
      FROM hospitalflow.hospitals h JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id = h.id
      JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
      JOIN hospitalflow_iam.membership_roles a ON a.membership_id = m.id
      WHERE m.id = $1`,
        [adminA.membership],
      )
    ).rows;
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p0203_test');
    owner = await fixture.connect(roles.migration);
    const config = await fixture.stageMigrations('identity');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', config]);
    initialHistory = await history();
    hospitalA = await hospital('ORG-A');
    hospitalB = await hospital('ORG-B');
    adminA = await actor(hospitalA, 'HOSPITAL_ADMIN');
    previousState = await protectedRecords();
    const organization = await fixture.stageMigrations('organization');
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      organization,
    ]);
    extendedHistory = await history();
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      organization,
    ]);
    expect((await history()).slice(0, extendedHistory.length)).toEqual(
      extendedHistory,
    );
    await runPrisma(fixture, owner, ['migrate', 'deploy']);

    a = await tree(hospitalA);
    b = await tree(hospitalB);
    adminB = await actor(hospitalB, 'HOSPITAL_ADMIN');
    cleaner = await actor(hospitalA, 'CLEANER');
    runtime = await fixture.connect(roles.runtime);
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('deploys incrementally over IAM and preserves both previous checksums and deployed Hospital and IAM records', async () => {
    expect(initialHistory.map((row) => row.migration_name)).toEqual([
      foundationMigration,
      identityMigration,
    ]);
    expect(extendedHistory.map((row) => row.migration_name)).toEqual([
      foundationMigration,
      identityMigration,
      organizationMigration,
    ]);
    expect(extendedHistory.slice(0, 2)).toEqual(initialHistory);
    expect((await history()).slice(0, extendedHistory.length)).toEqual(
      extendedHistory,
    );
    expect(previousState).toHaveLength(1);
    expect(await protectedRecords()).toEqual(previousState);
  });

  it('introspects the organization schema and compares it with the Prisma data model', async () => {
    const result = await runPrisma(fixture, owner, ['db', 'pull', '--print']);
    for (const model of [
      'Building',
      'Floor',
      'Department',
      'Ward',
      'Room',
      'Bed',
      'RoomAssignment',
      'OrganizationEvent',
    ]) {
      expect(result.stdout).toContain('model ' + model + ' {');
    }
    await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
    await expect(
      runPrisma(fixture, owner, [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-empty',
        '--exit-code',
      ]),
    ).rejects.toThrow(/exit 2/);
  });

  it('accepts the complete physical and organizational hierarchy and reuses local codes in different hospitals', async () => {
    const result = await owner.query(
      `SELECT b.hospital_id, b.code AS building, f.floor_number, r.code AS room, bed.code AS bed
      FROM ${org}.buildings b JOIN ${org}.floors f ON f.building_id = b.id
      JOIN ${org}.rooms r ON r.floor_id = f.id JOIN ${org}.beds bed ON bed.room_id = r.id
      WHERE b.id IN ($1,$2)`,
      [a.building, b.building],
    );
    expect(result.rows).toHaveLength(2);
    expect(result.rows).toEqual(
      expect.arrayContaining(
        [hospitalA, hospitalB].map((hospital_id) => ({
          hospital_id,
          building: 'MAIN',
          floor_number: 0,
          room: 'R1',
          bed: 'BED',
        })),
      ),
    );
    const ward = await owner.query(
      `SELECT department_id FROM ${org}.wards WHERE id = $1`,
      [a.ward],
    );
    expect(ward.rows).toEqual([{ department_id: a.department }]);
  });

  it('supports negative basement floors and zero as the ground floor', async () => {
    await owner.query(
      `INSERT INTO ${org}.floors (hospital_id, building_id, floor_number, name) VALUES ($1,$2,-1,'Bodrumi')`,
      [hospitalA, a.building],
    );
    const rows = await owner.query(
      `SELECT floor_number FROM ${org}.floors WHERE building_id = $1 ORDER BY floor_number`,
      [a.building],
    );
    expect(rows.rows).toEqual([{ floor_number: -1 }, { floor_number: 0 }]);
  });

  it.each([
    [
      'building',
      () => [hospitalA],
      "buildings (hospital_id, code, name) VALUES ($1, 'MAIN', 'Test')",
    ],
    [
      'floor',
      () => [hospitalA, a.building],
      "floors (hospital_id, building_id, floor_number, name) VALUES ($1, $2, 0, 'Test')",
    ],
    [
      'department',
      () => [hospitalA],
      "departments (hospital_id, code, name) VALUES ($1, 'ORG', 'Test')",
    ],
    [
      'ward',
      () => [hospitalA, a.department],
      "wards (hospital_id, department_id, code, name) VALUES ($1, $2, 'WARD', 'Test')",
    ],
    [
      'room',
      () => [hospitalA, a.floor],
      "rooms (hospital_id, floor_id, code, room_type) VALUES ($1, $2, 'R1', 'INPATIENT')",
    ],
    [
      'bed',
      () => [hospitalA, a.room],
      "beds (hospital_id, room_id, code) VALUES ($1, $2, 'BED')",
    ],
  ] as const)(
    'rejects duplicate local %s identifiers',
    async (_label, args, sql) => {
      await expect(
        owner.query(`INSERT INTO ${org}.${sql}`, args()),
      ).rejects.toMatchObject({ code: '23505' });
    },
  );

  it.each([
    [
      'building hospital',
      () => [randomUUID()],
      "buildings (hospital_id, code, name) VALUES ($1,'NEW','Test')",
    ],
    [
      'floor building',
      () => [hospitalA, b.building],
      "floors (hospital_id, building_id, floor_number, name) VALUES ($1,$2,1,'Test')",
    ],
    [
      'room floor',
      () => [hospitalA, b.floor],
      "rooms (hospital_id, floor_id, code, room_type) VALUES ($1,$2,'NEW','INPATIENT')",
    ],
    [
      'ward department',
      () => [hospitalA, b.department],
      "wards (hospital_id, department_id, code, name) VALUES ($1,$2,'NEW','Test')",
    ],
    [
      'bed room',
      () => [hospitalA, b.room],
      "beds (hospital_id, room_id, code) VALUES ($1,$2,'NEW')",
    ],
    [
      'department location',
      () => [hospitalA, a.room, b.department],
      'room_assignments (hospital_id, room_id, department_id) VALUES ($1,$2,$3)',
    ],
    [
      'ward location',
      () => [hospitalA, a.room, a.department, b.ward],
      'room_assignments (hospital_id, room_id, department_id, ward_id) VALUES ($1,$2,$3,$4)',
    ],
  ] as const)(
    'rejects invalid or foreign %s parents at the database layer',
    async (_label, args, sql) => {
      await expect(
        owner.query(`INSERT INTO ${org}.${sql}`, args()),
      ).rejects.toMatchObject({ code: '23503' });
    },
  );

  it('limits beds to inpatient rooms and prevents reclassifying a room referenced by a bed', async () => {
    const exam = await identifier(
      `INSERT INTO ${org}.rooms (hospital_id, floor_id, code, room_type)
      VALUES ($1,$2,'EXAM','EXAMINATION') RETURNING id`,
      [hospitalA, a.floor],
    );
    await expect(
      owner.query(
        `INSERT INTO ${org}.beds (hospital_id, room_id, code) VALUES ($1,$2,'NEW')`,
        [hospitalA, exam],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      owner.query(
        `INSERT INTO ${org}.beds (hospital_id, room_id, code, room_type) VALUES ($1,$2,'NEW','EXAMINATION')`,
        [hospitalA, exam],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(
        `UPDATE ${org}.rooms SET room_type = 'EXAMINATION' WHERE id = $1`,
        [a.room],
      ),
    ).rejects.toMatchObject({ code: '23001' });
  });

  it('restricts parent deletion and forbids tenant and parent reassignment', async () => {
    for (const table of ['building', 'floor', 'department', 'room'] as const) {
      const plural = table === 'building' ? 'buildings' : table + 's';
      await expect(
        owner.query(`DELETE FROM ${org}.${plural} WHERE id = $1`, [a[table]]),
      ).rejects.toMatchObject({ code: '23001' });
    }
    await expect(
      owner.query(
        `UPDATE ${org}.buildings SET hospital_id = $1 WHERE id = $2`,
        [hospitalB, a.building],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(`UPDATE ${org}.rooms SET floor_id = $1 WHERE id = $2`, [
        b.floor,
        a.room,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('assigns a department to rooms across buildings, prevents duplicate and conflicting mappings', async () => {
    const extra = await treeForAnotherBuilding();
    await expect(
      owner.query(
        `INSERT INTO ${org}.room_assignments (hospital_id, room_id, department_id, ward_id)
      VALUES ($1,$2,$3,$4)`,
        [hospitalA, extra.room, extra.department, a.ward],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await owner.query(
      `INSERT INTO ${org}.room_assignments (hospital_id, room_id, department_id, ward_id)
      VALUES ($1,$2,$3,$4),($1,$5,$3,$4)`,
      [hospitalA, a.room, a.department, a.ward, extra.room],
    );
    const result = await owner.query(
      `SELECT count(DISTINCT f.building_id)::int AS buildings
      FROM ${org}.room_assignments m JOIN ${org}.rooms r ON r.id = m.room_id
      JOIN ${org}.floors f ON f.id = r.floor_id WHERE m.department_id = $1`,
      [a.department],
    );
    expect(result.rows).toEqual([{ buildings: 2 }]);
    await expect(
      owner.query(
        `INSERT INTO ${org}.room_assignments (hospital_id, room_id, department_id)
      VALUES ($1,$2,$3)`,
        [hospitalA, a.room, extra.department],
      ),
    ).rejects.toMatchObject({ code: '23505' });

    async function treeForAnotherBuilding() {
      const building = await identifier(
        `INSERT INTO ${org}.buildings (hospital_id, code, name) VALUES ($1,'ANNEX','Aneks') RETURNING id`,
        [hospitalA],
      );
      const floor = await identifier(
        `INSERT INTO ${org}.floors (hospital_id, building_id, floor_number, name) VALUES ($1,$2,2,'Kati 2') RETURNING id`,
        [hospitalA, building],
      );
      const room = await identifier(
        `INSERT INTO ${org}.rooms (hospital_id, floor_id, code, room_type) VALUES ($1,$2,'R1','STORAGE') RETURNING id`,
        [hospitalA, floor],
      );
      const department = await identifier(
        `INSERT INTO ${org}.departments (hospital_id, code, name) VALUES ($1,'OTHER','Test') RETURNING id`,
        [hospitalA],
      );
      return { room, department };
    }
  });

  it('installs RLS on every organization table under the original migration owner', async () => {
    const { rows } =
      await owner.query(`SELECT relrowsecurity, relowner::regrole::text AS owner FROM pg_class
      WHERE relnamespace = '${org}'::regnamespace AND relkind = 'r'`);
    expect(rows).toHaveLength(8);
    expect(
      rows.every((row) => row.relrowsecurity && row.owner === roles.migration),
    ).toBe(true);
    const flags = await runtime.query(
      'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user',
    );
    expect(flags.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it('applies the explicit permission catalog without expanding platform or other hospital roles', async () => {
    const { rows } = await owner.query(`SELECT r.code, count(*)::int AS added
      FROM hospitalflow_iam.roles r JOIN hospitalflow_iam.role_permissions rp ON rp.role_id = r.id
      JOIN hospitalflow_iam.permissions p ON p.id = rp.permission_id
      WHERE p.code ~ '^organization\\.(building|floor|department|ward|room|bed|location)\\.'
      GROUP BY r.code ORDER BY r.code`);
    expect(rows).toEqual([
      { code: 'CLEANER', added: 3 },
      { code: 'CLEANING_SUPERVISOR', added: 3 },
      { code: 'HOSPITAL_ADMIN', added: 13 },
    ]);
  });

  it('allows permitted reads and admin writes and denies authorized-looking cross-hospital writes', async () => {
    const rooms = await service.transactionAs(cleaner, (tx) =>
      tx.room.findMany({ select: { hospitalId: true } }),
    );
    expect(rooms.length).toBeGreaterThan(0);
    expect(new Set(rooms.map((room) => room.hospitalId))).toEqual(
      new Set([hospitalA]),
    );
    expect(
      await service.transactionAs(cleaner, (tx) => tx.roomAssignment.count()),
    ).toBe(0);
    await expect(
      service.transactionAs(cleaner, (tx) =>
        tx.building.create({
          data: { hospitalId: hospitalA, code: 'NO', name: 'Test' },
        }),
      ),
    ).rejects.toThrow(/row-level security|permission denied/i);
    expect(
      await service.transactionAs(adminA, (tx) =>
        tx.building.updateMany({
          where: { id: b.building },
          data: { name: 'No change' },
        }),
      ),
    ).toEqual({ count: 0 });
    await expect(
      service.transactionAs(adminA, (tx) =>
        tx.building.create({
          data: { hospitalId: hospitalB, code: 'NO', name: 'Test' },
        }),
      ),
    ).rejects.toThrow(/row-level security|permission denied/i);

    const created = await service.transactionAs(adminA, (tx) =>
      tx.building.create({
        data: {
          hospitalId: hospitalA,
          code: 'AUTH',
          name: 'Authorized',
          createdAt: new Date(0),
        },
      }),
    );
    expect(created.createdAt.getTime()).toBeGreaterThan(0);
    const updated = await service.transactionAs(adminA, (tx) =>
      tx.building.update({
        where: { id: created.id },
        data: { status: 'INACTIVE', updatedAt: new Date(0) },
      }),
    );
    expect(updated.createdAt).toEqual(created.createdAt);
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(
      created.updatedAt.getTime(),
    );
    const audit = await owner.query(
      `SELECT action, actor_auth_user_id, details FROM ${org}.organization_events WHERE entity_id = $1 ORDER BY action`,
      [created.id],
    );
    expect(audit.rows).toEqual([
      {
        action: 'INSERT',
        actor_auth_user_id: adminA.id,
        details: { current_status: 'ACTIVE' },
      },
      {
        action: 'UPDATE',
        actor_auth_user_id: adminA.id,
        details: { previous_status: 'ACTIVE', current_status: 'INACTIVE' },
      },
    ]);
    await expect(
      runtime.query(`DELETE FROM ${org}.buildings WHERE id = $1`, [created.id]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('provisions the complete structure and an exclusive assignment through Prisma as a hospital administrator', async () => {
    await service.transactionAs(adminA, async (tx) => {
      const building = await tx.building.create({
        data: {
          hospitalId: hospitalA,
          code: 'PRISMA',
          name: 'Ndërtesë testuese',
        },
      });
      const floor = await tx.floor.create({
        data: {
          hospitalId: hospitalA,
          buildingId: building.id,
          floorNumber: 1,
          name: 'Kati i parë',
        },
      });
      const department = await tx.department.create({
        data: {
          hospitalId: hospitalA,
          code: 'PRISMA',
          name: 'Departament testues',
        },
      });
      const ward = await tx.ward.create({
        data: {
          hospitalId: hospitalA,
          departmentId: department.id,
          code: 'PRISMA',
          name: 'Repart testues',
        },
      });
      const room = await tx.room.create({
        data: {
          hospitalId: hospitalA,
          floorId: floor.id,
          code: 'PRISMA',
          roomType: 'INPATIENT',
        },
      });
      const bed = await tx.bed.create({
        data: { hospitalId: hospitalA, roomId: room.id, code: 'PRISMA' },
      });
      const assignment = await tx.roomAssignment.create({
        data: {
          hospitalId: hospitalA,
          roomId: room.id,
          departmentId: department.id,
          wardId: ward.id,
        },
      });
      expect(bed.roomType).toBe('INPATIENT');
      expect(assignment).toMatchObject({
        hospitalId: hospitalA,
        roomId: room.id,
        departmentId: department.id,
        wardId: ward.id,
      });
    });
  });

  it('rejects invalid codes, missing names and unsupported lifecycle values', async () => {
    const add = `INSERT INTO ${org}.buildings (hospital_id, code, name) VALUES ($1,$2,$3)`;
    await expect(
      owner.query(add, [hospitalA, 'lower', 'Test']),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(add, [hospitalA, 'EMPTY', ' ']),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query(add, [hospitalA, 'NULL', null]),
    ).rejects.toMatchObject({ code: '23502' });
    await expect(
      owner.query(
        `UPDATE ${org}.buildings SET status = 'RESERVED' WHERE id = $1`,
        [a.building],
      ),
    ).rejects.toMatchObject({ code: '22P02' });
  });

  it('uses the existing evaluator to deny missing permissions, disabled profiles, inactive hospitals and suspended or revoked memberships', async () => {
    const inactive = await hospital('ORG-INACTIVE');
    const member = await actor(inactive, 'HOSPITAL_ADMIN');
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status = 'INACTIVE' WHERE id = $1",
      [inactive],
    );
    const cases = [
      { user: await actor(hospitalA, 'PATIENT'), scope: hospitalA },
      { user: member, scope: inactive },
    ];
    for (const status of ['SUSPENDED', 'REVOKED']) {
      const user = await actor(hospitalA, 'HOSPITAL_ADMIN');
      await owner.query(
        'UPDATE hospitalflow_iam.hospital_memberships SET status = $2 WHERE id = $1',
        [user.membership, status],
      );
      cases.push({ user, scope: hospitalA });
    }
    const disabled = await actor(hospitalA, 'HOSPITAL_ADMIN');
    await owner.query(
      "UPDATE hospitalflow_iam.application_profiles SET status = 'DISABLED' WHERE auth_user_id = $1",
      [disabled.id],
    );
    cases.push({ user: disabled, scope: hospitalA });
    for (const { user, scope } of cases) {
      expect(
        await service.transactionAs(user, (tx) =>
          hasHospitalPermission(tx, scope, buildingManage),
        ),
      ).toBe(false);
      expect(
        await service.transactionAs(user, (tx) => tx.building.count()),
      ).toBe(0);
    }

    const revoked = await actor(hospitalA, 'HOSPITAL_ADMIN');
    expect(
      await service.transactionAs(revoked, (tx) =>
        hasHospitalPermission(tx, hospitalA, buildingManage),
      ),
    ).toBe(true);
    await owner.query(
      'UPDATE hospitalflow_iam.membership_roles SET revoked_at = statement_timestamp() WHERE membership_id = $1',
      [revoked.membership],
    );
    expect(
      await service.transactionAs(revoked, (tx) =>
        hasHospitalPermission(tx, hospitalA, buildingManage),
      ),
    ).toBe(false);
  });

  it('denies anonymous, ordinary and synchronization-role SQL access and protects the audit log', async () => {
    for (const role of [roles.anon, roles.authenticated, roles.sync]) {
      const client = await fixture.connect(role);
      await expect(
        client.query(`SELECT id FROM ${org}.buildings`),
      ).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      runtime.query(`SELECT id FROM ${org}.organization_events`),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(`UPDATE ${org}.organization_events SET action = 'INSERT'`),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(`SELECT ${org}.record_event()`),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      owner.query(`TRUNCATE ${org}.organization_events`),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('lets administrators change and remove only their own hospital assignments and audits both operations', async () => {
    const changed = await service.transactionAs(adminA, (tx) =>
      tx.roomAssignment.update({
        where: { roomId: a.room },
        data: { wardId: null },
      }),
    );
    expect(changed.wardId).toBeNull();
    expect(
      await service.transactionAs(adminB, (tx) =>
        tx.roomAssignment.deleteMany({ where: { roomId: a.room } }),
      ),
    ).toEqual({ count: 0 });
    expect(
      await service.transactionAs(adminA, (tx) =>
        tx.roomAssignment.deleteMany({ where: { roomId: a.room } }),
      ),
    ).toEqual({ count: 1 });
    const { rows } = await owner.query(
      `SELECT action, actor_auth_user_id, details FROM ${org}.organization_events
       WHERE entity = 'room_assignments' AND entity_id = $1 AND action IN ('UPDATE','DELETE') ORDER BY action`,
      [a.room],
    );
    expect(rows).toEqual([
      {
        action: 'DELETE',
        actor_auth_user_id: adminA.id,
        details: { previous_department: a.department },
      },
      {
        action: 'UPDATE',
        actor_auth_user_id: adminA.id,
        details: {
          previous_department: a.department,
          current_department: a.department,
          previous_ward: a.ward,
        },
      },
    ]);
  });

  it('serializes concurrent duplicate buildings, rooms and exclusive assignments', async () => {
    const parallel = await fixture.connect(roles.migration);
    const statements = [
      [
        `INSERT INTO ${org}.buildings (hospital_id, code, name) VALUES ($1,'RACE','Test')`,
        [hospitalA],
      ],
      [
        `INSERT INTO ${org}.rooms (hospital_id, floor_id, code, room_type) VALUES ($1,$2,'RACE','STORAGE')`,
        [hospitalA, a.floor],
      ],
      [
        `INSERT INTO ${org}.room_assignments (hospital_id, room_id, department_id) VALUES ($1,$2,$3)`,
        [hospitalB, b.room, b.department],
      ],
    ] as const;
    for (const [sql, parameters] of statements) {
      const results = await Promise.allSettled([
        owner.query(sql, [...parameters]),
        parallel.query(sql, [...parameters]),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(results).toContainEqual(
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({ code: '23505' }),
        }),
      );
    }
  });

  it('rolls back organization writes and their events and clears pooled identity after commit and rollback', async () => {
    const id = randomUUID();
    const marker = new Error('Intentional organization rollback');
    const context = () =>
      service.transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          { pid: number; actor: string | null }[]
        >`
        SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS actor`;
        return { ...row, visible: await tx.building.count() };
      });
    const initial = await context();
    expect(initial).toMatchObject({ actor: null, visible: 0 });
    await expect(
      service.transactionAs(adminA, async (tx) => {
        const [row] = await tx.$queryRaw<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`;
        expect(row.pid).toBe(initial.pid);
        await tx.building.create({
          data: { id, hospitalId: hospitalA, code: 'ROLLED', name: 'Test' },
        });
        throw marker;
      }),
    ).rejects.toBe(marker);
    expect(await context()).toEqual(initial);
    expect(
      await service.transactionAs(adminB, (tx) =>
        hasHospitalPermission(tx, hospitalB, buildingRead),
      ),
    ).toBe(true);
    expect(await context()).toEqual(initial);
    expect(
      (await owner.query(`SELECT id FROM ${org}.buildings WHERE id = $1`, [id]))
        .rowCount,
    ).toBe(0);
    expect(
      (
        await owner.query(
          `SELECT id FROM ${org}.organization_events WHERE entity_id = $1`,
          [id],
        )
      ).rowCount,
    ).toBe(0);
  });

  it('isolates simultaneous hospital identities on separate pooled connections', async () => {
    const check = (admin: Actor, own: string, other: string) =>
      service.transactionAs(admin, async (tx) => {
        const [state] = await tx.$queryRaw<{ pid: number; actor: string }[]>`
        SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS actor FROM pg_sleep(0.08)`;
        expect(state.actor).toBe(admin.id);
        expect(await hasHospitalPermission(tx, own, buildingRead)).toBe(true);
        expect(await hasHospitalPermission(tx, other, buildingRead)).toBe(
          false,
        );
        expect(await tx.building.count({ where: { hospitalId: other } })).toBe(
          0,
        );
        return state.pid;
      });
    const pids = await Promise.all([
      check(adminA, hospitalA, hospitalB),
      check(adminB, hospitalB, hospitalA),
    ]);
    expect(new Set(pids).size).toBe(2);
  });
});
