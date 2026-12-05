import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from './contextual-operation.service.js';
import {
  expectedVersion,
  requireResource,
  resourceId,
} from './resource-input.js';

export const reserveEquipmentPermissions = [
  'equipment.reservation.manage',
] as const satisfies OperationPermissions;

function rethrowReservationFailure(error: unknown): never {
  if (isNativeIdempotencyConflict(error))
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  const state = databaseErrorCode(error);
  const message = databaseErrorMessage(error);
  if (state === '40001' && message === 'Equipment version conflict.') {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (
    (state === '23505' &&
      message ===
        'An outstanding canonical reservation conflicts with immediate use.') ||
    (state === '23514' &&
      message ===
        'Ordinary equipment use requires current technical authorization.')
  ) {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}

interface ReserveEquipmentInput {
  readonly assetId: string;
  readonly version: number;
  readonly retryKey: string;
}

@Injectable()
export class EquipmentReservationService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  reserveForOperations(
    request: Request,
    input: ReserveEquipmentInput,
  ): Promise<{ reservationId: string }> {
    const assetId = resourceId(input.assetId);
    const version = expectedVersion(input.version);
    const retryKey = resourceId(input.retryKey);

    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        reserveEquipmentPermissions,
        async (tx, hospitalId) => {
          const [result] = await tx.$queryRaw<{ reservationId: string }[]>`
          SELECT hospitalflow_equipment.reserve(
            ${hospitalId}::uuid, ${assetId}::uuid, 'OPERATIONS'::hospitalflow_equipment.reservation_purpose,
            ${version}::integer, ${retryKey}::uuid
          ) AS "reservationId"
        `.catch(rethrowReservationFailure);
          return requireResource(result);
        },
      ),
    );
  }
}
