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
import {
  ambulanceCommandErrors,
  ambulanceResult,
  ambulanceVersion,
  emptyQuery,
  equipmentInspect,
  inspectionBody,
  missionExecute,
  missionKey,
  readinessConfirm,
  shiftKey,
} from '../ambulance-management/ambulance-contracts.js';
import {
  arrivalBody,
  assessmentRecord,
  clarificationBody,
  clinicalEvidenceBody,
  destinationBody,
  destinationManage,
  etaBody,
  etaUpdate,
  handoverSubmit,
  handoverSubmitBody,
  interventionRecord,
  locationPublish,
  missionComplete,
  observationBody,
  patientRegister,
  prearrivalBody,
  prearrivalSubmit,
  registerEncounterBody,
  sceneEvidenceBody,
  supportBody,
  supportKey,
  supportRequest,
} from './transport-contracts.js';
import { AmbulanceTransportCommandsService } from './transport-commands.service.js';

@HospitalApiController('ambulances')
export class AmbulanceTransportCommandsController {
  constructor(
    @Inject(AmbulanceTransportCommandsService)
    private readonly commands: AmbulanceTransportCommandsService,
  ) {}

  @Post('missions/:missionId/location')
  @HttpCode(200)
  @RequireAllPermissions(...locationPublish)
  @DocumentHttpOperation({
    operationId: 'publishAmbulanceMissionPosition',
    summary: 'Record a crew-reported GPS observation on the active mission',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async publish(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: observationBody }) body: z.output<typeof observationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.publish(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/scene')
  @HttpCode(200)
  @RequireAllPermissions(...missionExecute)
  @DocumentHttpOperation({
    operationId: 'recordAmbulanceMissionScene',
    summary: 'Record a crew scene report or explicit confirmation evidence',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async recordScene(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: sceneEvidenceBody })
    body: z.output<typeof sceneEvidenceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.recordScene(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/scene/arrive')
  @HttpCode(200)
  @RequireAllPermissions(...missionExecute)
  @DocumentHttpOperation({
    operationId: 'arriveAtAmbulanceMissionScene',
    summary: 'Confirm scene arrival on the current mission',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async arriveAtScene(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.arriveAtScene(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/patient-encounter')
  @HttpCode(200)
  @RequireAllPermissions(...patientRegister)
  @DocumentHttpOperation({
    operationId: 'registerAmbulancePrehospitalEncounter',
    summary:
      'Associate the authorized patient or register an unverified prehospital identity',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async registerEncounter(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: registerEncounterBody })
    body: z.output<typeof registerEncounterBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.registerEncounter(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/pickup')
  @HttpCode(200)
  @RequireAllPermissions(...patientRegister)
  @DocumentHttpOperation({
    operationId: 'pickUpAmbulancePatient',
    summary:
      'Assume responsibility for the patient already associated with this mission',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async pickup(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.pickup(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/transport/start')
  @HttpCode(200)
  @RequireAllPermissions(...missionExecute)
  @DocumentHttpOperation({
    operationId: 'startAmbulanceTransport',
    summary: 'Start transport after the recorded pickup',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async startTransport(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.startTransport(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/destination')
  @HttpCode(200)
  @RequireAllPermissions(...destinationManage)
  @DocumentHttpOperation({
    operationId: 'selectAmbulanceTransportDestination',
    summary:
      'Select an active receiving hospital under the native destination contract',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async selectDestination(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: destinationBody }) body: z.output<typeof destinationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.selectDestination(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/destination/arrive')
  @HttpCode(200)
  @RequireAllPermissions(...missionExecute)
  @DocumentHttpOperation({
    operationId: 'arriveAtAmbulanceTransportDestination',
    summary: 'Confirm arrival at the currently selected destination',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async arriveAtDestination(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: arrivalBody }) body: z.output<typeof arrivalBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.arriveAtDestination(
      request,
      path,
      body,
      key,
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/eta')
  @HttpCode(200)
  @RequireAllPermissions(...etaUpdate)
  @DocumentHttpOperation({
    operationId: 'setAmbulanceTransportEstimate',
    summary: 'Record the crew estimate and its optional reported uncertainty',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async setEta(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: etaBody }) body: z.output<typeof etaBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.setEta(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/prearrival')
  @HttpCode(200)
  @RequireAllPermissions(...prearrivalSubmit)
  @DocumentHttpOperation({
    operationId: 'submitAmbulanceTransportPrearrival',
    summary:
      'Submit an explicit pre-arrival or nearby declaration for the current destination',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async prearrival(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: prearrivalBody }) body: z.output<typeof prearrivalBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.prearrival(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/prehospital-evidence/assessments')
  @HttpCode(200)
  @RequireAllPermissions(...assessmentRecord)
  @DocumentHttpOperation({
    operationId: 'recordAmbulancePrehospitalAssessment',
    summary: 'Append assessment evidence or its authorized correction',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async assessment(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: clinicalEvidenceBody })
    body: z.output<typeof clinicalEvidenceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.assessment(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/prehospital-evidence/interventions')
  @HttpCode(200)
  @RequireAllPermissions(...interventionRecord)
  @DocumentHttpOperation({
    operationId: 'recordAmbulancePrehospitalIntervention',
    summary: 'Append intervention evidence or its authorized correction',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async intervention(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: clinicalEvidenceBody })
    body: z.output<typeof clinicalEvidenceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.intervention(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/support')
  @HttpCode(200)
  @RequireAllPermissions(...supportRequest)
  @DocumentHttpOperation({
    operationId: 'requestAmbulanceMissionSupport',
    summary: 'Record a structured crew request for operational support',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async requestSupport(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: supportBody }) body: z.output<typeof supportBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.requestSupport(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('support-requests/:supportRequestId/withdraw')
  @HttpCode(200)
  @RequireAllPermissions(...supportRequest)
  @DocumentHttpOperation({
    operationId: 'withdrawAmbulanceMissionSupport',
    summary:
      'Withdraw a request under the native requester or crew lead authority',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async withdrawSupport(
    @Req() request: Request,
    @Param({ schema: supportKey }) path: z.output<typeof supportKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.withdrawSupport(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/handover/prepare')
  @HttpCode(200)
  @RequireAllPermissions(...handoverSubmit)
  @DocumentHttpOperation({
    operationId: 'prepareAmbulanceTransportHandover',
    summary: 'Prepare the sender evidence for the confirmed arrival',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async prepareHandover(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.prepareHandover(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/handover/submit')
  @HttpCode(200)
  @RequireAllPermissions(...handoverSubmit)
  @DocumentHttpOperation({
    operationId: 'submitAmbulanceTransportHandover',
    summary:
      'Submit the prepared sender record for independent receiving review',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async submitHandover(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: handoverSubmitBody })
    body: z.output<typeof handoverSubmitBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.submitHandover(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/handover/clarifications')
  @HttpCode(200)
  @RequireAllPermissions(...handoverSubmit)
  @DocumentHttpOperation({
    operationId: 'clarifyAmbulanceTransportHandover',
    summary:
      'Respond to a current clarification through the destination-scoped sender contract',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async clarifyHandover(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: clarificationBody })
    body: z.output<typeof clarificationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.clarifyHandover(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...missionComplete)
  @DocumentHttpOperation({
    operationId: 'completeAmbulanceTransport',
    summary:
      'Complete the mission after committed responsibility transfer and closed obligations',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async complete(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.complete(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('missions/:missionId/no-transport')
  @HttpCode(200)
  @RequireAllPermissions(...missionComplete)
  @DocumentHttpOperation({
    operationId: 'endAmbulanceMissionWithoutTransport',
    summary: 'Close the scene response through the native no-patient outcome',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async endWithoutTransport(
    @Req() request: Request,
    @Param({ schema: missionKey }) path: z.output<typeof missionKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.endWithoutTransport(
      request,
      path,
      body,
      key,
    );
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('shifts/:shiftId/recovery/inspections')
  @HttpCode(200)
  @RequireAllPermissions(...equipmentInspect)
  @DocumentHttpOperation({
    operationId: 'recordAmbulanceRecoveryInspection',
    summary: 'Record post-mission cleaning, restocking and equipment evidence',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async inspectRecovery(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Body({ schema: inspectionBody }) body: z.output<typeof inspectionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.inspectRecovery(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }

  @Post('shifts/:shiftId/recovery/confirm')
  @HttpCode(200)
  @RequireAllPermissions(...readinessConfirm)
  @DocumentHttpOperation({
    operationId: 'confirmAmbulanceRecovery',
    summary:
      'Return a vehicle to service through the native readiness assessment',
    idempotencyKey: true,
    success: { kind: 'resource', schema: ambulanceResult },
    errors: ambulanceCommandErrors,
  })
  async confirmRecovery(
    @Req() request: Request,
    @Param({ schema: shiftKey }) path: z.output<typeof shiftKey>,
    @Body({ schema: ambulanceVersion }) body: z.output<typeof ambulanceVersion>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.commands.confirmRecovery(request, path, body, key);
    return successResponse(request, ambulanceResult, { id });
  }
}
