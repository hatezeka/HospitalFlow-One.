import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { DatabaseError, Pool, type PoolClient } from 'pg';
import {
  IDENTITY_SYNC_ROLE,
  IdentitySyncConfig,
} from '../../config/identity-sync-config.js';
import { isIdentityUuid } from '../auth/access-token.js';
import { IdentitySyncError } from './identity-sync-error.js';
import type { ProfileLifecycleEvent } from './profile-lifecycle-event.js';

type ProfileResult =
  'PROFILE_PRESENT' | 'PROFILE_UPDATED' | 'PROFILE_UNCHANGED';
type LifecycleResult =
  | 'PROFILE_DISABLED'
  | 'PROFILE_ALREADY_DISABLED'
  | 'PROFILE_BLOCKED'
  | 'PROFILE_MISSING'
  | 'EVENT_STALE'
  | 'ORDERING_REQUIRED';
export type ProfileSyncOutcome =
  | { eventId: string; outcome: ProfileResult; profileId: string }
  | { eventId: string; outcome: LifecycleResult };

function toOutcome(
  eventId: string,
  row: { outcome: string; profileId: string | null } | undefined,
): ProfileSyncOutcome {
  switch (row?.outcome) {
    case 'PROFILE_PRESENT':
    case 'PROFILE_UPDATED':
    case 'PROFILE_UNCHANGED':
      if (!isIdentityUuid(row.profileId))
        throw new IdentitySyncError('SYNC_FAILED');
      return { eventId, outcome: row.outcome, profileId: row.profileId };
    case 'PROFILE_DISABLED':
    case 'PROFILE_ALREADY_DISABLED':
    case 'PROFILE_BLOCKED':
    case 'PROFILE_MISSING':
    case 'EVENT_STALE':
    case 'ORDERING_REQUIRED':
      return { eventId, outcome: row.outcome };
    default:
      throw new IdentitySyncError('SYNC_FAILED');
  }
}

@Injectable()
export class IdentitySyncDatabase implements OnApplicationShutdown {
  private readonly pool: Pool;

  constructor(@Inject(IdentitySyncConfig) config: IdentitySyncConfig) {
    this.pool = new Pool({
      connectionString: config.settings.databaseUrl,
      ssl: config.settings.databaseTls ? { rejectUnauthorized: true } : false,
      max: 2,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 2_000,
      statement_timeout: 4_000,
      query_timeout: 5_000,
      idle_in_transaction_session_timeout: 6_000,
    });
    // Idle client errors are surfaced by the next attempted transaction.
    this.pool.on('error', () => {});
  }

  async apply(event: ProfileLifecycleEvent): Promise<ProfileSyncOutcome> {
    try {
      return await this.transact(event);
    } catch (error) {
      if (
        !(error instanceof IdentitySyncError) ||
        error.code !== 'SYNC_TRANSACTION_RETRY'
      )
        throw error;
      return this.transact(event);
    }
  }

  private async transact(
    event: ProfileLifecycleEvent,
  ): Promise<ProfileSyncOutcome> {
    let client: PoolClient | undefined;
    let committing = false;
    let committed = false;
    try {
      client = await this.pool.connect();
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      const {
        rows: [principal],
      } = await client.query<{ allowed: boolean }>(
        `SELECT r.rolname = $1 AND current_user = session_user AND r.rolcanlogin
          AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication)
          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE r.oid IN (m.member, m.roleid))
          AND NOT pg_catalog.has_database_privilege(r.oid, current_database(), 'CREATE') AS allowed
        FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`,
        [IDENTITY_SYNC_ROLE],
      );
      if (!principal?.allowed)
        throw new IdentitySyncError('SYNC_PRINCIPAL_INVALID');

      const {
        rows: [row],
      } = await client.query<{ outcome: string; profileId: string | null }>(
        `SELECT outcome, profile_id AS "profileId"
        FROM hospitalflow_iam.apply_profile_sync_event($1::text, $2::uuid, $3::uuid, $4::text, $5::text, $6::bigint, $7::bigint)`,
        [
          event.source,
          event.eventId,
          event.subject,
          event.action,
          event.action === 'disable' ? null : event.displayName,
          event.sourceRevision ?? null,
          event.occurredAt ?? null,
        ],
      );
      const result = toOutcome(event.eventId, row);
      committing = true;
      await client.query('COMMIT');
      committed = true;
      return result;
    } catch (error) {
      if (error instanceof IdentitySyncError) throw error;
      const code = error instanceof DatabaseError ? error.code : undefined;
      switch (code) {
        case 'HF001':
          throw new IdentitySyncError('SYNC_EVENT_CONFLICT');
        case 'HF002':
          throw new IdentitySyncError('SYNC_MAPPING_CONFLICT');
        case '40001':
        case '40P01':
          throw new IdentitySyncError('SYNC_TRANSACTION_RETRY');
      }
      const databaseUnavailable =
        !client ||
        !code ||
        code.startsWith('08') ||
        code.startsWith('57P0') ||
        code === '57014';
      if (committing && databaseUnavailable)
        throw new IdentitySyncError('SYNC_COMMIT_UNCONFIRMED');
      if (databaseUnavailable)
        throw new IdentitySyncError('SYNC_DATABASE_UNAVAILABLE');
      throw new IdentitySyncError('SYNC_FAILED');
    } finally {
      if (client && !committed)
        await client.query('ROLLBACK').catch(() => undefined);
      client?.release(!committed);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
