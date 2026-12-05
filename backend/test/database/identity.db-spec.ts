import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { validateConfig } from '../../src/config/app-config.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import { hasHospitalPermission } from '../../src/modules/database/hospital-authorization.js';
import {
  foundationMigration,
  identityMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

type Actor = { id: string; email: null };
type Entry = { actor: Actor; profile: string; membership: string };
const self = 'identity.membership.read.self';
const assign = 'identity.role.assign';
const denial = { code: '42501' };

describe('HospitalFlow identity and authorization on PostgreSQL 18', () => {
  let db: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;
  let sync: Client;
  let service: DatabaseService;
  let a: string;
  let b: string;
  let inactive: string;
  let admin: Entry;
  let staff: Entry;
  let other: Entry;
  let candidate: Entry;
  let oldHistory: { migration_name: string; checksum: string }[];
  let newHistory: typeof oldHistory;
  let oldHospital: { id: string; oid: string };

  async function history() {
    const result = await owner.query<(typeof oldHistory)[number]>(`
      SELECT migration_name, checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
    `);
    return result.rows;
  }

  async function preservedHospital() {
    return (
      await owner.query<typeof oldHospital>(`
      SELECT id, tableoid::text AS oid FROM hospitalflow.hospitals WHERE code = 'TEST-A'
    `)
    ).rows[0];
  }

  async function hospital(code: string) {
    return (
      await owner.query<{ id: string }>(
        `
      INSERT INTO hospitalflow.hospitals (code, name, timezone) VALUES ($1, 'Spital demonstrues', 'UTC') RETURNING id
    `,
        [code],
      )
    ).rows[0].id;
  }

  async function profile() {
    const actor = { id: randomUUID(), email: null };
    const { rows } = await sync.query<{ id: string }>(
      'SELECT hospitalflow_iam.provision_verified_profile($1, $2) AS id',
      [actor.id, 'Përdorues demonstrues'],
    );
    return { actor, profile: rows[0].id };
  }

  async function member(hospitalId: string, role?: string): Promise<Entry> {
    const entry = await profile();
    const { rows } = await owner.query<{ id: string }>(
      `
      INSERT INTO hospitalflow_iam.hospital_memberships (hospital_id, profile_id, status)
      VALUES ($1, $2, 'ACTIVE') RETURNING id
    `,
      [hospitalId, entry.profile],
    );
    if (role) {
      await owner.query(
        `INSERT INTO hospitalflow_iam.membership_roles (membership_id, role_id)
        SELECT $1, id FROM hospitalflow_iam.roles WHERE code = $2`,
        [rows[0].id, role],
      );
    }
    return { ...entry, membership: rows[0].id };
  }

  function allow(
    entry: { actor: Actor },
    hospitalId: string,
    permission = self,
  ) {
    return service.transactionAs(entry.actor, (tx) =>
      hasHospitalPermission(tx, hospitalId, permission),
    );
  }

  function writeRole(
    entry: Entry,
    target: Entry,
    code: string,
    active: boolean,
  ) {
    return service.transactionAs(entry.actor, async (tx) => {
      const [row] = await tx.$queryRaw<{ changed: boolean }[]>`
        SELECT hospitalflow_iam.set_membership_role(${target.membership}::uuid, ${code}, ${active}) AS changed
      `;
      return row.changed;
    });
  }

  beforeAll(async () => {
    db = await startPostgres('hospitalflow_p0202_test');
    owner = await db.connect(roles.migration);
    const config = await db.stageMigrations('foundation');
    await runPrisma(db, owner, ['migrate', 'deploy', '--config', config]);
    oldHistory = await history();
    a = await hospital('TEST-A');
    oldHospital = await preservedHospital();
    const identity = await db.stageMigrations('identity');
    await runPrisma(db, owner, ['migrate', 'deploy', '--config', identity]);
    newHistory = await history();
    await runPrisma(db, owner, ['migrate', 'deploy', '--config', identity]);

    runtime = await db.connect(roles.runtime);
    sync = await db.connect(roles.sync);
    service = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: db.urlFor(roles.runtime),
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });
    b = await hospital('TEST-B');
    inactive = await hospital('TEST-INACTIVE');
    await owner.query(
      "UPDATE hospitalflow.hospitals SET status = 'INACTIVE' WHERE id = $1",
      [inactive],
    );
    admin = await member(a, 'HOSPITAL_ADMIN');
    staff = await member(a, 'CLEANER');
    other = await member(b, 'HOSPITAL_ADMIN');
    candidate = await member(a);
  });

  afterAll(async () => {
    try {
      await service?.onApplicationShutdown();
    } finally {
      await db?.stop();
    }
  });

  it('deploys incrementally, preserves the first checksum and hospital row, and repeats without changes', async () => {
    expect(oldHistory.map((row) => row.migration_name)).toEqual([
      foundationMigration,
    ]);
    expect(newHistory.map((row) => row.migration_name)).toEqual([
      foundationMigration,
      identityMigration,
    ]);
    expect(newHistory[0]).toEqual(oldHistory[0]);
    expect(await history()).toEqual(newHistory);
    expect(await preservedHospital()).toEqual(oldHospital);
  });

  it('seeds the foundation catalog and only hospital-scoped grants', async () => {
    const result = await owner.query(`SELECT
      (SELECT count(*)::int FROM hospitalflow_iam.roles WHERE scope = 'HOSPITAL') AS hospital_roles,
      (SELECT count(*)::int FROM hospitalflow_iam.roles WHERE scope = 'PLATFORM') AS platform_roles,
      (SELECT count(*)::int FROM hospitalflow_iam.permissions) AS permissions,
      (SELECT count(*)::int FROM hospitalflow_iam.role_permissions) AS grants,
      (SELECT count(*)::int FROM hospitalflow_iam.role_permissions rp
        JOIN hospitalflow_iam.roles r ON r.id = rp.role_id WHERE r.scope = 'PLATFORM') AS platform_grants`);
    expect(result.rows).toEqual([
      {
        hospital_roles: 21,
        platform_roles: 2,
        permissions: 12,
        grants: 66,
        platform_grants: 0,
      },
    ]);
  });

  it('synchronizes a verified subject once without automatically assigning memberships or roles', async () => {
    const entry = await profile();
    const again = await sync.query(
      `SELECT hospitalflow_iam.provision_verified_profile($1, 'Emër i ndryshëm') AS id`,
      [entry.actor.id],
    );
    expect(again.rows).toEqual([{ id: entry.profile }]);
    expect(entry.actor.id).not.toBe(entry.profile);
    const { rows } = await owner.query(
      `SELECT display_name, status FROM hospitalflow_iam.application_profiles WHERE id = $1`,
      [entry.profile],
    );
    expect(rows).toEqual([
      { display_name: 'Përdorues demonstrues', status: 'ACTIVE' },
    ]);
    expect(await allow(entry, a)).toBe(false);
  });

  it.each([
    [
      'duplicate identity',
      '23505',
      `INSERT INTO hospitalflow_iam.application_profiles (auth_user_id, display_name)
      SELECT auth_user_id, 'Test' FROM hospitalflow_iam.application_profiles LIMIT 1`,
    ],
    [
      'missing identity',
      '23502',
      `INSERT INTO hospitalflow_iam.application_profiles (display_name) VALUES ('Test')`,
    ],
    [
      'invalid profile lifecycle',
      '22P02',
      `UPDATE hospitalflow_iam.application_profiles SET status = 'UNKNOWN'`,
    ],
    [
      'changing authoritative identity',
      '23514',
      `UPDATE hospitalflow_iam.application_profiles SET auth_user_id = gen_random_uuid()`,
    ],
    [
      'duplicate role code',
      '23505',
      `INSERT INTO hospitalflow_iam.roles (code, description, scope) VALUES ('CLEANER', 'Test', 'HOSPITAL')`,
    ],
    [
      'duplicate permission code',
      '23505',
      `INSERT INTO hospitalflow_iam.permissions (code, description) VALUES ('identity.role.assign', 'Test')`,
    ],
    [
      'duplicate role mapping',
      '23505',
      `INSERT INTO hospitalflow_iam.role_permissions SELECT * FROM hospitalflow_iam.role_permissions LIMIT 1`,
    ],
    [
      'invalid mapping FKs',
      '23503',
      `INSERT INTO hospitalflow_iam.role_permissions VALUES (gen_random_uuid(), gen_random_uuid())`,
    ],
    [
      'invalid role scope',
      '22P02',
      `INSERT INTO hospitalflow_iam.roles (code, description, scope) VALUES ('TEST_BAD_SCOPE', 'Test', 'OTHER')`,
    ],
  ])('rejects %s', async (_label, code, sql) => {
    await expect(owner.query(sql)).rejects.toMatchObject({ code });
  });

  it('rejects platform roles by both the composite FK and the hospital scope check', async () => {
    await expect(
      owner.query(
        `INSERT INTO hospitalflow_iam.membership_roles (membership_id, role_id)
      SELECT $1, id FROM hospitalflow_iam.roles WHERE code = 'SUPER_ADMIN'`,
        [staff.membership],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      owner.query(
        `INSERT INTO hospitalflow_iam.membership_roles (membership_id, role_id, role_scope)
      SELECT $1, id, scope FROM hospitalflow_iam.roles WHERE code = 'SUPER_ADMIN'`,
        [staff.membership],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('enforces unique hospital/profile membership and permits one profile in two hospitals', async () => {
    await expect(
      owner.query(
        `INSERT INTO hospitalflow_iam.hospital_memberships (hospital_id, profile_id) VALUES ($1, $2)`,
        [a, staff.profile],
      ),
    ).rejects.toMatchObject({ code: '23505' });
    const { rowCount } = await owner.query(
      `INSERT INTO hospitalflow_iam.hospital_memberships (hospital_id, profile_id) VALUES ($1, $2)`,
      [b, staff.profile],
    );
    expect(rowCount).toBe(1);
    expect(await allow(staff, b)).toBe(false);
  });

  it('rejects missing hospital/profile references and an invalid membership lifecycle', async () => {
    const sql =
      'INSERT INTO hospitalflow_iam.hospital_memberships (hospital_id, profile_id) VALUES ($1, $2)';
    await expect(
      owner.query(sql, [randomUUID(), staff.profile]),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(owner.query(sql, [a, randomUUID()])).rejects.toMatchObject({
      code: '23503',
    });
    await expect(
      owner.query(
        `UPDATE hospitalflow_iam.hospital_memberships SET status = 'UNKNOWN' WHERE id = $1`,
        [staff.membership],
      ),
    ).rejects.toMatchObject({ code: '22P02' });
  });

  it('allows the required active grant and denies unmapped permissions, missing membership and foreign hospitals', async () => {
    expect(await allow(staff, a)).toBe(true);
    expect(await allow(staff, a, assign)).toBe(false);
    expect(await allow(candidate, a)).toBe(false);
    expect(await allow(await profile(), a)).toBe(false);
    expect(await allow(staff, randomUUID())).toBe(false);
    expect(await allow(staff, b)).toBe(false);
    expect(await allow(admin, a, assign)).toBe(true);
    expect(await allow(admin, b, assign)).toBe(false);
  });

  it.each(['SUSPENDED', 'REVOKED'])(
    'denies membership in status %s and records the lifecycle change',
    async (status) => {
      const entry = await member(a, 'CLEANER');
      await owner.query(
        'UPDATE hospitalflow_iam.hospital_memberships SET status = $2 WHERE id = $1',
        [entry.membership, status],
      );
      expect(await allow(entry, a)).toBe(false);
      const { rows } = await owner.query(
        `SELECT action FROM hospitalflow_iam.authorization_events
      WHERE subject_id = $1 AND action = $2`,
        [
          entry.membership,
          status === 'SUSPENDED'
            ? 'membership.suspended'
            : 'membership.revoked',
        ],
      );
      expect(rows).toHaveLength(1);
      if (status === 'REVOKED') {
        await expect(
          owner.query(
            `UPDATE hospitalflow_iam.hospital_memberships SET status = 'ACTIVE' WHERE id = $1`,
            [entry.membership],
          ),
        ).rejects.toMatchObject({ code: '23514' });
      }
    },
  );

  it('denies inactive hospitals and disables a profile via the isolated sync role', async () => {
    expect(await allow(await member(inactive, 'CLEANER'), inactive)).toBe(
      false,
    );
    const entry = await member(a, 'CLEANER');
    expect(await allow(entry, a)).toBe(true);
    await sync.query('SELECT hospitalflow_iam.disable_verified_profile($1)', [
      entry.actor.id,
    ]);
    expect(await allow(entry, a)).toBe(false);
  });

  it('checks role mutations against actual target scope, self-assignment and delegable role boundaries', async () => {
    for (const [actor, target, code] of [
      [admin, other, 'CLEANER'],
      [staff, candidate, 'DOCTOR'],
      [admin, candidate, 'SUPER_ADMIN'],
      [admin, candidate, 'HOSPITAL_ADMIN'],
      [admin, admin, 'DOCTOR'],
    ] as const) {
      // Prisma deliberately exposes the database error through its query wrapper.
      await expect(writeRole(actor, target, code, true)).rejects.toThrow(
        /Role operation denied/,
      );
    }
    const attempts = await Promise.all([
      writeRole(admin, candidate, 'CLEANER', true),
      writeRole(admin, candidate, 'CLEANER', true),
    ]);
    expect(attempts).toContain(true);
    expect(attempts).toContain(false);
    expect(await allow(candidate, a)).toBe(true);
    expect(await writeRole(admin, candidate, 'CLEANER', false)).toBe(true);
    expect(await allow(candidate, a)).toBe(false);
    const events = await owner.query(
      `SELECT action, hospital_id, actor_auth_user_id
      FROM hospitalflow_iam.authorization_events WHERE subject_id = $1 AND action LIKE 'role.%' ORDER BY action`,
      [candidate.membership],
    );
    expect(events.rows).toEqual(
      ['role.assigned', 'role.revoked'].map((action) => ({
        action,
        hospital_id: a,
        actor_auth_user_id: admin.actor.id,
      })),
    );
  });

  it('rolls back both a role assignment and its audit event atomically', async () => {
    const target = await member(a);
    const marker = new Error('Rollback after audited assignment');
    await expect(
      service.transactionAs(admin.actor, async (tx) => {
        const [result] = await tx.$queryRaw<{ changed: boolean }[]>`
        SELECT hospitalflow_iam.set_membership_role(${target.membership}::uuid, 'CLEANER', true) AS changed
      `;
        expect(result.changed).toBe(true);
        throw marker;
      }),
    ).rejects.toBe(marker);
    expect(await allow(target, a)).toBe(false);
    const result = await owner.query(
      `SELECT id FROM hospitalflow_iam.authorization_events
      WHERE subject_id = $1 AND action = 'role.assigned'`,
      [target.membership],
    );
    expect(result.rowCount).toBe(0);
  });

  it('applies permission mapping changes immediately and audits the change', async () => {
    const ids = await owner.query<{ role_id: string; permission_id: string }>(
      `SELECT r.id AS role_id, p.id AS permission_id
      FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
      WHERE r.code = 'CLEANER' AND p.code = $1`,
      [self],
    );
    const pair = [ids.rows[0].role_id, ids.rows[0].permission_id];
    await owner.query(
      'DELETE FROM hospitalflow_iam.role_permissions WHERE role_id = $1 AND permission_id = $2',
      pair,
    );
    try {
      expect(await allow(staff, a)).toBe(false);
      const event = await owner.query(
        `SELECT 1 FROM hospitalflow_iam.authorization_events
        WHERE action = 'permission.unmapped' AND subject_id = $1 AND related_id = $2`,
        pair,
      );
      expect(event.rowCount).toBe(1);
    } finally {
      await owner.query(
        'INSERT INTO hospitalflow_iam.role_permissions (role_id, permission_id) VALUES ($1, $2)',
        pair,
      );
    }
    expect(await allow(staff, a)).toBe(true);
  });

  it('enables RLS on IAM tables and limits runtime SELECT to the verified user and permitted hospital', async () => {
    const flags = await runtime.query(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    expect(flags.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
    const catalog =
      await owner.query(`SELECT relrowsecurity, relowner::regrole::text AS owner
      FROM pg_class WHERE relnamespace = 'hospitalflow_iam'::regnamespace AND relkind = 'r'`);
    expect(catalog.rows).toHaveLength(7);
    expect(
      catalog.rows.every(
        (row) => row.relrowsecurity && row.owner === roles.migration,
      ),
    ).toBe(true);

    const read = (entry: Entry) =>
      service.transactionAs(entry.actor, async (tx) => ({
        profiles: await tx.applicationProfile.findMany({
          select: { id: true },
        }),
        hospitals: [
          ...new Set(
            (
              await tx.hospitalMembership.findMany({
                select: { hospitalId: true },
              })
            ).map((membership) => membership.hospitalId),
          ),
        ],
      }));
    expect(await read(staff)).toEqual({
      profiles: [{ id: staff.profile }],
      hospitals: [a],
    });
    expect(await read(admin)).toEqual({
      profiles: [{ id: admin.profile }],
      hospitals: [a],
    });
    expect(await read(other)).toEqual({
      profiles: [{ id: other.profile }],
      hospitals: [b],
    });
  });

  it.each([roles.anon, roles.authenticated, roles.outsider])(
    'denies ordinary SQL and evaluator execution for %s',
    async (role) => {
      const connection = await db.connect(role);
      await expect(
        connection.query(
          'SELECT id FROM hospitalflow_iam.application_profiles',
        ),
      ).rejects.toMatchObject(denial);
      await expect(
        connection.query(
          'SELECT hospitalflow_iam.has_hospital_permission($1,$2)',
          [a, self],
        ),
      ).rejects.toMatchObject(denial);
    },
  );

  it.each([
    [
      'INSERT',
      `INSERT INTO hospitalflow_iam.hospital_memberships (hospital_id, profile_id) VALUES (gen_random_uuid(), gen_random_uuid())`,
    ],
    [
      'UPDATE',
      `UPDATE hospitalflow_iam.application_profiles SET display_name = 'Test'`,
    ],
    ['DELETE', 'DELETE FROM hospitalflow_iam.hospital_memberships'],
    ['audit SELECT', 'SELECT id FROM hospitalflow_iam.authorization_events'],
    [
      'audit INSERT',
      `INSERT INTO hospitalflow_iam.authorization_events (action, subject_id) VALUES ('role.assigned', gen_random_uuid())`,
    ],
    [
      'audit UPDATE',
      'UPDATE hospitalflow_iam.authorization_events SET subject_id = gen_random_uuid()',
    ],
    ['audit DELETE', 'DELETE FROM hospitalflow_iam.authorization_events'],
    [
      'identity provisioning',
      `SELECT hospitalflow_iam.provision_verified_profile(gen_random_uuid(), 'Test')`,
    ],
    [
      'internal audit function',
      'SELECT hospitalflow_iam.record_authorization_event()',
    ],
  ])(
    'denies runtime %s without the corresponding privilege',
    async (_label, sql) => {
      await expect(runtime.query(sql)).rejects.toMatchObject(denial);
    },
  );

  it('keeps the synchronization role out of direct data and authorization access', async () => {
    await expect(
      sync.query('SELECT id FROM hospitalflow_iam.application_profiles'),
    ).rejects.toMatchObject(denial);
    await expect(
      sync.query('SELECT hospitalflow_iam.has_hospital_permission($1,$2)', [
        a,
        self,
      ]),
    ).rejects.toMatchObject(denial);
  });

  it('denies direct audit correction even through the migration login', async () => {
    await expect(
      owner.query('DELETE FROM hospitalflow_iam.authorization_events'),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      owner.query('TRUNCATE hospitalflow_iam.authorization_events'),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('prevents duplicate memberships under concurrent independent database writes', async () => {
    const entry = await profile();
    const second = await db.connect(roles.migration);
    const sql =
      'INSERT INTO hospitalflow_iam.hospital_memberships (hospital_id, profile_id) VALUES ($1, $2)';
    const results = await Promise.allSettled([
      owner.query(sql, [a, entry.profile]),
      second.query(sql, [a, entry.profile]),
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
  });

  it('denies missing or malformed context and clears transaction identity after commit and rollback on the reused connection', async () => {
    const context = () =>
      service.transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          { pid: number; actor: string | null }[]
        >`
        SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS actor
      `;
        return { ...row, allowed: await hasHospitalPermission(tx, a, self) };
      });
    const before = await context();
    expect(before).toMatchObject({ actor: null, allowed: false });
    expect(
      (
        await runtime.query(
          'SELECT id FROM hospitalflow_iam.application_profiles',
        )
      ).rows,
    ).toEqual([]);
    await runtime.query(
      "SELECT set_config('hospitalflow.auth_user_id', 'invalid-test-value', false)",
    );
    expect(
      (
        await runtime.query(
          'SELECT hospitalflow_iam.has_hospital_permission($1,$2) AS allowed',
          [a, self],
        )
      ).rows,
    ).toEqual([{ allowed: false }]);

    const pid = await service.transactionAs(staff.actor, async (tx) => {
      const [row] = await tx.$queryRaw<{ pid: number; actor: string }[]>`
        SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS actor
      `;
      expect(row.actor).toBe(staff.actor.id);
      return row.pid;
    });
    expect(await context()).toEqual({ pid, actor: null, allowed: false });
    const error = new Error('Intentional rollback');
    await expect(
      service.transactionAs(other.actor, async (tx) => {
        expect(await hasHospitalPermission(tx, b, self)).toBe(true);
        throw error;
      }),
    ).rejects.toBe(error);
    expect(await context()).toEqual({ pid, actor: null, allowed: false });
  });

  it('isolates simultaneous identities and hospital scopes across pooled transactions', async () => {
    const check = (entry: Entry, own: string, foreign: string) =>
      service.transactionAs(entry.actor, async (tx) => {
        const [row] = await tx.$queryRaw<{ pid: number; actor: string }[]>`
        SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS actor FROM pg_sleep(0.08)
      `;
        expect(row.actor).toBe(entry.actor.id);
        expect(await hasHospitalPermission(tx, own, self)).toBe(true);
        expect(await hasHospitalPermission(tx, foreign, self)).toBe(false);
        return row.pid;
      });
    const pids = await Promise.all([check(staff, a, b), check(other, b, a)]);
    expect(new Set(pids).size).toBe(2);
  });
});
