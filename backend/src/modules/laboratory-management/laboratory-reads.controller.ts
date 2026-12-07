import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  documentLaboratoryRead,
  laboratoryPermissions as permissions,
  catalogView,
  componentsView,
  custodyView,
  departmentId,
  historyView,
  itemId,
  itemsView,
  labPage,
  noQuery,
  orderId,
  orderPage,
  orderView,
  processingView,
  releasePage,
  releasedView,
  specimenId,
  specimenView,
  testRevisionId,
  versionView,
} from './laboratory-contracts.js';
import { LaboratoryReadsService } from './laboratory-reads.service.js';

@HospitalApiController('laboratory')
export class LaboratoryReadsController {
  constructor(
    @Inject(LaboratoryReadsService)
    private readonly reads: LaboratoryReadsService,
  ) {}

  @Get('departments/:departmentId/catalog')
  @RequireAllPermissions(...permissions.catalog)
  @documentLaboratoryRead(
    'readLaboratoryCatalog',
    'List active Laboratory test definitions',
    catalogView,
    'page',
  )
  async catalog(
    @Req() request: Request,
    @Param({ schema: departmentId }) path: z.output<typeof departmentId>,
    @Query({ schema: labPage }) query: z.output<typeof labPage>,
  ) {
    const result = await this.reads.catalog(request, path, query);
    return pageResponse(request, catalogView, result);
  }

  @Get('catalog/revisions/:testRevisionId/components')
  @RequireAllPermissions(...permissions.catalog)
  @documentLaboratoryRead(
    'readLaboratoryComponents',
    'Read the components of an immutable test revision',
    componentsView,
    'resource',
  )
  async components(
    @Req() request: Request,
    @Param({ schema: testRevisionId }) path: z.output<typeof testRevisionId>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const result = await this.reads.components(request, path);
    return successResponse(request, componentsView, result);
  }

  @Get('orders')
  @RequireAllPermissions(...permissions.read)
  @documentLaboratoryRead(
    'readLaboratoryOrders',
    'List authorized Laboratory orders',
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

  @Get('orders/:orderId')
  @RequireAllPermissions(...permissions.read)
  @documentLaboratoryRead(
    'readLaboratoryOrder',
    'Read Laboratory order and requesting context',
    orderView,
    'resource',
  )
  async order(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const result = await this.reads.order(request, path);
    return successResponse(request, orderView, result);
  }

  @Get('orders/:orderId/items')
  @RequireAllPermissions(...permissions.read)
  @documentLaboratoryRead(
    'readLaboratoryItems',
    'List items on a Laboratory order',
    itemsView,
    'resource',
  )
  async items(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const result = await this.reads.items(request, path);
    return successResponse(request, itemsView, result);
  }

  @Get('orders/:orderId/specimens')
  @RequireAllPermissions(...permissions.read)
  @documentLaboratoryRead(
    'readLaboratorySpecimens',
    'List the specimen identities for an authorized order',
    specimenView,
    'page',
  )
  async specimens(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: labPage }) query: z.output<typeof labPage>,
  ) {
    const result = await this.reads.specimens(request, path, query);
    return pageResponse(request, specimenView, result);
  }

  @Get('specimens/:specimenId/custody')
  @RequireAllPermissions(...permissions.history)
  @documentLaboratoryRead(
    'readLaboratoryCustody',
    'Read specimen custody evidence',
    custodyView,
    'page',
  )
  async custody(
    @Req() request: Request,
    @Param({ schema: specimenId }) path: z.output<typeof specimenId>,
    @Query({ schema: labPage }) query: z.output<typeof labPage>,
  ) {
    const result = await this.reads.custody(request, path, query);
    return pageResponse(request, custodyView, result);
  }

  @Get('items/:itemId/processing')
  @RequireAllPermissions(...permissions.read)
  @documentLaboratoryRead(
    'readLaboratoryProcessing',
    'Read Laboratory processing and interruption status',
    processingView,
    'page',
  )
  async processing(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Query({ schema: labPage }) query: z.output<typeof labPage>,
  ) {
    const result = await this.reads.processing(request, path, query);
    return pageResponse(request, processingView, result);
  }

  @Get('items/:itemId/results')
  @RequireAllPermissions(...permissions.record)
  @documentLaboratoryRead(
    'readLaboratoryVersions',
    'Read result work and verification history as authorized Laboratory staff',
    versionView,
    'page',
  )
  async versions(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Query({ schema: labPage }) query: z.output<typeof labPage>,
  ) {
    const result = await this.reads.versions(request, path, query);
    return pageResponse(request, versionView, result);
  }

  @Get('orders/:orderId/releases')
  @RequireAllPermissions(...permissions.released)
  @documentLaboratoryRead(
    'readLaboratoryReleases',
    'Read the exact released results available to the assigned care team',
    releasedView,
    'page',
  )
  async releases(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: releasePage }) query: z.output<typeof releasePage>,
  ) {
    const result = await this.reads.releases(request, path, query);
    return pageResponse(request, releasedView, result);
  }

  @Get('orders/:orderId/history')
  @RequireAllPermissions(...permissions.history)
  @documentLaboratoryRead(
    'readLaboratoryHistory',
    'Read Laboratory order event history',
    historyView,
    'page',
  )
  async history(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Query({ schema: labPage }) query: z.output<typeof labPage>,
  ) {
    const result = await this.reads.history(request, path, query);
    return pageResponse(request, historyView, result);
  }
}
