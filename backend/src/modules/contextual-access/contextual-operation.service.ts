import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import type { PermissionCode } from '../authorization/permission-codes.generated.js';
import type { PermissionMode } from '../authorization/permission-requirements.js';
import { databaseFailureKind } from '../database/database-error.js';
import {
  HospitalContextService,
  useHospitalTransaction,
  type HospitalTransaction,
} from '../hospital-context/hospital-context.service.js';
import { runMutationAttempts, type MutationRetry } from './mutation-retry.js';
import { resourceNotFound } from './resource-input.js';

export type OperationPermissions = readonly [
  PermissionCode,
  ...PermissionCode[],
];

type ContextualWork<T> = (
  tx: Prisma.TransactionClient,
  hospitalId: string,
) => Promise<T>;

@Injectable()
export class ContextualOperationService {
  constructor(
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(AuthorizationService)
    private readonly authorization: AuthorizationService,
  ) {}

  execute<T>(
    request: Request,
    codes: OperationPermissions,
    operation: ContextualWork<T>,
    mode: PermissionMode = 'ALL',
  ): Promise<T> {
    return this.hospitals.execute(
      request,
      (scope) => this.withinTransaction(scope, codes, operation, mode),
      'ReadCommitted',
    );
  }

  /**
   * Work is a server-defined mutation. Every attempt uses a new HospitalTransaction.
   * Composed steps must use withinTransaction with their own current permissions.
   */
  mutate<T>(
    request: Request,
    retry: MutationRetry,
    work: (scope: HospitalTransaction) => Promise<T>,
  ): Promise<T> {
    return runMutationAttempts(retry, (budgetMs) =>
      this.hospitals.execute(request, work, 'ReadCommitted', {
        reportUnknownCommit: true,
        budgetMs,
      }),
    );
  }

  async withinTransaction<T>(
    scope: HospitalTransaction,
    codes: OperationPermissions,
    operation: ContextualWork<T>,
    mode: PermissionMode = 'ALL',
  ): Promise<T> {
    return useHospitalTransaction(
      scope,
      scope.context.hospitalId,
      async (tx, hospitalId) => {
        await this.authorization.require(scope, [{ mode, codes }]);
        try {
          return await operation(tx, hospitalId);
        } catch (error) {
          if (databaseFailureKind(error) === 'authorization-denied')
            throw resourceNotFound();
          throw error;
        }
      },
    );
  }
}
