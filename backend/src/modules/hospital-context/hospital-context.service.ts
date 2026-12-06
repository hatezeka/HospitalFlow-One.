import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { isNonNilUuid } from '../../shared/identifier.js';
import { requireVerifiedIdentity } from '../auth/supabase-auth.guard.js';
import { invalidAuthorizationConfiguration } from '../authorization/authorization-errors.js';
import {
  DatabaseService,
  type RuntimeTransactionOptions,
} from '../database/database.service.js';
import {
  readOwnProfile,
  requireActiveProfile,
} from '../identity/application-profile.service.js';
import {
  hospitalDenied,
  hospitalMismatch,
  invalidHospital,
  missingHospital,
  safeHospitalFailure,
} from './hospital-context-errors.js';

export interface HospitalMembershipView {
  readonly hospitalId: string;
  readonly membershipId: string;
}

interface HospitalMetadataView {
  readonly hospitalId: string;
  readonly name: string;
  readonly timeZone: string;
}

export interface TrustedHospitalContext extends HospitalMembershipView {
  readonly subject: string;
  readonly profileId: string;
}

const transactionBrand = Symbol('HospitalTransaction');
export interface HospitalTransaction {
  readonly [transactionBrand]: true;
  readonly context: TrustedHospitalContext;
}

const liveTransactions = new WeakMap<
  HospitalTransaction,
  Prisma.TransactionClient
>();

export function useHospitalTransaction<T>(
  scope: HospitalTransaction,
  operationHospitalId: string,
  work: (tx: Prisma.TransactionClient, hospitalId: string) => Promise<T>,
): Promise<T> {
  const tx = liveTransactions.get(scope);
  if (!tx || scope.context.hospitalId !== operationHospitalId) {
    throw hospitalMismatch();
  }
  return work(tx, scope.context.hospitalId);
}

function declaresHospital(input: unknown): boolean {
  return (
    input !== null &&
    typeof input === 'object' &&
    Object.keys(input).some((key) =>
      ['hospitalid', 'hospital_id', 'x-hospital-id'].includes(
        key.toLowerCase(),
      ),
    )
  );
}

export const HOSPITAL_ID_HEADER = 'X-Hospital-Id';
const hospitalHeader = HOSPITAL_ID_HEADER.toLowerCase();

export function requestedHospitalId(request: Request): string {
  const value = request.headers[hospitalHeader];
  const raw = request.headersDistinct?.[hospitalHeader];
  if (
    (raw?.length ?? 0) > 1 ||
    Array.isArray(value) ||
    (typeof value === 'string' && value.includes(',')) ||
    [request.params, request.query, request.body].some(declaresHospital)
  ) {
    throw invalidHospital(true);
  }
  if (value === undefined) throw missingHospital();
  if (!isNonNilUuid(value)) throw invalidHospital();
  return value.toLowerCase();
}

async function ownMemberships(
  tx: Prisma.TransactionClient,
  hospitalId: string | null,
): Promise<HospitalMembershipView[]> {
  const rows = await tx.$queryRaw<HospitalMembershipView[]>`
    SELECT membership.hospital_id AS "hospitalId", membership.membership_id AS "membershipId"
    FROM hospitalflow_iam.own_active_hospital_memberships(${hospitalId}::uuid) membership
    ORDER BY membership.hospital_id
  `;
  if (
    rows.some(
      (row) => !isNonNilUuid(row.hospitalId) || !isNonNilUuid(row.membershipId),
    )
  ) {
    throw hospitalMismatch();
  }
  return rows;
}

async function selectedMembership(
  tx: Prisma.TransactionClient,
  hospitalId: string,
): Promise<HospitalMembershipView> {
  const rows = await ownMemberships(tx, hospitalId);
  if (rows.length === 0) throw hospitalDenied();
  if (rows.length !== 1 || rows[0].hospitalId !== hospitalId)
    throw hospitalMismatch();
  return rows[0];
}

@Injectable()
export class HospitalContextService {
  private readonly requests = new WeakMap<Request, TrustedHospitalContext>();
  private readonly operationAuthorization = new WeakMap<
    Request,
    (scope: HospitalTransaction) => Promise<void>
  >();

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  async discover(request: Request): Promise<HospitalMembershipView[]> {
    const identity = requireVerifiedIdentity(request);
    return this.database
      .runtimeTransactionAs(identity, async (tx) => {
        requireActiveProfile(await readOwnProfile(tx));
        return ownMemberships(tx, null);
      })
      .catch((error: unknown) => {
        throw safeHospitalFailure(error);
      });
  }

  async authorize(request: Request): Promise<void> {
    this.requests.delete(request);
    const identity = requireVerifiedIdentity(request);
    const requested = requestedHospitalId(request);
    const context = await this.database
      .runtimeTransactionAs(identity, async (tx) => {
        const profile = requireActiveProfile(await readOwnProfile(tx));
        const membership = await selectedMembership(tx, requested);
        return Object.freeze({
          subject: identity.id,
          profileId: profile.id,
          ...membership,
        });
      })
      .catch((error: unknown) => {
        throw safeHospitalFailure(error);
      });
    this.requests.set(request, context);
  }

  requireContext(request: Request): TrustedHospitalContext {
    const identity = requireVerifiedIdentity(request);
    const context = this.requests.get(request);
    if (!context || identity.id !== context.subject) throw hospitalDenied();
    return context;
  }

  bindOperationAuthorization(
    request: Request,
    check: (scope: HospitalTransaction) => Promise<void>,
  ): void {
    this.requireContext(request);
    if (this.operationAuthorization.has(request))
      throw invalidAuthorizationConfiguration();
    this.operationAuthorization.set(request, check);
  }

  async execute<T>(
    request: Request,
    work: (scope: HospitalTransaction) => Promise<T>,
    isolation: 'ReadCommitted' | 'RepeatableRead' = 'RepeatableRead',
    ...options: [RuntimeTransactionOptions?]
  ): Promise<T> {
    const identity = requireVerifiedIdentity(request);
    const context = this.requireContext(request);
    let executingOperation = false;
    return this.database
      .runtimeTransactionAs(
        identity,
        async (tx) => {
          const profile = requireActiveProfile(await readOwnProfile(tx));
          const membership = await selectedMembership(tx, context.hospitalId);
          if (
            profile.id !== context.profileId ||
            membership.membershipId !== context.membershipId
          ) {
            throw hospitalDenied();
          }

          const scope: HospitalTransaction = Object.freeze({
            [transactionBrand]: true as const,
            context,
          });
          liveTransactions.set(scope, tx);
          try {
            await this.operationAuthorization.get(request)?.(scope);
            executingOperation = true;
            return await work(scope);
          } finally {
            liveTransactions.delete(scope);
          }
        },
        isolation,
        ...options,
      )
      .catch((error: unknown) => {
        throw safeHospitalFailure(error, executingOperation);
      });
  }

  metadata(request: Request): Promise<HospitalMetadataView> {
    return this.execute(request, (scope) =>
      useHospitalTransaction(scope, scope.context.hospitalId, async (tx, h) => {
        const rows = await tx.$queryRaw<HospitalMetadataView[]>`
          SELECT hospital_id AS "hospitalId", name, time_zone AS "timeZone"
          FROM hospitalflow_iam.own_hospital_metadata(${h}::uuid)
        `;
        if (rows.length === 0) throw hospitalDenied();
        if (rows.length !== 1 || rows[0].hospitalId !== h)
          throw hospitalMismatch();
        return rows[0];
      }),
    );
  }

  async current(request: Request): Promise<HospitalMembershipView> {
    return this.execute(request, (scope) =>
      useHospitalTransaction(
        scope,
        scope.context.hospitalId,
        (tx, hospitalId) => selectedMembership(tx, hospitalId),
      ),
    );
  }
}
