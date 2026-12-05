import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { ContextualOperationService } from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { WorkflowContextService } from '../contextual-access/workflow-context.service.js';
import { rethrowWorkflowFailure } from '../contextual-access/workflow-errors.js';
import {
  cancelRequestPermissions,
  completeRequestPermissions,
  type newRequestBody,
} from './workflow-contracts.js';

@Injectable()
export class WorkflowRequestsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(WorkflowContextService)
    private readonly workflow: WorkflowContextService,
  ) {}

  create(
    request: Request,
    input: z.output<typeof newRequestBody>,
    retryKey: string,
  ) {
    return this.operations.mutate(request, 'none', async (scope) => ({
      requestId: await this.workflow.createRequest(scope, {
        ...input,
        retryKey,
      }),
    }));
  }

  finish(
    request: Request,
    requestId: string,
    version: number,
    retryKey: string,
    cancel: boolean,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        cancel ? cancelRequestPermissions : completeRequestPermissions,
        async (tx, h) => {
          const [result] = await tx.$queryRaw<{ requestId: string }[]>`
            SELECT hospitalflow_workflow.finish_request(
              ${h}::uuid, ${requestId}::uuid, ${cancel}::boolean, ${version}::integer, ${retryKey}::uuid
            ) AS "requestId"
          `.catch(rethrowWorkflowFailure);
          return requireResource(result);
        },
      ),
    );
  }
}
