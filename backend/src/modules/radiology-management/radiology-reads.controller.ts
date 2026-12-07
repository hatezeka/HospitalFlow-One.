import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import {
  documentRadiologyRead,
  radiologyPermissions as permissions,
  candidatePage,
  candidateView,
  catalogView,
  departmentId,
  executionId,
  historyView,
  itemId,
  itemsView,
  orderId,
  orderPage,
  orderView,
  pageQuery,
  preparationView,
  releasePage,
  releaseView,
  revisionId,
  revisionView,
  scheduleId,
  scheduleView,
  studyView,
  transportView,
  versionView,
} from './radiology-contracts.js';
import { RadiologyReadsService } from './radiology-reads.service.js';

@HospitalApiController('radiology')
export class RadiologyReadsController {
  constructor(
    @Inject(RadiologyReadsService)
    private readonly reads: RadiologyReadsService,
  ) {}

  @Get('departments/:departmentId/catalog')
  @RequireAllPermissions(...permissions.catalog)
  @documentRadiologyRead(
    'readRadiologyCatalog',
    'List active Radiology examination definitions',
    catalogView,
    'page',
  )
  async catalog(
    @Req() request: Request,
    @Param({ schema: departmentId }) path: z.output<typeof departmentId>,
    @Query({ schema: pageQuery }) query: z.output<typeof pageQuery>,
  ) {
    const result = await this.reads.catalog(request, path, query);
    return pageResponse(request, catalogView, result);
  }

  @Get('orders')
  @RequireAllPermissions(...permissions.order)
  @documentRadiologyRead(
    'readRadiologyOrders',
    'List authorized Radiology orders',
    orderView,
    'page',
  )
  async orders(
    @Req() request: Request,
    @Query({ schema: orderPage }) query: z.output<typeof orderPage>,
  ) {
    const result = await this.reads.orders(request, query);
    return pageResponse(request, orderView, result);
  }

  @Get('items/:itemId/equipment-candidates')
  @RequireAllPermissions(...permissions.discover)
  @documentRadiologyRead(
    'readRadiologyCandidates',
    'List eligible equipment for the hospital interval',
    candidateView,
    'page',
  )
  async candidates(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Query({ schema: candidatePage }) query: z.output<typeof candidatePage>,
  ) {
    const result = await this.reads.candidates(request, path, query);
    return pageResponse(request, candidateView, result);
  }

  @Get('items/:itemId/schedules')
  @RequireAllPermissions(...permissions.history)
  @documentRadiologyRead(
    'readRadiologySchedules',
    'List schedule revisions and canonical reservations',
    scheduleView,
    'page',
  )
  async schedules(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Query({ schema: pageQuery }) query: z.output<typeof pageQuery>,
  ) {
    const result = await this.reads.schedules(request, path, query);
    return pageResponse(request, scheduleView, result);
  }

  @Get('executions/:executionId/studies')
  @RequireAllPermissions(...permissions.study)
  @documentRadiologyRead(
    'readRadiologyStudies',
    'List authorized study references for the execution',
    studyView,
    'page',
  )
  async studies(
    @Req() request: Request,
    @Param({ schema: executionId }) path: z.output<typeof executionId>,
    @Query({ schema: pageQuery }) query: z.output<typeof pageQuery>,
  ) {
    const result = await this.reads.studies(request, path, query);
    return pageResponse(request, studyView, result);
  }

  @Get('items/:itemId/report-versions')
  @RequireAnyPermission(...permissions.reportVersions)
  @documentRadiologyRead(
    'readRadiologyVersions',
    'List report versions visible to the assigned author or verifier',
    versionView,
    'page',
  )
  async versions(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Query({ schema: pageQuery }) query: z.output<typeof pageQuery>,
  ) {
    const result = await this.reads.versions(request, path, query);
    return pageResponse(request, versionView, result);
  }

  @Get('orders/:orderId/releases')
  @RequireAllPermissions(...permissions.released)
  @documentRadiologyRead(
    'readRadiologyReleases',
    'List effective and optionally historical report releases for current Care',
    releaseView,
    'page',
  )
  async releases(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: releasePage }) query: z.output<typeof releasePage>,
  ) {
    const result = await this.reads.releases(request, path, query);
    return pageResponse(request, releaseView, result);
  }

  @Get('orders/:orderId/history')
  @RequireAllPermissions(...permissions.history)
  @documentRadiologyRead(
    'readRadiologyHistory',
    'List Radiology event history for an authorized order',
    historyView,
    'page',
  )
  async history(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: pageQuery }) query: z.output<typeof pageQuery>,
  ) {
    const result = await this.reads.history(request, path, query);
    return pageResponse(request, historyView, result);
  }

  @Get('catalog/revisions/:revisionId')
  @RequireAllPermissions(...permissions.catalog)
  @documentRadiologyRead(
    'readRadiologyRevision',
    'Read an immutable examination definition and its preparation requirements',
    revisionView,
    'resource',
  )
  async revision(
    @Req() request: Request,
    @Param({ schema: revisionId }) path: z.output<typeof revisionId>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.revision(request, path);
    return successResponse(request, revisionView, result);
  }

  @Get('orders/:orderId')
  @RequireAllPermissions(...permissions.order)
  @documentRadiologyRead(
    'readRadiologyOrder',
    'Read the authorized Radiology order and requesting context',
    orderView,
    'resource',
  )
  async order(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.order(request, path);
    return successResponse(request, orderView, result);
  }

  @Get('orders/:orderId/items')
  @RequireAllPermissions(...permissions.order)
  @documentRadiologyRead(
    'readRadiologyItems',
    'Read the ordered items and execution status',
    itemsView,
    'resource',
  )
  async items(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.items(request, path);
    return successResponse(request, itemsView, result);
  }

  @Get('schedules/:scheduleId/preparation')
  @RequireAllPermissions(...permissions.order)
  @documentRadiologyRead(
    'readRadiologyPreparation',
    'Read preparation evidence, arrival and human clearance for the schedule',
    preparationView,
    'resource',
  )
  async preparation(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.preparation(request, path);
    return successResponse(request, preparationView, result);
  }

  @Get('schedules/:scheduleId/transport-links')
  @RequireAllPermissions(...permissions.history)
  @documentRadiologyRead(
    'readRadiologyTransportLinks',
    'Read linked outbound and return plans and their current revisions',
    transportView,
    'resource',
  )
  async transportLinks(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.transportLinks(request, path);
    return successResponse(request, transportView, result);
  }
}
