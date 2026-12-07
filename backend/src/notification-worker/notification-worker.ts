import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import * as z from 'zod';
import { databaseErrorCode } from '../modules/database/database-error.js';
import { isNonNilUuid } from '../shared/identifier.js';
import type {
  NotificationProvider,
  ProviderOutcome,
} from './notification-provider.js';
import { workerPrincipal, type WorkerConfig } from './worker-config.js';

const leaseSeconds = 15;
const providerTimeoutMs = 1_000;
const safeCopy = z.object({
  title: z.string().min(1).max(100),
  body: z.string().min(1).max(200),
});

interface QueueMetrics {
  pending: number;
  retrying: number;
  failed: number;
  uncertain: number;
  lagSeconds: number;
}

export interface WorkerCycle extends QueueMetrics {
  state: 'ready' | 'degraded';
  provider: string;
  handoffs: number;
  verified: number;
  escalations: number;
  claims: number;
  outcomes: Partial<Record<ProviderOutcome['kind'], number>>;
  errors: number;
}

interface Claim {
  job_id: string;
  fence: string;
  attempt: number;
  channel: string;
}

const workerDatabaseState = [
  'SELECT current_user=$1 AND session_user=$1 AND r.rolcanlogin',
  ' AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit)',
  ' AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE r.oid IN (m.member,m.roleid))',
  " AND NOT pg_catalog.has_database_privilege(r.oid,current_database(),'CREATE')",
  " AND current_setting('transaction_read_only')='off'",
  " AND current_setting('server_version_num')::int BETWEEN 180000 AND 189999",
  " AND ($2::boolean IS FALSE OR (current_database() ~ '_test$' AND host(inet_server_addr()) IN ('127.0.0.1','::1')))",
  ' AND (SELECT count(*)=3 AND bool_and(pg_catalog.row_security_active(c.oid)',
  " AND NOT pg_catalog.has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')",
  " AND NOT pg_catalog.has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER'))",
  ' FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace',
  " WHERE (n.nspname='hospitalflow_workflow' AND c.relname='outbox')",
  " OR (n.nspname='hospitalflow_communication' AND c.relname IN ('channel_endpoints','delivery_jobs')))",
  ' AS allowed FROM pg_catalog.pg_roles r WHERE r.rolname=session_user',
].join('');

async function deadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeout = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      'abort',
      () => reject(controller.signal.reason),
      { once: true },
    );
  });
  const timer = setTimeout(
    () => controller.abort(new Error('Provider result timed out.')),
    providerTimeoutMs,
  );
  try {
    return await Promise.race([operation(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export class NotificationWorker {
  private readonly pool: Pool;
  private readonly verificationPositions = new Map<string, string>();

  constructor(private readonly config: WorkerConfig) {
    this.pool = new Pool({
      connectionString: config.connectionString,
      max: config.concurrency,
      connectionTimeoutMillis: 1_500,
      statement_timeout: 3_500,
      query_timeout: 5_000,
      application_name: 'hospitalflow-notification-worker',
    });
    this.pool.on('error', () => {
      // Each cycle revalidates the database connection and reports its safe health state.
    });
  }

  async runCycle(signal: AbortSignal): Promise<WorkerCycle> {
    const stats: WorkerCycle = {
      state: 'ready',
      provider: this.config.mode,
      handoffs: 0,
      verified: 0,
      escalations: 0,
      claims: 0,
      outcomes: {},
      errors: 0,
      pending: 0,
      retrying: 0,
      failed: 0,
      uncertain: 0,
      lagSeconds: 0,
    };
    const error = () => {
      stats.errors++;
      stats.state = 'degraded';
    };
    try {
      const {
        rows: [role],
      } = await this.pool.query<{ allowed: boolean }>(workerDatabaseState, [
        workerPrincipal,
        this.config.mode === 'synthetic',
      ]);
      if (!role?.allowed)
        throw new Error('Restricted worker principal unavailable.');
      for (const h of this.config.hospitalIds) {
        if (signal.aborted) break;
        try {
          await this.processHospital(h, signal, stats, error);
        } catch {
          error();
        }
      }
    } catch {
      error();
    }
    return stats;
  }

  private async processHospital(
    h: string,
    signal: AbortSignal,
    stats: WorkerCycle,
    error: () => void,
  ) {
    const provider = this.config.provider;
    if (provider) await this.verifyEndpoints(h, provider, signal, stats, error);

    if (signal.aborted) return;
    const { rows: handoffs } = await this.pool.query<{ event_id: string }>(
      'SELECT event_id FROM hospitalflow_communication.pending_event_handoffs($1::uuid,$2::integer)',
      [h, this.config.batchSize],
    );
    await this.each(
      handoffs,
      signal,
      async ({ event_id }) => {
        await this.pool.query(
          'SELECT hospitalflow_communication.materialize_event($1::uuid,$2::uuid)',
          [h, event_id],
        );
        stats.handoffs++;
      },
      error,
    );

    if (signal.aborted) return;
    const { rows: due } = await this.pool.query<{ recipient_id: string }>(
      'SELECT recipient_id FROM hospitalflow_communication.due_escalations($1::uuid,$2::integer)',
      [h, this.config.batchSize],
    );
    await this.each(
      due,
      signal,
      async ({ recipient_id }) => {
        try {
          await this.pool.query(
            'SELECT hospitalflow_communication.escalate_due($1::uuid,$2::uuid)',
            [h, recipient_id],
          );
          stats.escalations++;
        } catch (e) {
          // An acknowledgement can resolve the obligation between scanning and claiming it.
          if (databaseErrorCode(e) !== '23514') throw e;
        }
      },
      error,
    );

    if (!signal.aborted && provider) {
      const { rows: claims } = await this.pool.query<Claim>(
        'SELECT job_id,fence,attempt,channel FROM hospitalflow_communication.claim_jobs($1::uuid,$2::uuid,$3::integer,$4::integer)',
        [h, randomUUID(), this.config.concurrency, leaseSeconds],
      );
      stats.claims += claims.length;
      await this.each(
        claims,
        signal,
        async (claim) => {
          const result = await this.deliver(h, claim, provider);
          if (result)
            stats.outcomes[result] = (stats.outcomes[result] ?? 0) + 1;
        },
        error,
      );
    }

    if (signal.aborted) return;
    // Read only fixed aggregate metrics. They carry no hospital, resource or endpoint labels.
    const {
      rows: [queue],
    } = await this.pool.query<{
      pending: string;
      retrying: string;
      failed: string;
      uncertain: string;
      lag_seconds: number;
    }>(
      'SELECT * FROM hospitalflow_communication.worker_queue_metrics($1::uuid)',
      [h],
    );
    stats.pending += Number(queue.pending);
    stats.retrying += Number(queue.retrying);
    stats.failed += Number(queue.failed);
    stats.uncertain += Number(queue.uncertain);
    stats.lagSeconds = Math.max(stats.lagSeconds, queue.lag_seconds);
  }

  private async verifyEndpoints(
    h: string,
    provider: NotificationProvider,
    signal: AbortSignal,
    stats: WorkerCycle,
    error: () => void,
  ) {
    const { rows } = await this.pool.query<{
      endpoint_id: string;
      membership_id: string;
      endpoint_reference: string;
    }>(
      'SELECT * FROM hospitalflow_communication.pending_endpoint_verifications($1::uuid,$2::uuid,$3::integer)',
      [h, this.verificationPositions.get(h) ?? null, this.config.batchSize],
    );
    if (rows.length === this.config.batchSize) {
      this.verificationPositions.set(h, rows[rows.length - 1].endpoint_id);
    } else {
      this.verificationPositions.delete(h);
    }
    await this.each(
      rows,
      signal,
      async (row) => {
        const proof = await deadline((deadlineSignal) =>
          provider.verifyEndpoint(
            {
              hospitalId: h,
              membershipId: row.membership_id,
              endpointReference: row.endpoint_reference,
            },
            deadlineSignal,
          ),
        );
        if (proof === null) return;
        if (!isNonNilUuid(proof))
          throw new Error('Invalid verification proof shape.');
        try {
          await this.pool.query(
            'SELECT hospitalflow_communication.verify_endpoint($1::uuid,$2::uuid,$3::uuid,$4::uuid)',
            [h, row.endpoint_id, row.membership_id, proof],
          );
          stats.verified++;
        } catch (e) {
          if (databaseErrorCode(e) !== '42501') throw e;
        }
      },
      error,
    );
  }

  private async deliver(
    h: string,
    claim: Claim,
    provider: NotificationProvider,
  ) {
    const keys = [h, claim.job_id, claim.fence] as const;
    let result: ProviderOutcome;
    try {
      const {
        rows: [submission],
      } = await this.pool.query<{
        channel: string;
        endpoint_reference: string;
        payload: unknown;
      }>(
        'SELECT channel,endpoint_reference,payload FROM hospitalflow_communication.begin_submission($1::uuid,$2::uuid,$3::uuid)',
        [...keys],
      );
      const copy = safeCopy.safeParse(submission?.payload);
      result =
        submission?.channel === 'PUSH' && copy.success
          ? await deadline((signal) =>
              provider.submit(
                {
                  hospitalId: h,
                  jobId: claim.job_id,
                  attempt: claim.attempt,
                  endpointReference: submission.endpoint_reference,
                  copy: copy.data,
                },
                signal,
              ),
            ).catch((): ProviderOutcome => ({ kind: 'UNKNOWN' }))
          : { kind: 'PERMANENT_FAILURE' };
    } catch (e) {
      if (databaseErrorCode(e) === '42501') return;
      // A lost database response to begin_submission can leave durable STARTED evidence.
      // Native lease expiry determines whether a later worker may retry.
      throw e;
    }

    if (result.kind === 'ACCEPTED' && !isNonNilUuid(result.proof))
      result = { kind: 'UNKNOWN' };
    if (result.kind === 'INVALID_ENDPOINT') {
      await this.pool.query(
        'SELECT hospitalflow_communication.reject_invalid_endpoint($1::uuid,$2::uuid,$3::uuid)',
        [...keys],
      );
    } else {
      await this.pool.query(
        'SELECT hospitalflow_communication.record_outcome($1::uuid,$2::uuid,$3::uuid,$4::hospitalflow_communication.evidence_kind,$5::uuid)',
        [
          ...keys,
          result.kind,
          result.kind === 'ACCEPTED' ? result.proof : null,
        ],
      );
    }
    return result.kind;
  }

  private async each<Row>(
    rows: readonly Row[],
    signal: AbortSignal,
    work: (row: Row) => Promise<void>,
    error: () => void,
  ) {
    for (
      let i = 0;
      i < rows.length && !signal.aborted;
      i += this.config.concurrency
    ) {
      const outcomes = await Promise.allSettled(
        rows.slice(i, i + this.config.concurrency).map(work),
      );
      for (const outcome of outcomes)
        if (outcome.status === 'rejected') error();
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
