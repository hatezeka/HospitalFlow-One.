import type { Client } from 'pg';
import { validateConfig } from '../../src/config/app-config.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import {
  foundationMigration,
  identityMigration,
  organizationMigration,
  careMigration,
  workflowMigration,
  coordinationMigration,
  appointmentMigration,
  ambulanceMigration,
  emergencyMigration,
  cleaningMigration,
  transportMigration,
  equipmentMigration,
  laboratoryMigration,
  radiologyMigration,
  pharmacyMigration,
  nutritionMigration,
  communicationMigration,
  integrationMigration,
  identityLifecycleMigration,
  ownHospitalMembershipMigration,
  patientSelfAccessMigration,
  workflowAuthorizedReadsMigration,
  patientSelfServiceMigration,
  patientInformationMigration,
  doctorContractsMigration,
  appointmentManagementMigration,
  cleaningManagementMigration,
  ambulanceManagementMigration,
  ambulanceTransportMigration,
  emergencyDispatchMigration,
  emergencyTeamMigration,
  emergencyHandoverMigration,
  internalTransportContractsMigration,
  transportDestinationReservationsMigration,
  sharedContextContractsMigration,
  equipmentManagementContractsMigration,
  laboratoryManagementContractsMigration,
  laboratoryAcknowledgementMigration,
  radiologyManagementMigration,
  pharmacyManagementMigration,
  nutritionManagementMigration,
  communicationNotificationsMigration,
  nursingContractsMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

describe('Hospital database foundation on PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let database: DatabaseService;
  let historyBeforeRepeat: Awaited<ReturnType<typeof migrationHistory>>;
  let seedBeforeRepeat: Awaited<ReturnType<typeof seedIdentity>>;

  async function migrationHistory() {
    const result = await owner.query<{
      migration_name: string;
      checksum: string;
      finished: boolean;
      rolled_back: boolean;
    }>(
      `SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
              rolled_back_at IS NOT NULL AS rolled_back
        FROM hospitalflow_meta._prisma_migrations ORDER BY started_at`,
    );
    return result.rows;
  }

  async function seedIdentity() {
    const result = await owner.query<{
      table_oid: string;
      id: string;
      updated_at: Date;
    }>(
      `SELECT tableoid::oid::text AS table_oid, id::text, updated_at
       FROM hospitalflow.hospitals WHERE code = 'DEMO-SEED'`,
    );
    return result.rows[0];
  }

  beforeAll(async () => {
    fixture = await startPostgres();
    owner = await fixture.connect(roles.migration);
    const { rows } =
      await owner.query(`SELECT to_regnamespace('hospitalflow') AS foundation,
      to_regnamespace('auth') AS auth, to_regclass('hospitalflow_meta._prisma_migrations') AS history,
      to_regclass('public.kerkesat_pastrimit') AS legacy`);
    expect(rows).toEqual([
      { foundation: null, auth: null, history: null, legacy: null },
    ]);

    const connection = fixture.urlFor(roles.migration);
    database = new DatabaseService({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: connection,
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
      }),
    });

    await runPrisma(fixture, owner, ['migrate', 'deploy']);
    historyBeforeRepeat = await migrationHistory();
    await database.transaction((tx) =>
      tx.hospital.create({
        data: {
          code: 'DEMO-SEED',
          name: 'Spitali Demonstrues',
          timezone: 'Europe/Berlin',
        },
      }),
    );
    seedBeforeRepeat = await seedIdentity();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);
  });

  afterAll(async () => {
    try {
      await database?.onApplicationShutdown();
    } finally {
      await fixture?.stop();
    }
  });

  it('deploys the full migration history from an empty database', async () => {
    expect(historyBeforeRepeat).toEqual(
      [
        foundationMigration,
        identityMigration,
        organizationMigration,
        careMigration,
        workflowMigration,
        coordinationMigration,
        appointmentMigration,
        ambulanceMigration,
        emergencyMigration,
        cleaningMigration,
        transportMigration,
        equipmentMigration,
        laboratoryMigration,
        radiologyMigration,
        pharmacyMigration,
        nutritionMigration,
        communicationMigration,
        integrationMigration,
        identityLifecycleMigration,
        ownHospitalMembershipMigration,
        patientSelfAccessMigration,
        workflowAuthorizedReadsMigration,
        patientSelfServiceMigration,
        patientInformationMigration,
        nursingContractsMigration,
        doctorContractsMigration,
        appointmentManagementMigration,
        cleaningManagementMigration,
        ambulanceManagementMigration,
        ambulanceTransportMigration,
        emergencyDispatchMigration,
        emergencyTeamMigration,
        emergencyHandoverMigration,
        internalTransportContractsMigration,
        transportDestinationReservationsMigration,
        sharedContextContractsMigration,
        equipmentManagementContractsMigration,
        laboratoryManagementContractsMigration,
        laboratoryAcknowledgementMigration,
        radiologyManagementMigration,
        pharmacyManagementMigration,
        nutritionManagementMigration,
        communicationNotificationsMigration,
      ].map((migration) => ({
        migration_name: migration,
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
        finished: true,
        rolled_back: false,
      })),
    );
    const { rows } = await owner.query(`SELECT to_regnamespace('auth') AS auth,
      to_regclass('public.kerkesat_pastrimit') AS legacy,
      to_regclass('public._prisma_migrations') AS public_history`);
    expect(rows).toEqual([{ auth: null, legacy: null, public_history: null }]);
  });

  it('repeats migrate deploy without changing migration history, table or data', async () => {
    expect(await migrationHistory()).toEqual(historyBeforeRepeat);
    expect(seedBeforeRepeat).toBeDefined();
    expect(await seedIdentity()).toEqual(seedBeforeRepeat);
  });

  it('matches the deployed schema to the Prisma data model', async () => {
    await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
  });

  it('has the expected column types, constraints, trigger and two key indexes', async () => {
    const columns =
      await owner.query(`SELECT column_name, udt_name, is_nullable,
        character_maximum_length, datetime_precision
      FROM information_schema.columns
      WHERE table_schema = 'hospitalflow' AND table_name = 'hospitals'
      ORDER BY ordinal_position`);
    expect(columns.rows.map((row) => Object.values(row))).toEqual([
      ['id', 'uuid', 'NO', null, null],
      ['code', 'varchar', 'NO', 32, null],
      ['name', 'varchar', 'NO', 200, null],
      ['status', 'hospital_status', 'NO', null, null],
      ['timezone', 'varchar', 'NO', 64, null],
      ['created_at', 'timestamptz', 'NO', null, 3],
      ['updated_at', 'timestamptz', 'NO', null, 3],
    ]);
    const constraints =
      await owner.query(`SELECT conname, contype FROM pg_constraint
      WHERE conrelid = 'hospitalflow.hospitals'::regclass ORDER BY conname`);
    expect(constraints.rows.map((row) => [row.conname, row.contype])).toEqual([
      ['hospitals_code_check', 'c'],
      ['hospitals_code_key', 'u'],
      ['hospitals_code_not_null', 'n'],
      ['hospitals_created_at_not_null', 'n'],
      ['hospitals_id_not_null', 'n'],
      ['hospitals_name_check', 'c'],
      ['hospitals_name_not_null', 'n'],
      ['hospitals_pkey', 'p'],
      ['hospitals_status_not_null', 'n'],
      ['hospitals_timestamp_order_check', 'c'],
      ['hospitals_timezone_check', 'c'],
      ['hospitals_timezone_not_null', 'n'],
      ['hospitals_updated_at_not_null', 'n'],
    ]);
    const indexes = await owner.query(`SELECT indexname FROM pg_indexes
      WHERE schemaname = 'hospitalflow' AND tablename = 'hospitals' ORDER BY indexname`);
    expect(indexes.rows).toEqual([
      { indexname: 'hospitals_code_key' },
      { indexname: 'hospitals_pkey' },
    ]);
    const triggers = await owner.query(`SELECT tgname FROM pg_trigger
      WHERE tgrelid = 'hospitalflow.hospitals'::regclass AND NOT tgisinternal`);
    expect(triggers.rows).toEqual([{ tgname: 'hospitals_set_metadata' }]);
  });

  it('creates a hospital through Prisma, with database-generated UUID and ACTIVE status', async () => {
    const hospital = await database.transaction((tx) =>
      tx.hospital.create({
        data: {
          code: 'DEMO-VALID',
          name: 'Spitali Testues',
          timezone: 'America/Argentina/Buenos_Aires',
        },
      }),
    );
    expect(hospital.id).toMatch(
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    );
    expect(hospital.status).toBe('ACTIVE');
    expect(hospital.createdAt).toBeInstanceOf(Date);
    expect(hospital.updatedAt).toEqual(hospital.createdAt);
  });

  it('rejects a duplicate global hospital code', async () => {
    await expect(
      owner.query(`INSERT INTO hospitalflow.hospitals (code, name, timezone)
      VALUES ('DEMO-SEED', 'Kopje testuese', 'UTC')`),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'hospitals_code_key',
    });
  });

  it('rejects omission of a required field', async () => {
    await expect(
      owner.query(`INSERT INTO hospitalflow.hospitals (code, timezone)
      VALUES ('DEMO-MISSING', 'UTC')`),
    ).rejects.toMatchObject({ code: '23502', column: 'name' });
  });

  it('enforces the lifecycle enum', async () => {
    await expect(
      owner.query(`INSERT INTO hospitalflow.hospitals (code, name, timezone, status)
      VALUES ('DEMO-INVALID', 'Test', 'UTC', 'SUSPENDED')`),
    ).rejects.toMatchObject({ code: '22P02' });
  });

  it.each([
    ['lower-case', 'Test', 'hospitals_code_check'],
    ['DEMO-BLANK', ' ', 'hospitals_name_check'],
  ])('rejects invalid hospital input %s', async (code, name, constraint) => {
    await expect(
      owner.query(
        `INSERT INTO hospitalflow.hospitals (code, name, timezone)
      VALUES ($1, $2, 'UTC')`,
        [code, name],
      ),
    ).rejects.toMatchObject({ code: '23514', constraint });
  });

  it.each(['Mars/Olympus', 'europe/berlin', '+02:00'])(
    'rejects invalid database timezone %s',
    async (timezone) => {
      await expect(
        owner.query(
          `INSERT INTO hospitalflow.hospitals (code, name, timezone)
        VALUES ('DEMO-TZ', 'Test', $1)`,
          [timezone],
        ),
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'hospitals_timezone_check',
      });
    },
  );

  it('preserves the insert timestamp and advances the database-owned update timestamp', async () => {
    const original = await database.transaction((tx) =>
      tx.hospital.create({
        data: {
          code: 'DEMO-TIMES',
          name: 'Test',
          timezone: 'UTC',
          createdAt: new Date(0),
          updatedAt: new Date(0),
        },
      }),
    );
    expect(original.createdAt.getTime()).toBeGreaterThan(0);
    expect(original.updatedAt).toEqual(original.createdAt);

    await owner.query('SELECT pg_sleep(0.02)');
    const updated = await database.transaction((tx) =>
      tx.hospital.update({
        where: { id: original.id },
        data: {
          status: 'INACTIVE',
          timezone: 'Etc/GMT+3',
          createdAt: new Date(0),
          updatedAt: new Date(0),
        },
      }),
    );
    expect(updated.createdAt).toEqual(original.createdAt);
    expect(updated.updatedAt.getTime()).toBeGreaterThan(
      original.updatedAt.getTime(),
    );
    expect(updated.status).toBe('INACTIVE');
    await expect(
      database.transaction((tx) =>
        tx.hospital.update({
          where: { id: original.id },
          data: { timezone: 'Mars/Olympus' },
        }),
      ),
    ).rejects.toThrow();
  });

  it('commits writes through DatabaseService.transaction', async () => {
    await database.transaction((tx) =>
      tx.hospital.create({
        data: { code: 'DEMO-COMMIT', name: 'Test', timezone: 'UTC' },
      }),
    );
    const { rows } = await owner.query(
      `SELECT code FROM hospitalflow.hospitals WHERE code = 'DEMO-COMMIT'`,
    );
    expect(rows).toEqual([{ code: 'DEMO-COMMIT' }]);
  });

  it('rolls back writes through DatabaseService.transaction', async () => {
    const rollback = new Error('Intentional test rollback');
    await expect(
      database.transaction(async (tx) => {
        await tx.hospital.create({
          data: { code: 'DEMO-ROLLBACK', name: 'Test', timezone: 'UTC' },
        });
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    const { rowCount } = await owner.query(
      `SELECT code FROM hospitalflow.hospitals WHERE code = 'DEMO-ROLLBACK'`,
    );
    expect(rowCount).toBe(0);
  });

  it('enables RLS and leaves the schema and table with owner-only ACLs and no policies', async () => {
    const { rows } = await owner.query(`SELECT c.relrowsecurity AS enabled,
        c.relowner::regrole::text AS owner,
        (SELECT count(*)::int FROM pg_policies
          WHERE schemaname = 'hospitalflow' AND tablename = 'hospitals') AS policies,
        ARRAY(SELECT a.grantee::regrole::text
          FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
          WHERE a.grantee <> c.relowner) AS table_grantees,
        ARRAY(SELECT a.grantee::regrole::text
          FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
          WHERE a.grantee <> n.nspowner) AS schema_grantees
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.oid = 'hospitalflow.hospitals'::regclass`);
    expect(rows).toEqual([
      {
        enabled: true,
        owner: roles.migration,
        policies: 0,
        table_grantees: [],
        schema_grantees: [],
      },
    ]);
  });

  it.each([roles.runtime, roles.anon, roles.authenticated, roles.outsider])(
    'denies data access to ordinary login %s while allowing connectivity',
    async (role) => {
      const client = await fixture.connect(role);
      const { rows } = await client.query(`SELECT current_user::text AS login,
          rolsuper, rolbypassrls,
          has_database_privilege(current_database(), 'CREATE') AS database_create,
          has_schema_privilege('hospitalflow', 'USAGE') AS schema_usage,
          has_schema_privilege('hospitalflow_meta', 'USAGE') AS history_usage,
          has_table_privilege((SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'hospitalflow' AND c.relname = 'hospitals'), 'SELECT') AS table_read
        FROM pg_roles WHERE rolname = current_user`);
      expect(rows).toEqual([
        {
          login: role,
          rolsuper: false,
          rolbypassrls: false,
          database_create: false,
          schema_usage: false,
          history_usage: false,
          table_read: false,
        },
      ]);
      await expect(
        client.query('SELECT id FROM hospitalflow.hospitals'),
      ).rejects.toMatchObject({ code: '42501' });
    },
  );

  it('rejects a runtime login as a migration target', async () => {
    const runtime = await fixture.connect(roles.runtime);
    await expect(
      runPrisma(fixture, runtime, ['migrate', 'deploy']),
    ).rejects.toThrow(
      'Migrations require the provisioned PostgreSQL 18 loopback test database and migration role.',
    );
  });

  it('denies visibility and inserts by RLS even after temporary SQL grants to a non-owner', async () => {
    const outsider = await fixture.connect(roles.outsider);
    await owner.query(`GRANT USAGE ON SCHEMA hospitalflow TO ${roles.outsider};
      GRANT SELECT, INSERT ON hospitalflow.hospitals TO ${roles.outsider}`);
    try {
      const { rows } =
        await outsider.query(`SELECT row_security_active('hospitalflow.hospitals') AS active,
        current_user::text AS login, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`);
      expect(rows).toEqual([
        {
          active: true,
          login: roles.outsider,
          rolsuper: false,
          rolbypassrls: false,
        },
      ]);
      expect(
        (await outsider.query('SELECT code FROM hospitalflow.hospitals')).rows,
      ).toEqual([]);
      await expect(
        outsider.query(`INSERT INTO hospitalflow.hospitals (code, name, timezone)
        VALUES ('DEMO-NOACCESS', 'Test', 'UTC')`),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await owner.query(`REVOKE ALL ON hospitalflow.hospitals FROM ${roles.outsider};
        REVOKE ALL ON SCHEMA hospitalflow FROM ${roles.outsider}`);
    }
  });
});
