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
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import {
  cancelTaskPermissions,
  createTaskPermissions,
  startTaskPermissions,
  taskContextPermissions,
  WorkflowContextService,
} from '../contextual-access/workflow-context.service.js';
import {
  commandErrors,
  emptyQuery,
  newTaskBody,
  requestPath,
  requestReadPermissions,
  requestTaskPath,
  taskIdentity,
  taskPage,
  taskPath,
  taskView,
  versionBody,
  workflowPath,
} from './workflow-contracts.js';
import { WorkflowReadsService } from './workflow-reads.service.js';

@HospitalApiController('workflow')
export class WorkflowTasksController {
  constructor(
    @Inject(WorkflowContextService)
    private readonly tasks: WorkflowContextService,
    @Inject(WorkflowReadsService) private readonly reads: WorkflowReadsService,
  ) {}

  @Post('requests/:requestId/tasks')
  @RequireAllPermissions(...createTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'createWorkflowTask',
    summary: 'Create a task on an authorized Workflow request',
    description: 'Version refers to the parent request.',
    success: { kind: 'created', schema: taskIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async create(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: newTaskBody }) body: z.output<typeof newTaskBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.tasks.createTaskInRequest(request, {
      ...body,
      requestId: path.requestId,
      departmentId: body.departmentId ?? null,
      retryKey: requireIdempotencyKey(request),
    });
    const created = successResponse(request, taskIdentity, data);
    response.location(workflowPath + '/tasks/' + created.data.taskId);
    return created;
  }

  @Get('requests/:requestId/tasks')
  @RequireAllPermissions(...taskContextPermissions)
  @RequireAnyPermission(...requestReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listWorkflowRequestTasks',
    summary: 'List visible tasks belonging to an authorized Workflow request',
    success: { kind: 'page', schema: taskView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async forRequest(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: taskPage }) query: z.output<typeof taskPage>,
  ) {
    return pageResponse(
      request,
      taskView,
      await this.reads.listTasks(request, query, path.requestId),
    );
  }

  @Get('tasks')
  @RequireAllPermissions(...taskContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listAssignedWorkflowTasks',
    summary: 'List the current worker’s actively assigned Workflow tasks',
    success: { kind: 'page', schema: taskView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID'],
  })
  async assigned(
    @Req() request: Request,
    @Query({ schema: taskPage }) query: z.output<typeof taskPage>,
  ) {
    return pageResponse(
      request,
      taskView,
      await this.reads.listTasks(request, query),
    );
  }

  @Get('tasks/:taskId')
  @RequireAllPermissions(...taskContextPermissions)
  @DocumentHttpOperation({
    operationId: 'readWorkflowTask',
    summary: 'Read a Workflow task visible to the caller',
    success: { kind: 'resource', schema: taskView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async read(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      taskView,
      await this.reads.readTask(request, path.taskId),
    );
  }

  @Post('requests/:requestId/tasks/:taskId/start')
  @HttpCode(200)
  @RequireAllPermissions(...startTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'startWorkflowTask',
    summary: 'Start an accepted task belonging to the specified request',
    success: { kind: 'resource', schema: taskIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async start(
    @Req() request: Request,
    @Param({ schema: requestTaskPath }) path: z.output<typeof requestTaskPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.tasks.startTask(request, {
      ...path,
      version: body.version,
      retryKey: requireIdempotencyKey(request),
    });
    return successResponse(request, taskIdentity, data);
  }

  @Post('tasks/:taskId/submit')
  @HttpCode(200)
  @RequireAllPermissions(...startTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'submitWorkflowTask',
    summary: 'Submit a Workflow task for mandatory verification',
    success: { kind: 'resource', schema: taskIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async submit(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.tasks.submitTask(request, {
      ...path,
      version: body.version,
      retryKey: requireIdempotencyKey(request),
    });
    return successResponse(request, taskIdentity, data);
  }

  @Post('tasks/:taskId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...startTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'completeWorkflowTask',
    summary: 'Complete a Workflow task after applicable checks',
    success: { kind: 'resource', schema: taskIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async complete(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.tasks.completeTask(request, {
      ...path,
      version: body.version,
      retryKey: requireIdempotencyKey(request),
    });
    return successResponse(request, taskIdentity, data);
  }

  @Post('tasks/:taskId/cancel')
  @HttpCode(200)
  @RequireAllPermissions(...cancelTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'cancelWorkflowTask',
    summary: 'Cancel a Workflow task with the applicable lifecycle checks',
    success: { kind: 'resource', schema: taskIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async cancel(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.tasks.cancelTask(request, {
      ...path,
      version: body.version,
      retryKey: requireIdempotencyKey(request),
    });
    return successResponse(request, taskIdentity, data);
  }
}
