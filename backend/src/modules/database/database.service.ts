import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { AppConfig } from '../../config/app-config.js';
import { Prisma, PrismaClient } from '../../generated/prisma/client.js';

import { assertVerifiedRequestIdentity } from '../auth/supabase-auth.guard.js';
import type { VerifiedIdentity } from '../auth/supabase-token-verifier.js';
import { databaseFailureKind } from './database-error.js';

const UUID = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const READINESS_TIMEOUT_MS = 1_500;
const RUNTIME_PRINCIPAL = 'hospitalflow_runtime';

type RuntimeDatabaseState = {
  allowed: boolean;
  writable: boolean;
};

// Readiness and protected transactions verify the same runtime principal and RLS.
const runtimeDatabaseState = Prisma.sql`
  SELECT r.rolname::text = ${RUNTIME_PRINCIPAL} AND current_user = session_user AND r.rolcanlogin
    AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication)
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE r.oid IN (m.member, m.roleid))
    AND NOT pg_catalog.has_database_privilege(r.oid, current_database(), 'CREATE')
    AND (
      SELECT count(*) = 2 AND bool_and(pg_catalog.row_security_active(c.oid))
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'hospitalflow_iam'
        AND c.relname IN ('application_profiles', 'hospital_memberships')
    )
    AS allowed,
    pg_catalog.current_setting('transaction_read_only') = 'off' AS writable
  FROM pg_catalog.pg_roles r WHERE r.rolname = current_user
`;

export class RuntimePrincipalUnavailable extends Error {
  constructor() {
    super('The restricted runtime database principal is unavailable.');
  }
}

export class RuntimeTransactionReadOnly extends Error {
  constructor() {
    super(
      'The trusted runtime transaction requires write-capable authorization locks.',
    );
  }
}

export interface RuntimeTransactionOptions {
  readonly reportUnknownCommit?: true;
  readonly budgetMs?: number;
}

export class UnknownTransactionOutcome extends Error {
  constructor() {
    super('The outcome of the runtime transaction was not confirmed.');
  }
}

const commitRejections = new Set([
  'transaction-conflict',
  'unique-constraint',
  'foreign-key',
  'constraint',
]);

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;
  private readonly client: PrismaClient;
  private readonly transactionTimeoutMs: number;
  private probe?: Promise<boolean>;

  constructor(@Inject(AppConfig) config: AppConfig) {
    this.transactionTimeoutMs = config.settings.databaseTransactionTimeoutMs;
    this.pool = new Pool({
      connectionString: config.settings.databaseUrl,
      max: config.settings.databasePoolMax,
      connectionTimeoutMillis: READINESS_TIMEOUT_MS,
    });
    this.pool.on('error', () =>
      this.logger.warn('PostgreSQL idle connection failed.'),
    );
    this.client = new PrismaClient({ adapter: new PrismaPg(this.pool) });
  }

  transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.client.$transaction(work);
  }

  transactionAs<T>(
    identity: Pick<VerifiedIdentity, 'id' | 'email'>,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!UUID.test(identity.id)) {
      throw new Error('A verified Supabase UUID is required.');
    }
    return this.transaction(async (tx) => {
      await this.bindIdentity(tx, identity.id);
      return work(tx);
    });
  }

  runtimeTransactionAs<T>(
    identity: VerifiedIdentity,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    isolationLevel: 'ReadCommitted' | 'RepeatableRead' = 'ReadCommitted',
    options?: RuntimeTransactionOptions,
  ): Promise<T> {
    assertVerifiedRequestIdentity(identity);
    const budget = options?.budgetMs;
    const maxWait =
      budget === undefined
        ? READINESS_TIMEOUT_MS
        : Math.min(READINESS_TIMEOUT_MS, Math.max(1, Math.floor(budget / 3)));
    const timeout =
      budget === undefined
        ? this.transactionTimeoutMs
        : Math.min(this.transactionTimeoutMs, budget - maxWait);
    let callbackCompleted = false;
    const transaction = this.client.$transaction(
      async (tx) => {
        const statementTimeout = String(timeout);
        await tx.$queryRaw`SELECT pg_catalog.set_config('statement_timeout', ${statementTimeout}, true)`;
        const [principal] =
          await tx.$queryRaw<RuntimeDatabaseState[]>(runtimeDatabaseState);
        if (!principal?.allowed) throw new RuntimePrincipalUnavailable();
        if (!principal.writable) throw new RuntimeTransactionReadOnly();
        await this.bindIdentity(tx, identity.id);
        const result = await work(tx);
        callbackCompleted = true;
        return result;
      },
      {
        isolationLevel,
        maxWait,
        timeout,
      },
    );

    if (!options?.reportUnknownCommit) return transaction;
    return transaction.catch((error: unknown) => {
      if (
        callbackCompleted &&
        !commitRejections.has(databaseFailureKind(error))
      ) {
        throw new UnknownTransactionOutcome();
      }
      throw error;
    });
  }

  private async bindIdentity(
    tx: Prisma.TransactionClient,
    subject: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT pg_catalog.set_config('hospitalflow.auth_user_id', ${subject}, true)`;
  }

  async isReady(): Promise<boolean> {
    // Share an active probe to bound concurrent readiness traffic during outages.
    const query = {
      text: runtimeDatabaseState.text,
      values: runtimeDatabaseState.values,
      query_timeout: READINESS_TIMEOUT_MS,
    };
    this.probe ??= this.pool
      .query<RuntimeDatabaseState>(query)
      .then(
        ({ rows: [state] }) =>
          state?.allowed === true && state.writable === true,
        () => false,
      )
      .finally(() => {
        this.probe = undefined;
      });

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.probe,
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), READINESS_TIMEOUT_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.client.$disconnect();
    } catch {
      this.logger.warn('Prisma disconnect failed.');
    } finally {
      try {
        await this.pool.end();
      } catch {
        this.logger.warn('PostgreSQL pool shutdown failed.');
      }
    }
  }
}
