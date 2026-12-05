import {
  Body,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  acceptPermissions,
  assignmentIdentity,
  assignmentPage,
  assignmentPath,
  assignmentReadPermissions,
  assignmentView,
  assignPermissions,
  commandErrors,
  emptyQuery,
  newAssignmentBody,
  reassignPermissions,
  rejectPermissions,
  taskAssignmentPath,
  taskPath,
  versionBody,
  workflowPath,
} from './workflow-contracts.js';
import { WorkflowAssignmentsService } from './workflow-assignments.service.js';
import { WorkflowReadsService } from './workflow-reads.service.js';

@HospitalApiController('workflow')
export class WorkflowAssignmentsController {
  constructor(
    @Inject(WorkflowAssignmentsService)
    private readonly assignments: WorkflowAssignmentsService,
    @Inject(WorkflowReadsService) private readonly reads: WorkflowReadsService,
  ) {}

  @Post('tasks/:taskId/assignments')
  @RequireAllPermissions(...assignPermissions)
  @DocumentHttpOperation({
    operationId: 'assignWorkflowTask',
    summary: 'Offer a pending Workflow task to an eligible worker',
    description:
      'Version refers to the task. staffId is the target worker, selected by an authorized supervisor.',
    success: { kind: 'created', schema: assignmentIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async assign(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: newAssignmentBody })
    body: z.output<typeof newAssignmentBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.assignments.assign(
      request,
      {
        ...path,
        ...body,
        retryKey: requireIdempotencyKey(request),
      },
      false,
    );
    const created = successResponse(request, assignmentIdentity, data);
    response.location(
      workflowPath +
        '/tasks/' +
        path.taskId +
        '/assignments/' +
        created.data.assignmentId,
    );
    return created;
  }

  @Post('tasks/:taskId/reassign')
  @RequireAllPermissions(...reassignPermissions)
  @DocumentHttpOperation({
    operationId: 'reassignWorkflowTask',
    summary:
      'Revoke the current assignment and offer the task to an eligible replacement',
    description:
      'Version refers to the task. staffId is the target worker, selected by an authorized supervisor.',
    success: { kind: 'created', schema: assignmentIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async reassign(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: newAssignmentBody })
    body: z.output<typeof newAssignmentBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.assignments.assign(
      request,
      {
        ...path,
        ...body,
        retryKey: requireIdempotencyKey(request),
      },
      true,
    );
    const created = successResponse(request, assignmentIdentity, data);
    response.location(
      workflowPath +
        '/tasks/' +
        path.taskId +
        '/assignments/' +
        created.data.assignmentId,
    );
    return created;
  }

  @Get('tasks/:taskId/assignments')
  @RequireAllPermissions(...assignmentReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listWorkflowTaskAssignments',
    summary: 'List preserved assignment history for a visible Workflow task',
    success: { kind: 'page', schema: assignmentView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async list(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Query({ schema: assignmentPage }) query: z.output<typeof assignmentPage>,
  ) {
    return pageResponse(
      request,
      assignmentView,
      await this.reads.listAssignments(request, path.taskId, query),
    );
  }

  @Get('tasks/:taskId/assignments/:assignmentId')
  @RequireAllPermissions(...assignmentReadPermissions)
  @DocumentHttpOperation({
    operationId: 'readWorkflowTaskAssignment',
    summary: 'Read an assignment belonging to a visible Workflow task',
    success: { kind: 'resource', schema: assignmentView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async read(
    @Req() request: Request,
    @Param({ schema: taskAssignmentPath })
    path: z.output<typeof taskAssignmentPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.reads.readAssignment(
      request,
      path.taskId,
      path.assignmentId,
    );
    return successResponse(request, assignmentView, data);
  }

  @Post('assignments/:assignmentId/accept')
  @HttpCode(200)
  @RequireAllPermissions(...acceptPermissions)
  @DocumentHttpOperation({
    operationId: 'acceptWorkflowAssignment',
    summary: 'Accept a current offer as its eligible worker',
    description: 'Version refers to the associated task.',
    success: { kind: 'resource', schema: assignmentIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async accept(
    @Req() request: Request,
    @Param({ schema: assignmentPath }) path: z.output<typeof assignmentPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.assignments.respond(
      request,
      {
        ...path,
        version: body.version,
        retryKey: requireIdempotencyKey(request),
      },
      true,
    );
    return successResponse(request, assignmentIdentity, data);
  }

  @Post('assignments/:assignmentId/reject')
  @HttpCode(200)
  @RequireAllPermissions(...rejectPermissions)
  @DocumentHttpOperation({
    operationId: 'rejectWorkflowAssignment',
    summary: 'Reject a current offer as its eligible worker',
    description: 'Version refers to the associated task.',
    success: { kind: 'resource', schema: assignmentIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async reject(
    @Req() request: Request,
    @Param({ schema: assignmentPath }) path: z.output<typeof assignmentPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.assignments.respond(
      request,
      {
        ...path,
        version: body.version,
        retryKey: requireIdempotencyKey(request),
      },
      false,
    );
    return successResponse(request, assignmentIdentity, data);
  }
}
