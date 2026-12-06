import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { seedCleaningData } from '../support/cleaning-fixture.js';
import { roles, runPrisma, startPostgres } from './postgres-fixture.js';

describe('P13.01 receiving contract gaps in the exact P12 baseline', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p1301_team_test');
    owner = await fixture.connect(roles.migration);
    runtime = await fixture.connect(roles.runtime);
    const stage = await fixture.stageMigrations('emergency-dispatch');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', stage]);
    expect(
      (
        await owner.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
        )
      ).rows[0].count,
    ).toBe(31);
  }, 150_000);

  afterAll(async () => {
    await fixture?.stop();
  });

  it('denies raw team, reservation and readiness evidence and lacks receiving continuation contracts', async () => {
    for (const name of [
      'incoming_cases',
      'team_assignments',
      'assigned_members',
      'room_reservations',
      'readiness_attestations',
      'arrival_observations',
    ]) {
      await expect(
        runtime.query(
          'SELECT * FROM hospitalflow_emergency.' + name + ' LIMIT 1',
        ),
      ).rejects.toMatchObject({ code: '42501' });
    }
    const routines = await runtime.query<{ name: string; args: number }>(`
      SELECT p.proname name,p.pronargs::int args
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_emergency' AND p.proname IN
        ('receiving_dashboard','receiving_resources','list_receiving_cases','list_receiving_personnel')
        AND has_function_privilege(current_user,p.oid,'EXECUTE')
      ORDER BY name
    `);
    expect(routines.rows).toEqual([
      { name: 'receiving_dashboard', args: 3 },
      { name: 'receiving_resources', args: 2 },
    ]);
  });

  it('reproduces the native Emergency reservation contract overlooking current room occupancy', async () => {
    const seed = await seedCleaningData(owner, runtime);
    await seed.seedRelatedState();
    const doctor = await seed.actor(['EMERGENCY_DOCTOR'], seed.department);
    const {
      rows: [incoming],
    } = await owner.query<{ id: string; room_id: string }>(
      `
      SELECT i.id,r.room_id FROM hospitalflow_emergency.incoming_cases i
      JOIN hospitalflow_emergency.room_reservations r ON r.hospital_id=i.hospital_id AND r.incoming_id=i.id
      WHERE i.hospital_id=$1 AND r.released_at IS NULL
    `,
      [seed.hospital],
    );
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [doctor.subject],
      );
      await runtime.query(
        'SELECT hospitalflow_emergency.change_incoming($1,$2,true,0,$3)',
        [seed.hospital, incoming.id, randomUUID()],
      );
      await runtime.query(
        'SELECT hospitalflow_emergency.release_resources($1,$2,true,false,1,$3)',
        [seed.hospital, incoming.id, randomUUID()],
      );
      await runtime.query('COMMIT');
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
    const {
      rows: [patient],
    } = await owner.query<{ id: string }>(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,'P13-GAP') RETURNING id",
      [seed.hospital],
    );
    const {
      rows: [encounter],
    } = await owner.query<{ id: string }>(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,'P13-GAP','EMERGENCY') RETURNING id",
      [seed.hospital, patient.id, doctor.staffId],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounter.id],
    );
    await owner.query(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id) VALUES($1,$2,$3,$4)',
      [seed.hospital, encounter.id, seed.department, incoming.room_id],
    );
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [doctor.subject],
      );
      const result = await runtime.query<{ id: string }>(
        'SELECT hospitalflow_emergency.reserve_room($1,$2,$3,2,$4) AS id',
        [seed.hospital, incoming.id, incoming.room_id, randomUUID()],
      );
      expect(result.rows[0].id).toEqual(expect.any(String));
    } finally {
      await runtime.query('ROLLBACK');
    }
  });
});
