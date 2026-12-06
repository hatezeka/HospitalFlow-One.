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
import {
  ambulanceCommandErrors,
  ambulanceResult,
  emptyQuery,
} from '../ambulance-management/ambulance-contracts.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { versionBody } from '../workflow/workflow-contracts.js';
import {
  alertBody,
  arrivalBody,
  assignPreparationBody,
  assignSpecialistBody,
  assignTeamBody,
  availabilityBody,
  communicate,
  configure,
  configureMemberBody,
  configurePreparationBody,
  configureTeamBody,
  configureUnitBody,
  confirmArrival,
  confirmReadiness,
  incomingAcknowledge,
  incomingPath,
  messagePath,
  offerResponseBody,
  preparationPath,
  preparationResultBody,
  releaseBody,
  reportPath,
  requestSpecialistBody,
  reserveRoomBody,
  roomReserve,
  sendMessageBody,
  specialistManage,
  specialistPath,
  specialistRespond,
  specialistResponseBody,
  teamAcknowledge,
  teamAssign,
  teamPath,
} from './team-contracts.js';
import { EmergencyTeamCommandsService } from './team-commands.service.js';

@HospitalApiController('emergency-team')
export class EmergencyTeamCommandsController {
  constructor(
    @Inject(EmergencyTeamCommandsService)
    private readonly commands: EmergencyTeamCommandsService,
  ) {}

  @Post('unit')
  @HttpCode(200)
  @RequireAllPermissions(...configure)
  @DocumentHttpOperation({
    operationId: 'configureEmergencyReceivingUnit',
    summary: 'Configure the receiving department for Emergency operations',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async configureUnit(
    @Req() request: Request,
    @Body({ schema: configureUnitBody })
    body: z.output<typeof configureUnitBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.configureUnit(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('teams')
  @HttpCode(200)
  @RequireAllPermissions(...configure)
  @DocumentHttpOperation({
    operationId: 'configureEmergencyReceivingTeam',
    summary:
      'Create an Emergency team roster in the configured receiving department',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async configureTeam(
    @Req() request: Request,
    @Body({ schema: configureTeamBody })
    body: z.output<typeof configureTeamBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.configureTeam(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('teams/:teamId/members')
  @HttpCode(200)
  @RequireAllPermissions(...configure)
  @DocumentHttpOperation({
    operationId: 'configureEmergencyReceivingTeamMember',
    summary:
      'Add or remove an eligible roster member under the administrative configuration contract',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async configureMember(
    @Req() request: Request,
    @Param({ schema: teamPath }) path: z.output<typeof teamPath>,
    @Body({ schema: configureMemberBody })
    body: z.output<typeof configureMemberBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.configureMember(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('availability')
  @HttpCode(200)
  @RequireAllPermissions(...teamAcknowledge)
  @DocumentHttpOperation({
    operationId: 'declareEmergencyReceivingAvailability',
    summary:
      'Record a short-lived availability declaration for the current receiver',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async availability(
    @Req() request: Request,
    @Body({ schema: availabilityBody }) body: z.output<typeof availabilityBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.availability(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/offer-response')
  @HttpCode(200)
  @RequireAllPermissions(...incomingAcknowledge)
  @DocumentHttpOperation({
    operationId: 'respondToEmergencyReceivingOffer',
    summary:
      'Acknowledge or decline the current destination-specific operational offer',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async offerResponse(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: offerResponseBody })
    body: z.output<typeof offerResponseBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.offerResponse(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/team-assignments')
  @HttpCode(200)
  @RequireAllPermissions(...teamAssign)
  @DocumentHttpOperation({
    operationId: 'assignEmergencyReceivingTeam',
    summary:
      'Allocate or replace the team and eligible staff for the current incoming case',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async assignTeam(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: assignTeamBody }) body: z.output<typeof assignTeamBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.assignTeam(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/team-acknowledgements')
  @HttpCode(200)
  @RequireAllPermissions(...teamAcknowledge)
  @DocumentHttpOperation({
    operationId: 'acknowledgeEmergencyReceivingAssignment',
    summary: 'Acknowledge the current individual Emergency team assignment',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async ackTeam(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.ackTeam(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/room-reservations')
  @HttpCode(200)
  @RequireAllPermissions(...roomReserve)
  @DocumentHttpOperation({
    operationId: 'reserveEmergencyReceivingRoom',
    summary:
      'Reserve an unoccupied eligible room or explicitly replace the current reservation',
    description:
      'Replacement additionally requires emergency.team.assign. A room reservation never creates Care occupancy.',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async reserveRoom(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: reserveRoomBody }) body: z.output<typeof reserveRoomBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.reserveRoom(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/resource-releases')
  @HttpCode(200)
  @RequireAllPermissions(...teamAssign)
  @DocumentHttpOperation({
    operationId: 'releaseEmergencyReceivingResources',
    summary: 'Release selected resources under the current receiving grant',
    description:
      'Releasing a room additionally requires emergency.room.reserve.',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async releaseResources(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: releaseBody }) body: z.output<typeof releaseBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.releaseResources(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('preparation-definitions')
  @HttpCode(200)
  @RequireAllPermissions(...configure)
  @DocumentHttpOperation({
    operationId: 'configureEmergencyReceivingPreparation',
    summary: 'Register a local preparation obligation for rooms or equipment',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async configurePreparation(
    @Req() request: Request,
    @Body({ schema: configurePreparationBody })
    body: z.output<typeof configurePreparationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.configurePreparation(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/preparations')
  @HttpCode(200)
  @RequireAllPermissions(...teamAssign)
  @DocumentHttpOperation({
    operationId: 'assignEmergencyReceivingPreparation',
    summary:
      'Assign a configured preparation to an eligible current team member',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async assignPreparation(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: assignPreparationBody })
    body: z.output<typeof assignPreparationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.assignPreparation(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/preparations/:preparationId/evidence')
  @HttpCode(200)
  @RequireAllPermissions(...teamAcknowledge)
  @DocumentHttpOperation({
    operationId: 'recordEmergencyReceivingPreparation',
    summary:
      'Record attributed evidence for the current preparation and reservation',
    description:
      'The assigned caller also needs emergency.room.prepare or emergency.equipment.prepare for the stored preparation kind.',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async recordPreparation(
    @Req() request: Request,
    @Param({ schema: preparationPath }) path: z.output<typeof preparationPath>,
    @Body({ schema: preparationResultBody })
    body: z.output<typeof preparationResultBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.recordPreparation(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/readiness')
  @HttpCode(200)
  @RequireAllPermissions(...confirmReadiness)
  @DocumentHttpOperation({
    operationId: 'confirmEmergencyReceivingReadiness',
    summary:
      'Attest readiness against the current required staff and preparation evidence',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async confirm(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.confirm(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/arrivals')
  @HttpCode(200)
  @RequireAllPermissions(...confirmArrival)
  @DocumentHttpOperation({
    operationId: 'observeEmergencyReceivingArrival',
    summary: 'Record an attributable observation of arrival or discrepancy',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async arrive(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: arrivalBody }) body: z.output<typeof arrivalBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.arrive(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/alerts/:reportId/receipt')
  @HttpCode(200)
  @RequireAllPermissions(...incomingAcknowledge)
  @DocumentHttpOperation({
    operationId: 'processEmergencyReceivingAlert',
    summary:
      'Record receipt or human acknowledgement of a current destination alert',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async processAlert(
    @Req() request: Request,
    @Param({ schema: reportPath }) path: z.output<typeof reportPath>,
    @Body({ schema: alertBody }) body: z.output<typeof alertBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.processAlert(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/specialist-requests')
  @HttpCode(200)
  @RequireAllPermissions(...specialistManage)
  @DocumentHttpOperation({
    operationId: 'requestEmergencyReceivingSpecialist',
    summary: 'Request a configured local specialization for the receiving case',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async requestSpecialist(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: requestSpecialistBody })
    body: z.output<typeof requestSpecialistBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.requestSpecialist(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/specialist-requests/:requestId/assignment')
  @HttpCode(200)
  @RequireAllPermissions(...specialistManage)
  @DocumentHttpOperation({
    operationId: 'assignEmergencyReceivingSpecialist',
    summary: 'Assign an eligible specialist using the current request version',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async assignSpecialist(
    @Req() request: Request,
    @Param({ schema: specialistPath }) path: z.output<typeof specialistPath>,
    @Body({ schema: assignSpecialistBody })
    body: z.output<typeof assignSpecialistBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.assignSpecialist(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/specialist-requests/:requestId/cancellation')
  @HttpCode(200)
  @RequireAllPermissions(...specialistManage)
  @DocumentHttpOperation({
    operationId: 'cancelEmergencyReceivingSpecialist',
    summary:
      'Cancel a pending or active specialist request at its current version',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async cancelSpecialist(
    @Req() request: Request,
    @Param({ schema: specialistPath }) path: z.output<typeof specialistPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.cancelSpecialist(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/specialist-requests/:requestId/response')
  @HttpCode(200)
  @RequireAllPermissions(...specialistRespond)
  @DocumentHttpOperation({
    operationId: 'respondToEmergencyReceivingSpecialist',
    summary: 'Accept or resolve the current personal specialist assignment',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async respondSpecialist(
    @Req() request: Request,
    @Param({ schema: specialistPath }) path: z.output<typeof specialistPath>,
    @Body({ schema: specialistResponseBody })
    body: z.output<typeof specialistResponseBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.respondSpecialist(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('cases/:incomingId/messages')
  @HttpCode(200)
  @RequireAllPermissions(...communicate)
  @DocumentHttpOperation({
    operationId: 'sendEmergencyReceivingMessage',
    summary:
      'Send a structured message to the current crew under the receiving grant',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async sendMessage(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Body({ schema: sendMessageBody }) body: z.output<typeof sendMessageBody>,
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

  @Post('cases/:incomingId/messages/:messageId/acknowledge')
  @HttpCode(200)
  @RequireAllPermissions(...communicate)
  @DocumentHttpOperation({
    operationId: 'acknowledgeEmergencyReceivingMessage',
    summary:
      'Acknowledge a structured message addressed to the receiving assignment',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async ackMessage(
    @Req() request: Request,
    @Param({ schema: messagePath }) path: z.output<typeof messagePath>,
    @Body({ schema: emptyQuery }) _body: z.output<typeof emptyQuery>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.ackMessage(
      request,
      path,
      requireIdempotencyKey(request),
    );
    return successResponse(request, ambulanceResult, { id });
  }
}
