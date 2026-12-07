import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';

function rethrowCommunicationFailure(error: unknown): never {
  if (isNativeIdempotencyConflict(error))
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  const code = databaseErrorCode(error);
  if (
    code === '40001' &&
    databaseErrorMessage(error) === 'Communication version conflict.'
  )
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  if (code === '23514' || code === '23505')
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  throw error;
}

@Injectable()
export class NotificationOperationsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  read<Row>(
    request: Request,
    permissions: OperationPermissions,
    statement: (hospitalId: string) => Prisma.Sql,
  ) {
    return this.operations.execute(request, permissions, (tx, h) =>
      tx.$queryRaw<Row[]>(statement(h)).catch(rethrowCommunicationFailure),
    );
  }

  command<Item>(
    request: Request,
    permissions: OperationPermissions,
    statement: (hospitalId: string) => Prisma.Sql,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, permissions, async (tx, h) => {
        const [row] = await tx
          .$queryRaw<{ item: Item }[]>(statement(h))
          .catch(rethrowCommunicationFailure);
        return requireResource(row?.item);
      }),
    );
  }
}
