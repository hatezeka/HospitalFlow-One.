import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import {
  ambulancePage,
  ambulanceReadErrors,
  emptyQuery,
  equipmentInspect,
  missionHistory,
  missionKey,
  missionRead,
  shiftKey,
} from '../ambulance-management/ambulance-contracts.js';
import {
  clinicalEvidenceView,
  clinicalRead,
  encounterView,
  handoverRevisionView,
  handoverView,
  locationRead,
  positionView,
  recoveryView,
  sceneView,
  trajectoryQuery,
  trajectorySampleView,
  transportEventView,
  transportView,
} from './transport-contracts.js';
import { AmbulanceTransportReadsService } from './transport-reads.service.js';

@HospitalApiController('ambulances')
export class AmbulanceTransportReadsController {
  constructor(
    @Inject(AmbulanceTransportReadsService)
    private readonly reads: AmbulanceTransportReadsService,
  ) {}

  @Get('missions/:missionId/location')
  @RequireAllPermissions(...locationRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceMissionPosition',
    summary:
      'Read the latest effective position and freshness for an authorized active mission',
    success: { kind: 'resource', schema: positionView },
    errors: ambulanceReadErrors,
  })
  async position(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.position(request, path);
    return successResponse(request, positionView, result);
  }

  @Get('missions/:missionId/trajectory')
  @RequireAllPermissions(...locationRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceMissionTrajectory',
    summary:
      'Read a bounded trajectory within an exact measurement-time window',
    success: {
      kind: 'page',
      schema: trajectorySampleView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async trajectory(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: trajectoryQuery }) query: z.output<typeof trajectoryQuery>,
  ) {
    const result = await this.reads.trajectory(request, path, query);
    return pageResponse(request, trajectorySampleView, result);
  }

  @Get('missions/:missionId/scene')
  @RequireAllPermissions(...locationRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceMissionScene',
    summary: 'Read scene evidence for the authorized active assignment',
    success: { kind: 'resource', schema: sceneView },
    errors: ambulanceReadErrors,
  })
  async scene(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.scene(request, path);
    return successResponse(request, sceneView, result);
  }

  @Get('missions/:missionId/transport')
  @RequireAnyPermission(...missionRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceTransport',
    summary: 'Read operational transport status, destination and custody',
    success: { kind: 'resource', schema: transportView },
    errors: ambulanceReadErrors,
  })
  async summary(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.summary(request, path);
    return successResponse(request, transportView, result);
  }

  @Get('missions/:missionId/transport-history')
  @RequireAllPermissions(...missionHistory)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceTransportEvents',
    summary: 'Read the minimized authorized transport timeline',
    success: {
      kind: 'page',
      schema: transportEventView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async events(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.events(request, path, query);
    return pageResponse(request, transportEventView, result);
  }

  @Get('missions/:missionId/patient-encounter')
  @RequireAllPermissions(...clinicalRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulancePrehospitalEncounter',
    summary: 'Read the exact patient association as authorized clinical crew',
    success: { kind: 'resource', schema: encounterView },
    errors: ambulanceReadErrors,
  })
  async encounter(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.encounter(request, path);
    return successResponse(request, encounterView, result);
  }

  @Get('missions/:missionId/prehospital-evidence')
  @RequireAllPermissions(...clinicalRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulancePrehospitalEvidence',
    summary: 'Read attributed, versioned prehospital evidence metadata',
    success: {
      kind: 'page',
      schema: clinicalEvidenceView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async evidence(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.evidence(request, path, query);
    return pageResponse(request, clinicalEvidenceView, result);
  }

  @Get('missions/:missionId/handover')
  @RequireAllPermissions(...clinicalRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceTransportHandover',
    summary: 'Read sender-side handover and current clarification status',
    success: { kind: 'resource', schema: handoverView },
    errors: ambulanceReadErrors,
  })
  async handover(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.handover(request, path);
    return successResponse(request, handoverView, result);
  }

  @Get('missions/:missionId/handover/revisions')
  @RequireAllPermissions(...clinicalRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceTransportHandoverRevisions',
    summary:
      'Read revisions under the active destination-specific sharing grant',
    success: {
      kind: 'page',
      schema: handoverRevisionView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async handoverRevisions(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.handoverRevisions(request, path, query);
    return pageResponse(request, handoverRevisionView, result);
  }

  @Get('shifts/:shiftId/recovery')
  @RequireAllPermissions(...equipmentInspect)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceRecovery',
    summary:
      'Read post-mission recovery and inspection evidence for the assigned shift',
    success: { kind: 'resource', schema: recoveryView },
    errors: ambulanceReadErrors,
  })
  async recovery(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.recovery(request, path);
    return successResponse(request, recoveryView, result);
  }
}
