import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { CareContextService } from '../contextual-access/care-context.service.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import {
  assistedBookingPermissions,
  calendarPermissions,
  cancellationPermissions,
  checkInPermissions,
  confirmationPermissions,
  executionPermissions,
  noShowPermissions,
  ownBookingPermissions,
  reschedulingPermissions,
  type assistedAppointmentBody,
  type bookAppointmentBody,
  type createExceptionBody,
  type createScheduleBody,
  type providerCalendar,
  type reasonBody,
  type rescheduleBody,
} from './appointment-contracts.js';
import { rethrowAppointmentFailure } from './appointment-errors.js';

type Booking = z.output<typeof bookAppointmentBody>;
type Calendar = z.output<typeof providerCalendar>;
type Reason = z.output<typeof reasonBody>['reason'];
type CalendarOperation =
  | 'appt_schedule_create'
  | 'appt_schedule_retire'
  | 'appt_exception_create'
  | 'appt_exception_retire';

const transitions = {
  CONFIRMED: confirmationPermissions,
  REJECTED: confirmationPermissions,
  CANCELLED: cancellationPermissions,
  CHECKED_IN: checkInPermissions,
  IN_PROGRESS: executionPermissions,
  COMPLETED: executionPermissions,
  NO_SHOW: noShowPermissions,
} as const;

@Injectable()
export class AppointmentCommandsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(CareContextService) private readonly care: CareContextService,
  ) {}

  private command(
    request: Request,
    permissions: OperationPermissions,
    run: (tx: Prisma.TransactionClient, h: string) => Promise<string>,
    mode: 'ALL' | 'ANY' = 'ALL',
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        permissions,
        (tx, h) => run(tx, h).catch(rethrowAppointmentFailure),
        mode,
      ),
    );
  }

  private async identifier(tx: Prisma.TransactionClient, query: Prisma.Sql) {
    const [row] = await tx.$queryRaw<{ id: string }[]>(query);
    return requireResource(row).id;
  }

  private reserve(
    tx: Prisma.TransactionClient,
    h: string,
    patientId: string,
    data: Booking,
    retryKey: string,
  ) {
    return this.identifier(
      tx,
      Prisma.sql`
      SELECT hospitalflow_appointments.book(
        ${h}::uuid, ${patientId}::uuid, ${data.providerId}::uuid,
        ${data.appointmentTypeId}::uuid, ${data.startsAt}::text, ${retryKey}::uuid
      ) AS id
    `,
    );
  }

  bookOwn(request: Request, data: Booking, retryKey: string) {
    return this.command(request, ownBookingPermissions, async (tx, h) => {
      const { patientId } = await this.care.ownPatient(tx, h);
      return this.reserve(tx, h, patientId, data, retryKey);
    });
  }

  bookAssisted(
    request: Request,
    data: z.output<typeof assistedAppointmentBody>,
    retryKey: string,
  ) {
    return this.command(request, assistedBookingPermissions, (tx, h) =>
      this.reserve(tx, h, data.patientId, data, retryKey),
    );
  }

  transition(
    request: Request,
    appointmentId: string,
    status: keyof typeof transitions,
    version: number,
    retryKey: string,
    reason: Reason | null = null,
  ) {
    return this.command(
      request,
      transitions[status],
      (tx, h) =>
        this.identifier(
          tx,
          Prisma.sql`
      SELECT hospitalflow_appointments.transition(
        ${h}::uuid, ${appointmentId}::uuid, ${status}::hospitalflow_appointments.appointment_status,
        ${reason}::hospitalflow_appointments.change_reason, ${version}::integer, ${retryKey}::uuid
      ) AS id
    `,
        ),
      status === 'CANCELLED' ? 'ANY' : 'ALL',
    );
  }

  reschedule(
    request: Request,
    appointmentId: string,
    data: z.output<typeof rescheduleBody>,
    retryKey: string,
  ) {
    return this.command(
      request,
      reschedulingPermissions,
      (tx, h) =>
        this.identifier(
          tx,
          Prisma.sql`
      SELECT hospitalflow_appointments.reschedule(
        ${h}::uuid, ${appointmentId}::uuid, ${data.providerId}::uuid, ${data.startsAt}::text,
        ${data.reason}::hospitalflow_appointments.change_reason, ${data.version}::integer, ${retryKey}::uuid
      ) AS id
    `,
        ),
      'ANY',
    );
  }

  private changeCalendar(
    request: Request,
    calendar: Calendar,
    calendarRevision: string,
    resource: string | null,
    operation: CalendarOperation,
    retryKey: string,
    query: (h: string) => Prisma.Sql,
  ) {
    return this.command(
      request,
      calendarPermissions,
      async (tx, h) => {
        await tx.$queryRaw`
        SELECT hospitalflow_appointments.check_calendar_revision(
          ${h}::uuid, ${calendar.providerId}::uuid, ${calendar.departmentId}::uuid, ${resource}::uuid,
          ${operation}::text, ${calendarRevision}::bigint, ${retryKey}::uuid
        )::text
      `;
        return this.identifier(tx, query(h));
      },
      'ANY',
    );
  }

  createSchedule(
    request: Request,
    calendar: Calendar,
    data: z.output<typeof createScheduleBody>,
    retryKey: string,
  ) {
    return this.changeCalendar(
      request,
      calendar,
      data.calendarRevision,
      null,
      'appt_schedule_create',
      retryKey,
      (h) => Prisma.sql`
      SELECT hospitalflow_appointments.create_schedule(
        ${h}::uuid, ${calendar.providerId}::uuid, ${calendar.departmentId}::uuid,
        ${data.weekday}::integer, ${data.startMinute}::integer, ${data.endMinute}::integer,
        ${data.validFrom}::date, ${data.validUntil}::date, ${retryKey}::uuid
      ) AS id
    `,
    );
  }

  retireSchedule(
    request: Request,
    calendar: Calendar,
    scheduleId: string,
    revision: string,
    retryKey: string,
  ) {
    return this.changeCalendar(
      request,
      calendar,
      revision,
      scheduleId,
      'appt_schedule_retire',
      retryKey,
      (h) => Prisma.sql`
      SELECT hospitalflow_appointments.retire_schedule(${h}::uuid, ${scheduleId}::uuid, ${retryKey}::uuid) AS id
    `,
    );
  }

  createException(
    request: Request,
    calendar: Calendar,
    data: z.output<typeof createExceptionBody>,
    retryKey: string,
  ) {
    return this.changeCalendar(
      request,
      calendar,
      data.calendarRevision,
      null,
      'appt_exception_create',
      retryKey,
      (h) => Prisma.sql`
      SELECT hospitalflow_appointments.create_exception(
        ${h}::uuid, ${calendar.providerId}::uuid, ${calendar.departmentId}::uuid,
        ${data.kind}::hospitalflow_appointments.exception_kind,
        ${data.startsAt}::text, ${data.endsAt}::text, ${retryKey}::uuid
      ) AS id
    `,
    );
  }

  retireException(
    request: Request,
    calendar: Calendar,
    exceptionId: string,
    revision: string,
    retryKey: string,
  ) {
    return this.changeCalendar(
      request,
      calendar,
      revision,
      exceptionId,
      'appt_exception_retire',
      retryKey,
      (h) => Prisma.sql`
      SELECT hospitalflow_appointments.retire_exception(${h}::uuid, ${exceptionId}::uuid, ${retryKey}::uuid) AS id
    `,
    );
  }
}
