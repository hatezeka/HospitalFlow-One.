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
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { versionBody } from '../workflow/workflow-contracts.js';
import {
  documentEquipmentCommand,
  equipmentPermissions as permissions,
  noEquipmentQuery,
  assetId,
  assignBody,
  assignmentId,
  assignmentResponseBody,
  finishBody,
  maintenanceBody,
  maintenancePlanBody,
  maintenancePlanDecisionBody,
  preventiveBody,
  preventiveGenerateBody,
  priorityBody,
  requestAssignment,
  requestId,
  requestReservation,
  requestSubmission,
  reservationId,
  scheduleId,
  submissionBody,
  submissionId,
  verificationBody,
  workBody,
  workId,
} from './equipment-contracts.js';
import { EquipmentCommandsService } from './equipment-commands.service.js';

@HospitalApiController('equipment')
export class EquipmentMaintenanceCommandsController {
  constructor(
    @Inject(EquipmentCommandsService)
    private readonly commands: EquipmentCommandsService,
  ) {}

  @Post('maintenance')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.create)
  @documentEquipmentCommand(
    'createEquipmentMaintenanceRequest',
    'Open corrective maintenance or an inspection request',
    requestId,
  )
  async createWork(
    @Req() request: Request,
    @Body({ schema: maintenanceBody }) body: z.output<typeof maintenanceBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.createWork(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, requestId, { requestId: id });
  }

  @Post('maintenance/:requestId/assignments')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.assign)
  @documentEquipmentCommand(
    'assignEquipmentMaintenanceWorker',
    'Assign an eligible local maintenance technician',
    assignmentId,
  )
  async assign(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Body({ schema: assignBody }) body: z.output<typeof assignBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.assign(
      request,
      path.requestId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assignmentId, { assignmentId: id });
  }

  @Post('maintenance/:requestId/assignments/:assignmentId/response')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.respond)
  @documentEquipmentCommand(
    'respondToEquipmentMaintenanceAssignment',
    'Accept or decline the caller’s maintenance assignment',
    assignmentId,
  )
  async respond(
    @Req() request: Request,
    @Param({ schema: requestAssignment })
    path: z.output<typeof requestAssignment>,
    @Body({ schema: assignmentResponseBody })
    body: z.output<typeof assignmentResponseBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.respond(
      request,
      path.requestId,
      path.assignmentId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assignmentId, { assignmentId: id });
  }

  @Post('maintenance/:requestId/priority')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.priority)
  @documentEquipmentCommand(
    'setEquipmentMaintenancePriority',
    'Set the priority of the maintenance request and task',
    requestId,
  )
  async priority(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Body({ schema: priorityBody }) body: z.output<typeof priorityBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.priority(
      request,
      path.requestId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, requestId, { requestId: id });
  }

  @Post('maintenance/:requestId/start')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.start)
  @documentEquipmentCommand(
    'startEquipmentMaintenance',
    'Start accepted work with exclusive equipment custody',
    reservationId,
  )
  async start(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.start(
      request,
      path.requestId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, reservationId, { reservationId: id });
  }

  @Post('maintenance/:requestId/work-records')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.record)
  @documentEquipmentCommand(
    'recordEquipmentMaintenanceWork',
    'Record technical evidence for the active work attempt',
    workId,
  )
  async record(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Body({ schema: workBody }) body: z.output<typeof workBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.record(
      request,
      path.requestId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, workId, { workId: id });
  }

  @Post('maintenance/:requestId/submissions')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.submit)
  @documentEquipmentCommand(
    'submitEquipmentMaintenance',
    'Submit current repair and inspection evidence for independent verification',
    submissionId,
  )
  async submit(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Body({ schema: submissionBody }) body: z.output<typeof submissionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.submit(
      request,
      path.requestId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, submissionId, { submissionId: id });
  }

  @Post('maintenance/:requestId/submissions/:submissionId/verification')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.verify)
  @documentEquipmentCommand(
    'verifyEquipmentMaintenance',
    'Approve or reject a repair as a separate technician',
    submissionId,
  )
  async verify(
    @Req() request: Request,
    @Param({ schema: requestSubmission })
    path: z.output<typeof requestSubmission>,
    @Body({ schema: verificationBody }) body: z.output<typeof verificationBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.verify(
      request,
      path.requestId,
      path.submissionId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, submissionId, { submissionId: id });
  }

  @Post('maintenance/:requestId/finish')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.finish)
  @documentEquipmentCommand(
    'finishEquipmentMaintenance',
    'Complete independently verified work or cancel unstarted work',
    requestId,
  )
  async finish(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Body({ schema: finishBody }) body: z.output<typeof finishBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.finish(
      request,
      path.requestId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, requestId, { requestId: id });
  }

  @Post('maintenance/:requestId/plans')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.plan)
  @documentEquipmentCommand(
    'planEquipmentMaintenance',
    'Plan an exclusive maintenance interval using the hospital calendar',
    reservationId,
  )
  async plan(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Body({ schema: maintenancePlanBody })
    body: z.output<typeof maintenancePlanBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.plan(
      request,
      path.requestId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, reservationId, { reservationId: id });
  }

  @Post('maintenance/:requestId/plans/:reservationId/decision')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.plan)
  @documentEquipmentCommand(
    'decideEquipmentMaintenancePlan',
    'Confirm, cancel or mark a planned maintenance interval missed',
    reservationId,
  )
  async changePlan(
    @Req() request: Request,
    @Param({ schema: requestReservation })
    path: z.output<typeof requestReservation>,
    @Body({ schema: maintenancePlanDecisionBody })
    body: z.output<typeof maintenancePlanDecisionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.changePlan(
      request,
      path.requestId,
      path.reservationId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, reservationId, { reservationId: id });
  }

  @Post('assets/:assetId/preventive-schedule')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.preventive)
  @documentEquipmentCommand(
    'configureEquipmentPreventiveSchedule',
    'Configure the current preventive maintenance schedule revision',
    scheduleId,
  )
  async configurePreventive(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: preventiveBody }) body: z.output<typeof preventiveBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.configurePreventive(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, scheduleId, { scheduleId: id });
  }

  @Post('preventive-schedules/:scheduleId/occurrences')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.preventive)
  @documentEquipmentCommand(
    'generateEquipmentPreventiveOccurrence',
    'Generate one authorized occurrence for a hospital-local date',
    requestId,
  )
  async generateDue(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Body({ schema: preventiveGenerateBody })
    body: z.output<typeof preventiveGenerateBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.generateDue(
      request,
      path.scheduleId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, requestId, { requestId: id });
  }
}
