import type { Client } from 'pg';
import { roles, runPrisma, startPostgres } from './postgres-fixture.js';

export const ambulanceManagementReadDependencies = [
  'hospitalflow_ambulance.vehicles',
  'hospitalflow_ambulance.equipment_requirements',
  'hospitalflow_ambulance.crews',
  'hospitalflow_ambulance.crew_members',
  'hospitalflow_ambulance.shifts',
  'hospitalflow_ambulance.inspections',
  'hospitalflow_ambulance.mission_assignments',
  'hospitalflow_ambulance.missions',
  'hospitalflow_workflow.workflow_events',
  'hospitalflow_emergency.case_missions',
] as const;

describe('P11.01 integration gaps at the exact P10 baseline', () => {
  let database: Awaited<ReturnType<typeof startPostgres>>;
  let runtime: Client;
  beforeAll(async () => {
    database = await startPostgres('hospitalflow_p1101_ambulance_test');
    const owner = await database.connect(roles.migration);
    const stage = await database.stageMigrations('cleaning-management');
    await runPrisma(database, owner, ['migrate', 'deploy', '--config', stage]);
    const history = await owner.query<{ count: number }>(
      'SELECT count(*)::int FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
    );
    expect(history.rows[0].count).toBe(28);
    runtime = await database.connect(roles.runtime);
  }, 150_000);

  afterAll(async () => {
    await database?.stop();
  });

  it('denies raw reads needed for bounded fleet, crew, shift, readiness and mission projections', async () => {
    for (const relation of ambulanceManagementReadDependencies) {
      await expect(
        runtime.query('SELECT * FROM ' + relation + ' LIMIT 1'),
        relation,
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('grants native vehicle and mission authority without a standalone mission boundary', async () => {
    const result = await runtime.query<{
      name: string;
      executable: boolean;
    }>(`
      SELECT p.proname AS name,has_function_privilege(current_user,p.oid,'EXECUTE') AS executable
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_ambulance'
        AND p.proname IN ('vehicle_status','equipment_checklist','advance_mission','reassign_mission','can_read_mission','lock_mission')
      ORDER BY p.proname
    `);
    expect(result.rows).toEqual([
      { name: 'advance_mission', executable: true },
      { name: 'can_read_mission', executable: true },
      { name: 'equipment_checklist', executable: true },
      { name: 'lock_mission', executable: false },
      { name: 'reassign_mission', executable: true },
      { name: 'vehicle_status', executable: true },
    ]);
  });
});
