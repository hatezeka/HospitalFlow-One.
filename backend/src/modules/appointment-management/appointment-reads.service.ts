import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import {
  CursorCodec,
  type CursorPosition,
  type CursorScope,
} from '../../http/cursor-codec.js';
import { pageFromLookahead } from '../../http/pagination.js';
import { CareContextService } from '../contextual-access/care-context.service.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import {
  assistedBookingPermissions,
  availabilityPermissions,
  bookingPerspectivePermissions,
  calendarPermissions,
  directoryPermissions,
  ownCalendarPermissions,
  type appointmentDepartmentView,
  type appointmentEventView,
  type appointmentHistoryPage,
  type appointmentSlotView,
  type appointmentTypeView,
  type availabilityPage,
  type bookingPage,
  type bookingScope,
  type bookingView,
  type calendarView,
  type doctorDirectoryPage,
  type exceptionView,
  type providerCalendar,
  type providerDirectoryView,
  type receptionPatientView,
  type scheduleView,
} from './appointment-contracts.js';
import { rethrowAppointmentFailure } from './appointment-errors.js';

type Page = { limit: number; cursor?: string };
type Department = z.output<typeof appointmentDepartmentView>;
type Directory = z.output<typeof providerDirectoryView>;
type AppointmentType = z.output<typeof appointmentTypeView>;
type Slot = z.output<typeof appointmentSlotView>;
type Calendar = z.output<typeof providerCalendar>;
type CalendarView = z.output<typeof calendarView>;
type Schedule = z.output<typeof scheduleView>;
type Exception = z.output<typeof exceptionView>;
type Patient = z.output<typeof receptionPatientView>;
type Bookings = z.output<typeof bookingPage>;
type BookingScope = z.output<typeof bookingScope>;
type Booking = z.output<typeof bookingView>;
type AppointmentEvent = z.output<typeof appointmentEventView>;
type Collection<Row> = {
  name: string;
  permissions: OperationPermissions;
  mode?: 'ALL' | 'ANY';
  order: string;
  filters?: CursorScope['filters'];
  position(row: Row): CursorPosition;
};

const idPosition = (id: string) => ({
  id,
  timestamp: '1970-01-01T00:00:00.000Z',
});
const afterId = (field: Prisma.Sql, cursor: CursorPosition | null) =>
  cursor ? Prisma.sql`WHERE ${field} > ${cursor.id}::uuid` : Prisma.empty;
const calendarSelect = Prisma.sql`SELECT provider_id AS "providerId", department_id AS "departmentId",
  department_name AS "departmentName", calendar_revision AS "calendarRevision", time_zone AS "timeZone"`;

@Injectable()
export class AppointmentReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
    @Inject(CareContextService) private readonly care: CareContextService,
  ) {}

  private page<Row>(
    request: Request,
    page: Page,
    collection: Collection<Row>,
    rows: (
      tx: Prisma.TransactionClient,
      h: string,
      cursor: CursorPosition | null,
      take: number,
    ) => Promise<Row[]>,
  ) {
    return this.operations.execute(
      request,
      collection.permissions,
      async (tx, h) => {
        const { subject, membershipId } =
          this.hospitals.requireContext(request);
        const scope: CursorScope = {
          collection: collection.name,
          hospitalId: h,
          subject,
          membershipId,
          order: collection.order,
          filters: collection.filters ?? [],
        };
        const cursor = page.cursor
          ? this.cursors.decode(page.cursor, scope)
          : null;
        const result = await rows(tx, h, cursor, page.limit + 1).catch(
          rethrowAppointmentFailure,
        );
        return pageFromLookahead(result, page.limit, (row) =>
          this.cursors.encode(collection.position(row), scope),
        );
      },
      collection.mode ?? 'ALL',
    );
  }

  departments(request: Request, query: Page) {
    return this.page<Department>(
      request,
      query,
      {
        name: 'appointment.departments',
        permissions: directoryPermissions,
        order: 'departmentId:asc',
        position: (row) => idPosition(row.departmentId),
      },
      (tx, h, cursor, take) => tx.$queryRaw<Department[]>`
      SELECT department_id AS "departmentId", code, name
      FROM hospitalflow_appointments.read_appointment_departments(
        ${h}::uuid, ${cursor?.id ?? null}::uuid, ${take}::integer)
      ORDER BY department_id
    `,
    );
  }

  doctors(
    request: Request,
    departmentId: string,
    query: z.output<typeof doctorDirectoryPage>,
  ) {
    return this.page<Directory>(
      request,
      query,
      {
        name: 'appointment.doctors',
        permissions: directoryPermissions,
        order: 'providerId:asc',
        filters: [departmentId, query.specialization ?? null],
        position: (row) => idPosition(row.providerId),
      },
      (tx, h, cursor, take) => tx.$queryRaw<Directory[]>`
      SELECT provider_id AS "providerId", professional_name AS "professionalName",
        department_id AS "departmentId", specializations
      FROM hospitalflow_appointments.directory(
        ${h}::uuid, ${departmentId}::uuid, ${query.specialization ?? null}::text)
      ${afterId(Prisma.sql`provider_id`, cursor)}
      ORDER BY provider_id LIMIT ${take}
    `,
    );
  }

  types(request: Request, departmentId: string, query: Page) {
    return this.page<AppointmentType>(
      request,
      query,
      {
        name: 'appointment.types',
        permissions: directoryPermissions,
        order: 'typeId:asc',
        filters: [departmentId],
        position: (row) => idPosition(row.appointmentTypeId),
      },
      (tx, h, cursor, take) => tx.$queryRaw<AppointmentType[]>`
      SELECT type_id AS "appointmentTypeId", code, label, duration_minutes AS "durationMinutes",
        requires_confirmation AS "requiresConfirmation", specialization
      FROM hospitalflow_appointments.list_types(${h}::uuid, ${departmentId}::uuid)
      ${afterId(Prisma.sql`type_id`, cursor)}
      ORDER BY type_id LIMIT ${take}
    `,
    );
  }

  availability(request: Request, query: z.output<typeof availabilityPage>) {
    return this.page<Slot>(
      request,
      query,
      {
        name: 'appointment.availability',
        permissions: availabilityPermissions,
        order: 'startsAt:asc',
        filters: [
          query.providerId,
          query.appointmentTypeId,
          query.from,
          query.until,
        ],
        position: (row) => ({ timestamp: row.startsAt, id: query.providerId }),
      },
      (tx, h, cursor, take) => tx.$queryRaw<Slot[]>`
      SELECT starts_at AS "startsAt", ends_at AS "endsAt"
      FROM hospitalflow_appointments.availability(
        ${h}::uuid, ${query.providerId}::uuid, ${query.appointmentTypeId}::uuid,
        ${query.from}::text, ${query.until}::text)
      WHERE (${cursor?.timestamp ?? null}::text IS NULL OR starts_at > ${cursor?.timestamp ?? null}::text)
      ORDER BY starts_at LIMIT ${take}
    `,
    );
  }

  ownCalendars(request: Request, query: Page) {
    return this.page<CalendarView>(
      request,
      query,
      {
        name: 'appointment.calendars',
        permissions: ownCalendarPermissions,
        order: 'departmentId:asc',
        position: (row) => idPosition(row.departmentId),
      },
      (tx, h, cursor, take) => tx.$queryRaw<CalendarView[]>`
      ${calendarSelect} FROM hospitalflow_appointments.read_appointment_calendars(
        ${h}::uuid, NULL::uuid, NULL::uuid, ${cursor?.id ?? null}::uuid, ${take}::integer)
      ORDER BY department_id
    `,
    );
  }

  calendar(request: Request, scope: Calendar) {
    return this.operations.execute(
      request,
      calendarPermissions,
      async (tx, h) => {
        const [row] = await tx.$queryRaw<CalendarView[]>`
        ${calendarSelect} FROM hospitalflow_appointments.read_appointment_calendars(
          ${h}::uuid, ${scope.providerId}::uuid, ${scope.departmentId}::uuid, NULL::uuid, 1)
      `;
        return requireResource(row);
      },
      'ANY',
    );
  }

  schedules(request: Request, scope: Calendar, query: Page) {
    return this.page<Schedule>(
      request,
      query,
      {
        name: 'appointment.schedules',
        permissions: calendarPermissions,
        mode: 'ANY',
        order: 'scheduleId:asc',
        filters: [scope.providerId, scope.departmentId],
        position: (row) => idPosition(row.scheduleId),
      },
      (tx, h, cursor, take) => tx.$queryRaw<Schedule[]>`
      SELECT schedule_id AS "scheduleId", weekday, start_minute AS "startMinute", end_minute AS "endMinute",
        to_char(valid_from, 'YYYY-MM-DD') AS "validFrom", to_char(valid_until, 'YYYY-MM-DD') AS "validUntil", retired_at AS "retiredAt"
      FROM hospitalflow_appointments.list_schedules(${h}::uuid, ${scope.providerId}::uuid, ${scope.departmentId}::uuid)
      ${afterId(Prisma.sql`schedule_id`, cursor)}
      ORDER BY schedule_id LIMIT ${take}
    `,
    );
  }

  exceptions(request: Request, scope: Calendar, query: Page) {
    return this.page<Exception>(
      request,
      query,
      {
        name: 'appointment.exceptions',
        permissions: calendarPermissions,
        mode: 'ANY',
        order: 'exceptionId:asc',
        filters: [scope.providerId, scope.departmentId],
        position: (row) => idPosition(row.exceptionId),
      },
      (tx, h, cursor, take) => tx.$queryRaw<Exception[]>`
      SELECT exception_id AS "exceptionId", kind::text, starts_at AS "startsAt",
        ends_at AS "endsAt", retired_at AS "retiredAt"
      FROM hospitalflow_appointments.list_exceptions(${h}::uuid, ${scope.providerId}::uuid, ${scope.departmentId}::uuid)
      ${afterId(Prisma.sql`exception_id`, cursor)}
      ORDER BY exception_id LIMIT ${take}
    `,
    );
  }

  receptionPatient(request: Request, departmentId: string, recordCode: string) {
    return this.operations.execute(
      request,
      assistedBookingPermissions,
      async (tx, h) => {
        const [row] = await tx.$queryRaw<Patient[]>`
        SELECT patient_id AS "patientId", record_code AS "recordCode"
        FROM hospitalflow_appointments.lookup_appointment_patient(${h}::uuid, ${departmentId}::uuid, ${recordCode}::text)
      `;
        return requireResource(row);
      },
    );
  }

  private async scopeKey(
    tx: Prisma.TransactionClient,
    h: string,
    scope: BookingScope,
  ) {
    if (scope.perspective === 'self')
      return (await this.care.ownPatient(tx, h)).patientId;
    return scope.departmentId ?? null;
  }

  private async bookingRows(
    tx: Prisma.TransactionClient,
    h: string,
    scope: BookingScope,
    filter: Pick<Bookings, 'status' | 'window'>,
    targetId: string | null,
    cursor: CursorPosition | null,
    take: number,
  ) {
    const key = await this.scopeKey(tx, h, scope);
    return tx.$queryRaw<Booking[]>`
      SELECT appointment_id AS "appointmentId", patient_id AS "patientId", provider_id AS "providerId",
        department_id AS "departmentId", appointment_type_id AS "appointmentTypeId",
        rescheduled_from_id AS "rescheduledFromId", starts_at_utc AS "startsAt", ends_at_utc AS "endsAt",
        duration_minutes AS "durationMinutes", time_zone AS "timeZone", appointment_status AS status,
        hold_until_utc AS "holdUntil", reason, checked_in_at_utc AS "checkedInAt", started_at_utc AS "startedAt",
        finished_at_utc AS "finishedAt", version
      FROM hospitalflow_appointments.read_appointment_bookings(
        ${h}::uuid, ${scope.perspective}::text, ${key}::uuid, ${targetId}::uuid,
        ${filter.status ?? null}::hospitalflow_appointments.appointment_status, ${filter.window ?? null}::text,
        ${cursor?.timestamp ?? null}::timestamptz, ${cursor?.id ?? null}::uuid, ${take}::integer)
      ORDER BY starts_at_utc DESC, appointment_id DESC
    `;
  }

  bookings(request: Request, query: Bookings) {
    return this.page<Booking>(
      request,
      query,
      {
        name: 'appointment.bookings',
        permissions: bookingPerspectivePermissions[query.perspective],
        order: 'startsAt:desc,appointmentId:desc',
        filters: [
          query.perspective,
          query.departmentId ?? null,
          query.status ?? null,
          query.window ?? null,
        ],
        position: (row) => ({ timestamp: row.startsAt, id: row.appointmentId }),
      },
      (tx, h, cursor, take) =>
        this.bookingRows(tx, h, query, query, null, cursor, take),
    );
  }

  booking(request: Request, appointmentId: string, query: BookingScope) {
    return this.operations.execute(
      request,
      bookingPerspectivePermissions[query.perspective],
      async (tx, h) => {
        const [row] = await this.bookingRows(
          tx,
          h,
          query,
          {},
          appointmentId,
          null,
          1,
        );
        return requireResource(row);
      },
    );
  }

  history(
    request: Request,
    appointmentId: string,
    query: z.output<typeof appointmentHistoryPage>,
  ) {
    return this.page<AppointmentEvent>(
      request,
      query,
      {
        name: 'appointment.history',
        permissions: bookingPerspectivePermissions[query.perspective],
        order: 'occurredAt:desc,eventId:desc',
        filters: [query.perspective, query.departmentId ?? null, appointmentId],
        position: (row) => ({ timestamp: row.occurredAt, id: row.eventId }),
      },
      async (tx, h, cursor, take) => {
        const key = await this.scopeKey(tx, h, query);
        return tx.$queryRaw<AppointmentEvent[]>`
        SELECT event_id AS "eventId", event_type AS "eventType", occurred_at_utc AS "occurredAt", changes
        FROM hospitalflow_appointments.read_appointment_events(
          ${h}::uuid, ${query.perspective}::text, ${key}::uuid, ${appointmentId}::uuid,
          ${cursor?.timestamp ?? null}::timestamptz, ${cursor?.id ?? null}::uuid, ${take}::integer)
        ORDER BY occurred_at_utc DESC, event_id DESC
      `;
      },
    );
  }
}
