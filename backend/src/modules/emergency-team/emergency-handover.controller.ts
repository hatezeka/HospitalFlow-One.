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
  ambulanceCommandErrors,
  ambulanceReadErrors,
  ambulanceResult,
  emptyQuery,
} from '../ambulance-management/ambulance-contracts.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  acceptHandoverBody,
  handoverAccept,
  handoverEvidenceView,
  handoverReview,
  handoverReviewView,
  handoverSummaryView,
  handoverTransferRead,
  receivingRevisionView,
  receivingTransferView,
  reviewHandoverBody,
} from './handover-contracts.js';
import { EmergencyTeamCommandsService } from './team-commands.service.js';
import { incomingPath, teamPage } from './team-contracts.js';
import { EmergencyTeamReadsService } from './team-reads.service.js';

@HospitalApiController('emergency-team')
export class EmergencyHandoverController {
  constructor(
    @Inject(EmergencyTeamReadsService)
    private readonly reads: EmergencyTeamReadsService,
    @Inject(EmergencyTeamCommandsService)
    private readonly commands: EmergencyTeamCommandsService,
  ) {}

  @Get('handovers')
  @RequireAllPermissions(...handoverReview)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingHandovers',
    summary:
      'List submitted handovers assigned to the current receiving professional',
    success: {
      kind: 'page',
      schema: handoverSummaryView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async handoverInbox(
    @Req() request: Request,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.handoverInbox(request, query);
    return pageResponse(request, handoverSummaryView, result);
  }

  @Get('cases/:incomingId/handover/evidence')
  @RequireAllPermissions(...handoverReview)
  @DocumentHttpOperation({
    operationId: 'getEmergencyReceivingHandoverEvidence',
    summary:
      'Read the current submitted evidence and effective receiving review',
    success: { kind: 'resource', schema: handoverEvidenceView },
    errors: ambulanceReadErrors,
  })
  async handoverEvidence(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.handoverEvidence(request, path);
    return successResponse(request, handoverEvidenceView, result);
  }

  @Get('cases/:incomingId/handover/revisions')
  @RequireAllPermissions(...handoverReview)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingHandoverRevisions',
    summary:
      'Read the authorized receiving history of submitted evidence revisions',
    success: {
      kind: 'page',
      schema: receivingRevisionView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async handoverRevisions(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.handoverRevisions(request, path, query);
    return pageResponse(request, receivingRevisionView, result);
  }

  @Get('cases/:incomingId/handover/reviews')
  @RequireAllPermissions(...handoverReview)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingHandoverReviews',
    summary:
      'Read the authored receiving review history for the granted handover',
    success: {
      kind: 'page',
      schema: handoverReviewView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async handoverReviews(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.handoverReviews(request, path, query);
    return pageResponse(request, handoverReviewView, result);
  }

  @Get('cases/:incomingId/handover/transfer')
  @RequireAllPermissions(...handoverTransferRead)
  @DocumentHttpOperation({
    operationId: 'getEmergencyReceivingTransfer',
    summary:
      'Read the receiving identity, encounter and transfer receipt for the accepting doctor',
    success: { kind: 'resource', schema: receivingTransferView },
    errors: ambulanceReadErrors,
  })
  async handoverTransfer(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.handoverTransfer(request, path);
    return successResponse(request, receivingTransferView, result);
  }

  @Post('cases/:incomingId/handover/reviews')
  @HttpCode(200)
  @RequireAllPermissions(...handoverReview)
  @DocumentHttpOperation({
    operationId: 'reviewEmergencyReceivingHandover',
    summary:
      'Record an attributed review, clarification request or deferral for the effective handover version',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async reviewHandover(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: reviewHandoverBody })
    body: z.output<typeof reviewHandoverBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.reviewHandover(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/handover/acceptance')
  @HttpCode(200)
  @RequireAllPermissions(...handoverAccept)
  @DocumentHttpOperation({
    operationId: 'acceptEmergencyReceivingHandover',
    summary:
      'Accept the current reviewed handover and atomically establish responsibility and the receiving encounter',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async acceptHandover(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: acceptHandoverBody })
    body: z.output<typeof acceptHandoverBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.acceptHandover(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }
}
