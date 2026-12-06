import {
  Body,
  HttpCode,
  Post,
  Inject,
  Param,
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
  assignCleaningBody,
  assignPermissions,
  priorityPermissions,
  assignmentKey,
  assistedIntakePermissions,
  attemptKey,
  checklistOutcomeBody,
  cleaningCommandErrors,
  cleaningVersion,
  changePriorityBody,
  encounterCleaningBody,
  finishCleaningBody,
  inspectionBody,
  noCleaningQuery,
  operationalCleaningBody,
  operationalIntakePermissions,
  patientIntakePermissions,
  recordPermissions,
  requestKey,
  respondCleaningBody,
  respondPermissions,
  resultKey,
  startPermissions,
  submitPermissions,
  taskItemKey,
  taskKey,
  verificationKey,
  verifyPermissions,
} from './cleaning-contracts.js';
import { CleaningCommandsService } from './cleaning-commands.service.js';

@HospitalApiController('cleaning')
export class CleaningCommandsController {
  constructor(
    @Inject(CleaningCommandsService)
    private readonly commands: CleaningCommandsService,
  ) {}

  @Post('requests/self')
  @HttpCode(200)
  @RequireAllPermissions(...patientIntakePermissions)
  @DocumentHttpOperation({
    operationId: 'createOwnCleaningRequest',
    summary: "Create a Cleaning request for the verified patient's active room",
    success: { kind: 'resource', schema: requestKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async createPatientRequest(
    @Req() request: Request,
    @Body({ schema: encounterCleaningBody })
    body: z.output<typeof encounterCleaningBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const requestId = await this.commands.createPatientRequest(
      request,
      body.encounterId,
      key,
    );
    return successResponse(request, requestKey, { requestId });
  }

  @Post('requests/assisted')
  @HttpCode(200)
  @RequireAllPermissions(...assistedIntakePermissions)
  @DocumentHttpOperation({
    operationId: 'createNurseAssistedCleaningRequest',
    summary:
      "Create a Cleaning request in the nurse's authorized active encounter",
    success: { kind: 'resource', schema: requestKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async createAssistedRequest(
    @Req() request: Request,
    @Body({ schema: encounterCleaningBody })
    body: z.output<typeof encounterCleaningBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const requestId = await this.commands.createAssistedRequest(
      request,
      body.encounterId,
      key,
    );
    return successResponse(request, requestKey, { requestId });
  }

  @Post('requests/operational')
  @HttpCode(200)
  @RequireAllPermissions(...operationalIntakePermissions)
  @DocumentHttpOperation({
    operationId: 'createOperationalCleaningRequest',
    summary: 'Create an operational Cleaning request in an authorized location',
    success: { kind: 'resource', schema: requestKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async createOperationalRequest(
    @Req() request: Request,
    @Body({ schema: operationalCleaningBody })
    body: z.output<typeof operationalCleaningBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const requestId = await this.commands.createOperationalRequest(
      request,
      body,
      key,
    );
    return successResponse(request, requestKey, { requestId });
  }

  @Post('tasks/:taskId/assignments')
  @HttpCode(200)
  @RequireAllPermissions(...assignPermissions)
  @DocumentHttpOperation({
    operationId: 'assignCleaningWorker',
    summary:
      'Assign an eligible worker or explicitly replace an active assignment',
    success: { kind: 'resource', schema: assignmentKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async assign(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Body({ schema: assignCleaningBody })
    body: z.output<typeof assignCleaningBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const assignmentId = await this.commands.assign(
      request,
      path.taskId,
      body,
      key,
    );
    return successResponse(request, assignmentKey, { assignmentId });
  }

  @Post('assignments/:assignmentId/respond')
  @HttpCode(200)
  @RequireAllPermissions(...respondPermissions)
  @DocumentHttpOperation({
    operationId: 'respondToCleaningAssignment',
    summary: 'Accept or reject the current Cleaning offer',
    success: { kind: 'resource', schema: assignmentKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async respond(
    @Req() request: Request,
    @Param({ schema: assignmentKey }) path: z.output<typeof assignmentKey>,
    @Body({ schema: respondCleaningBody })
    body: z.output<typeof respondCleaningBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const assignmentId = await this.commands.respond(
      request,
      path.assignmentId,
      body,
      key,
    );
    return successResponse(request, assignmentKey, { assignmentId });
  }

  @Post('tasks/:taskId/start')
  @HttpCode(200)
  @RequireAllPermissions(...startPermissions)
  @DocumentHttpOperation({
    operationId: 'startCleaningTask',
    summary: 'Start Cleaning under the current accepted assignment',
    success: { kind: 'resource', schema: attemptKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async start(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Body({ schema: cleaningVersion }) body: z.output<typeof cleaningVersion>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const attemptId = await this.commands.start(
      request,
      path.taskId,
      body.version,
      key,
    );
    return successResponse(request, attemptKey, { attemptId });
  }

  @Post('tasks/:taskId/attempts/:attemptId/items/:itemId')
  @HttpCode(200)
  @RequireAllPermissions(...recordPermissions)
  @DocumentHttpOperation({
    operationId: 'recordCleaningChecklistItem',
    summary: 'Record one immutable checklist outcome for the active attempt',
    success: { kind: 'resource', schema: resultKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async record(
    @Req() request: Request,
    @Param({ schema: taskItemKey }) path: z.output<typeof taskItemKey>,
    @Body({ schema: checklistOutcomeBody })
    body: z.output<typeof checklistOutcomeBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const resultId = await this.commands.record(request, path, body, key);
    return successResponse(request, resultKey, { resultId });
  }

  @Post('tasks/:taskId/submit')
  @HttpCode(200)
  @RequireAllPermissions(...submitPermissions)
  @DocumentHttpOperation({
    operationId: 'submitCleaningForInspection',
    summary: 'Submit the current attempt with all mandatory evidence recorded',
    success: { kind: 'resource', schema: verificationKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async submit(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Body({ schema: cleaningVersion }) body: z.output<typeof cleaningVersion>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const verificationId = await this.commands.submit(
      request,
      path.taskId,
      body.version,
      key,
    );
    return successResponse(request, verificationKey, { verificationId });
  }

  @Post('tasks/:taskId/inspection')
  @HttpCode(200)
  @RequireAllPermissions(...verifyPermissions)
  @DocumentHttpOperation({
    operationId: 'decideCleaningInspection',
    summary:
      'Record an independent inspection decision for the current submitted version',
    success: { kind: 'resource', schema: verificationKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async inspect(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Body({ schema: inspectionBody }) body: z.output<typeof inspectionBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const verificationId = await this.commands.inspect(
      request,
      path.taskId,
      body,
      key,
    );
    return successResponse(request, verificationKey, { verificationId });
  }

  @Post('tasks/:taskId/priority')
  @HttpCode(200)
  @RequireAllPermissions(...priorityPermissions)
  @DocumentHttpOperation({
    operationId: 'changeCleaningPriority',
    summary:
      'Change the operational priority of the request and its task with both current versions',
    success: { kind: 'resource', schema: taskKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async changePriority(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Body({ schema: changePriorityBody })
    body: z.output<typeof changePriorityBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const taskId = await this.commands.changePriority(
      request,
      path.taskId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, taskKey, { taskId });
  }

  @Post('requests/:requestId/finish')
  @HttpCode(200)
  @RequireAllPermissions(...assignPermissions)
  @DocumentHttpOperation({
    operationId: 'finishCleaningRequest',
    summary:
      'Close approved Cleaning work or cancel under the native lifecycle',
    success: { kind: 'resource', schema: requestKey },
    idempotencyKey: true,
    errors: cleaningCommandErrors,
  })
  async finish(
    @Req() request: Request,
    @Param({ schema: requestKey }) path: z.output<typeof requestKey>,
    @Body({ schema: finishCleaningBody })
    body: z.output<typeof finishCleaningBody>,
    @Query({ schema: noCleaningQuery })
    _query: z.output<typeof noCleaningQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const requestId = await this.commands.finish(
      request,
      path.requestId,
      body,
      key,
    );
    return successResponse(request, requestKey, { requestId });
  }
}
