import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { seedCleaningData } from '../support/cleaning-fixture.js';
import {
  emergencyTeamMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

describe('P13.02 integration gaps at the exact P13.01 checkpoint', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let runtime: Client;

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p1302_handover_test');
    owner = await fixture.connect(roles.migration);
    const checkpoint = await fixture.stageMigrations('emergency-team');
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      checkpoint,
    ]);
    const { rows } = await owner.query<{
      migration_name: string;
      checksum: string;
    }>(`
      SELECT migration_name,checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
    `);
    expect(rows).toHaveLength(32);
    expect(rows[31]).toEqual({
      migration_name: emergencyTeamMigration,
      checksum:
        'a8abb58077bf9fd4d016308ac1a38d7af49476969d3a7366dd98220cd9906402',
    });
    runtime = await fixture.connect(roles.runtime);
  }, 150_000);

  afterAll(async () => {
    await fixture?.stop();
  });

  it('denies the raw rows needed for the receiving inbox, exact evidence, revisions and review history', async () => {
    for (const table of [
      'hospitalflow_emergency.incoming_cases',
      'hospitalflow_emergency.handover_versions',
      'hospitalflow_emergency.handover_reviews',
      'hospitalflow_emergency.responsibility_transfers',
      'hospitalflow_ambulance.handovers',
      'hospitalflow_ambulance.care_records',
    ]) {
      await expect(
        runtime.query('SELECT * FROM ' + table + ' LIMIT 1'),
      ).rejects.toMatchObject({ code: '42501' });
    }
    const { rows } = await runtime.query<{ name: string; runtime: boolean }>(`
      SELECT p.proname AS name,has_function_privilege(current_user,p.oid,'EXECUTE') AS runtime
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='hospitalflow_emergency' AND
          (p.proname LIKE '%handover%' OR p.proname IN ('prehospital_projection','receiving_transfer'))
      ORDER BY p.proname
    `);
    expect(rows.filter((r) => r.runtime).map((r) => r.name)).toEqual([
      'accept_handover',
      'clarify_handover',
      'prehospital_projection',
      'receiving_transfer',
      'review_handover',
    ]);
  });

  it('allows a confirmed assigned clinician to see only the existing prehospital summary', async () => {
    const data = await seedCleaningData(owner, runtime);
    await data.seedRelatedState();
    const doctor = await data.actor(['EMERGENCY_DOCTOR'], data.department);
    const {
      rows: [incoming],
    } = await owner.query<{ id: string }>(
      'SELECT id FROM hospitalflow_emergency.incoming_cases WHERE hospital_id=$1',
      [data.hospital],
    );
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [data.auditor.subject],
      );
      const {
        rows: [team],
      } = await runtime.query<{ id: string }>(
        "SELECT hospitalflow_emergency.configure_team($1,'P1302-BASELINE',$2) AS id",
        [data.hospital, randomUUID()],
      );
      await runtime.query(
        "SELECT hospitalflow_emergency.configure_member($1,$2,$3,'PHYSICIAN',true,true,$4)",
        [data.hospital, team.id, doctor.staffId, randomUUID()],
      );
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [doctor.subject],
      );
      await runtime.query(
        "SELECT hospitalflow_emergency.declare_availability($1,clock_timestamp()+interval '1 hour',$2)",
        [data.hospital, randomUUID()],
      );
      await runtime.query(
        'SELECT hospitalflow_emergency.change_incoming($1,$2,true,0,$3)',
        [data.hospital, incoming.id, randomUUID()],
      );
      await runtime.query(
        'SELECT hospitalflow_emergency.assign_team($1,$2,$3,1,$4)',
        [data.hospital, incoming.id, team.id, randomUUID()],
      );
      await runtime.query(
        'SELECT hospitalflow_emergency.acknowledge_team($1,$2,2,$3)',
        [data.hospital, incoming.id, randomUUID()],
      );
      const { rows, fields } = await runtime.query(
        'SELECT * FROM hospitalflow_emergency.prehospital_projection($1,$2)',
        [data.hospital, incoming.id],
      );
      expect(rows).toEqual([
        {
          submitted_at: null,
          handover_revision: null,
          clarification_required: false,
          care_evidence: [],
        },
      ]);
      expect(fields.map((field) => field.name)).toEqual([
        'submitted_at',
        'handover_revision',
        'clarification_required',
        'care_evidence',
      ]);
    } finally {
      await runtime.query('ROLLBACK');
    }
  });
});
