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
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { AmbulanceCommandsService } from './ambulance-commands.service.js';
import {
  activateShiftBody,
  ambulanceCommandErrors,
  ambulanceResult,
  ambulanceVersion,
  availabilityBody,
  availabilityManage,
  cancelMissionBody,
  createMissionBody,
  createRequirementBody,
  crewKey,
  crewManage,
  crewMembershipBody,
  declineMissionBody,
  emptyBody,
  emptyQuery,
  equipmentInspect,
  fleetManage,
  inspectionBody,
  maintenanceBody,
  missionAssign,
  missionExecute,
  missionKey,
  missionRespond,
  readinessConfirm,
  reassignMissionBody,
  registerCatalogBody,
  registerVehicleBody,
  shiftKey,
  shiftManage,
  typeKey,
  vehicleKey,
} from './ambulance-contracts.js';

@HospitalApiController('ambulances')
export class AmbulanceCommandsController {
  constructor(
    @Inject(AmbulanceCommandsService)
    private readonly commands: AmbulanceCommandsService,
  ) {}

  @Post('fleet-types')
  @HttpCode(200)
  @RequireAllPermissions(...fleetManage)
  @DocumentHttpOperation({
    operationId: 'createAmbulanceFleetType',
    summary: 'Register a type in the native ambulance fleet catalog',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async createFleetType(
    @Req() request: Request,
    @Body({ schema: registerCatalogBody })
    body: z.output<typeof registerCatalogBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.createFleetType(request, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('fleet-types/:typeId/requirements')
  @HttpCode(200)
  @RequireAllPermissions(...fleetManage)
  @DocumentHttpOperation({
    operationId: 'createAmbulanceEquipmentRequirement',
    summary: 'Add an equipment requirement to an authorized fleet type',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async createRequirement(
    @Req() request: Request,
    @Param({ schema: typeKey }) path: z.output<typeof typeKey>,
    @Body({ schema: createRequirementBody })
    body: z.output<typeof createRequirementBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.createRequirement(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('vehicles')
  @HttpCode(200)
  @RequireAllPermissions(...fleetManage)
  @DocumentHttpOperation({
    operationId: 'registerAmbulanceVehicle',
    summary: 'Register a new off-duty ambulance',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async registerVehicle(
    @Req() request: Request,
    @Body({ schema: registerVehicleBody })
    body: z.output<typeof registerVehicleBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.registerVehicle(request, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('vehicles/:vehicleId/maintenance')
  @HttpCode(200)
  @RequireAllPermissions(...fleetManage)
  @DocumentHttpOperation({
    operationId: 'setAmbulanceMaintenanceState',
    summary: 'Enter or leave vehicle maintenance while off duty',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async maintenance(
    @Req() request: Request,
    @Param({ schema: vehicleKey }) path: z.output<typeof vehicleKey>,
    @Body({ schema: maintenanceBody }) body: z.output<typeof maintenanceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.maintenance(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('vehicles/:vehicleId/operational-restriction')
  @HttpCode(200)
  @RequireAllPermissions(...availabilityManage)
  @DocumentHttpOperation({
    operationId: 'setAmbulanceOperationalRestriction',
    summary: 'Restrict an active vehicle or require a fresh inspection',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async restriction(
    @Req() request: Request,
    @Param({ schema: vehicleKey }) path: z.output<typeof vehicleKey>,
    @Body({ schema: availabilityBody }) body: z.output<typeof availabilityBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.restriction(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('vehicles/:vehicleId/retire')
  @HttpCode(200)
  @RequireAllPermissions(...fleetManage)
  @DocumentHttpOperation({
    operationId: 'retireAmbulanceVehicle',
    summary: 'Retire an off-duty ambulance while retaining its history',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async retireVehicle(
    @Req() request: Request,
    @Param({ schema: vehicleKey }) path: z.output<typeof vehicleKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.retireVehicle(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('crews')
  @HttpCode(200)
  @RequireAllPermissions(...crewManage)
  @DocumentHttpOperation({
    operationId: 'registerAmbulanceCrew',
    summary: 'Create a crew using existing ambulance crew records',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async registerCrew(
    @Req() request: Request,
    @Body({ schema: registerCatalogBody })
    body: z.output<typeof registerCatalogBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.registerCrew(request, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('crews/:crewId/members')
  @HttpCode(200)
  @RequireAllPermissions(...crewManage)
  @DocumentHttpOperation({
    operationId: 'changeAmbulanceCrewMembership',
    summary:
      'Assign eligible personnel or end membership outside active shifts',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async changeMembership(
    @Req() request: Request,
    @Param({ schema: crewKey }) path: z.output<typeof crewKey>,
    @Body({ schema: crewMembershipBody })
    body: z.output<typeof crewMembershipBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.changeMembership(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('crews/:crewId/retire')
  @HttpCode(200)
  @RequireAllPermissions(...crewManage)
  @DocumentHttpOperation({
    operationId: 'retireAmbulanceCrew',
    summary: 'Retire a crew after ending its active responsibilities',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async retireCrew(
    @Req() request: Request,
    @Param({ schema: crewKey }) path: z.output<typeof crewKey>,
    @Body({ schema: emptyBody }) _body: z.output<typeof emptyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.retireCrew(request, path, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('shifts')
  @HttpCode(200)
  @RequireAllPermissions(...shiftManage)
  @DocumentHttpOperation({
    operationId: 'activateAmbulanceShift',
    summary: 'Create an active shift for an eligible crew and off-duty vehicle',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async activateShift(
    @Req() request: Request,
    @Body({ schema: activateShiftBody })
    body: z.output<typeof activateShiftBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.activateShift(request, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('shifts/:shiftId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...shiftManage)
  @DocumentHttpOperation({
    operationId: 'completeAmbulanceShift',
    summary: 'Close a shift free of mission and recovery obligations',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async completeShift(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.completeShift(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('shifts/:shiftId/inspections')
  @HttpCode(200)
  @RequireAllPermissions(...equipmentInspect)
  @DocumentHttpOperation({
    operationId: 'recordAmbulanceInspection',
    summary: 'Record the equipment checklist and crew hygiene attestations',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async recordInspection(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Body({ schema: inspectionBody }) body: z.output<typeof inspectionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.recordInspection(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('shifts/:shiftId/readiness')
  @HttpCode(200)
  @RequireAllPermissions(...readinessConfirm)
  @DocumentHttpOperation({
    operationId: 'confirmAmbulanceReadiness',
    summary: 'Evaluate prerequisites for initial ambulance readiness',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async confirmReadiness(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.confirmReadiness(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions')
  @HttpCode(200)
  @RequireAllPermissions(...missionAssign)
  @DocumentHttpOperation({
    operationId: 'createAmbulanceMission',
    summary:
      'Create a standalone mission and reserve an eligible shift and vehicle',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async createMission(
    @Req() request: Request,
    @Body({ schema: createMissionBody })
    body: z.output<typeof createMissionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.createMission(request, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/reassign')
  @HttpCode(200)
  @RequireAllPermissions(...missionAssign)
  @DocumentHttpOperation({
    operationId: 'reassignAmbulanceMission',
    summary:
      'Replace the reservation of a standalone mission before acceptance',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async reassignMission(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: reassignMissionBody })
    body: z.output<typeof reassignMissionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.reassignMission(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/accept')
  @HttpCode(200)
  @RequireAllPermissions(...missionRespond)
  @DocumentHttpOperation({
    operationId: 'acceptAmbulanceMission',
    summary: 'Accept the current reservation as its authorized crew lead',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async acceptMission(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.acceptMission(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/decline')
  @HttpCode(200)
  @RequireAllPermissions(...missionRespond)
  @DocumentHttpOperation({
    operationId: 'declineAmbulanceMission',
    summary:
      'Decline a mission as its authorized crew lead and release the reservation',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async declineMission(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: declineMissionBody })
    body: z.output<typeof declineMissionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.declineMission(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/depart')
  @HttpCode(200)
  @RequireAllPermissions(...missionExecute)
  @DocumentHttpOperation({
    operationId: 'departOnAmbulanceMission',
    summary: 'Start the assigned mission by departing for the scene',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async departMission(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.departMission(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/cancel')
  @HttpCode(200)
  @RequireAllPermissions(...missionAssign)
  @DocumentHttpOperation({
    operationId: 'cancelAmbulanceMission',
    summary: 'Cancel an eligible standalone mission under its dispatch owner',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async cancelMission(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: cancelMissionBody })
    body: z.output<typeof cancelMissionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.cancelMission(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }
}
