import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import {
  ambulanceReadErrors,
  emptyQuery,
} from '../ambulance-management/ambulance-contracts.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import {
  assign,
  assignmentView,
  destinationReservationView,
  destinationView,
  equipmentRead,
  equipmentView,
  eventView,
  history,
  modeRead,
  modesView,
  planView,
  read,
  requestPath,
  requestQuery,
  requestView,
  transportPage,
  workerView,
} from './internal-transport-contracts.js';
import { InternalTransportReadsService } from './internal-transport-reads.service.js';

@HospitalApiController('internal-transport')
export class InternalTransportReadsController {
  constructor(
    @Inject(InternalTransportReadsService)
    private readonly reads: InternalTransportReadsService,
  ) {}

  @Get('requests')
  @RequireAllPermissions(...read)
  @DocumentHttpOperation({
    operationId: 'listInternalTransportRequests',
    summary: 'List authorized transport requests or the current worker inbox',
    success: { kind: 'page', schema: requestView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async requests(
    @Req() request: Request,
    @Query({ schema: requestQuery }) query: z.output<typeof requestQuery>,
  ) {
    const result = await this.reads.requests(request, query);
    return pageResponse(request, requestView, result);
  }

  @Get('requests/:requestId')
  @RequireAllPermissions(...read)
  @DocumentHttpOperation({
    operationId: 'getInternalTransportRequest',
    summary:
      'Get the current transport, plan, custody and role-scoped patient reference',
    success: { kind: 'resource', schema: requestView },
    errors: ambulanceReadErrors,
  })
  async request(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.request(request, path);
    return successResponse(request, requestView, result);
  }

  @Get('requests/:requestId/destination/reservation')
  @RequireAllPermissions(...read)
  @DocumentHttpOperation({
    operationId: 'getInternalTransportDestinationReservation',
    summary:
      'Read the destination bed reservation for the effective transport plan',
    success: { kind: 'resource', schema: destinationReservationView },
    errors: ambulanceReadErrors,
  })
  async destinationReservation(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.destinationReservation(request, path);
    return successResponse(request, destinationReservationView, result);
  }

  @Get('requests/:requestId/destination')
  @RequireAllPermissions(...read)
  @DocumentHttpOperation({
    operationId: 'getInternalTransportDestination',
    summary:
      'Read the current topology, occupancy, Emergency hold and latest Hygiene evaluation',
    success: { kind: 'resource', schema: destinationView },
    errors: ambulanceReadErrors,
  })
  async destination(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.destination(request, path);
    return successResponse(request, destinationView, result);
  }

  @Get('requests/:requestId/workers')
  @RequireAllPermissions(...assign)
  @DocumentHttpOperation({
    operationId: 'listInternalTransportWorkers',
    summary: 'List currently eligible workers in the pickup department',
    success: { kind: 'page', schema: workerView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async workers(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: transportPage }) query: z.output<typeof transportPage>,
  ) {
    const result = await this.reads.workers(request, path, query);
    return pageResponse(request, workerView, result);
  }

  @Get('equipment')
  @RequireAllPermissions(...equipmentRead)
  @DocumentHttpOperation({
    operationId: 'listInternalTransportEquipment',
    summary:
      'List canonical equipment eligibility and outstanding reservations',
    success: { kind: 'page', schema: equipmentView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async equipment(
    @Req() request: Request,
    @Query({ schema: transportPage }) query: z.output<typeof transportPage>,
  ) {
    const result = await this.reads.equipment(request, query);
    return pageResponse(request, equipmentView, result);
  }

  @Get('modes')
  @RequireAnyPermission(...modeRead)
  @DocumentHttpOperation({
    operationId: 'listInternalTransportModes',
    summary: 'Read the bounded operational transport mode catalog',
    success: { kind: 'resource', schema: modesView },
    errors: ambulanceReadErrors,
  })
  async modes(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.modes(request);
    return successResponse(request, modesView, result);
  }

  @Get('requests/:requestId/history')
  @RequireAllPermissions(...history)
  @DocumentHttpOperation({
    operationId: 'listInternalTransportEvents',
    summary: 'Read bounded transport-specific workflow events',
    success: { kind: 'page', schema: eventView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async history(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: transportPage }) query: z.output<typeof transportPage>,
  ) {
    const result = await this.reads.history(request, path, query);
    return pageResponse(request, eventView, result);
  }

  @Get('requests/:requestId/plans')
  @RequireAllPermissions(...history)
  @DocumentHttpOperation({
    operationId: 'listInternalTransportPlans',
    summary: 'Read immutable revisions of the transport plan',
    success: { kind: 'page', schema: planView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async plans(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: transportPage }) query: z.output<typeof transportPage>,
  ) {
    const result = await this.reads.plans(request, path, query);
    return pageResponse(request, planView, result);
  }

  @Get('requests/:requestId/assignments')
  @RequireAllPermissions(...history)
  @DocumentHttpOperation({
    operationId: 'listInternalTransportAssignments',
    summary: 'Read the authorized assignment history of this transport',
    success: { kind: 'page', schema: assignmentView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async assignments(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: transportPage }) query: z.output<typeof transportPage>,
  ) {
    const result = await this.reads.assignments(request, path, query);
    return pageResponse(request, assignmentView, result);
  }
}
