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
  checklistView,
  crewKey,
  crewManage,
  crewMemberView,
  crewMembersPage,
  crewOperate,
  crewRead,
  crewView,
  emptyQuery,
  equipmentInspect,
  eventView,
  fleetRead,
  fleetTypeView,
  inspectionItemView,
  inspectionKey,
  inspectionView,
  missionHistory,
  missionKey,
  missionRead,
  missionView,
  missionsPage,
  personnelPage,
  personnelView,
  shiftKey,
  shiftView,
  shiftsPage,
  typesPage,
  vehicleKey,
  vehicleView,
  vehiclesPage,
} from './ambulance-contracts.js';
import { AmbulanceReadsService } from './ambulance-reads.service.js';

@HospitalApiController('ambulances')
export class AmbulanceReadsController {
  constructor(
    @Inject(AmbulanceReadsService)
    private readonly reads: AmbulanceReadsService,
  ) {}

  @Get('fleet-types')
  @RequireAllPermissions(...fleetRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceFleetTypes',
    summary: 'List hospital ambulance fleet types',
    success: { kind: 'page', schema: fleetTypeView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async fleetTypes(
    @Req() request: Request,
    @Query({ schema: typesPage }) query: z.output<typeof typesPage>,
  ) {
    const result = await this.reads.fleetTypes(request, query);
    return pageResponse(request, fleetTypeView, result);
  }

  @Get('vehicles')
  @RequireAllPermissions(...fleetRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceVehicles',
    summary: 'List the authorized hospital fleet and actual availability',
    success: { kind: 'page', schema: vehicleView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async vehicles(
    @Req() request: Request,
    @Query({ schema: vehiclesPage }) query: z.output<typeof vehiclesPage>,
  ) {
    const result = await this.reads.vehicles(request, query);
    return pageResponse(request, vehicleView, result);
  }

  @Get('vehicles/:vehicleId')
  @RequireAllPermissions(...fleetRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceVehicle',
    summary: 'Read vehicle details and current operational availability',
    success: { kind: 'resource', schema: vehicleView },
    errors: ambulanceReadErrors,
  })
  async vehicle(
    @Req() request: Request,
    @Param({ schema: vehicleKey }) path: z.output<typeof vehicleKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.vehicle(request, path);
    return successResponse(request, vehicleView, result);
  }

  @Get('vehicles/:vehicleId/history')
  @RequireAllPermissions(...fleetRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceVehicleHistory',
    summary: 'List authorized operational vehicle events',
    success: { kind: 'page', schema: eventView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async vehicleHistory(
    @Req() request: Request,
    @Param({ schema: vehicleKey }) path: z.output<typeof vehicleKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.vehicleHistory(request, path, query);
    return pageResponse(request, eventView, result);
  }

  @Get('personnel/me')
  @RequireAllPermissions(...crewOperate)
  @DocumentHttpOperation({
    operationId: 'getOwnAmbulancePersonnel',
    summary:
      "Read the caller's eligible ambulance duties and current assignments",
    success: { kind: 'resource', schema: personnelView },
    errors: ambulanceReadErrors,
  })
  async ownPersonnel(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.ownPersonnel(request);
    return successResponse(request, personnelView, result);
  }

  @Get('personnel')
  @RequireAllPermissions(...crewManage)
  @DocumentHttpOperation({
    operationId: 'listEligibleAmbulancePersonnel',
    summary: 'List eligible personnel and current crew and shift allocations',
    success: { kind: 'page', schema: personnelView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async personnel(
    @Req() request: Request,
    @Query({ schema: personnelPage }) query: z.output<typeof personnelPage>,
  ) {
    const result = await this.reads.personnel(request, query);
    return pageResponse(request, personnelView, result);
  }

  @Get('crews')
  @RequireAnyPermission(...crewRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceCrews',
    summary: 'List permitted ambulance crews and operational eligibility',
    success: { kind: 'page', schema: crewView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async crews(
    @Req() request: Request,
    @Query({ schema: typesPage }) query: z.output<typeof typesPage>,
  ) {
    const result = await this.reads.crews(request, query);
    return pageResponse(request, crewView, result);
  }

  @Get('crews/:crewId/members')
  @RequireAnyPermission(...crewRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceCrewMembers',
    summary: 'List current or authorized historical crew memberships',
    success: { kind: 'page', schema: crewMemberView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async crewMembers(
    @Req() request: Request,
    @Param({ schema: crewKey }) path: z.output<typeof crewKey>,
    @Query({ schema: crewMembersPage }) query: z.output<typeof crewMembersPage>,
  ) {
    const result = await this.reads.crewMembers(request, path, query);
    return pageResponse(request, crewMemberView, result);
  }

  @Get('shifts')
  @RequireAllPermissions(...fleetRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceShifts',
    summary: 'List current or historical shifts with hospital timezone',
    success: { kind: 'page', schema: shiftView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async shifts(
    @Req() request: Request,
    @Query({ schema: shiftsPage }) query: z.output<typeof shiftsPage>,
  ) {
    const result = await this.reads.shifts(request, query);
    return pageResponse(request, shiftView, result);
  }

  @Get('shifts/:shiftId')
  @RequireAllPermissions(...fleetRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceShift',
    summary: 'Read the assigned vehicle and crew for an authorized shift',
    success: { kind: 'resource', schema: shiftView },
    errors: ambulanceReadErrors,
  })
  async shift(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.shift(request, path);
    return successResponse(request, shiftView, result);
  }

  @Get('shifts/:shiftId/checklist')
  @RequireAllPermissions(...equipmentInspect)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceReadinessChecklist',
    summary: "List equipment requirements for the caller's active shift",
    success: { kind: 'page', schema: checklistView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async checklist(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.checklist(request, path, query);
    return pageResponse(request, checklistView, result);
  }

  @Get('shifts/:shiftId/inspections')
  @RequireAllPermissions(...equipmentInspect)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceInspections',
    summary:
      'List authorized inspections with cleaning and restocking attestations',
    success: { kind: 'page', schema: inspectionView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async inspections(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.inspections(request, path, query);
    return pageResponse(request, inspectionView, result);
  }

  @Get('shifts/:shiftId/inspections/:inspectionId/items')
  @RequireAllPermissions(...equipmentInspect)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceInspectionItems',
    summary: 'List the authorized results of a recorded inspection',
    success: {
      kind: 'page',
      schema: inspectionItemView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ambulanceReadErrors,
  })
  async inspectionItems(
    @Req() request: Request,
    @Param({ schema: inspectionKey }) path: z.output<typeof inspectionKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.inspectionItems(request, path, query);
    return pageResponse(request, inspectionItemView, result);
  }

  @Get('missions')
  @RequireAnyPermission(...missionRead)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceMissions',
    summary: 'List authorized missions and current assignment context',
    success: { kind: 'page', schema: missionView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async missions(
    @Req() request: Request,
    @Query({ schema: missionsPage }) query: z.output<typeof missionsPage>,
  ) {
    const result = await this.reads.missions(request, query);
    return pageResponse(request, missionView, result);
  }

  @Get('missions/:missionId')
  @RequireAnyPermission(...missionRead)
  @DocumentHttpOperation({
    operationId: 'getAmbulanceMission',
    summary: 'Read an authorized mission and its current assignment',
    success: { kind: 'resource', schema: missionView },
    errors: ambulanceReadErrors,
  })
  async mission(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.mission(request, path);
    return successResponse(request, missionView, result);
  }

  @Get('missions/:missionId/history')
  @RequireAllPermissions(...missionHistory)
  @DocumentHttpOperation({
    operationId: 'listAmbulanceMissionHistory',
    summary:
      'List authorized initial mission events without clinical, location or actor details',
    success: { kind: 'page', schema: eventView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async missionHistory(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Query({ schema: ambulancePage }) query: z.output<typeof ambulancePage>,
  ) {
    const result = await this.reads.missionHistory(request, path, query);
    return pageResponse(request, eventView, result);
  }
}
