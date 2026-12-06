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
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  auditRead,
  availabilityView,
  availableQuery,
  caseKey,
  caseMissionKey,
  casePage,
  caseRead,
  caseView,
  communicate,
  dispatchEventView,
  dispatchLocationRead,
  dispatchMissionView,
  dispatchPage,
  grantView,
  locationView,
  messagesQuery,
  messagesView,
  missionRead,
  resourceRead,
  sharingRead,
} from './dispatch-contracts.js';
import {
  positionView,
  trajectoryQuery,
  trajectorySampleView,
  transportView,
} from '../ambulance-transport/transport-contracts.js';
import { EmergencyDispatchReadsService } from './dispatch-reads.service.js';

@HospitalApiController('emergency-dispatch')
export class EmergencyDispatchReadsController {
  constructor(
    @Inject(EmergencyDispatchReadsService)
    private readonly reads: EmergencyDispatchReadsService,
  ) {}

  @Get('cases')
  @RequireAllPermissions(...caseRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyDispatchCases',
    summary: "List the authorized dispatcher's emergency cases",
    success: { kind: 'page', schema: caseView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async cases(
    @Req() request: Request,
    @Query({ schema: casePage }) query: z.output<typeof casePage>,
  ) {
    const result = await this.reads.cases(request, query);
    return pageResponse(request, caseView, result);
  }

  @Get('cases/:caseId')
  @RequireAllPermissions(...caseRead)
  @DocumentHttpOperation({
    operationId: 'getEmergencyDispatchCase',
    summary: 'Read the authorized emergency case and latest human attestation',
    success: { kind: 'resource', schema: caseView },
    errors: ambulanceReadErrors,
  })
  async caseDetails(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.caseDetails(request, path);
    return successResponse(request, caseView, result);
  }

  @Get('cases/:caseId/locations')
  @RequireAllPermissions(...caseRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyDispatchLocations',
    summary: 'Read a bounded page of attributed incident location revisions',
    success: { kind: 'page', schema: locationView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async locations(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Query({ schema: dispatchPage }) query: z.output<typeof dispatchPage>,
  ) {
    const result = await this.reads.locations(request, path, query);
    return pageResponse(request, locationView, result);
  }

  @Get('cases/:caseId/missions')
  @RequireAllPermissions(...missionRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyDispatchMissions',
    summary:
      'Read the current allocation and progress of linked emergency missions',
    success: {
      kind: 'page',
      schema: dispatchMissionView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async missions(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Query({ schema: dispatchPage }) query: z.output<typeof dispatchPage>,
  ) {
    const result = await this.reads.missions(request, path, query);
    return pageResponse(request, dispatchMissionView, result);
  }

  @Get('cases/:caseId/history')
  @RequireAllPermissions(...auditRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyDispatchHistory',
    summary: 'Read the minimized case and mission dispatch timeline',
    success: {
      kind: 'page',
      schema: dispatchEventView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async history(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Query({ schema: dispatchPage }) query: z.output<typeof dispatchPage>,
  ) {
    const result = await this.reads.history(request, path, query);
    return pageResponse(request, dispatchEventView, result);
  }

  @Get('available-ambulances')
  @RequireAllPermissions(...resourceRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyDispatchAmbulances',
    summary: 'Read a bounded snapshot of eligible ambulances and active shifts',
    success: { kind: 'resource', schema: availabilityView },
    errors: ambulanceReadErrors,
  })
  async availability(
    @Req() request: Request,
    @Query({ schema: availableQuery }) query: z.output<typeof availableQuery>,
  ) {
    const result = await this.reads.availability(request, query);
    return successResponse(request, availabilityView, result);
  }

  @Get('cases/:caseId/missions/:missionId')
  @RequireAllPermissions(...missionRead)
  @DocumentHttpOperation({
    operationId: 'getEmergencyDispatchMission',
    summary:
      'Read linked mission progress, current destination, ETA and custody state',
    success: { kind: 'resource', schema: transportView },
    errors: ambulanceReadErrors,
  })
  async mission(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.mission(request, path);
    return successResponse(request, transportView, result);
  }

  @Get('cases/:caseId/missions/:missionId/location')
  @RequireAllPermissions(...dispatchLocationRead)
  @DocumentHttpOperation({
    operationId: 'getEmergencyDispatchPosition',
    summary:
      'Read the current effective position of the authorized active mission',
    success: { kind: 'resource', schema: positionView },
    errors: ambulanceReadErrors,
  })
  async position(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.position(request, path);
    return successResponse(request, positionView, result);
  }

  @Get('cases/:caseId/missions/:missionId/trajectory')
  @RequireAllPermissions(...dispatchLocationRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyDispatchTrajectory',
    summary: 'Read active mission observations in a bounded measurement window',
    success: {
      kind: 'page',
      schema: trajectorySampleView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async trajectory(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Query({ schema: trajectoryQuery }) query: z.output<typeof trajectoryQuery>,
  ) {
    const result = await this.reads.trajectory(request, path, query);
    return pageResponse(request, trajectorySampleView, result);
  }

  @Get('cases/:caseId/missions/:missionId/sharing')
  @RequireAllPermissions(...sharingRead)
  @DocumentHttpOperation({
    operationId: 'getEmergencyDispatchGrant',
    summary:
      'Read sender-side sharing state for the current mission destination',
    success: { kind: 'resource', schema: grantView },
    errors: ambulanceReadErrors,
  })
  async grant(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.grant(request, path);
    return successResponse(request, grantView, result);
  }

  @Get('cases/:caseId/missions/:missionId/messages')
  @RequireAllPermissions(...communicate)
  @DocumentHttpOperation({
    operationId: 'listEmergencyDispatchMessages',
    summary: 'Read a bounded dispatch and crew message snapshot',
    success: { kind: 'resource', schema: messagesView },
    errors: ambulanceReadErrors,
  })
  async messages(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Query({ schema: messagesQuery }) query: z.output<typeof messagesQuery>,
  ) {
    const result = await this.reads.messages(request, path, query);
    return successResponse(request, messagesView, result);
  }
}
