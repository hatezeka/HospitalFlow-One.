import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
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
  acknowledgeResponsePermissions,
  clarifyResponsePermissions,
  escalateReviewPermissions,
  type clarificationBody,
  type escalationBody,
} from './nursing-contracts.js';

const reviewConflicts = new Set([
  'Doctor is ineligible for this encounter.',
  'Escalation requires an active nursing task, valid department and no prior review.',
  'No matching current clarification.',
  'Only the effective response may be acknowledged.',
  'Nursing execution is not active.',
  'Nurse is ineligible for required follow-up.',
  'Clinical escalation is already resolved.',
  'Encounter is closed.',
  'Assignment requires active staff.',
]);

export function rethrowNursingReviewFailure(error: unknown): never {
  const message = databaseErrorMessage(error);
  if (
    databaseErrorCode(error) === '23514' &&
    message &&
    reviewConflicts.has(message)
  ) {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  rethrowWorkflowFailure(error);
}

@Injectable()
export class NursingReviewService {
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
          .catch(rethrowNursingReviewFailure);
        return requireResource(row).id;
      }),
    );
  }

  escalate(
    request: Request,
    taskId: string,
    body: z.output<typeof escalationBody>,
    retryKey: string,
  ) {
    return this.command(
      request,
      escalateReviewPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_coordination.escalate_to_doctor(
        ${h}::uuid, ${taskId}::uuid, ${body.doctorStaffId}::uuid, ${body.destinationDepartmentId}::uuid,
        ${body.reason}::hospitalflow_workflow.escalation_reason, ${body.version}::integer, ${retryKey}::uuid
      ) AS id
    `,
    );
  }

  clarify(
    request: Request,
    responseId: string,
    body: z.output<typeof clarificationBody>,
    retryKey: string,
  ) {
    return this.command(
      request,
      clarifyResponsePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_coordination.supply_clarification(
        ${h}::uuid, ${responseId}::uuid, ${body.answer}::hospitalflow_coordination.clarification_answer,
        ${body.version}::integer, ${retryKey}::uuid
      ) AS id
    `,
    );
  }

  acknowledge(
    request: Request,
    responseId: string,
    version: number,
    retryKey: string,
  ) {
    return this.command(
      request,
      acknowledgeResponsePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_coordination.acknowledge_response(
        ${h}::uuid, ${responseId}::uuid, ${version}::integer, ${retryKey}::uuid
      ) AS id
    `,
    );
  }

  resolve(
    request: Request,
    reviewId: string,
    version: number,
    retryKey: string,
  ) {
    return this.command(
      request,
      acknowledgeResponsePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_coordination.resolve_review(
        ${h}::uuid, ${reviewId}::uuid, ${version}::integer, ${retryKey}::uuid
      ) AS id
    `,
    );
  }
}
