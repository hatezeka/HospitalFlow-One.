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
import { RequireAnyPermission } from '../authorization/permission-requirements.js';
import {
  appointmentCommandErrors,
  calendarException,
  calendarPermissions,
  calendarSchedule,
  createExceptionBody,
  createScheduleBody,
  emptyAppointmentQuery,
  exceptionId,
  providerCalendar,
  revisionBody,
  scheduleId,
} from './appointment-contracts.js';
import { AppointmentCommandsService } from './appointment-commands.service.js';

@HospitalApiController('appointments')
export class AppointmentCalendarCommandsController {
  constructor(
    @Inject(AppointmentCommandsService)
    private readonly commands: AppointmentCommandsService,
  ) {}

  @Post('calendars/:providerId/departments/:departmentId/schedules')
  @HttpCode(200)
  @RequireAnyPermission(...calendarPermissions)
  @DocumentHttpOperation({
    operationId: 'createAppointmentSchedule',
    summary: 'Create a recurring calendar rule',
    description: 'Supply the current calendar revision for a new change.',
    success: { kind: 'resource', schema: scheduleId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async createSchedule(
    @Req() request: Request,
    @Param({ schema: providerCalendar })
    path: z.output<typeof providerCalendar>,
    @Body({ schema: createScheduleBody })
    body: z.output<typeof createScheduleBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.createSchedule(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, scheduleId, { scheduleId: id });
  }

  @Post(
    'calendars/:providerId/departments/:departmentId/schedules/:scheduleId/retire',
  )
  @HttpCode(200)
  @RequireAnyPermission(...calendarPermissions)
  @DocumentHttpOperation({
    operationId: 'retireAppointmentSchedule',
    summary: 'Retire a schedule rule while preserving history',
    description: 'Supply the current calendar revision for a new change.',
    success: { kind: 'resource', schema: scheduleId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async retireSchedule(
    @Req() request: Request,
    @Param({ schema: calendarSchedule })
    path: z.output<typeof calendarSchedule>,
    @Body({ schema: revisionBody }) body: z.output<typeof revisionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.retireSchedule(
      request,
      path,
      path.scheduleId,
      body.calendarRevision,
      requireIdempotencyKey(request),
    );
    return successResponse(request, scheduleId, { scheduleId: id });
  }

  @Post('calendars/:providerId/departments/:departmentId/exceptions')
  @HttpCode(200)
  @RequireAnyPermission(...calendarPermissions)
  @DocumentHttpOperation({
    operationId: 'createAppointmentException',
    summary: 'Create a calendar availability exception',
    description: 'Supply the current calendar revision for a new change.',
    success: { kind: 'resource', schema: exceptionId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async createException(
    @Req() request: Request,
    @Param({ schema: providerCalendar })
    path: z.output<typeof providerCalendar>,
    @Body({ schema: createExceptionBody })
    body: z.output<typeof createExceptionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.createException(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, exceptionId, { exceptionId: id });
  }

  @Post(
    'calendars/:providerId/departments/:departmentId/exceptions/:exceptionId/retire',
  )
  @HttpCode(200)
  @RequireAnyPermission(...calendarPermissions)
  @DocumentHttpOperation({
    operationId: 'retireAppointmentException',
    summary: 'Retire an exception while preserving history',
    description: 'Supply the current calendar revision for a new change.',
    success: { kind: 'resource', schema: exceptionId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async retireException(
    @Req() request: Request,
    @Param({ schema: calendarException })
    path: z.output<typeof calendarException>,
    @Body({ schema: revisionBody }) body: z.output<typeof revisionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.retireException(
      request,
      path,
      path.exceptionId,
      body.calendarRevision,
      requireIdempotencyKey(request),
    );
    return successResponse(request, exceptionId, { exceptionId: id });
  }
}
