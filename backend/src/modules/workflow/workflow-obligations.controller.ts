import {
  Body,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import { taskContextPermissions } from '../contextual-access/workflow-context.service.js';
import {
  commandErrors,
  dependencyGraphView,
  dependencyIdentity,
  dependencyPage,
  dependencyPermissions,
  emptyQuery,
  escalationIdentity,
  escalationPage,
  escalationPath,
  escalationReadPermissions,
  escalationView,
  escalatePermissions,
  newDependencyBody,
  newEscalationBody,
  pendingVerificationPage,
  pendingVerificationPermissions,
  pendingVerificationView,
  resolveEscalationPermissions,
  taskPath,
  verificationHistoryPage,
  verificationIdentity,
  verificationPath,
  verificationView,
  verifyPermissions,
  versionBody,
} from './workflow-contracts.js';
import { WorkflowObligationsService } from './workflow-obligations.service.js';
import { WorkflowReadsService } from './workflow-reads.service.js';

@HospitalApiController('workflow')
export class WorkflowObligationsController {
  constructor(
    @Inject(WorkflowObligationsService)
    private readonly obligations: WorkflowObligationsService,
    @Inject(WorkflowReadsService) private readonly reads: WorkflowReadsService,
  ) {}

  @Get('verifications/pending')
  @RequireAllPermissions(...pendingVerificationPermissions)
  @DocumentHttpOperation({
    operationId: 'listPendingWorkflowVerificationTasks',
    summary: 'List visible Workflow tasks awaiting independent verification',
    description:
      'Projects the current task and its version. PostgreSQL enforces verifier eligibility and independence when deciding.',
    success: {
      kind: 'page',
      schema: pendingVerificationView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ['CURSOR_INVALID'],
  })
  async listPending(
    @Req() request: Request,
    @Query({ schema: pendingVerificationPage })
    query: z.output<typeof pendingVerificationPage>,
  ) {
    return pageResponse(
      request,
      pendingVerificationView,
      await this.reads.listPendingVerifications(request, query),
    );
  }

  @Get('tasks/:taskId/verifications')
  @RequireAllPermissions(...pendingVerificationPermissions)
  @DocumentHttpOperation({
    operationId: 'listWorkflowTaskVerificationHistory',
    summary: 'List verification history for a managed Workflow task',
    success: { kind: 'page', schema: verificationView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async listVerifications(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Query({ schema: verificationHistoryPage })
    query: z.output<typeof verificationHistoryPage>,
  ) {
    return pageResponse(
      request,
      verificationView,
      await this.reads.listVerifications(request, path.taskId, query),
    );
  }

  @Get('verifications/:verificationId')
  @RequireAllPermissions(...pendingVerificationPermissions)
  @DocumentHttpOperation({
    operationId: 'readWorkflowTaskVerification',
    summary: 'Read a verification decision in its authorized task context',
    success: { kind: 'resource', schema: verificationView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async readVerification(
    @Req() request: Request,
    @Param({ schema: verificationPath }) path: z.output<typeof verificationPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.reads.readVerification(request, path.verificationId);
    return successResponse(request, verificationView, data);
  }

  @Get('tasks/:taskId/dependencies')
  @RequireAllPermissions(...taskContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listWorkflowTaskDependencies',
    summary: 'Read bounded prerequisite or dependent relationships for a Workflow task',
    description:
      'Related task identities and states are projected only when both tasks are visible. Blocking flags describe the selected task.',
    success: { kind: 'resource', schema: dependencyGraphView },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async listDependencies(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Query({ schema: dependencyPage }) query: z.output<typeof dependencyPage>,
  ) {
    const data = await this.reads.listDependencies(request, path.taskId, query);
    return successResponse(request, dependencyGraphView, data);
  }

  @Get('tasks/:taskId/escalations')
  @RequireAllPermissions(...taskContextPermissions)
  @RequireAnyPermission(...escalationReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listWorkflowTaskEscalations',
    summary: 'List open and resolved escalations for an authorized Workflow task',
    success: { kind: 'page', schema: escalationView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async listEscalations(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Query({ schema: escalationPage }) query: z.output<typeof escalationPage>,
  ) {
    return pageResponse(
      request,
      escalationView,
      await this.reads.listEscalations(request, path.taskId, query),
    );
  }

  @Get('escalations/:escalationId')
  @RequireAllPermissions(...taskContextPermissions)
  @RequireAnyPermission(...escalationReadPermissions)
  @DocumentHttpOperation({
    operationId: 'readWorkflowTaskEscalation',
    summary: 'Read an escalation and its recorded hospital responsibility',
    success: { kind: 'resource', schema: escalationView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async readEscalation(
    @Req() request: Request,
    @Param({ schema: escalationPath }) path: z.output<typeof escalationPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.reads.readEscalation(request, path.escalationId);
    return successResponse(request, escalationView, data);
  }

  @Post('tasks/:taskId/verification/approve')
  @HttpCode(200)
  @RequireAllPermissions(...verifyPermissions)
  @DocumentHttpOperation({
    operationId: 'approveWorkflowTaskVerification',
    summary: 'Approve a submitted Workflow task as an independent verifier',
    description:
      'Version identifies the current submitted task state. Approval preserves the verification decision. Task completion is a separate operation.',
    success: { kind: 'resource', schema: verificationIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async approve(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.obligations.decideVerification(
      request,
      { ...path, ...body, retryKey: requireIdempotencyKey(request) },
      true,
    );
    return successResponse(request, verificationIdentity, result);
  }

  @Post('tasks/:taskId/verification/reject')
  @HttpCode(200)
  @RequireAllPermissions(...verifyPermissions)
  @DocumentHttpOperation({
    operationId: 'rejectWorkflowTaskVerification',
    summary: 'Reject a submitted Workflow task and reopen corrective execution',
    description:
      'Version identifies the current submitted task state. Rejection preserves the decision and returns the task to execution for resubmission.',
    success: { kind: 'resource', schema: verificationIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async reject(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.obligations.decideVerification(
      request,
      { ...path, ...body, retryKey: requireIdempotencyKey(request) },
      false,
    );
    return successResponse(request, verificationIdentity, result);
  }

  @Post('tasks/:taskId/dependencies')
  @HttpCode(200)
  @RequireAllPermissions(...dependencyPermissions)
  @DocumentHttpOperation({
    operationId: 'addWorkflowTaskDependency',
    summary: 'Register a prerequisite in the same Workflow request',
    description:
      'Version refers to the dependent task. Both kinds gate submission and completion. FINISH_TO_START also gates starting.',
    success: { kind: 'resource', schema: dependencyIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async addDependency(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: newDependencyBody })
    body: z.output<typeof newDependencyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.obligations.addDependency(request, {
      ...path,
      ...body,
      retryKey: requireIdempotencyKey(request),
    });
    return successResponse(request, dependencyIdentity, result);
  }

  @Post('tasks/:taskId/escalations')
  @HttpCode(200)
  @RequireAllPermissions(...escalatePermissions)
  @DocumentHttpOperation({
    operationId: 'escalateWorkflowTask',
    summary: 'Open a Workflow task escalation to an active hospital department',
    description:
      'Version refers to the task. PostgreSQL checks the open request, actor scope, destination and current escalation state.',
    success: { kind: 'resource', schema: escalationIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async escalate(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: newEscalationBody })
    body: z.output<typeof newEscalationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.obligations.escalate(request, {
      ...path,
      ...body,
      retryKey: requireIdempotencyKey(request),
    });
    return successResponse(request, escalationIdentity, result);
  }

  @Post('escalations/:escalationId/resolve')
  @HttpCode(200)
  @RequireAllPermissions(...resolveEscalationPermissions)
  @DocumentHttpOperation({
    operationId: 'resolveWorkflowTaskEscalation',
    summary: 'Resolve an open escalation in a managed Workflow request',
    description:
      'Version refers to the task associated with the escalation by PostgreSQL. Resolution leaves task completion to its own operation.',
    success: { kind: 'resource', schema: escalationIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async resolve(
    @Req() request: Request,
    @Param({ schema: escalationPath }) path: z.output<typeof escalationPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.obligations.resolveEscalation(request, {
      ...path,
      ...body,
      retryKey: requireIdempotencyKey(request),
    });
    return successResponse(request, escalationIdentity, result);
  }
}
