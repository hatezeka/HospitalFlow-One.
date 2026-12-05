import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { ContextualOperationService } from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { rethrowWorkflowFailure } from '../contextual-access/workflow-errors.js';
import {
  acceptPermissions,
  assignPermissions,
  reassignPermissions,
  rejectPermissions,
} from './workflow-contracts.js';

async function requireLiveOffer(
  tx: Prisma.TransactionClient,
  hospitalId: string,
  assignmentId: string,
) {
  const [assignment] = await tx.$queryRaw<{ id: string }[]>`
    SELECT a.id FROM hospitalflow_workflow.task_assignments a
    WHERE a.hospital_id = ${hospitalId}::uuid AND a.id = ${assignmentId}::uuid
      AND a.staff_id = hospitalflow_care.current_staff(a.hospital_id) AND a.ended_at IS NULL
  `;
  requireResource(assignment);
}

@Injectable()
export class WorkflowAssignmentsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  assign(
    request: Request,
    input: {
      taskId: string;
      staffId: string;
      version: number;
      retryKey: string;
    },
    replace: boolean,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        replace ? reassignPermissions : assignPermissions,
        async (tx, h) => {
          const [result] = await tx.$queryRaw<{ assignmentId: string }[]>`
            SELECT hospitalflow_workflow.assign_task(
              ${h}::uuid, ${input.taskId}::uuid, ${input.staffId}::uuid,
              ${replace}::boolean, ${input.version}::integer, ${input.retryKey}::uuid
            ) AS "assignmentId"
          `.catch(rethrowWorkflowFailure);
          return requireResource(result);
        },
      ),
    );
  }

  respond(
    request: Request,
    input: { assignmentId: string; version: number; retryKey: string },
    accept: boolean,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        accept ? acceptPermissions : rejectPermissions,
        async (tx, h) => {
          if (accept) await requireLiveOffer(tx, h, input.assignmentId);
          const [result] = await tx.$queryRaw<{ assignmentId: string }[]>`
            SELECT hospitalflow_workflow.respond_assignment(
              ${h}::uuid, ${input.assignmentId}::uuid, ${accept}::boolean,
              ${input.version}::integer, ${input.retryKey}::uuid
            ) AS "assignmentId"
          `.catch(rethrowWorkflowFailure);
          // The routine locks the parent. Confirm the live relationship under that lock.
          if (accept) await requireLiveOffer(tx, h, input.assignmentId);
          return requireResource(result);
        },
      ),
    );
  }
}
