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
import { createRequestPermissions } from '../contextual-access/workflow-context.service.js';
import {
  cancelRequestPermissions,
  commandErrors,
  completeRequestPermissions,
  creationErrors,
  emptyQuery,
  newRequestBody,
  requestIdentity,
  requestPage,
  requestPath,
  requestReadPermissions,
  requestView,
  versionBody,
  workflowPath,
} from './workflow-contracts.js';
import { WorkflowReadsService } from './workflow-reads.service.js';
import { WorkflowRequestsService } from './workflow-requests.service.js';

@HospitalApiController('workflow')
export class WorkflowRequestsController {
  constructor(
    @Inject(WorkflowRequestsService)
    private readonly requests: WorkflowRequestsService,
    @Inject(WorkflowReadsService) private readonly reads: WorkflowReadsService,
  ) {}

  @Post('requests')
  @RequireAllPermissions(...createRequestPermissions)
  @DocumentHttpOperation({
    operationId: 'createWorkflowRequest',
    summary: 'Create a generic Workflow request',
    description:
      'Supports operational CLEANING and contextual PATIENT_ASSISTANCE. The caller and hospital are verified by the server.',
    success: { kind: 'created', schema: requestIdentity },
    idempotencyKey: true,
    errors: creationErrors,
  })
  async create(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body({ schema: newRequestBody }) body: z.output<typeof newRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.requests.create(
      request,
      body,
      requireIdempotencyKey(request),
    );
    const created = successResponse(request, requestIdentity, data);
    response.location(workflowPath + '/requests/' + created.data.requestId);
    return created;
  }

  @Get('requests')
  @RequireAnyPermission(...requestReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listWorkflowRequests',
    summary: 'List Workflow requests visible to the caller',
    description:
      'Pages by creation time and ID descending. Scope mine selects requests started by the current membership.',
    success: { kind: 'page', schema: requestView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID'],
  })
  async list(
    @Req() request: Request,
    @Query({ schema: requestPage }) query: z.output<typeof requestPage>,
  ) {
    return pageResponse(
      request,
      requestView,
      await this.reads.listRequests(request, query),
    );
  }

  @Get('requests/:requestId')
  @RequireAnyPermission(...requestReadPermissions)
  @DocumentHttpOperation({
    operationId: 'readWorkflowRequest',
    summary: 'Read a Workflow request visible to the caller',
    success: { kind: 'resource', schema: requestView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async read(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      requestView,
      await this.reads.readRequest(request, path.requestId),
    );
  }

  @Post('requests/:requestId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...completeRequestPermissions)
  @DocumentHttpOperation({
    operationId: 'completeWorkflowRequest',
    summary: 'Complete a Workflow request after all required work is resolved',
    success: { kind: 'resource', schema: requestIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async complete(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.requests.finish(
      request,
      path.requestId,
      body.version,
      requireIdempotencyKey(request),
      false,
    );
    return successResponse(request, requestIdentity, data);
  }

  @Post('requests/:requestId/cancel')
  @HttpCode(200)
  @RequireAllPermissions(...cancelRequestPermissions)
  @DocumentHttpOperation({
    operationId: 'cancelWorkflowRequest',
    summary: 'Cancel an open Workflow request after its tasks are terminal',
    success: { kind: 'resource', schema: requestIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async cancel(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const data = await this.requests.finish(
      request,
      path.requestId,
      body.version,
      requireIdempotencyKey(request),
      true,
    );
    return successResponse(request, requestIdentity, data);
  }
}
