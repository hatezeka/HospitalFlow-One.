import {
  Body,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { successResponse } from '../../http/response-dto.js';
import {
  ambulanceCommandErrors,
  ambulanceResult,
  emptyQuery,
} from '../ambulance-management/ambulance-contracts.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { versionBody } from '../workflow/workflow-contracts.js';
import {
  dispatchPath,
  assignBody,
  cancelBody,
  caseClose,
  caseCoordinationBody,
  caseCreate,
  caseKey,
  caseManage,
  caseMissionKey,
  classificationBody,
  classify,
  closeBody,
  communicate,
  grantKey,
  linkBody,
  locationBody,
  locationVerify,
  messageBody,
  messageKey,
  missionAssign,
  offerBody,
  reassignBody,
  registerCaseBody,
  sharingManage,
  sharingRevoke,
  supportBody,
  supportManage,
} from './dispatch-contracts.js';
import { EmergencyDispatchCommandsService } from './dispatch-commands.service.js';

@HospitalApiController('emergency-dispatch')
export class EmergencyDispatchCommandsController {
  constructor(
    @Inject(EmergencyDispatchCommandsService)
    private readonly commands: EmergencyDispatchCommandsService,
  ) {}

  @Post('cases')
  @RequireAllPermissions(...caseCreate)
  @DocumentHttpOperation({
    operationId: 'registerEmergencyDispatchCase',
    summary: 'Register an emergency report with unknown patient identity',
    idempotencyKey: true,
    success: { kind: 'created', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async register(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body({ schema: registerCaseBody }) body: z.output<typeof registerCaseBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.register(
      request,
      body,
      requireIdempotencyKey(request),
    );
    response.location(dispatchPath + '/cases/' + id);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/locations')
  @HttpCode(200)
  @RequireAllPermissions(...locationVerify)
  @DocumentHttpOperation({
    operationId: 'recordEmergencyDispatchLocation',
    summary: 'Record an incident location revision and its provenance',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async recordLocation(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Body({ schema: locationBody }) body: z.output<typeof locationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.recordLocation(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Patch('cases/:caseId/coordination')
  @HttpCode(200)
  @RequireAllPermissions(...caseManage)
  @DocumentHttpOperation({
    operationId: 'coordinateEmergencyDispatchCase',
    summary: 'Set operational priority and the authorized emergency classifier',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async coordinate(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Body({ schema: caseCoordinationBody })
    body: z.output<typeof caseCoordinationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.coordinate(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/classifications')
  @HttpCode(200)
  @RequireAllPermissions(...classify)
  @DocumentHttpOperation({
    operationId: 'recordEmergencyDispatchClassification',
    summary:
      'Record a human assessment attestation by the designated emergency doctor',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async recordClassification(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Body({ schema: classificationBody })
    body: z.output<typeof classificationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.recordClassification(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions')
  @RequireAllPermissions(...missionAssign)
  @DocumentHttpOperation({
    operationId: 'assignEmergencyDispatchMission',
    summary: 'Create an emergency mission and reserve an eligible active shift',
    idempotencyKey: true,
    success: { kind: 'created', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async assign(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Body({ schema: assignBody }) body: z.output<typeof assignBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.assign(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    response.location(
      dispatchPath + '/cases/' + path.caseId + '/missions/' + id,
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/link')
  @HttpCode(200)
  @RequireAllPermissions(...missionAssign)
  @DocumentHttpOperation({
    operationId: 'linkEmergencyDispatchMission',
    summary: 'Attach an authorized existing mission to the emergency case',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async link(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Body({ schema: linkBody }) body: z.output<typeof linkBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.link(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/:missionId/reassign')
  @HttpCode(200)
  @RequireAllPermissions(...missionAssign)
  @DocumentHttpOperation({
    operationId: 'reassignEmergencyDispatchMission',
    summary:
      'Reallocate an eligible mission while preserving assignment history',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async reassign(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Body({ schema: reassignBody }) body: z.output<typeof reassignBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.reassign(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/:missionId/cancel')
  @HttpCode(200)
  @RequireAllPermissions(...missionAssign)
  @DocumentHttpOperation({
    operationId: 'cancelEmergencyDispatchMission',
    summary:
      'Cancel an emergency mission only while its native lifecycle permits cancellation',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async cancel(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Body({ schema: cancelBody }) body: z.output<typeof cancelBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.cancel(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/:missionId/support')
  @HttpCode(200)
  @RequireAllPermissions(...supportManage)
  @DocumentHttpOperation({
    operationId: 'coordinateEmergencyDispatchSupport',
    summary: 'Request or resolve support on the linked emergency mission',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async coordinateSupport(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Body({ schema: supportBody }) body: z.output<typeof supportBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.coordinateSupport(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/:missionId/sharing')
  @HttpCode(200)
  @RequireAllPermissions(...sharingManage)
  @DocumentHttpOperation({
    operationId: 'offerEmergencyDispatchSharing',
    summary: 'Create a scoped grant for the current authorized destination',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async offer(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Body({ schema: offerBody }) body: z.output<typeof offerBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.offer(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/:missionId/sharing/:grantId/revoke')
  @HttpCode(200)
  @RequireAllPermissions(...sharingRevoke)
  @DocumentHttpOperation({
    operationId: 'revokeEmergencyDispatchSharing',
    summary: 'Revoke the exact sender-side sharing grant',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async revoke(
    @Req() request: Request,
    @Param({ schema: grantKey }) path: z.output<typeof grantKey>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.revoke(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/close')
  @HttpCode(200)
  @RequireAllPermissions(...caseClose)
  @DocumentHttpOperation({
    operationId: 'closeEmergencyDispatchCase',
    summary:
      'Close or withdraw the report after all mandatory obligations are resolved',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async close(
    @Req() request: Request,
    @Param({ schema: caseKey }) path: z.output<typeof caseKey>,
    @Body({ schema: closeBody }) body: z.output<typeof closeBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.close(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/:missionId/messages')
  @HttpCode(200)
  @RequireAllPermissions(...communicate)
  @DocumentHttpOperation({
    operationId: 'sendEmergencyDispatchMessage',
    summary:
      'Send a structured message between the dispatcher and current ambulance crew',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async sendMessage(
    @Req() request: Request,
    @Param({ schema: caseMissionKey }) path: z.output<typeof caseMissionKey>,
    @Body({ schema: messageBody }) body: z.output<typeof messageBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.sendMessage(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:caseId/missions/:missionId/messages/:messageId/acknowledge')
  @HttpCode(200)
  @RequireAllPermissions(...communicate)
  @DocumentHttpOperation({
    operationId: 'acknowledgeEmergencyDispatchMessage',
    summary:
      'Acknowledge a message as its authorized dispatch or crew audience',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async acknowledge(
    @Req() request: Request,
    @Param({ schema: messageKey }) path: z.output<typeof messageKey>,
    @Body({ schema: emptyQuery }) _body: z.output<typeof emptyQuery>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.acknowledge(
      request,
      path,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }
}
