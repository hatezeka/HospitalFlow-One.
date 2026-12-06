import {
  Body,
  HttpCode,
  Inject,
  Param,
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
  emptyQuery,
} from '../ambulance-management/ambulance-contracts.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import { versionBody } from '../workflow/workflow-contracts.js';
import { InternalTransportCommandsService } from './internal-transport-commands.service.js';
import {
  applyTransferBody,
  arrivalBody,
  arrive,
  assign,
  assignBody,
  assignmentPath,
  cancel,
  careTransfer,
  complete,
  confirmHandoverBody,
  create,
  createRequestBody,
  createReturnBody,
  equipmentReserve,
  escalate,
  escalateBody,
  escalationPath,
  evaluate,
  execute,
  handoverConfirm,
  handoverSubmit,
  pickup,
  pickupBody,
  requestPath,
  reschedule,
  rescheduleBody,
  reserveBody,
  resolve,
  respond,
  respondBody,
  returnCreate,
  submitHandoverBody,
  internalTransportPath,
  transportResult,
} from './internal-transport-contracts.js';

@HospitalApiController('internal-transport')
export class InternalTransportCommandsController {
  constructor(
    @Inject(InternalTransportCommandsService)
    private readonly commands: InternalTransportCommandsService,
  ) {}

  @Post('requests')
  @RequireAllPermissions(...create)
  @DocumentHttpOperation({
    operationId: 'createInternalTransportRequest',
    summary:
      'Create a transport request for the current authorized Care placement',
    idempotencyKey: true,
    success: { kind: 'created', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async createRequest(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body({ schema: createRequestBody })
    body: z.output<typeof createRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.createRequest(
      request,
      body,
      requireIdempotencyKey(request),
    );
    response.location(internalTransportPath + '/requests/' + id);
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/reschedule')
  @HttpCode(200)
  @RequireAllPermissions(...reschedule)
  @DocumentHttpOperation({
    operationId: 'rescheduleInternalTransport',
    summary: 'Revise the effective plan before pickup',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async reschedule(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: rescheduleBody }) body: z.output<typeof rescheduleBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.reschedule(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/return')
  @RequireAllPermissions(...returnCreate)
  @DocumentHttpOperation({
    operationId: 'createInternalTransportReturn',
    summary:
      'Open the return leg for the temporary transport and its original Care placement',
    idempotencyKey: true,
    success: { kind: 'created', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async createReturn(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: createReturnBody }) body: z.output<typeof createReturnBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.createReturn(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    response.location(internalTransportPath + '/requests/' + id);
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/assignments')
  @HttpCode(200)
  @RequireAllPermissions(...assign)
  @DocumentHttpOperation({
    operationId: 'assignInternalTransportWorker',
    summary: 'Offer or replace an eligible worker before pickup',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async assign(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: assignBody }) body: z.output<typeof assignBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.assign(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/assignments/:assignmentId/response')
  @HttpCode(200)
  @RequireAllPermissions(...respond)
  @DocumentHttpOperation({
    operationId: 'respondToInternalTransportAssignment',
    summary: 'Accept or decline the current personal assignment',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async respond(
    @Req() request: Request,
    @Param({ schema: assignmentPath }) path: z.output<typeof assignmentPath>,
    @Body({ schema: respondBody }) body: z.output<typeof respondBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.respond(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/destination/reservation')
  @HttpCode(200)
  @RequireAllPermissions(...reschedule)
  @DocumentHttpOperation({
    operationId: 'reserveInternalTransportDestination',
    summary:
      'Exclusively reserve the effective destination bed before permanent transport',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async reserveDestination(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: pickupBody }) body: z.output<typeof pickupBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.reserveDestination(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/equipment-reservations')
  @HttpCode(200)
  @RequireAllPermissions(...equipmentReserve)
  @DocumentHttpOperation({
    operationId: 'reserveInternalTransportEquipment',
    summary:
      'Reserve the eligible canonical transport asset for the current request',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async reserve(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: reserveBody }) body: z.output<typeof reserveBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.reserve(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/equipment-releases')
  @HttpCode(200)
  @RequireAllPermissions(...equipmentReserve)
  @DocumentHttpOperation({
    operationId: 'releaseInternalTransportEquipment',
    summary: 'Release the transport equipment within the permitted lifecycle',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async release(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.release(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/destination/evaluations')
  @HttpCode(200)
  @RequireAllPermissions(...evaluate)
  @DocumentHttpOperation({
    operationId: 'evaluateInternalTransportDestination',
    summary: 'Record authoritative Hygiene evidence for the effective plan',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async evaluateDestination(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.evaluateDestination(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/pickup')
  @HttpCode(200)
  @RequireAllPermissions(...pickup)
  @DocumentHttpOperation({
    operationId: 'confirmInternalTransportPickup',
    summary: 'Record authorized pickup under the effective plan',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async pickup(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: pickupBody }) body: z.output<typeof pickupBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.pickup(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/start')
  @HttpCode(200)
  @RequireAllPermissions(...execute)
  @DocumentHttpOperation({
    operationId: 'startInternalTransportMovement',
    summary: 'Start physical movement after authorized pickup',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async start(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.start(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/arrival')
  @HttpCode(200)
  @RequireAllPermissions(...arrive)
  @DocumentHttpOperation({
    operationId: 'confirmInternalTransportArrival',
    summary: 'Record arrival at the effective destination',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async arrive(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: arrivalBody }) body: z.output<typeof arrivalBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.arrive(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/handover/submission')
  @HttpCode(200)
  @RequireAllPermissions(...handoverSubmit)
  @DocumentHttpOperation({
    operationId: 'submitInternalTransportHandover',
    summary: 'Nominate the receiving professional after physical arrival',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async submitHandover(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: submitHandoverBody })
    body: z.output<typeof submitHandoverBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.submitHandover(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/handover/confirmation')
  @HttpCode(200)
  @RequireAllPermissions(...handoverConfirm)
  @DocumentHttpOperation({
    operationId: 'confirmInternalTransportHandover',
    summary: 'Acknowledge the effective submission as the nominated receiver',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async confirmHandover(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: confirmHandoverBody })
    body: z.output<typeof confirmHandoverBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.confirmHandover(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/care-transfer')
  @HttpCode(200)
  @RequireAllPermissions(...careTransfer)
  @DocumentHttpOperation({
    operationId: 'applyInternalTransportCareLocationTransfer',
    summary:
      'Apply the permanent Care allocation after confirmed operational handover',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async applyTransfer(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: applyTransferBody })
    body: z.output<typeof applyTransferBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.applyTransfer(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...complete)
  @DocumentHttpOperation({
    operationId: 'completeInternalTransportRequest',
    summary: 'Complete the transport when the native obligations are satisfied',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async complete(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.complete(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/cancel')
  @HttpCode(200)
  @RequireAllPermissions(...cancel)
  @DocumentHttpOperation({
    operationId: 'cancelInternalTransportRequest',
    summary: 'Cancel transport before pickup',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async cancel(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.cancel(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/escalations')
  @HttpCode(200)
  @RequireAnyPermission(...escalate)
  @DocumentHttpOperation({
    operationId: 'escalateInternalTransportRequest',
    summary: 'Record a structured unresolved transport condition',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async escalate(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Body({ schema: escalateBody }) body: z.output<typeof escalateBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.escalate(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }

  @Post('requests/:requestId/escalations/:escalationId/resolution')
  @HttpCode(200)
  @RequireAllPermissions(...resolve)
  @DocumentHttpOperation({
    operationId: 'resolveInternalTransportEscalation',
    summary: 'Resolve a recorded condition in the current transport context',
    idempotencyKey: true,
    success: { kind: 'resource', schema: transportResult },
    errors: ambulanceCommandErrors,
  })
  async resolveEscalation(
    @Req() request: Request,
    @Param({ schema: escalationPath }) path: z.output<typeof escalationPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.resolveEscalation(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportResult, { id });
  }
}
