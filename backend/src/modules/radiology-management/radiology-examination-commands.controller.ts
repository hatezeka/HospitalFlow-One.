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
import { emptyQuery, versionBody } from '../workflow/workflow-contracts.js';
import {
  documentRadiologyCommand,
  radiologyPermissions as permissions,
  arrivalBody,
  arrivalId,
  assignmentId,
  cancelScheduleBody,
  clearanceBody,
  clearanceId,
  endBody,
  evidenceId,
  executionId,
  itemAssignment,
  itemId,
  operatorBody,
  preparationBody,
  rescheduleBody,
  respondBody,
  scheduleBody,
  scheduleId,
  studyBody,
  studyId,
  transportBody,
  transportLinkId,
} from './radiology-contracts.js';
import { RadiologyCommandsService } from './radiology-commands.service.js';

@HospitalApiController('radiology')
export class RadiologyExaminationCommandsController {
  constructor(
    @Inject(RadiologyCommandsService)
    private readonly commands: RadiologyCommandsService,
  ) {}

  @Post('items/:itemId/assignments')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.assign)
  @documentRadiologyCommand(
    'assignOperatorRadiology',
    'Offer or replace the examination operator assignment',
    assignmentId,
  )
  async assignOperator(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: operatorBody }) body: z.output<typeof operatorBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.assignOperator(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assignmentId, { assignmentId: id });
  }

  @Post('items/:itemId/assignments/:assignmentId/response')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.respond)
  @documentRadiologyCommand(
    'respondAssignmentRadiology',
    'Respond to the assigned operator offer',
    assignmentId,
  )
  async respondAssignment(
    @Req() request: Request,
    @Param({ schema: itemAssignment }) path: z.output<typeof itemAssignment>,
    @Body({ schema: respondBody }) body: z.output<typeof respondBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.respondAssignment(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assignmentId, { assignmentId: id });
  }

  @Post('items/:itemId/schedules')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.schedule)
  @documentRadiologyCommand(
    'scheduleExamRadiology',
    'Schedule a supported examination and confirm its canonical reservation',
    scheduleId,
  )
  async scheduleExam(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: scheduleBody }) body: z.output<typeof scheduleBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.scheduleExam(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, scheduleId, { scheduleId: id });
  }

  @Post('items/:itemId/rescheduling')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.reschedule)
  @documentRadiologyCommand(
    'rescheduleExamRadiology',
    'Replace an examination schedule atomically',
    scheduleId,
  )
  async rescheduleExam(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: rescheduleBody }) body: z.output<typeof rescheduleBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.rescheduleExam(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, scheduleId, { scheduleId: id });
  }

  @Post('schedules/:scheduleId/disposition')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.cancelSchedule)
  @documentRadiologyCommand(
    'cancelScheduleRadiology',
    'Cancel a schedule or record it as missed',
    scheduleId,
  )
  async cancelSchedule(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Body({ schema: cancelScheduleBody })
    body: z.output<typeof cancelScheduleBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.cancelSchedule(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, scheduleId, { scheduleId: id });
  }

  @Post('schedules/:scheduleId/preparation')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.preparation)
  @documentRadiologyCommand(
    'recordPreparationRadiology',
    'Record human evidence for the exact preparation requirement',
    evidenceId,
  )
  async recordPreparation(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Body({ schema: preparationBody }) body: z.output<typeof preparationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.recordPreparation(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, evidenceId, { evidenceId: id });
  }

  @Post('schedules/:scheduleId/clearance')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.clearance)
  @documentRadiologyCommand(
    'recordClearanceRadiology',
    'Record the authorized human clearance decision',
    clearanceId,
  )
  async recordClearance(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Body({ schema: clearanceBody }) body: z.output<typeof clearanceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.recordClearance(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, clearanceId, { clearanceId: id });
  }

  @Post('schedules/:scheduleId/transport-links')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.transport)
  @documentRadiologyCommand(
    'linkTransportRadiology',
    'Link the effective plan of an outbound or return journey',
    transportLinkId,
  )
  async linkTransport(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Body({ schema: transportBody }) body: z.output<typeof transportBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.linkTransport(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, transportLinkId, { transportLinkId: id });
  }

  @Post('schedules/:scheduleId/arrival')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.arrival)
  @documentRadiologyCommand(
    'confirmArrivalRadiology',
    'Confirm patient arrival at the scheduled room',
    arrivalId,
  )
  async confirmArrival(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Body({ schema: arrivalBody }) body: z.output<typeof arrivalBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.confirmArrival(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, arrivalId, { arrivalId: id });
  }

  @Post('schedules/:scheduleId/start')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.start)
  @documentRadiologyCommand(
    'startExamRadiology',
    'Start a cleared examination using its accepted operator and reservation',
    executionId,
  )
  async startExam(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.startExam(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, executionId, { executionId: id });
  }

  @Post('executions/:executionId/outcome')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.end)
  @documentRadiologyCommand(
    'endExamRadiology',
    'Complete the examination or record the required technical interruption',
    executionId,
  )
  async endExam(
    @Req() request: Request,
    @Param({ schema: executionId }) path: z.output<typeof executionId>,
    @Body({ schema: endBody }) body: z.output<typeof endBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.endExam(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, executionId, { executionId: id });
  }

  @Post('executions/:executionId/studies')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.study)
  @documentRadiologyCommand(
    'registerStudyRadiology',
    'Register metadata for the exact completed examination',
    studyId,
  )
  async registerStudy(
    @Req() request: Request,
    @Param({ schema: executionId }) path: z.output<typeof executionId>,
    @Body({ schema: studyBody }) body: z.output<typeof studyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.registerStudy(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, studyId, { studyId: id });
  }
}
