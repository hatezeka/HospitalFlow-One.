import type { Client } from 'pg';
import { roles, runPrisma, startPostgres } from './postgres-fixture.js';

describe('P11.02 restricted integration gaps against the exact P11.01 baseline', () => {
  let database: Awaited<ReturnType<typeof startPostgres>>;
  let runtime: Client;

  beforeAll(async () => {
    database = await startPostgres('hospitalflow_p1102_transport_test');
    const owner = await database.connect(roles.migration);
    const stage = await database.stageMigrations('ambulance-management');
    await runPrisma(database, owner, ['migrate', 'deploy', '--config', stage]);
    const history = await owner.query<{ count: number }>(
      'SELECT count(*)::int FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
    );
    expect(history.rows[0].count).toBe(29);
    runtime = await database.connect(roles.runtime);
  }, 150_000);

  afterAll(async () => {
    await database?.stop();
  });

  it('denies raw data access needed for signed location, evidence, custody and recovery projections', async () => {
    for (const relation of [
      'hospitalflow_ambulance.gps_samples',
      'hospitalflow_ambulance.care_records',
      'hospitalflow_ambulance.prehospital_encounters',
      'hospitalflow_ambulance.mission_assignments',
      'hospitalflow_ambulance.handovers',
      'hospitalflow_ambulance.inspections',
      'hospitalflow_emergency.handover_versions',
      'hospitalflow_emergency.responsibility_transfers',
      'hospitalflow_emergency.incoming_cases',
    ]) {
      await expect(
        runtime.query('SELECT * FROM ' + relation + ' LIMIT 1'),
        relation,
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('has native transport operations but no keyset handles, sender-only clarification adapter or recovery contract', async () => {
    const result = await runtime.query<{
      name: string;
      argument_count: number;
    }>(`
      SELECT p.proname AS name,p.pronargs::int AS argument_count
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_ambulance' AND p.proname IN (
        'position_history','care_history','read_handover','read_recovery','clarify_transport_handover'
      ) AND has_function_privilege(current_user,p.oid,'EXECUTE')
      ORDER BY p.proname
    `);
    expect(result.rows).toEqual([
      { name: 'care_history', argument_count: 3 },
      { name: 'position_history', argument_count: 5 },
      { name: 'read_handover', argument_count: 2 },
    ]);
  });
});
