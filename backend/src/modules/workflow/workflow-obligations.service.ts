import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { rethrowWorkflowFailure } from '../contextual-access/workflow-errors.js';
import {
  dependencyPermissions,
  escalatePermissions,
  resolveEscalationPermissions,
  verifyPermissions,
  type newDependencyBody,
  type newEscalationBody,
} from './workflow-contracts.js';

type TaskCommand = { taskId: string; version: number; retryKey: string };

@Injectable()
export class WorkflowObligationsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private mutate<Result>(
    request: Request,
    permissions: OperationPermissions,
    run: (tx: Prisma.TransactionClient, hospitalId: string) => Promise<Result>,
  ): Promise<Result> {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, permissions, (tx, h) =>
        run(tx, h).catch(rethrowWorkflowFailure),
      ),
    );
  }

  decideVerification(request: Request, input: TaskCommand, approve: boolean) {
    return this.mutate(request, verifyPermissions, async (tx, h) => {
      const [result] = await tx.$queryRaw<{ verificationId: string }[]>`
        SELECT hospitalflow_workflow.verify_task(
          ${h}::uuid, ${input.taskId}::uuid, ${approve}::boolean,
          ${input.version}::integer, ${input.retryKey}::uuid
        ) AS "verificationId"
      `;
      return requireResource(result);
    });
  }

  addDependency(
    request: Request,
    input: TaskCommand & z.output<typeof newDependencyBody>,
  ) {
    return this.mutate(request, dependencyPermissions, async (tx, h) => {
      const [result] = await tx.$queryRaw<{ dependencyId: string }[]>`
        SELECT hospitalflow_workflow.add_dependency(
          ${h}::uuid, ${input.taskId}::uuid, ${input.predecessorId}::uuid,
          ${input.kind}::hospitalflow_workflow.dependency_kind,
          ${input.version}::integer, ${input.retryKey}::uuid
        ) AS "dependencyId"
      `;
      return requireResource(result);
    });
  }

  escalate(
    request: Request,
    input: TaskCommand & z.output<typeof newEscalationBody>,
  ) {
    return this.mutate(request, escalatePermissions, async (tx, h) => {
      const [result] = await tx.$queryRaw<{ escalationId: string }[]>`
        SELECT hospitalflow_workflow.escalate_task(
          ${h}::uuid, ${input.taskId}::uuid, ${input.destinationDepartmentId}::uuid,
          ${input.reason}::hospitalflow_workflow.escalation_reason,
          ${input.version}::integer, ${input.retryKey}::uuid
        ) AS "escalationId"
      `;
      return requireResource(result);
    });
  }

  resolveEscalation(
    request: Request,
    input: { escalationId: string; version: number; retryKey: string },
  ) {
    return this.mutate(request, resolveEscalationPermissions, async (tx, h) => {
      const [result] = await tx.$queryRaw<{ escalationId: string }[]>`
        SELECT hospitalflow_workflow.resolve_escalation(
          ${h}::uuid, ${input.escalationId}::uuid, ${input.version}::integer,
          ${input.retryKey}::uuid
        ) AS "escalationId"
      `;
      return requireResource(result);
    });
  }
}
