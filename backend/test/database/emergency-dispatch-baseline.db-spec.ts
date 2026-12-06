import type { Client } from 'pg';
import { roles, runPrisma, startPostgres } from './postgres-fixture.js';

describe('P12 restricted runtime gaps against the P11 checkpoint', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let runtime: Client;

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p12_dispatch_test');
    const owner = await fixture.connect(roles.migration);
    const stage = await fixture.stageMigrations('ambulance-transport');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage]);
    const history = await owner.query<{ count: number }>(
      'SELECT count(*)::int FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
    );
    expect(history.rows[0].count).toBe(30);
    runtime = await fixture.connect(roles.runtime);
  }, 150_000);

  afterAll(async () => {
    await fixture?.stop();
  });

  it('denies raw case, incident, mission, grant, audit and GPS access', async () => {
    for (const relation of [
      'hospitalflow_emergency.cases',
      'hospitalflow_emergency.incident_locations',
      'hospitalflow_emergency.case_missions',
      'hospitalflow_emergency.incoming_cases',
      'hospitalflow_workflow.workflow_events',
      'hospitalflow_ambulance.gps_samples',
    ]) {
      await expect(
        runtime.query('SELECT * FROM ' + relation + ' LIMIT 1'),
        relation,
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('has bounded native dispatch reads without continuation keys or sender-only cancellation and grant contracts', async () => {
    const result = await runtime.query<{ name: string; args: number }>(`
      SELECT p.proname AS name,p.pronargs::int AS args
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_emergency' AND p.proname IN (
        'dispatch_cases','case_progress','case_timeline','read_incident',
        'list_dispatch_cases','list_dispatch_events','read_dispatch_case',
        'cancel_dispatch_mission','read_dispatch_grant','revoke_dispatch_grant'
      ) AND has_function_privilege(current_user,p.oid,'EXECUTE')
      ORDER BY p.proname
    `);
    expect(result.rows).toEqual([
      { name: 'case_progress', args: 2 },
      { name: 'case_timeline', args: 3 },
      { name: 'dispatch_cases', args: 3 },
      { name: 'read_incident', args: 2 },
    ]);
  });
});
