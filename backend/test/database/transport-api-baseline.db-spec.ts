import type { Client } from 'pg';
import {
  emergencyHandoverMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

describe('P14.01 restricted integration gaps at the exact P13 checkpoint', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let runtime: Client;

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p1401_transport_test');
    const owner = await fixture.connect(roles.migration);
    const staged = await fixture.stageMigrations('emergency-handover');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', staged]);
    const { rows } = await owner.query<{
      migration_name: string;
      checksum: string;
    }>(`
      SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
    `);
    expect(rows).toHaveLength(33);
    expect(rows[32]).toEqual({
      migration_name: emergencyHandoverMigration,
      checksum:
        '24d2a0d4c0edc785bebcbb10b1944700d5bccaca5a9acf363cba848cdca85de6',
    });
    runtime = await fixture.connect(roles.runtime);
  }, 150_000);

  afterAll(async () => {
    await fixture?.stop();
  });

  it('denies base reads for transport detail, custody, readiness and exclusive transport equipment', async () => {
    for (const table of [
      'hospitalflow_transport.requests',
      'hospitalflow_transport.journeys',
      'hospitalflow_transport.steps',
      'hospitalflow_transport.plans',
      'hospitalflow_transport.prerequisite_checks',
      'hospitalflow_transport.destination_policies',
      'hospitalflow_equipment.reservations',
    ]) {
      await expect(
        runtime.query('SELECT * FROM ' + table + ' LIMIT 1'),
      ).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      runtime.query('SELECT hospitalflow_transport.location(NULL,NULL,NULL)'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query(
        'SELECT hospitalflow_transport.eligible_worker(NULL,NULL,NULL)',
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('has native transport mutations and bounded views but lacks HTTP keyset and staff and assignment contracts', async () => {
    const { rows } = await runtime.query<{
      name: string;
      args: string;
      result: string;
    }>(`
      SELECT p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,pg_get_function_result(p.oid) AS result
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_transport' AND has_function_privilege(current_user,p.oid,'EXECUTE')
      ORDER BY p.proname
    `);
    expect(
      rows.filter((r) => r.result.startsWith('TABLE')).map((r) => r.name),
    ).toEqual([
      'equipment',
      'history',
      'mode_catalog',
      'plan_history',
      'work_queue',
    ]);
    for (const name of ['equipment', 'history', 'plan_history', 'work_queue']) {
      const view = rows.find((r) => r.name === name);
      expect(view?.args).toMatch(/max_rows integer$/);
      expect(view?.args).not.toMatch(/before_|cursor/);
    }
    expect(rows.find((r) => r.name === 'work_queue')?.result).not.toMatch(
      /priority|sort_at|allocated_location/,
    );
    for (const command of [
      'create_request',
      'apply_transfer',
      'reserve_equipment',
      'confirm_handover',
      'finish_transport',
    ]) {
      expect(rows.find((r) => r.name === command)?.args).toMatch(
        /retry_key uuid$/,
      );
    }
  });
});
