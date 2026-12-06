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
  alertsView,
  assignmentPath,
  assignmentView,
  communicate,
  historyView,
  incomingAcknowledge,
  incomingPath,
  incomingRead,
  incomingView,
  memberView,
  messageQuery,
  messagesView,
  personnelView,
  receivingCaseView,
  reservationView,
  resourcePage,
  resourceView,
  teamAssign,
  teamPage,
  trackingView,
} from './team-contracts.js';
import { EmergencyTeamReadsService } from './team-reads.service.js';

@HospitalApiController('emergency-team')
export class EmergencyTeamReadsController {
  constructor(
    @Inject(EmergencyTeamReadsService)
    private readonly reads: EmergencyTeamReadsService,
  ) {}

  @Get('cases')
  @RequireAllPermissions(...incomingRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingCases',
    summary: 'List current offers in the authorized receiving department',
    success: { kind: 'page', schema: incomingView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async cases(
    @Req() request: Request,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.cases(request, query);
    return pageResponse(request, incomingView, result);
  }

  @Get('cases/:incomingId')
  @RequireAllPermissions(...incomingRead)
  @DocumentHttpOperation({
    operationId: 'getEmergencyReceivingCase',
    summary: 'Read the current offer or the authorized linked mission context',
    success: { kind: 'resource', schema: receivingCaseView },
    errors: ambulanceReadErrors,
  })
  async caseDetails(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.caseDetails(request, path);
    return successResponse(request, receivingCaseView, result);
  }

  @Get('cases/:incomingId/tracking')
  @RequireAllPermissions(...incomingAcknowledge)
  @DocumentHttpOperation({
    operationId: 'getEmergencyReceivingTracking',
    summary:
      'Read the effective location and current ETA for the acknowledged destination',
    success: { kind: 'resource', schema: trackingView },
    errors: ambulanceReadErrors,
  })
  async tracking(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.tracking(request, path);
    return successResponse(request, trackingView, result);
  }

  @Get('personnel')
  @RequireAllPermissions(...teamAssign)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingPersonnel',
    summary:
      'List Emergency personnel with active availability in the receiving department',
    success: { kind: 'page', schema: personnelView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async personnel(
    @Req() request: Request,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.personnel(request, query);
    return pageResponse(request, personnelView, result);
  }

  @Get('cases/:incomingId/resources')
  @RequireAllPermissions(...teamAssign)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingResources',
    summary:
      'List eligible teams, rooms, preparation obligations or specialist resources',
    success: { kind: 'page', schema: resourceView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async resources(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: resourcePage }) query: z.output<typeof resourcePage>,
  ) {
    const result = await this.reads.resources(request, path, query);
    return pageResponse(request, resourceView, result);
  }

  @Get('cases/:incomingId/team-assignments')
  @RequireAllPermissions(...incomingRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingAssignments',
    summary:
      'Read team allocation history for the authorized current receiving case',
    success: { kind: 'page', schema: assignmentView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async assignments(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.assignments(request, path, query);
    return pageResponse(request, assignmentView, result);
  }

  @Get('cases/:incomingId/team-assignments/:assignmentId/members')
  @RequireAllPermissions(...incomingRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingMembers',
    summary:
      'Read assigned responsibilities and acknowledgements for a case team',
    success: { kind: 'page', schema: memberView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async members(
    @Req() request: Request,
    @Param({ schema: assignmentPath }) path: z.output<typeof assignmentPath>,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.members(request, path, query);
    return pageResponse(request, memberView, result);
  }

  @Get('cases/:incomingId/room-reservations')
  @RequireAllPermissions(...incomingRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingReservations',
    summary:
      'Read current and historical room reservations for the authorized case',
    success: { kind: 'page', schema: reservationView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async rooms(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.rooms(request, path, query);
    return pageResponse(request, reservationView, result);
  }

  @Get('cases/:incomingId/history')
  @RequireAllPermissions(...incomingRead)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingHistory',
    summary:
      'Read minimized operational events for the current destination-specific case',
    success: { kind: 'page', schema: historyView, maximum: MAX_PAGE_LIMIT },
    errors: ambulanceReadErrors,
  })
  async history(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: teamPage }) query: z.output<typeof teamPage>,
  ) {
    const result = await this.reads.history(request, path, query);
    return pageResponse(request, historyView, result);
  }

  @Get('cases/:incomingId/alerts')
  @RequireAllPermissions(...incomingAcknowledge)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingAlerts',
    summary: 'Read pre-arrival and nearby alerts and their receipt state',
    success: { kind: 'resource', schema: alertsView },
    errors: ambulanceReadErrors,
  })
  async alerts(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const result = await this.reads.alerts(request, path);
    return successResponse(request, alertsView, result);
  }

  @Get('cases/:incomingId/messages')
  @RequireAllPermissions(...communicate)
  @DocumentHttpOperation({
    operationId: 'listEmergencyReceivingMessages',
    summary: 'Read structured messages for the authorized receiving assignment',
    success: { kind: 'resource', schema: messagesView },
    errors: ambulanceReadErrors,
  })
  async messages(
    @Req() request: Request,
    @Param({ schema: incomingPath }) path: z.output<typeof incomingPath>,
    @Query({ schema: messageQuery }) query: z.output<typeof messageQuery>,
  ) {
    const result = await this.reads.messages(request, path, query);
    return successResponse(request, messagesView, result);
  }
}
