import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApplicationHttpError } from '../../http/application-errors.js';
import { CursorCodec, type CursorScope } from '../../http/cursor-codec.js';
import { pageFromLookahead } from '../../http/pagination.js';
import type { PermissionMode } from '../authorization/permission-requirements.js';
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
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';

function rethrowNutritionFailure(error: unknown): never {
  if (isNativeIdempotencyConflict(error))
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  const code = databaseErrorCode(error);
  if (
    code === '40001' &&
    databaseErrorMessage(error) === 'Nutrition version conflict.'
  )
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  if (code === '22007' || code === '22008')
    throw new ApplicationHttpError('REQUEST_VALIDATION_FAILED');
  if (code === '23514' || code === '23505')
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  throw error;
}

@Injectable()
export class NutritionOperationsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  command(
    request: Request,
    permissions: OperationPermissions,
    statement: (h: string) => Prisma.Sql,
    mode: PermissionMode = 'ALL',
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        permissions,
        async (tx, h) => {
          const [row] = await tx
            .$queryRaw<{ id: string }[]>(statement(h))
            .catch(rethrowNutritionFailure);
          return requireResource(row?.id);
        },
        mode,
      ),
    );
  }

  read<View>(
    request: Request,
    permissions: OperationPermissions,
    statement: (h: string) => Prisma.Sql,
    mode: PermissionMode = 'ALL',
  ) {
    return this.operations.execute(
      request,
      permissions,
      (tx, h) =>
        tx.$queryRaw<View[]>(statement(h)).catch(rethrowNutritionFailure),
      mode,
    );
  }

  page<View>(
    request: Request,
    permissions: OperationPermissions,
    collection: string,
    filters: CursorScope['filters'],
    query: { cursor?: string; limit: number },
    statement: (h: string, take: number, offset: number) => Prisma.Sql,
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const { subject, membershipId } = this.hospitals.requireContext(request);
      const scope: CursorScope = {
        collection: 'nutrition.' + collection,
        hospitalId: h,
        subject,
        membershipId,
        order: 'native',
        filters,
      };
      const offset = query.cursor
        ? this.cursors.decodeOffset(query.cursor, scope)
        : 0;
      const rows = await tx
        .$queryRaw<View[]>(statement(h, query.limit + 1, offset))
        .catch(rethrowNutritionFailure);
      return pageFromLookahead(rows, query.limit, () =>
        this.cursors.encodeOffset(offset + query.limit, scope),
      );
    });
  }
}
