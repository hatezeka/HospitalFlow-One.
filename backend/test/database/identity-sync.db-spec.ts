import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { escapeLiteral, type Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import {
  IdentitySyncConfig,
  validateIdentitySyncConfig,
} from '../../src/config/identity-sync-config.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import { IdentitySyncDatabase } from '../../src/modules/identity-sync/identity-sync.database.js';
import { IdentitySyncModule } from '../../src/modules/identity-sync/identity-sync.module.js';
import { IdentitySyncService } from '../../src/modules/identity-sync/identity-sync.service.js';
import { signedProfileEvent } from '../support/signed-profile-event.js';
import { startSyntheticAuthProvider } from '../support/synthetic-auth-provider.js';
import { integrationCatalog } from './integration-catalog.js';
import {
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
  nursingContractsMigration,
  integrationMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

const administrator = 'hospitalflow.identity.admin';
const revocationSource = 'hospitalflow.identity.revocation';
const applySql =
  'SELECT outcome, profile_id FROM hospitalflow_iam.apply_profile_sync_event($1::text,$2::uuid,$3::uuid,$4::text,$5::text,$6::bigint,$7::bigint)';

interface ProfileRow {
  id: string;
  auth_user_id: string;
  display_name: string;
  status: string;
}

describe('Trusted profile lifecycle in isolated PostgreSQL 18', () => {
  const eventKey = randomBytes(32);
  const revocationKey = randomBytes(32);
  const historicalActive = randomUUID();
  const historicalDisabled = randomUUID();
  const unrecordedDisable = randomUUID();
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let owner: Client;
  let app: INestApplication<App>;
  let syncContext: TestingModule;
  let service: IdentitySyncService;
  let webRuntime: DatabaseService;
  let syncSettings: ReturnType<typeof validateIdentitySyncConfig>;
  let previousHistory: { migration_name: string; checksum: string }[];
  let previousData: unknown[];

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(
        'SELECT migration_name, checksum FROM hospitalflow_meta._prisma_migrations ORDER BY migration_name',
      )
    ).rows;
  }

  async function historicalData() {
    return (
      await owner.query(
        `SELECT
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM hospitalflow_iam.application_profiles p WHERE p.auth_user_id=ANY($1::uuid[])) AS profiles,
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM hospitalflow_iam.hospital_memberships m WHERE m.hospital_id = h.id) AS memberships,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.membership_id,r.role_id) FROM hospitalflow_iam.membership_roles r
        JOIN hospitalflow_iam.hospital_memberships m ON m.id=r.membership_id WHERE m.hospital_id = h.id) AS roles,
      (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM hospitalflow_care.patient_account_links l WHERE l.hospital_id=h.id) AS links,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM hospitalflow_iam.authorization_events e
        WHERE e.hospital_id=h.id OR e.subject_id IN (SELECT id FROM hospitalflow_iam.application_profiles WHERE auth_user_id=ANY($1::uuid[]))) AS audit
      FROM hospitalflow.hospitals h WHERE h.code='P030201-OLD'`,
        [[historicalActive, historicalDisabled]],
      )
    ).rows;
  }

  async function syncModule() {
    const context = await Test.createTestingModule({
      imports: [IdentitySyncModule],
    })
      .overrideProvider(IdentitySyncConfig)
      .useValue({ settings: syncSettings })
      .compile();
    await context.init();
    return context;
  }

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p030201_test');
    owner = await fixture.connect(roles.migration);
    const baseline = await fixture.stageMigrations('integration');
    await runPrisma(fixture, owner, [
      'migrate',
      'deploy',
      '--config',
      baseline,
    ]);
    const sync = await fixture.connect(roles.sync);
    const create =
      'SELECT hospitalflow_iam.provision_verified_profile($1::uuid, $2::text) AS id';
    const active = (
      await sync.query<{ id: string }>(create, [
        historicalActive,
        'Historical active',
      ])
    ).rows[0].id;
    await sync.query(create, [historicalDisabled, 'Historical disabled']);
    await sync.query(
      'SELECT hospitalflow_iam.disable_verified_profile($1::uuid)',
      [historicalDisabled],
    );
    const unknown = await sync.query(
      'SELECT hospitalflow_iam.disable_verified_profile($1::uuid) AS disabled',
      [unrecordedDisable],
    );
    expect(unknown.rows).toEqual([{ disabled: false }]);
    expect(
      (
        await owner.query(
          "SELECT to_regclass('hospitalflow_iam.identity_subject_lifecycle') AS state",
        )
      ).rows,
    ).toEqual([{ state: null }]);

    const hospital = (
      await owner.query<{ id: string }>(
        "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P030201-OLD','Synthetic history','UTC') RETURNING id",
      )
    ).rows[0].id;
    const member = (
      await owner.query<{ id: string }>(
        "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
        [hospital, active],
      )
    ).rows[0].id;
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id,role_scope) SELECT $1,id,scope FROM hospitalflow_iam.roles WHERE code='PATIENT'",
      [member],
    );
    const patient = (
      await owner.query<{ id: string }>(
        "INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,'P030201') RETURNING id",
        [hospital],
      )
    ).rows[0].id;
    expect(
      (
        await sync.query(
          'SELECT hospitalflow_care.verify_patient($1,$2) AS accepted',
          [hospital, patient],
        )
      ).rows,
    ).toEqual([{ accepted: true }]);
    expect(
      (
        await sync.query(
          'SELECT hospitalflow_care.set_patient_account($1,$2,$3,true) AS accepted',
          [hospital, patient, active],
        )
      ).rows,
    ).toEqual([{ accepted: true }]);
    previousHistory = await history();
    previousData = await historicalData();
    await runPrisma(fixture, owner, ['migrate', 'deploy']);

    provider = await startSyntheticAuthProvider();
    syncSettings = validateIdentitySyncConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_IDENTITY_SYNC_DATABASE_URL: fixture.urlFor(roles.sync),
      IDENTITY_SYNC_EVENT_KEY: eventKey.toString('base64url'),
      IDENTITY_SYNC_REVOCATION_EVENT_KEY: revocationKey.toString('base64url'),
    });
    syncContext = await syncModule();
    service = syncContext.get(IdentitySyncService);

    const appSettings = validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL: fixture.urlFor(roles.runtime),
    });
    const webContext = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({ settings: appSettings })
      .compile();
    app = webContext.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    webRuntime = app.get(DatabaseService);
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      try {
        await syncContext?.close();
      } finally {
        try {
          await provider?.close();
        } finally {
          await fixture?.stop();
        }
      }
    }
  });

  function provisionEvent(
    subject: string,
    attributes: Record<string, unknown> = {},
  ) {
    return signedProfileEvent(
      eventKey,
      provider.issuer,
      subject,
      {
        action: 'provision',
        displayName: 'Authorized synthetic profile',
        ...attributes,
      },
      provider.token(subject),
    );
  }

  async function provision(subject: string) {
    const result = await service.process(provisionEvent(subject));
    expect(result.outcome).toBe('PROFILE_PRESENT');
    if (result.outcome !== 'PROFILE_PRESENT')
      throw new Error('Missing synthetic profile mapping.');
    return result.profileId;
  }

  function disableEvent(
    subject: string,
    attributes: Record<string, unknown> = {},
  ) {
    return signedProfileEvent(eventKey, provider.issuer, subject, attributes);
  }

  function profile(authToken: string) {
    return request(app.getHttpServer())
      .get('/identity/profile')
      .set('Authorization', 'Bearer ' + authToken);
  }

  async function storedProfiles(subject: string) {
    const { rows } = await owner.query<ProfileRow>(
      'SELECT id, auth_user_id, display_name, status::text AS status FROM hospitalflow_iam.application_profiles WHERE auth_user_id = $1::uuid',
      [subject],
    );
    return rows;
  }

  async function disableAudit(profileId: string) {
    const { rows } = await owner.query(
      'SELECT action, actor_auth_user_id, subject_id FROM hospitalflow_iam.authorization_events WHERE subject_id = $1::uuid AND action = $2',
      [profileId, 'profile.disabled'],
    );
    return rows;
  }

  it('preserves the populated eighteen-migration history and projects the two historical states', async () => {
    const deployed = await history();
    expect(previousHistory).toHaveLength(18);
    expect(previousHistory[17].migration_name).toBe(integrationMigration);
    expect(deployed.slice(0, 18)).toEqual(previousHistory);
    expect(deployed).toHaveLength(42);
    expect(deployed[18].migration_name).toBe(identityLifecycleMigration);
    expect(deployed[19].migration_name).toBe(ownHospitalMembershipMigration);
    expect(deployed[20].migration_name).toBe(patientSelfAccessMigration);
    expect(deployed[21].migration_name).toBe(workflowAuthorizedReadsMigration);
    expect(deployed[22].migration_name).toBe(patientSelfServiceMigration);
    expect(deployed[23].migration_name).toBe(patientInformationMigration);
    expect(deployed[24].migration_name).toBe(nursingContractsMigration);
    expect(deployed[25].migration_name).toBe(doctorContractsMigration);
    expect(deployed[26].migration_name).toBe(appointmentManagementMigration);
    expect(deployed[27].migration_name).toBe(cleaningManagementMigration);
    expect(deployed[28].migration_name).toBe(ambulanceManagementMigration);
    expect(deployed[29].migration_name).toBe(ambulanceTransportMigration);
    for (const migration of deployed) {
      const sql = await readFile(
        'prisma/migrations/' + migration.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(sql).digest('hex')).toBe(
        migration.checksum,
      );
    }
    expect(await historicalData()).toEqual(previousData);
    expect(
      (
        await owner.query(
          'SELECT auth_user_id, status::text AS status, disabled_locked FROM hospitalflow_iam.identity_subject_lifecycle WHERE auth_user_id=ANY($1::uuid[]) ORDER BY status',
          [[historicalActive, historicalDisabled]],
        )
      ).rows,
    ).toEqual([
      {
        auth_user_id: historicalActive,
        status: 'ACTIVE',
        disabled_locked: false,
      },
      {
        auth_user_id: historicalDisabled,
        status: 'DISABLED',
        disabled_locked: true,
      },
    ]);
    expect(
      (
        await owner.query(
          'SELECT count(*)::int AS count FROM hospitalflow_iam.identity_sync_events',
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
    await profile(provider.token(historicalActive)).expect(200);
    expect(
      (await profile(provider.token(historicalDisabled)).expect(403)).body.code,
    ).toBe('APPLICATION_PROFILE_DISABLED');
    expect(
      (await profile(provider.token(unrecordedDisable)).expect(403)).body.code,
    ).toBe('APPLICATION_PROFILE_MISSING');
    const repeat = await runPrisma(fixture, owner, ['migrate', 'deploy']);
    expect(repeat.stdout).toContain('No pending migrations');
    await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    ]);
    expect(await history()).toEqual(deployed);
  });

  it('replays the same durable receipt after restarting the service and rejects a semantic conflict', async () => {
    const subject = randomUUID();
    const eventId = randomUUID();
    const first = await service.process(
      provisionEvent(subject, { eventId, occurredAt: 1 }),
    );
    if (first.outcome !== 'PROFILE_PRESENT')
      throw new Error('Expected a stored profile.');
    const restarted = await syncModule();
    try {
      const serviceAfterRestart = restarted.get(IdentitySyncService);
      const resigned = provisionEvent(subject, {
        eventId: eventId.toUpperCase(),
        subject: subject.toUpperCase(),
        occurredAt: 1,
        issuedAt: Math.floor(Date.now() / 1000) - 12,
        transportNote: 'synthetic redelivery',
      });
      await expect(serviceAfterRestart.process(resigned)).resolves.toEqual(
        first,
      );
      await expect(
        serviceAfterRestart.process({
          ...resigned,
          signature: randomBytes(32).toString('base64url'),
        }),
      ).rejects.toMatchObject({ code: 'SYNC_SOURCE_UNAUTHORIZED' });
      await expect(
        serviceAfterRestart.process(
          provisionEvent(subject, { eventId, occurredAt: 2 }),
        ),
      ).rejects.toMatchObject({ code: 'SYNC_EVENT_CONFLICT' });
      const equivalent = await serviceAfterRestart.process(
        provisionEvent(subject, { occurredAt: 1 }),
      );
      expect(equivalent).toMatchObject({
        outcome: 'PROFILE_PRESENT',
        profileId: first.profileId,
      });
    } finally {
      await restarted.close();
    }

    const { rows } = await owner.query(
      `
      SELECT e.occurred_epoch, e.outcome, e.fingerprint_length, e.audit_id = e.id AS linked,
        a.action FROM (
        SELECT extract(epoch FROM occurred_at)::int AS occurred_epoch, outcome,
          octet_length(fingerprint) AS fingerprint_length, audit_id, id, source_event_id
        FROM hospitalflow_iam.identity_sync_events WHERE auth_user_id=$1
      ) e LEFT JOIN hospitalflow_iam.authorization_events a ON a.id=e.audit_id
      ORDER BY (e.source_event_id=$2) DESC
    `,
      [subject, eventId],
    );
    expect(rows).toEqual([
      {
        occurred_epoch: 1,
        outcome: 'PROFILE_PRESENT',
        fingerprint_length: 32,
        linked: true,
        action: 'profile.created',
      },
      {
        occurred_epoch: 1,
        outcome: 'PROFILE_PRESENT',
        fingerprint_length: 32,
        linked: null,
        action: null,
      },
    ]);
  });

  it('serializes a conflicting event identifier across different subjects and protects the winning receipt', async () => {
    const eventId = randomUUID();
    const [a, b] = [randomUUID(), randomUUID()];
    const results = await Promise.allSettled(
      [a, b].map((subject) =>
        service.process(provisionEvent(subject, { eventId })),
      ),
    );
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([
      expect.objectContaining({
        reason: expect.objectContaining({ code: 'SYNC_EVENT_CONFLICT' }),
      }),
    ]);
    expect([
      ...(await storedProfiles(a)),
      ...(await storedProfiles(b)),
    ]).toHaveLength(1);
    expect(
      (
        await owner.query(
          'SELECT id FROM hospitalflow_iam.identity_sync_events WHERE source=$1 AND source_event_id=$2',
          [administrator, eventId],
        )
      ).rows,
    ).toHaveLength(1);
  });

  it('accepts independent authorized source revisions and event IDs in their own namespaces', async () => {
    const subject = randomUUID();
    const eventId = randomUUID();
    await expect(
      service.process(provisionEvent(subject, { eventId, sourceRevision: 99 })),
    ).resolves.toMatchObject({ outcome: 'PROFILE_PRESENT' });
    const revoke = signedProfileEvent(revocationKey, provider.issuer, subject, {
      source: revocationSource,
      eventId,
      sourceRevision: 1,
    });
    await expect(service.process(revoke)).resolves.toEqual({
      eventId,
      outcome: 'PROFILE_DISABLED',
    });
    await expect(service.process(revoke)).resolves.toEqual({
      eventId,
      outcome: 'PROFILE_DISABLED',
    });
    const { rows } = await owner.query(
      'SELECT source, source_revision::int AS revision FROM hospitalflow_iam.identity_sync_events WHERE source_event_id=$1 ORDER BY source',
      [eventId],
    );
    expect(rows).toEqual([
      { source: administrator, revision: 99 },
      { source: revocationSource, revision: 1 },
    ]);
    expect((await profile(provider.token(subject)).expect(403)).body.code).toBe(
      'APPLICATION_PROFILE_DISABLED',
    );
  });

  function updateEvent(subject: string, name: string, revision?: number) {
    return signedProfileEvent(
      eventKey,
      provider.issuer,
      subject,
      { action: 'update', displayName: name, sourceRevision: revision },
      provider.token(subject),
    );
  }

  it('updates only the authorized name, retains identity and rejects unknown or stale ordering', async () => {
    const subject = randomUUID();
    const id = await provision(subject);
    const unordered = updateEvent(subject, 'An unordered name');
    await expect(service.process(unordered)).resolves.toMatchObject({
      outcome: 'ORDERING_REQUIRED',
    });
    const update = updateEvent(subject, 'Verified updated name', 10);
    const outcome = await service.process(update);
    expect(outcome).toMatchObject({
      outcome: 'PROFILE_UPDATED',
      profileId: id,
    });
    await expect(service.process(update)).resolves.toEqual(outcome);
    await expect(
      service.process(updateEvent(subject, 'Older name', 9)),
    ).resolves.toMatchObject({ outcome: 'EVENT_STALE' });
    await expect(
      service.process(updateEvent(subject, 'Verified updated name', 11)),
    ).resolves.toMatchObject({ outcome: 'PROFILE_UNCHANGED', profileId: id });
    await expect(service.process(unordered)).resolves.toMatchObject({
      outcome: 'ORDERING_REQUIRED',
    });
    expect(await storedProfiles(subject)).toEqual([
      {
        id,
        auth_user_id: subject,
        display_name: 'Verified updated name',
        status: 'ACTIVE',
      },
    ]);
    const { rows } = await owner.query(
      `
      SELECT a.action, e.profile_id,
        (SELECT count(*)::int FROM hospitalflow_iam.hospital_memberships WHERE profile_id=e.profile_id) AS memberships,
        (SELECT count(*)::int FROM hospitalflow_iam.membership_roles r
          JOIN hospitalflow_iam.hospital_memberships m ON m.id=r.membership_id WHERE m.profile_id=e.profile_id) AS roles,
        (SELECT count(*)::int FROM hospitalflow_care.patient_account_links WHERE profile_id=e.profile_id) AS links
      FROM hospitalflow_iam.identity_sync_events e JOIN hospitalflow_iam.authorization_events a ON a.id=e.audit_id
      WHERE e.auth_user_id=$1 AND e.operation='update'
    `,
      [subject],
    );
    expect(rows).toEqual([
      {
        action: 'profile.name_updated',
        profile_id: id,
        memberships: 0,
        roles: 0,
        links: 0,
      },
    ]);
    await service.process(disableEvent(subject));
    await expect(
      service.process(updateEvent(subject, 'Cannot reactivate', 12)),
    ).resolves.toMatchObject({ outcome: 'PROFILE_BLOCKED' });
    expect(await storedProfiles(subject)).toMatchObject([
      { id, status: 'DISABLED', display_name: 'Verified updated name' },
    ]);
  });

  it('leaves concurrent ordered name updates at the greatest source revision', async () => {
    const subject = randomUUID();
    const id = await provision(subject);
    const [older, newer] = await Promise.all([
      service.process(updateEvent(subject, 'Lower revision name', 3)),
      service.process(updateEvent(subject, 'Higher revision name', 4)),
    ]);
    expect(['PROFILE_UPDATED', 'EVENT_STALE']).toContain(older.outcome);
    expect(newer).toMatchObject({ outcome: 'PROFILE_UPDATED', profileId: id });
    expect(await storedProfiles(subject)).toMatchObject([
      { id, display_name: 'Higher revision name' },
    ]);
  });

  it('preserves a newer source decision before creation and defers unmatched ordering', async () => {
    const subject = randomUUID();
    await expect(
      service.process(updateEvent(subject, 'Future existing profile', 5)),
    ).resolves.toMatchObject({ outcome: 'PROFILE_MISSING' });
    await expect(
      service.process(provisionEvent(subject, { sourceRevision: 4 })),
    ).resolves.toMatchObject({ outcome: 'EVENT_STALE' });
    await expect(
      service.process(provisionEvent(subject)),
    ).resolves.toMatchObject({ outcome: 'ORDERING_REQUIRED' });
    expect(await storedProfiles(subject)).toEqual([]);
    await expect(
      service.process(provisionEvent(subject, { sourceRevision: 6 })),
    ).resolves.toMatchObject({ outcome: 'PROFILE_PRESENT' });
  });

  it.each(['provision', 'disable'] as const)(
    'retains deactivation when %s holds the subject lock first',
    async (first) => {
      const subject = randomUUID();
      const sync = await fixture.connect(roles.sync);
      await sync.query('BEGIN');
      const initialResult = await sync.query(applySql, [
        administrator,
        randomUUID(),
        subject,
        first,
        first === 'provision' ? 'Concurrent synthetic profile' : null,
        null,
        null,
      ]);
      expect(initialResult.rows[0].outcome).toBe(
        first === 'provision' ? 'PROFILE_PRESENT' : 'PROFILE_DISABLED',
      );
      const later = service.process(
        first === 'provision' ? disableEvent(subject) : provisionEvent(subject),
      );
      void later.catch(() => undefined);
      try {
        const until = performance.now() + 2500;
        let waiting = false;
        do {
          waiting = (
            await owner.query<{ blocked: boolean }>(`SELECT EXISTS(
            SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted
              AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
          ) AS blocked`)
          ).rows[0].blocked;
          if (!waiting) await delay(10);
        } while (!waiting && performance.now() < until);
        expect(waiting).toBe(true);
      } finally {
        await sync.query('COMMIT');
      }
      await expect(later).resolves.toMatchObject({
        outcome: first === 'provision' ? 'PROFILE_DISABLED' : 'PROFILE_BLOCKED',
      });
      expect(
        (await profile(provider.token(subject)).expect(403)).body.code,
      ).toBe('APPLICATION_PROFILE_DISABLED');
      const persisted = await storedProfiles(subject);
      if (first === 'provision')
        expect(persisted).toMatchObject([{ status: 'DISABLED' }]);
      else expect(persisted).toEqual([]);
    },
  );

  it('enforces the same terminal lifecycle through both legacy signatures and direct owner writes', async () => {
    const sync = await fixture.connect(roles.sync);
    const subject = randomUUID();
    const deactivate =
      'SELECT hospitalflow_iam.disable_verified_profile($1::uuid) AS changed';
    const create =
      'SELECT hospitalflow_iam.provision_verified_profile($1::uuid,$2::text) AS id';
    expect((await sync.query(deactivate, [subject])).rows).toEqual([
      { changed: false },
    ]);
    expect((await sync.query(deactivate, [subject])).rows).toEqual([
      { changed: false },
    ]);
    expect(
      (await sync.query(create, [subject, 'Delayed legacy provision'])).rows,
    ).toEqual([{ id: null }]);
    expect(await storedProfiles(subject)).toEqual([]);
    expect((await profile(provider.token(subject)).expect(403)).body.code).toBe(
      'APPLICATION_PROFILE_DISABLED',
    );
    await expect(
      owner.query(
        "INSERT INTO hospitalflow_iam.application_profiles (auth_user_id, display_name) VALUES ($1, 'Denied pending block')",
        [subject],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    const existing = randomUUID();
    const id = await provision(existing);
    expect((await sync.query(deactivate, [existing])).rows).toEqual([
      { changed: true },
    ]);
    expect((await sync.query(deactivate, [existing])).rows).toEqual([
      { changed: false },
    ]);
    expect(
      (await sync.query(create, [existing, 'Delayed legacy provision'])).rows,
    ).toEqual([{ id }]);
    await expect(
      owner.query(
        "UPDATE hospitalflow_iam.application_profiles SET status='ACTIVE' WHERE id=$1",
        [id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await disableAudit(id)).toHaveLength(1);
  });

  it('rejects fixed snapshots and preserves the event for a read-committed retry', async () => {
    const sync = await fixture.connect(roles.sync);
    const event = [
      administrator,
      randomUUID(),
      randomUUID(),
      'disable',
      null,
      null,
      null,
    ];
    await sync.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await expect(sync.query(applySql, event)).rejects.toMatchObject({
        code: '0A000',
      });
    } finally {
      await sync.query('ROLLBACK');
    }
    expect((await sync.query(applySql, event)).rows).toEqual([
      { outcome: 'PROFILE_DISABLED', profile_id: null },
    ]);
  });

  it('resolves an explicitly provisioned profile from two real SDK calls without hospital privileges', async () => {
    const subject = randomUUID();
    const token = provider.token(subject);
    await profile(token).expect(403);
    expect(await storedProfiles(subject)).toEqual([]);

    const id = await provision(subject);
    expect(id).not.toBe(subject);
    await profile(token)
      .query({ authUserId: randomUUID(), role: 'SUPER_ADMIN' })
      .expect(200, {
        profile: {
          id,
          displayName: 'Authorized synthetic profile',
          status: 'ACTIVE',
        },
      });
    expect(await storedProfiles(subject)).toEqual([
      {
        id,
        auth_user_id: subject,
        display_name: 'Authorized synthetic profile',
        status: 'ACTIVE',
      },
    ]);
    const { rows } = await owner.query(
      `SELECT
        (SELECT count(*) FROM hospitalflow_iam.hospital_memberships WHERE profile_id=$1::uuid)::int AS memberships,
        (SELECT count(*) FROM hospitalflow_iam.membership_roles r
          JOIN hospitalflow_iam.hospital_memberships m ON m.id=r.membership_id
          WHERE m.profile_id=$1::uuid)::int AS role_assignments,
        (SELECT count(*) FROM hospitalflow_care.patient_account_links WHERE profile_id=$1::uuid)::int AS patient_links`,
      [id],
    );
    expect(rows).toEqual([
      { memberships: 0, role_assignments: 0, patient_links: 0 },
    ]);
  });

  it('serializes concurrent initial provisioning and conserves the existing name and UUID on repeat', async () => {
    const subject = randomUUID();
    const event = provisionEvent(subject);
    const [first, second] = await Promise.all([
      service.process(event),
      service.process(event),
    ]);
    expect(first).toEqual(second);
    if (first.outcome !== 'PROFILE_PRESENT')
      throw new Error('Missing synthetic profile mapping.');
    const replay = await service.process(
      provisionEvent(subject, {
        displayName: 'Different name in later command',
      }),
    );
    expect(replay).toMatchObject({
      outcome: 'PROFILE_PRESENT',
      profileId: first.profileId,
    });
    expect(await storedProfiles(subject)).toEqual([
      {
        id: first.profileId,
        auth_user_id: subject,
        display_name: 'Authorized synthetic profile',
        status: 'ACTIVE',
      },
    ]);
  });

  it('rejects an untrusted signer and a mismatched verified subject before a profile can be created', async () => {
    const subject = randomUUID();
    const otherSubject = randomUUID();
    const signed = (key: Buffer) =>
      signedProfileEvent(
        key,
        provider.issuer,
        subject,
        { action: 'provision', displayName: 'Rejected synthetic' },
        provider.token(otherSubject),
      );
    await expect(
      service.process(signed(randomBytes(32))),
    ).rejects.toMatchObject({ code: 'SYNC_SOURCE_UNAUTHORIZED' });
    await expect(service.process(signed(eventKey))).rejects.toMatchObject({
      code: 'SYNC_SUBJECT_UNVERIFIED',
    });
    expect(await storedProfiles(subject)).toEqual([]);
    expect(await storedProfiles(otherSubject)).toEqual([]);
  });

  it('disables the profile once, preserves audit history and rejects a previously accepted token at the application boundary', async () => {
    const subject = randomUUID();
    const id = await provision(subject);
    const token = provider.token(subject);
    await profile(token).expect(200);
    expect(await disableAudit(id)).toEqual([]);
    const event = disableEvent(subject);
    await expect(service.process(event)).resolves.toMatchObject({
      outcome: 'PROFILE_DISABLED',
    });
    await expect(service.process(event)).resolves.toMatchObject({
      outcome: 'PROFILE_DISABLED',
    });
    expect(await disableAudit(id)).toEqual([
      { action: 'profile.disabled', actor_auth_user_id: null, subject_id: id },
    ]);
    await profile(token).expect(403);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer ' + token)
      .expect(200, { user: { id: subject, email: 'synthetic@example.test' } });
  });

  it('retains a terminal profile at its original UUID when a delayed provisioning operation is replayed', async () => {
    const subject = randomUUID();
    const created = provisionEvent(subject);
    const first = await service.process(created);
    if (first.outcome !== 'PROFILE_PRESENT')
      throw new Error('Missing synthetic profile mapping.');
    await service.process(disableEvent(subject));
    await expect(
      service.process(disableEvent(subject, { issuedAt: 1 })),
    ).rejects.toMatchObject({
      code: 'SYNC_EVENT_STALE',
    });
    await expect(
      service.process(disableEvent(subject, { action: 'restore' })),
    ).rejects.toMatchObject({
      code: 'SYNC_EVENT_UNSUPPORTED',
    });
    await expect(service.process(created)).resolves.toEqual(first);
    expect(await storedProfiles(subject)).toEqual([
      {
        id: first.profileId,
        auth_user_id: subject,
        display_name: 'Authorized synthetic profile',
        status: 'DISABLED',
      },
    ]);
    expect(await disableAudit(first.profileId)).toHaveLength(1);
    await profile(provider.token(subject)).expect(403);
  });

  it('distinguishes a missing profile, an existing disabled profile and a pre-provisioning lockout', async () => {
    const missing = randomUUID();
    const disabled = randomUUID();
    const id = await provision(disabled);
    await service.process(disableEvent(disabled));
    const missingResponse = await profile(provider.token(missing)).expect(403);
    expect(missingResponse.body.code).toBe('APPLICATION_PROFILE_MISSING');
    const disabledResponse = await profile(provider.token(disabled)).expect(
      403,
    );
    expect(disabledResponse.body.code).toBe('APPLICATION_PROFILE_DISABLED');

    const block = disableEvent(missing);
    await expect(service.process(block)).resolves.toMatchObject({
      outcome: 'PROFILE_DISABLED',
    });
    await expect(service.process(block)).resolves.toMatchObject({
      outcome: 'PROFILE_DISABLED',
    });
    await expect(service.process(disableEvent(missing))).resolves.toMatchObject(
      { outcome: 'PROFILE_ALREADY_DISABLED' },
    );
    await expect(
      service.process(provisionEvent(missing)),
    ).resolves.toMatchObject({ outcome: 'PROFILE_BLOCKED' });
    const blocked = await profile(provider.token(missing)).expect(403);
    expect(blocked.body).toEqual(disabledResponse.body);
    expect(await storedProfiles(missing)).toEqual([]);
    const { rows } = await owner.query(
      "SELECT id, action FROM hospitalflow_iam.authorization_events WHERE subject_id=$1 AND action='profile.blocked'",
      [missing],
    );
    expect(rows).toHaveLength(1);
    expect(await storedProfiles(disabled)).toMatchObject([
      { id, status: 'DISABLED' },
    ]);
    expect(await disableAudit(id)).toHaveLength(1);
  });

  it('verifies the five sync grants and rejects direct protected operations with the restricted logins', async () => {
    const sync = await fixture.connect(roles.sync);
    const runtime = await fixture.connect(roles.runtime);
    const worker = await fixture.connect(roles.notificationWorker);
    const subject = randomUUID();

    const catalog = await integrationCatalog(owner);
    const functions = catalog.routines
      .filter((routine) => routine.sync)
      .map((routine) => ({
        name: routine.schema + '.' + routine.name,
        definer: routine.definer,
        owner: routine.owner,
        public: routine.public_execute,
      }));
    expect(functions).toEqual([
      {
        name: 'hospitalflow_care.set_patient_account',
        definer: true,
        owner: roles.migration,
        public: false,
      },
      {
        name: 'hospitalflow_care.verify_patient',
        definer: true,
        owner: roles.migration,
        public: false,
      },
      {
        name: 'hospitalflow_iam.apply_profile_sync_event',
        definer: true,
        owner: roles.migration,
        public: false,
      },
      {
        name: 'hospitalflow_iam.disable_verified_profile',
        definer: true,
        owner: roles.migration,
        public: false,
      },
      {
        name: 'hospitalflow_iam.provision_verified_profile',
        definer: true,
        owner: roles.migration,
        public: false,
      },
    ]);
    const { rows } = await sync.query(
      `SELECT current_user=session_user AND rolcanlogin
        AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)
        AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE r.oid IN (m.member,m.roleid)) AS isolated,
        has_schema_privilege(current_user,'hospitalflow_extensions','USAGE') AS extension_access
        FROM pg_roles r WHERE rolname=current_user`,
    );
    expect(rows).toEqual([{ isolated: true, extension_access: false }]);

    for (const principal of [runtime, worker]) {
      await expect(
        principal.query(applySql, [
          administrator,
          randomUUID(),
          subject,
          'disable',
          null,
          null,
          null,
        ]),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        principal.query(
          'SELECT hospitalflow_iam.provision_verified_profile($1::uuid, $2::text)',
          [subject, 'Denied synthetic'],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    }
    for (const statement of [
      'SELECT id FROM hospitalflow_iam.application_profiles',
      'SELECT id FROM hospitalflow_care.patients',
      'SELECT * FROM hospitalflow_communication.claim_jobs(NULL::uuid,NULL::uuid,1,10)',
      "SELECT hospitalflow_iam.has_hospital_permission(NULL::uuid, 'identity.profile.read.self')",
    ]) {
      await expect(sync.query(statement)).rejects.toMatchObject({
        code: '42501',
      });
    }
    for (const principal of [runtime, worker, sync]) {
      for (const statement of [
        'SELECT id FROM hospitalflow_iam.identity_sync_events',
        'UPDATE hospitalflow_iam.identity_sync_events SET outcome = outcome',
        'UPDATE hospitalflow_iam.identity_subject_lifecycle SET disabled_locked = false',
      ]) {
        await expect(principal.query(statement)).rejects.toMatchObject({
          code: '42501',
        });
      }
    }
    await expect(
      sync.query('SELECT * FROM hospitalflow_iam.own_profile_status()'),
    ).rejects.toMatchObject({ code: '42501' });
    expect(
      (
        await runtime.query(
          'SELECT * FROM hospitalflow_iam.own_profile_status()',
        )
      ).rows,
    ).toEqual([]);
    expect(await storedProfiles(subject)).toEqual([]);
  });

  it('rejects a newly overprivileged sync principal before mutating the profile', async () => {
    const subject = randomUUID();
    const id = await provision(subject);
    const admin = await fixture.connect('hf_test_admin');
    await admin.query('GRANT hf_test_outsider TO hospitalflow_identity_sync');
    try {
      await expect(
        service.process(disableEvent(subject)),
      ).rejects.toMatchObject({
        code: 'SYNC_PRINCIPAL_INVALID',
      });
    } finally {
      await admin.query(
        'REVOKE hf_test_outsider FROM hospitalflow_identity_sync',
      );
    }
    expect(await storedProfiles(subject)).toMatchObject([
      { id, status: 'ACTIVE' },
    ]);
    expect(await disableAudit(id)).toEqual([]);
  });

  it('rolls back event, lifecycle, profile and audit changes when a deferred check fails at commit', async () => {
    const forCreation = randomUUID();
    const forDeactivation = randomUUID();
    const forName = randomUUID();
    const beforeProvisioning = randomUUID();
    const disabledId = await provision(forDeactivation);
    const nameId = await provision(forName);
    const allSubjects = [
      forCreation,
      forDeactivation,
      forName,
      beforeProvisioning,
    ];
    const eventRows = () =>
      owner.query(
        'SELECT id, outcome, audit_id FROM hospitalflow_iam.identity_sync_events WHERE auth_user_id=ANY($1::uuid[]) ORDER BY id',
        [allSubjects],
      );
    const before = (await eventRows()).rows;
    const commands = [
      provisionEvent(forCreation),
      disableEvent(forDeactivation),
      updateEvent(forName, 'Name after successful retry', 1),
      disableEvent(beforeProvisioning),
    ];
    await owner.query(`
      CREATE FUNCTION hospitalflow_iam.test_p030201_commit_failure() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog AS $$
      BEGIN
        RAISE EXCEPTION 'Synthetic deferred constraint failure' USING ERRCODE='23514';
      END $$;
      CREATE CONSTRAINT TRIGGER test_p030201_profile_failure
      AFTER INSERT OR UPDATE ON hospitalflow_iam.application_profiles
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      WHEN (NEW.auth_user_id IN (${escapeLiteral(forCreation)}::uuid, ${escapeLiteral(forDeactivation)}::uuid, ${escapeLiteral(forName)}::uuid))
      EXECUTE FUNCTION hospitalflow_iam.test_p030201_commit_failure();
      CREATE CONSTRAINT TRIGGER test_p030201_subject_failure
      AFTER INSERT ON hospitalflow_iam.identity_subject_lifecycle
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      WHEN (NEW.auth_user_id = ${escapeLiteral(beforeProvisioning)}::uuid)
      EXECUTE FUNCTION hospitalflow_iam.test_p030201_commit_failure();
    `);
    try {
      for (const command of commands) {
        await expect(service.process(command)).rejects.toMatchObject({
          code: 'SYNC_FAILED',
        });
      }
    } finally {
      await owner.query(`
        DROP TRIGGER test_p030201_profile_failure ON hospitalflow_iam.application_profiles;
        DROP TRIGGER test_p030201_subject_failure ON hospitalflow_iam.identity_subject_lifecycle;
        DROP FUNCTION hospitalflow_iam.test_p030201_commit_failure()
      `);
    }
    expect((await eventRows()).rows).toEqual(before);
    expect(await storedProfiles(forCreation)).toEqual([]);
    expect(await storedProfiles(forDeactivation)).toMatchObject([
      { id: disabledId, status: 'ACTIVE' },
    ]);
    expect(await storedProfiles(forName)).toMatchObject([
      { id: nameId, display_name: 'Authorized synthetic profile' },
    ]);
    expect(await disableAudit(disabledId)).toEqual([]);
    expect(
      (
        await owner.query(
          'SELECT auth_user_id FROM hospitalflow_iam.identity_subject_lifecycle WHERE auth_user_id=ANY($1::uuid[])',
          [[forCreation, beforeProvisioning]],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await owner.query(
          "SELECT id FROM hospitalflow_iam.authorization_events WHERE subject_id=ANY($1::uuid[]) AND action IN ('profile.blocked','profile.name_updated')",
          [[beforeProvisioning, nameId]],
        )
      ).rows,
    ).toEqual([]);
    const retried = [];
    for (const command of commands)
      retried.push((await service.process(command)).outcome);
    expect(retried).toEqual([
      'PROFILE_PRESENT',
      'PROFILE_DISABLED',
      'PROFILE_UPDATED',
      'PROFILE_DISABLED',
    ]);
    expect((await eventRows()).rows).toHaveLength(before.length + 4);
  });

  it('reports connection failure without disclosing the dedicated database credential', async () => {
    const broken = new URL(syncSettings.databaseUrl);
    broken.password = randomBytes(24).toString('hex');
    const database = new IdentitySyncDatabase({
      settings: { ...syncSettings, databaseUrl: broken.href },
    });
    try {
      await expect(
        database.apply({
          source: administrator,
          action: 'disable',
          subject: randomUUID(),
          eventId: randomUUID(),
        }),
      ).rejects.toMatchObject({
        code: 'SYNC_DATABASE_UNAVAILABLE',
        message: 'SYNC_DATABASE_UNAVAILABLE',
      });
    } finally {
      await database.onApplicationShutdown();
    }
  });

  it('resolves parallel subjects without leaking transaction-local identity into the runtime pool', async () => {
    const first = randomUUID();
    const second = randomUUID();
    const [profileA, profileB] = await Promise.all([
      provision(first),
      provision(second),
    ]);
    const [a, b] = await Promise.all([
      profile(provider.token(first)).expect(200),
      profile(provider.token(second)).expect(200),
    ]);
    expect(a.body.profile.id).toBe(profileA);
    expect(b.body.profile.id).toBe(profileB);
    const subjects = await Promise.all([
      webRuntime.transaction(
        (tx) => tx.$queryRaw`SELECT hospitalflow_iam.auth_subject() AS subject`,
      ),
      webRuntime.transaction(
        (tx) => tx.$queryRaw`SELECT hospitalflow_iam.auth_subject() AS subject`,
      ),
    ]);
    expect(subjects).toEqual([[{ subject: null }], [{ subject: null }]]);
  });
});
