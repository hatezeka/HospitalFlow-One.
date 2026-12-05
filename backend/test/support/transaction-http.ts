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
import * as z from 'zod';
import { HospitalApiController } from '../../src/http/api-routes.js';
import { requireIdempotencyKey } from '../../src/http/idempotency-key.js';
import { DocumentHttpOperation } from '../../src/http/openapi-operation.js';
import { boundedInteger, uuidInput } from '../../src/http/request-fields.js';
import { successResponse } from '../../src/http/response-dto.js';
import { RequireAllPermissions } from '../../src/modules/authorization/permission-requirements.js';
import {
  EquipmentReservationService,
  reserveEquipmentPermissions,
} from '../../src/modules/contextual-access/equipment-reservation.service.js';
import {
  startTaskPermissions,
  WorkflowContextService,
} from '../../src/modules/contextual-access/workflow-context.service.js';
import {
  workflowIntakePermissions,
  WorkflowIntakeService,
} from '../../src/modules/contextual-access/workflow-intake.service.js';

export const workflowTransactionPath =
  '/api/v1/hospitals/workflow/transaction-probe';
export const equipmentTransactionPath =
  '/api/v1/hospitals/maintenance/transaction-probe';

const noQuery = z.strictObject({});
const taskPath = z.strictObject({ requestId: uuidInput, taskId: uuidInput });
const assetPath = z.strictObject({ assetId: uuidInput });
const versionBody = z.strictObject({
  version: boundedInteger(0, 2_147_483_647),
});
const intakeBody = z.strictObject({
  roomId: uuidInput,
  taskCode: z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/),
  departmentId: uuidInput.optional(),
});
const started = z.object({ taskId: uuidInput });
const intake = z.object({ requestId: uuidInput, taskId: uuidInput });
const equipment = z.object({ reservationId: uuidInput });

@HospitalApiController('workflow')
export class WorkflowTransactionProbeController {
  constructor(
    @Inject(WorkflowContextService)
    private readonly workflow: WorkflowContextService,
    @Inject(WorkflowIntakeService)
    private readonly intake: WorkflowIntakeService,
  ) {}

  @Post('transaction-probe/requests/:requestId/tasks/:taskId/start')
  @HttpCode(200)
  @RequireAllPermissions(...startTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'probeStartWorkflowTask',
    summary: 'Test the assigned Workflow START operation',
    success: { kind: 'resource', schema: started },
    idempotencyKey: true,
    errors: [
      'RESOURCE_NOT_FOUND',
      'EXPECTED_VERSION_CONFLICT',
      'BUSINESS_STATE_CONFLICT',
      'IDEMPOTENCY_CONFLICT',
      'TRANSACTION_OUTCOME_UNKNOWN',
    ],
  })
  async start(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const retryKey = requireIdempotencyKey(request);
    const result = await this.workflow.startTask(request, {
      requestId: path.requestId,
      taskId: path.taskId,
      version: body.version,
      retryKey,
    });
    return successResponse(request, started, result);
  }

  @Post('transaction-probe/intake')
  @HttpCode(200)
  @RequireAllPermissions(...workflowIntakePermissions)
  @DocumentHttpOperation({
    operationId: 'probeOpenWorkflowWithInitialTask',
    summary: 'Test atomic Workflow intake',
    success: { kind: 'resource', schema: intake },
    idempotencyKey: true,
    errors: [
      'RESOURCE_NOT_FOUND',
      'BUSINESS_STATE_CONFLICT',
      'IDEMPOTENCY_CONFLICT',
      'TRANSACTION_OUTCOME_UNKNOWN',
    ],
  })
  async openWithInitialTask(
    @Req() request: Request,
    @Body({ schema: intakeBody }) body: z.output<typeof intakeBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const retryKey = requireIdempotencyKey(request);
    const result = await this.intake.openWithInitialTask(request, {
      roomId: body.roomId,
      taskCode: body.taskCode,
      departmentId: body.departmentId,
      retryKey,
    });
    return successResponse(request, intake, result);
  }
}

@HospitalApiController('maintenance')
export class EquipmentTransactionProbeController {
  constructor(
    @Inject(EquipmentReservationService)
    private readonly reservations: EquipmentReservationService,
  ) {}

  @Post('transaction-probe/assets/:assetId/reserve')
  @HttpCode(200)
  @RequireAllPermissions(...reserveEquipmentPermissions)
  @DocumentHttpOperation({
    operationId: 'probeReserveEquipment',
    summary: 'Test operational Equipment reservation',
    success: { kind: 'resource', schema: equipment },
    idempotencyKey: true,
    errors: [
      'RESOURCE_NOT_FOUND',
      'EXPECTED_VERSION_CONFLICT',
      'BUSINESS_STATE_CONFLICT',
      'IDEMPOTENCY_CONFLICT',
      'TRANSACTION_OUTCOME_UNKNOWN',
    ],
  })
  async reserve(
    @Req() request: Request,
    @Param({ schema: assetPath }) path: z.output<typeof assetPath>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const retryKey = requireIdempotencyKey(request);
    const result = await this.reservations.reserveForOperations(request, {
      assetId: path.assetId,
      version: body.version,
      retryKey,
    });
    return successResponse(request, equipment, result);
  }
}
