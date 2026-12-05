import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ContextualOperationService } from './contextual-operation.service.js';
import { resourceId } from './resource-input.js';
import {
  createRequestPermissions,
  createTaskPermissions,
  WorkflowContextService,
} from './workflow-context.service.js';

export const workflowIntakePermissions = [
  ...createRequestPermissions,
  ...createTaskPermissions,
] as const;

interface IntakeInput {
  readonly roomId: string;
  readonly taskCode: string;
  readonly departmentId?: string;
  readonly retryKey: string;
}

@Injectable()
export class WorkflowIntakeService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(WorkflowContextService)
    private readonly workflow: WorkflowContextService,
  ) {}

  openWithInitialTask(
    request: Request,
    input: IntakeInput,
  ): Promise<{ requestId: string; taskId: string }> {
    const roomId = resourceId(input.roomId);
    const departmentId =
      input.departmentId === undefined ? null : resourceId(input.departmentId);
    const retryKey = resourceId(input.retryKey);
    const { taskCode } = input;

    return this.operations.mutate(request, 'none', async (scope) => {
      const requestId = await this.workflow.createRoomRequest(scope, {
        roomId,
        retryKey,
      });
      const taskId = await this.workflow.createInitialTask(scope, {
        requestId,
        departmentId,
        taskCode,
        retryKey,
      });
      return { requestId, taskId };
    });
  }
}
