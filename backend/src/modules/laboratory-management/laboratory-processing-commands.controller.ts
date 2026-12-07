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
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { versionBody } from '../workflow/workflow-contracts.js';
import {
  documentLaboratoryCommand,
  laboratoryPermissions as permissions,
  noQuery,
  acknowledgementId,
  correctBody,
  itemId,
  prepareBody,
  processingId,
  recordBody,
  releaseBody,
  releaseId,
  verifyBody,
  versionId,
} from './laboratory-contracts.js';
import { LaboratoryCommandsService } from './laboratory-commands.service.js';

@HospitalApiController('laboratory')
export class LaboratoryProcessingCommandsController {
  constructor(
    @Inject(LaboratoryCommandsService)
    private readonly commands: LaboratoryCommandsService,
  ) {}

  @Post('items/:itemId/processing')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.execute)
  @documentLaboratoryCommand(
    'prepareProcessingLaboratory',
    'Prepare a run with canonical equipment when required',
    processingId,
  )
  async prepareProcessing(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: prepareBody }) body: z.output<typeof prepareBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.prepareProcessing(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, processingId, { processingId: id });
  }

  @Post('processing/:processingId/start')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.execute)
  @documentLaboratoryCommand(
    'startProcessingLaboratory',
    'Start the assigned processing run',
    processingId,
  )
  async startProcessing(
    @Req() request: Request,
    @Param({ schema: processingId }) path: z.output<typeof processingId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.startProcessing(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, processingId, { processingId: id });
  }

  @Post('processing/:processingId/finish')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.execute)
  @documentLaboratoryCommand(
    'finishProcessingLaboratory',
    'Finish processing and resolve the native reservation',
    processingId,
  )
  async finishProcessing(
    @Req() request: Request,
    @Param({ schema: processingId }) path: z.output<typeof processingId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.finishProcessing(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, processingId, { processingId: id });
  }

  @Post('processing/:processingId/cancellation')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.execute)
  @documentLaboratoryCommand(
    'cancelPreparationLaboratory',
    'Cancel a run before processing starts',
    processingId,
  )
  async cancelPreparation(
    @Req() request: Request,
    @Param({ schema: processingId }) path: z.output<typeof processingId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.cancelPreparation(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, processingId, { processingId: id });
  }

  @Post('processing/:processingId/interruption')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.execute)
  @documentLaboratoryCommand(
    'recordInterruptionLaboratory',
    'Record a technical interruption while retaining custody',
    processingId,
  )
  async recordInterruption(
    @Req() request: Request,
    @Param({ schema: processingId }) path: z.output<typeof processingId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.recordInterruption(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, processingId, { processingId: id });
  }

  @Post('items/:itemId/results')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.record)
  @documentLaboratoryCommand(
    'recordResultLaboratory',
    'Record an immutable result version',
    versionId,
  )
  async recordResult(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: recordBody }) body: z.output<typeof recordBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.recordResult(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, versionId, { versionId: id });
  }

  @Post('items/:itemId/corrections')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.correct)
  @documentLaboratoryCommand(
    'correctResultLaboratory',
    'Record a correction against the effective release',
    versionId,
  )
  async correctResult(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: correctBody }) body: z.output<typeof correctBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.correctResult(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, versionId, { versionId: id });
  }

  @Post('result-versions/:versionId/submission')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.record)
  @documentLaboratoryCommand(
    'submitResultLaboratory',
    'Submit the exact result version',
    versionId,
  )
  async submitResult(
    @Req() request: Request,
    @Param({ schema: versionId }) path: z.output<typeof versionId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.submitResult(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, versionId, { versionId: id });
  }

  @Post('result-versions/:versionId/verification')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.verify)
  @documentLaboratoryCommand(
    'verifyResultLaboratory',
    'Verify or reject an exact submitted result version',
    versionId,
  )
  async verifyResult(
    @Req() request: Request,
    @Param({ schema: versionId }) path: z.output<typeof versionId>,
    @Body({ schema: verifyBody }) body: z.output<typeof verifyBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.verifyResult(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, versionId, { versionId: id });
  }

  @Post('result-versions/:versionId/release')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.release)
  @documentLaboratoryCommand(
    'releaseResultLaboratory',
    'Release the exact verified result version',
    releaseId,
  )
  async releaseResult(
    @Req() request: Request,
    @Param({ schema: versionId }) path: z.output<typeof versionId>,
    @Body({ schema: releaseBody }) body: z.output<typeof releaseBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.releaseResult(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, releaseId, { releaseId: id });
  }

  @Post('releases/:releaseId/acknowledgement')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.ack)
  @documentLaboratoryCommand(
    'acknowledgeResultLaboratory',
    'Acknowledge the effective released result version',
    acknowledgementId,
  )
  async acknowledgeResult(
    @Req() request: Request,
    @Param({ schema: releaseId }) path: z.output<typeof releaseId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.acknowledgeResult(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, acknowledgementId, {
      acknowledgementId: id,
    });
  }
}
