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
import { emptyQuery, versionBody } from '../workflow/workflow-contracts.js';
import {
  documentRadiologyCommand,
  radiologyPermissions as permissions,
  acknowledgementId,
  correctBody,
  itemId,
  recordBody,
  releaseBody,
  releaseId,
  staffBody,
  verifyBody,
  versionId,
} from './radiology-contracts.js';
import { RadiologyCommandsService } from './radiology-commands.service.js';

@HospitalApiController('radiology')
export class RadiologyReportCommandsController {
  constructor(
    @Inject(RadiologyCommandsService)
    private readonly commands: RadiologyCommandsService,
  ) {}

  @Post('items/:itemId/reporter')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.assignReporter)
  @documentRadiologyCommand(
    'assignReporterRadiology',
    'Assign a qualified report author',
    itemId,
  )
  async assignReporter(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: staffBody }) body: z.output<typeof staffBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.assignReporter(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, itemId, { itemId: id });
  }

  @Post('items/:itemId/report-versions')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.record)
  @documentRadiologyCommand(
    'recordReportRadiology',
    'Record an immutable human-authored report version',
    versionId,
  )
  async recordReport(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: recordBody }) body: z.output<typeof recordBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.recordReport(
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
  @documentRadiologyCommand(
    'correctReportRadiology',
    'Create a correction linked to the exact effective release',
    versionId,
  )
  async correctReport(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: correctBody }) body: z.output<typeof correctBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.correctReport(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, versionId, { versionId: id });
  }

  @Post('report-versions/:versionId/submission')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.record)
  @documentRadiologyCommand(
    'submitReportRadiology',
    'Submit the exact report version for independent verification',
    versionId,
  )
  async submitReport(
    @Req() request: Request,
    @Param({ schema: versionId }) path: z.output<typeof versionId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.submitReport(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, versionId, { versionId: id });
  }

  @Post('report-versions/:versionId/verification')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.verify)
  @documentRadiologyCommand(
    'verifyReportRadiology',
    'Approve or reject a submitted report version independently',
    versionId,
  )
  async verifyReport(
    @Req() request: Request,
    @Param({ schema: versionId }) path: z.output<typeof versionId>,
    @Body({ schema: verifyBody }) body: z.output<typeof verifyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.verifyReport(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, versionId, { versionId: id });
  }

  @Post('report-versions/:versionId/release')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.release)
  @documentRadiologyCommand(
    'releaseReportRadiology',
    'Release an independently approved report version',
    releaseId,
  )
  async releaseReport(
    @Req() request: Request,
    @Param({ schema: versionId }) path: z.output<typeof versionId>,
    @Body({ schema: releaseBody }) body: z.output<typeof releaseBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.releaseReport(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, releaseId, { releaseId: id });
  }

  @Post('releases/:releaseId/acknowledgement')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.acknowledge)
  @documentRadiologyCommand(
    'acknowledgeReportRadiology',
    'Explicitly acknowledge the exact effective report release',
    acknowledgementId,
  )
  async acknowledgeReport(
    @Req() request: Request,
    @Param({ schema: releaseId }) path: z.output<typeof releaseId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.acknowledgeReport(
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
