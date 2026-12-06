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
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import {
  appointmentCommandErrors,
  appointmentId,
  appointmentVersionBody,
  assistedAppointmentBody,
  assistedBookingPermissions,
  bookAppointmentBody,
  cancellationPermissions,
  checkInPermissions,
  confirmationPermissions,
  emptyAppointmentQuery,
  executionPermissions,
  noShowPermissions,
  ownBookingPermissions,
  reasonBody,
  rescheduleBody,
  reschedulingPermissions,
} from './appointment-contracts.js';
import { AppointmentCommandsService } from './appointment-commands.service.js';

@HospitalApiController('appointments')
export class AppointmentBookingCommandsController {
  constructor(
    @Inject(AppointmentCommandsService)
    private readonly commands: AppointmentCommandsService,
  ) {}

  @Post('bookings/self')
  @HttpCode(200)
  @RequireAllPermissions(...ownBookingPermissions)
  @DocumentHttpOperation({
    operationId: 'bookOwnAppointment',
    summary: 'Book an appointment for the verified patient',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async bookOwn(
    @Req() request: Request,
    @Body({ schema: bookAppointmentBody })
    body: z.output<typeof bookAppointmentBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.bookOwn(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/assisted')
  @HttpCode(200)
  @RequireAllPermissions(...assistedBookingPermissions)
  @DocumentHttpOperation({
    operationId: 'bookAssistedAppointment',
    summary:
      'Book an appointment for an active patient in a reception department',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async bookAssisted(
    @Req() request: Request,
    @Body({ schema: assistedAppointmentBody })
    body: z.output<typeof assistedAppointmentBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.bookAssisted(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/confirm')
  @HttpCode(200)
  @RequireAllPermissions(...confirmationPermissions)
  @DocumentHttpOperation({
    operationId: 'confirmAppointmentBooking',
    summary: 'Confirm a live requested appointment',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async confirm(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: appointmentVersionBody })
    body: z.output<typeof appointmentVersionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.transition(
      request,
      path.appointmentId,
      'CONFIRMED',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/reject')
  @HttpCode(200)
  @RequireAllPermissions(...confirmationPermissions)
  @DocumentHttpOperation({
    operationId: 'rejectAppointmentBooking',
    summary: 'Reject a live requested appointment with a reason',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async reject(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: reasonBody }) body: z.output<typeof reasonBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.transition(
      request,
      path.appointmentId,
      'REJECTED',
      body.version,
      requireIdempotencyKey(request),
      body.reason,
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/cancel')
  @HttpCode(200)
  @RequireAnyPermission(...cancellationPermissions)
  @DocumentHttpOperation({
    operationId: 'cancelAppointmentBooking',
    summary: 'Cancel an appointment under the authorized lifecycle',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async cancel(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: reasonBody }) body: z.output<typeof reasonBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.transition(
      request,
      path.appointmentId,
      'CANCELLED',
      body.version,
      requireIdempotencyKey(request),
      body.reason,
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/reschedule')
  @HttpCode(200)
  @RequireAnyPermission(...reschedulingPermissions)
  @DocumentHttpOperation({
    operationId: 'rescheduleAppointmentBooking',
    summary: 'Reschedule an appointment by creating a linked replacement',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async reschedule(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: rescheduleBody }) body: z.output<typeof rescheduleBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.reschedule(
      request,
      path.appointmentId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/check-in')
  @HttpCode(200)
  @RequireAllPermissions(...checkInPermissions)
  @DocumentHttpOperation({
    operationId: 'checkInAppointment',
    summary: "Record the patient's arrival within the check-in window",
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async checkIn(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: appointmentVersionBody })
    body: z.output<typeof appointmentVersionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.transition(
      request,
      path.appointmentId,
      'CHECKED_IN',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/start')
  @HttpCode(200)
  @RequireAllPermissions(...executionPermissions)
  @DocumentHttpOperation({
    operationId: 'startAppointmentVisit',
    summary: 'Start a checked-in visit for the assigned doctor',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async start(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: appointmentVersionBody })
    body: z.output<typeof appointmentVersionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.transition(
      request,
      path.appointmentId,
      'IN_PROGRESS',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...executionPermissions)
  @DocumentHttpOperation({
    operationId: 'completeAppointmentVisit',
    summary: 'Complete an active visit for the assigned doctor',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async complete(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: appointmentVersionBody })
    body: z.output<typeof appointmentVersionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.transition(
      request,
      path.appointmentId,
      'COMPLETED',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }

  @Post('bookings/:appointmentId/no-show')
  @HttpCode(200)
  @RequireAllPermissions(...noShowPermissions)
  @DocumentHttpOperation({
    operationId: 'recordAppointmentNoShow',
    summary: 'Record no-show for an elapsed confirmed appointment',
    description: 'appointmentId',
    success: { kind: 'resource', schema: appointmentId },
    idempotencyKey: true,
    errors: appointmentCommandErrors,
  })
  async noShow(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Body({ schema: appointmentVersionBody })
    body: z.output<typeof appointmentVersionBody>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const id = await this.commands.transition(
      request,
      path.appointmentId,
      'NO_SHOW',
      body.version,
      requireIdempotencyKey(request),
    );
    return successResponse(request, appointmentId, { appointmentId: id });
  }
}
