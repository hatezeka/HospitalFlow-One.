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
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  commandErrors,
  emptyQuery,
  taskPath,
  versionBody,
} from '../workflow/workflow-contracts.js';
import {
  acknowledgeResponsePermissions,
  clarificationBody,
  clarifyResponsePermissions,
  escalateReviewPermissions,
  escalationBody,
  nursingPath,
  nursingReview,
  nursingReviewReadPermissions,
  responseIdentity,
  reviewIdentity,
} from './nursing-contracts.js';
import { NursingReadsService } from './nursing-reads.service.js';
import { NursingReviewService } from './nursing-review.service.js';

@HospitalApiController('nursing')
export class NursingReviewsController {
  constructor(
    @Inject(NursingReadsService) private readonly reads: NursingReadsService,
    @Inject(NursingReviewService)
    private readonly reviews: NursingReviewService,
  ) {}

  @Get('reviews/:reviewId')
  @RequireAllPermissions(...nursingReviewReadPermissions)
  @DocumentHttpOperation({
    operationId: 'readNursingDoctorReview',
    summary:
      'Read the authorized doctor review, effective response and follow-up state',
    success: { kind: 'resource', schema: nursingReview },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async review(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      nursingReview,
      await this.reads.review(request, path.reviewId),
    );
  }

  @Post('tasks/:taskId/doctor-review')
  @RequireAllPermissions(...escalateReviewPermissions)
  @DocumentHttpOperation({
    operationId: 'requestNursingDoctorReview',
    summary: 'Request a doctor review for an active nursing task',
    description:
      'The caller selects a doctor and destination. PostgreSQL creates the review, doctor task, escalation and dependency atomically. The version is that of the nursing task.',
    success: { kind: 'created', schema: reviewIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async escalate(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: escalationBody }) body: z.output<typeof escalationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const reviewId = await this.reviews.escalate(
      request,
      path.taskId,
      body,
      requireIdempotencyKey(request),
    );
    response.location(nursingPath + '/reviews/' + reviewId);
    return successResponse(request, reviewIdentity, { reviewId });
  }

  @Post('responses/:responseId/clarify')
  @HttpCode(200)
  @RequireAllPermissions(...clarifyResponsePermissions)
  @DocumentHttpOperation({
    operationId: 'clarifyNursingDoctorResponse',
    summary:
      'Record an authorized structured clarification against the exact response',
    description: 'The version is that of the originating nursing task.',
    success: { kind: 'resource', schema: responseIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async clarify(
    @Req() request: Request,
    @Param({ schema: responseIdentity })
    path: z.output<typeof responseIdentity>,
    @Body({ schema: clarificationBody })
    body: z.output<typeof clarificationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const responseId = await this.reviews.clarify(
      request,
      path.responseId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, responseIdentity, { responseId });
  }

  @Post('responses/:responseId/acknowledge')
  @HttpCode(200)
  @RequireAllPermissions(...acknowledgeResponsePermissions)
  @DocumentHttpOperation({
    operationId: 'acknowledgeNursingDoctorResponse',
    summary: 'Acknowledge the exact effective doctor response',
    description:
      'The response ID identifies the response version. The body version is that of the originating nursing task.',
    success: { kind: 'resource', schema: responseIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async acknowledge(
    @Req() request: Request,
    @Param({ schema: responseIdentity })
    path: z.output<typeof responseIdentity>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const responseId = await this.reviews.acknowledge(
      request,
      path.responseId,
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, responseIdentity, { responseId });
  }

  @Post('reviews/:reviewId/resolve')
  @HttpCode(200)
  @RequireAllPermissions(...acknowledgeResponsePermissions)
  @DocumentHttpOperation({
    operationId: 'resolveNursingDoctorReview',
    summary:
      'Resolve the nursing escalation after all required review obligations',
    description:
      'The version is that of the originating nursing task. Workflow retains its own task and request completion rules.',
    success: { kind: 'resource', schema: reviewIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async resolve(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const reviewId = await this.reviews.resolve(
      request,
      path.reviewId,
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, reviewIdentity, { reviewId });
  }
}
