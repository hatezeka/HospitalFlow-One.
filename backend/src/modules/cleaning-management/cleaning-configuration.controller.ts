import {
  Body,
  HttpCode,
  Post,
  Get,
  Inject,
  Param,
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
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  checklistManagePermissions,
  cleaningChecklistRevisionView,
  cleaningChecklistTemplateView,
  cleaningCommandErrors,
  cleaningOccurrenceView,
  cleaningPage,
  cleaningReadErrors,
  cleaningScheduleView,
  createChecklistBody,
  createCleaningScheduleBody,
  departmentKey,
  noCleaningQuery,
  occurrenceBody,
  publishChecklistBody,
  requestKey,
  reviseCleaningScheduleBody,
  revisionKey,
  scheduleKey,
  schedulePermissions,
  templateKey,
} from './cleaning-contracts.js';
import { CleaningReadsService } from './cleaning-reads.service.js';
import { CleaningCommandsService } from './cleaning-commands.service.js';

@HospitalApiController('cleaning')
export class CleaningConfigurationController {
  constructor(
    @Inject(CleaningReadsService) private readonly reads: CleaningReadsService,
    @Inject(CleaningCommandsService)
    private readonly commands: CleaningCommandsService,
  ) {}

  @Get('departments/:departmentId/schedules')
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningSchedules',
    summary: 'List current schedule revisions for an authorized department',
    success: {
      kind: 'page',
      schema: cleaningScheduleView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async schedules(
    @Req() request: Request,
    @Param({ schema: departmentKey }) path: z.output<typeof departmentKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.schedules(
      request,
      path.departmentId,
      query,
    );
    return pageResponse(request, cleaningScheduleView, result);
  }

  @Get('schedules/:scheduleId')
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'getCleaningSchedule',
    summary: 'Read the current version of an authorized Cleaning schedule',
    success: { kind: 'resource', schema: cleaningScheduleView },
    errors: cleaningReadErrors,
  })
  async schedule(
    @Req() request: Request,
    @Param({ schema: scheduleKey }) path: z.output<typeof scheduleKey>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const result = await this.reads.schedule(request, path.scheduleId);
    return successResponse(request, cleaningScheduleView, result);
  }

  @Get('schedules/:scheduleId/revisions')
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningScheduleRevisions',
    summary:
      'List existing schedule revisions and their local recurrence settings',
    success: {
      kind: 'page',
      schema: cleaningScheduleView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async scheduleRevisions(
    @Req() request: Request,
    @Param({ schema: scheduleKey }) path: z.output<typeof scheduleKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.scheduleRevisions(
      request,
      path.scheduleId,
      query,
    );
    return pageResponse(request, cleaningScheduleView, result);
  }

  @Get('schedules/:scheduleId/occurrences')
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningOccurrences',
    summary:
      'List authorized generated occurrences and their scheduled local dates',
    success: {
      kind: 'page',
      schema: cleaningOccurrenceView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async occurrences(
    @Req() request: Request,
    @Param({ schema: scheduleKey }) path: z.output<typeof scheduleKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.occurrences(
      request,
      path.scheduleId,
      query,
    );
    return pageResponse(request, cleaningOccurrenceView, result);
  }

  @Get('checklists')
  @RequireAllPermissions(...checklistManagePermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningChecklistTemplates',
    summary: 'List checklist configuration and current revision numbers',
    success: {
      kind: 'page',
      schema: cleaningChecklistTemplateView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async checklists(
    @Req() request: Request,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.checklists(request, query);
    return pageResponse(request, cleaningChecklistTemplateView, result);
  }

  @Get('checklists/:templateId/revisions')
  @RequireAllPermissions(...checklistManagePermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningChecklistRevisions',
    summary: 'Read historical published checklist revisions',
    success: {
      kind: 'page',
      schema: cleaningChecklistRevisionView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async checklistRevisions(
    @Req() request: Request,
    @Param({ schema: templateKey }) path: z.output<typeof templateKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.checklistRevisions(
      request,
      path.templateId,
      query,
    );
    return pageResponse(request, cleaningChecklistRevisionView, result);
  }

  @Post('checklists')
  @HttpCode(200)
  @RequireAllPermissions(...checklistManagePermissions)
  @DocumentHttpOperation({
    operationId: 'createCleaningChecklistTemplate',
    summary: 'Create the authorized checklist template for a category',
    success: { kind: 'resource', schema: templateKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async createChecklist(
    @Req() request: Request,
    @Body({ schema: createChecklistBody })
    body: z.output<typeof createChecklistBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const templateId = await this.commands.createChecklist(request, body, key);
    return successResponse(request, templateKey, { templateId });
  }

  @Post('checklists/:templateId/revisions')
  @HttpCode(200)
  @RequireAllPermissions(...checklistManagePermissions)
  @DocumentHttpOperation({
    operationId: 'publishCleaningChecklistRevision',
    summary: 'Publish a versioned checklist while preserving previous evidence',
    success: { kind: 'resource', schema: revisionKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async publishChecklist(
    @Req() request: Request,
    @Param({ schema: templateKey }) path: z.output<typeof templateKey>,
    @Body({ schema: publishChecklistBody })
    body: z.output<typeof publishChecklistBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const revisionId = await this.commands.publishChecklist(
      request,
      path.templateId,
      body,
      key,
    );
    return successResponse(request, revisionKey, { revisionId });
  }

  @Post('schedules')
  @HttpCode(200)
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'createCleaningSchedule',
    summary: 'Create a dated daily or weekly Cleaning schedule',
    success: { kind: 'resource', schema: scheduleKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async createSchedule(
    @Req() request: Request,
    @Body({ schema: createCleaningScheduleBody })
    body: z.output<typeof createCleaningScheduleBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const scheduleId = await this.commands.saveSchedule(
      request,
      null,
      body,
      0,
      key,
    );
    return successResponse(request, scheduleKey, { scheduleId });
  }

  @Post('schedules/:scheduleId')
  @HttpCode(200)
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'reviseCleaningSchedule',
    summary:
      'Revise, activate or retire a Cleaning schedule with a current version',
    success: { kind: 'resource', schema: scheduleKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async reviseSchedule(
    @Req() request: Request,
    @Param({ schema: scheduleKey }) path: z.output<typeof scheduleKey>,
    @Body({ schema: reviseCleaningScheduleBody })
    body: z.output<typeof reviseCleaningScheduleBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const scheduleId = await this.commands.saveSchedule(
      request,
      path.scheduleId,
      body,
      body.version,
      key,
    );
    return successResponse(request, scheduleKey, { scheduleId });
  }

  @Post('schedules/:scheduleId/occurrences')
  @HttpCode(200)
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'generateCleaningOccurrence',
    summary: 'Generate one due local-date occurrence using the native schedule',
    success: { kind: 'resource', schema: requestKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async generateOccurrence(
    @Req() request: Request,
    @Param({ schema: scheduleKey }) path: z.output<typeof scheduleKey>,
    @Body({ schema: occurrenceBody }) body: z.output<typeof occurrenceBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const requestId = await this.commands.generateOccurrence(
      request,
      path.scheduleId,
      body,
      key,
    );
    return successResponse(request, requestKey, { requestId });
  }
}
