import {
  Body,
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
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { emptyQuery } from '../patient-management/patient-contracts.js';
import { commandErrors, versionBody } from '../workflow/workflow-contracts.js';
import {
  acceptDoctorReviewPermissions,
  amendDoctorResponsePermissions,
  assignmentIdentity,
  createDoctorResponsePermissions,
  doctorAmendmentPath,
  doctorClarificationRequestBody,
  doctorResponseBody,
  executeDoctorReviewPermissions,
  requestDoctorClarificationPermissions,
  responseIdentity,
  reviewIdentity,
  taskIdentity,
} from './doctor-contracts.js';
import { DoctorReviewService } from './doctor-review.service.js';

@HospitalApiController('doctors')
export class DoctorReviewCommandsController {
  constructor(
    @Inject(DoctorReviewService) private readonly reviews: DoctorReviewService,
  ) {}

  @Post('reviews/:reviewId/accept')
  @HttpCode(200)
  @RequireAllPermissions(...acceptDoctorReviewPermissions)
  @DocumentHttpOperation({
    operationId: 'acceptOwnDoctorReview',
    summary: 'Accept the offered doctor review assignment',
    description: 'The version belongs to the assigned doctor task.',
    success: { kind: 'resource', schema: assignmentIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async accept(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const assignmentId = await this.reviews.act(
      request,
      path.reviewId,
      'ACCEPT',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assignmentIdentity, { assignmentId });
  }

  @Post('reviews/:reviewId/start')
  @HttpCode(200)
  @RequireAllPermissions(...executeDoctorReviewPermissions)
  @DocumentHttpOperation({
    operationId: 'startOwnDoctorReview',
    summary: 'Start an accepted doctor review task',
    description: 'The version belongs to the assigned doctor task.',
    success: { kind: 'resource', schema: taskIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async start(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const taskId = await this.reviews.act(
      request,
      path.reviewId,
      'START',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, taskIdentity, { taskId });
  }

  @Post('reviews/:reviewId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...executeDoctorReviewPermissions)
  @DocumentHttpOperation({
    operationId: 'completeOwnDoctorReview',
    summary:
      'Complete the doctor task after the effective response is acknowledged',
    description:
      'The version belongs to the doctor task. Required nursing follow-up continues through P07 and Workflow.',
    success: { kind: 'resource', schema: taskIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async complete(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const taskId = await this.reviews.act(
      request,
      path.reviewId,
      'COMPLETE',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, taskIdentity, { taskId });
  }

  @Post('reviews/:reviewId/responses')
  @HttpCode(200)
  @RequireAllPermissions(...createDoctorResponsePermissions)
  @DocumentHttpOperation({
    operationId: 'submitOwnDoctorReviewResponse',
    summary: 'Submit the first structured doctor response',
    description:
      'Requires an accepted doctor assignment in progress, no current response, and the current doctor task version.',
    success: { kind: 'resource', schema: responseIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async submit(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Body({ schema: doctorResponseBody })
    body: z.output<typeof doctorResponseBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const responseId = await this.reviews.respond(
      request,
      path.reviewId,
      null,
      body.outcome,
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, responseIdentity, { responseId });
  }

  @Post('reviews/:reviewId/responses/:responseId/amend')
  @HttpCode(200)
  @RequireAllPermissions(...amendDoctorResponsePermissions)
  @DocumentHttpOperation({
    operationId: 'amendOwnDoctorReviewResponse',
    summary: 'Append an amendment to the exact effective doctor response',
    description:
      'The response path identifies the expected effective version. The body version belongs to the doctor task.',
    success: { kind: 'resource', schema: responseIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async amend(
    @Req() request: Request,
    @Param({ schema: doctorAmendmentPath })
    path: z.output<typeof doctorAmendmentPath>,
    @Body({ schema: doctorResponseBody })
    body: z.output<typeof doctorResponseBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const responseId = await this.reviews.respond(
      request,
      path.reviewId,
      path.responseId,
      body.outcome,
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, responseIdentity, { responseId });
  }

  @Post('reviews/:reviewId/clarifications')
  @HttpCode(200)
  @RequireAllPermissions(...requestDoctorClarificationPermissions)
  @DocumentHttpOperation({
    operationId: 'requestOwnDoctorReviewClarification',
    summary: 'Request structured nursing clarification as a response version',
    description:
      'A first response requires doctor.response.create. With an effectiveResponseId, this requires doctor.response.amend and the exact current response. The version belongs to the doctor task.',
    success: { kind: 'resource', schema: responseIdentity },
    idempotencyKey: true,
    errors: commandErrors,
  })
  async clarify(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Body({ schema: doctorClarificationRequestBody })
    body: z.output<typeof doctorClarificationRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const responseId = await this.reviews.respond(
      request,
      path.reviewId,
      body.effectiveResponseId ?? null,
      'ADDITIONAL_INFORMATION_REQUIRED',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, responseIdentity, { responseId });
  }
}
