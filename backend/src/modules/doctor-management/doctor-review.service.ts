import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { rethrowWorkflowFailure } from '../contextual-access/workflow-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
} from '../database/database-error.js';
import {
  acceptDoctorReviewPermissions,
  amendDoctorResponsePermissions,
  createDoctorResponsePermissions,
  executeDoctorReviewPermissions,
  requestDoctorClarificationPermissions,
} from './doctor-contracts.js';

export type DoctorReviewAction = 'ACCEPT' | 'START' | 'COMPLETE';
export type DoctorResponseOutcome =
  | 'REVIEW_COMPLETED'
  | 'NURSING_FOLLOW_UP_REQUIRED'
  | 'ADDITIONAL_INFORMATION_REQUIRED';

export function rethrowDoctorReviewFailure(error: unknown): never {
  const message = databaseErrorMessage(error);
  if (
    databaseErrorCode(error) === '23514' &&
    (message ===
      'Resolve clarification or follow-up before submitting another response.' ||
      message === 'Encounter is closed.')
  ) {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  rethrowWorkflowFailure(error);
}

@Injectable()
export class DoctorReviewService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private command(
    request: Request,
    permissions: OperationPermissions,
    sql: (hospitalId: string) => Prisma.Sql,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, permissions, async (tx, h) => {
        const [row] = await tx
          .$queryRaw<{ id: string }[]>(sql(h))
          .catch(rethrowDoctorReviewFailure);
        return requireResource(row).id;
      }),
    );
  }

  act(
    request: Request,
    reviewId: string,
    action: DoctorReviewAction,
    version: number,
    retryKey: string,
  ) {
    return this.command(
      request,
      action === 'ACCEPT'
        ? acceptDoctorReviewPermissions
        : executeDoctorReviewPermissions,
      (h) => Prisma.sql`
        SELECT hospitalflow_coordination.act_on_doctor_review(
          ${h}::uuid, ${reviewId}::uuid, ${action}::text, ${version}::integer, ${retryKey}::uuid
        ) AS id
      `,
    );
  }

  respond(
    request: Request,
    reviewId: string,
    effectiveResponseId: string | null,
    outcome: DoctorResponseOutcome,
    version: number,
    retryKey: string,
  ) {
    const initial = effectiveResponseId === null;
    const permission = initial
      ? createDoctorResponsePermissions
      : amendDoctorResponsePermissions;
    const permissions: OperationPermissions =
      outcome === 'ADDITIONAL_INFORMATION_REQUIRED'
        ? [
            ...requestDoctorClarificationPermissions,
            initial ? 'doctor.response.create' : 'doctor.response.amend',
          ]
        : permission;
    return this.command(
      request,
      permissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_coordination.submit_doctor_response(
        ${h}::uuid, ${reviewId}::uuid, ${effectiveResponseId}::uuid,
        ${outcome}::hospitalflow_coordination.response_outcome, ${version}::integer, ${retryKey}::uuid
      ) AS id
    `,
    );
  }
}
