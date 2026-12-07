/**
 * Appointment calls through the canonical typed client (P16.06 / P16.06.01).
 *
 * Every call goes through `useHospitalApi()`: Bearer token, verified
 * `X-Hospital-Id` (the SAME hospital as the metadata and permissions),
 * request id, context abort signal, stale-response discard and central
 * revocation handling. Every command carries the caller-supplied
 * Idempotency-Key of ONE logical action plus the expected `version` or
 * `calendarRevision` from the authoritative record; nothing is retried here.
 * Results live in component memory only.
 */
import { useMemo } from 'react';

import type { Instant, LocalDate } from '@/design-system/components/forms/date-time-values';
import type { ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import type { AppointmentPerspective } from '../ops/ops-access';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  toAppointmentBooking,
  toAppointmentCalendar,
  toAppointmentDepartment,
  toAppointmentDoctor,
  toAppointmentException,
  toAppointmentIdResult,
  toAppointmentSchedule,
  toAppointmentType,
  toAvailabilitySlot,
  toBookingEvent,
  toExceptionIdResult,
  toReceptionPatient,
  toScheduleIdResult,
  type AppointmentBooking,
  type AppointmentCalendar,
  type AppointmentDepartment,
  type AppointmentDoctor,
  type AppointmentException,
  type AppointmentSchedule,
  type AppointmentType,
  type AvailabilitySlot,
  type BookingEvent,
  type BookingStatus,
  type BookingWindow,
  type ChoosableReason,
  type ExceptionKind,
  type ReceptionPatient,
} from './appointment-contracts';

type PageRequest = { cursor: string | null; limit: number };
type Calendar = { readonly providerId: string; readonly departmentId: string };

/** One logical Appointment mutation (contract operations only). */
export type AppointmentAction =
  | { readonly kind: 'bookSelf'; readonly providerId: string; readonly appointmentTypeId: string; readonly startsAt: string }
  | { readonly kind: 'bookAssisted'; readonly providerId: string; readonly appointmentTypeId: string; readonly startsAt: string; readonly patientId: string }
  | { readonly kind: 'confirm' | 'checkIn' | 'noShow' | 'start' | 'complete'; readonly appointmentId: string; readonly version: number }
  | { readonly kind: 'reject' | 'cancel'; readonly appointmentId: string; readonly version: number; readonly reason: ChoosableReason }
  | {
      readonly kind: 'reschedule';
      readonly appointmentId: string;
      readonly version: number;
      readonly reason: ChoosableReason;
      readonly providerId: string;
      readonly startsAt: string;
    }
  | {
      readonly kind: 'createSchedule';
      readonly providerId: string;
      readonly departmentId: string;
      readonly calendarRevision: string;
      readonly weekday: number;
      readonly startMinute: number;
      readonly endMinute: number;
      readonly validFrom: LocalDate;
      readonly validUntil: LocalDate;
    }
  | { readonly kind: 'retireSchedule'; readonly providerId: string; readonly departmentId: string; readonly scheduleId: string; readonly calendarRevision: string }
  | {
      readonly kind: 'createException';
      readonly providerId: string;
      readonly departmentId: string;
      readonly calendarRevision: string;
      readonly exceptionKind: ExceptionKind;
      readonly startsAt: string;
      readonly endsAt: string;
    }
  | { readonly kind: 'retireException'; readonly providerId: string; readonly departmentId: string; readonly exceptionId: string; readonly calendarRevision: string };

export type AppointmentActionResult = { readonly id: string };

const idResult = (r: ApiResult<{ readonly data: unknown }>, project: (v: unknown) => string | null): ApiResult<AppointmentActionResult> =>
  r.ok ? { ...r, data: { id: project(r.data.data)! } } : r;

export type BookingFilter = {
  readonly perspective: AppointmentPerspective;
  /** Required for `reception` (the department the receptionist works in). */
  readonly departmentId: string | null;
  readonly status: BookingStatus | null;
  readonly window: BookingWindow | null;
};

export function bookingFilterKey(f: BookingFilter): string {
  return `${f.perspective}|${f.departmentId ?? '-'}|${f.status ?? '-'}|${f.window ?? '-'}`;
}

export function createAppointmentApi(call: HospitalCall) {
  const calendarPath = (c: Calendar) => ({ providerId: c.providerId, departmentId: c.departmentId });
  return {
    departmentsPage: (request: PageRequest): Promise<CursorPage<AppointmentDepartment>> =>
      pageOf(call('listAppointmentDepartments', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toAppointmentDepartment) }), toAppointmentDepartment),

    doctorsPage:
      (departmentId: string, specialization: string | null) =>
      (request: PageRequest): Promise<CursorPage<AppointmentDoctor>> =>
        pageOf(
          call('listAppointmentDoctors', {
            pathParams: { departmentId },
            query: { ...pageQuery(request.cursor, request.limit), ...(specialization ? { specialization } : {}) },
            validate: pageValidator(toAppointmentDoctor),
          }),
          toAppointmentDoctor,
        ),

    typesPage:
      (departmentId: string) =>
      (request: PageRequest): Promise<CursorPage<AppointmentType>> =>
        pageOf(call('listAppointmentTypes', { pathParams: { departmentId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toAppointmentType) }), toAppointmentType),

    /** Read projection of free slots in [from, until) (≤ 31 days); not a reservation. */
    availabilityPage:
      (search: { readonly providerId: string; readonly appointmentTypeId: string; readonly from: Instant; readonly until: Instant }) =>
      (request: PageRequest): Promise<CursorPage<AvailabilitySlot>> =>
        pageOf(
          call('searchAppointmentAvailability', {
            query: { ...pageQuery(request.cursor, request.limit), providerId: search.providerId, appointmentTypeId: search.appointmentTypeId, from: search.from, until: search.until },
            validate: pageValidator(toAvailabilitySlot),
          }),
          toAvailabilitySlot,
        ),

    bookingsPage:
      (f: BookingFilter) =>
      (request: PageRequest): Promise<CursorPage<AppointmentBooking>> =>
        pageOf(
          call('listAppointmentBookings', {
            query: {
              ...pageQuery(request.cursor, request.limit),
              perspective: f.perspective,
              ...(f.departmentId ? { departmentId: f.departmentId } : {}),
              ...(f.status ? { status: f.status } : {}),
              ...(f.window ? { window: f.window } : {}),
            },
            validate: pageValidator(toAppointmentBooking),
          }),
          toAppointmentBooking,
        ),

    booking: async (appointmentId: string, perspective: AppointmentPerspective, departmentId: string | null): Promise<ApiResult<AppointmentBooking>> =>
      mapResource(
        await call('getAppointmentBooking', {
          pathParams: { appointmentId },
          query: { perspective, ...(departmentId ? { departmentId } : {}) },
          validate: resourceValidator(toAppointmentBooking),
        }),
        toAppointmentBooking,
      ),

    historyPage:
      (appointmentId: string, perspective: AppointmentPerspective, departmentId: string | null) =>
      (request: PageRequest): Promise<CursorPage<BookingEvent>> =>
        pageOf(
          call('listAppointmentBookingHistory', {
            pathParams: { appointmentId },
            query: { ...pageQuery(request.cursor, request.limit), perspective, ...(departmentId ? { departmentId } : {}) },
            validate: pageValidator(toBookingEvent),
          }),
          toBookingEvent,
        ),

    /** Exact record-code lookup in one department (reception). Returns only the id and the code. */
    lookupPatient: async (departmentId: string, recordCode: string): Promise<ApiResult<ReceptionPatient>> =>
      mapResource(
        await call('lookupAppointmentPatient', { pathParams: { departmentId }, query: { recordCode }, validate: resourceValidator(toReceptionPatient) }),
        toReceptionPatient,
      ),

    calendarsPage: (request: PageRequest): Promise<CursorPage<AppointmentCalendar>> =>
      pageOf(call('listOwnAppointmentCalendars', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toAppointmentCalendar) }), toAppointmentCalendar),

    calendar: async (c: Calendar): Promise<ApiResult<AppointmentCalendar>> =>
      mapResource(await call('getAppointmentCalendar', { pathParams: calendarPath(c), validate: resourceValidator(toAppointmentCalendar) }), toAppointmentCalendar),

    schedulesPage:
      (c: Calendar) =>
      (request: PageRequest): Promise<CursorPage<AppointmentSchedule>> =>
        pageOf(call('listAppointmentSchedules', { pathParams: calendarPath(c), query: pageQuery(request.cursor, request.limit), validate: pageValidator(toAppointmentSchedule) }), toAppointmentSchedule),

    exceptionsPage:
      (c: Calendar) =>
      (request: PageRequest): Promise<CursorPage<AppointmentException>> =>
        pageOf(
          call('listAppointmentExceptions', { pathParams: calendarPath(c), query: pageQuery(request.cursor, request.limit), validate: pageValidator(toAppointmentException) }),
          toAppointmentException,
        ),

    /** Runs ONE logical action with its Idempotency-Key. Never retries. */
    run: async (action: AppointmentAction, idempotencyKey: string): Promise<ApiResult<AppointmentActionResult>> => {
      const appointmentResult = resourceValidator(toAppointmentIdResult);
      switch (action.kind) {
        case 'bookSelf':
          return idResult(
            await call('bookOwnAppointment', {
              idempotencyKey,
              body: { providerId: action.providerId, appointmentTypeId: action.appointmentTypeId, startsAt: action.startsAt },
              validate: appointmentResult,
            }),
            toAppointmentIdResult,
          );
        case 'bookAssisted':
          return idResult(
            await call('bookAssistedAppointment', {
              idempotencyKey,
              body: { providerId: action.providerId, appointmentTypeId: action.appointmentTypeId, startsAt: action.startsAt, patientId: action.patientId },
              validate: appointmentResult,
            }),
            toAppointmentIdResult,
          );
        case 'confirm':
          return idResult(await call('confirmAppointmentBooking', { idempotencyKey, pathParams: { appointmentId: action.appointmentId }, body: { version: action.version }, validate: appointmentResult }), toAppointmentIdResult);
        case 'checkIn':
          return idResult(await call('checkInAppointment', { idempotencyKey, pathParams: { appointmentId: action.appointmentId }, body: { version: action.version }, validate: appointmentResult }), toAppointmentIdResult);
        case 'noShow':
          return idResult(await call('recordAppointmentNoShow', { idempotencyKey, pathParams: { appointmentId: action.appointmentId }, body: { version: action.version }, validate: appointmentResult }), toAppointmentIdResult);
        case 'start':
          return idResult(await call('startAppointmentVisit', { idempotencyKey, pathParams: { appointmentId: action.appointmentId }, body: { version: action.version }, validate: appointmentResult }), toAppointmentIdResult);
        case 'complete':
          return idResult(await call('completeAppointmentVisit', { idempotencyKey, pathParams: { appointmentId: action.appointmentId }, body: { version: action.version }, validate: appointmentResult }), toAppointmentIdResult);
        case 'reject':
          return idResult(
            await call('rejectAppointmentBooking', { idempotencyKey, pathParams: { appointmentId: action.appointmentId }, body: { version: action.version, reason: action.reason }, validate: appointmentResult }),
            toAppointmentIdResult,
          );
        case 'cancel':
          return idResult(
            await call('cancelAppointmentBooking', { idempotencyKey, pathParams: { appointmentId: action.appointmentId }, body: { version: action.version, reason: action.reason }, validate: appointmentResult }),
            toAppointmentIdResult,
          );
        case 'reschedule':
          return idResult(
            await call('rescheduleAppointmentBooking', {
              idempotencyKey,
              pathParams: { appointmentId: action.appointmentId },
              body: { version: action.version, reason: action.reason, providerId: action.providerId, startsAt: action.startsAt },
              validate: appointmentResult,
            }),
            toAppointmentIdResult,
          );
        case 'createSchedule':
          return idResult(
            await call('createAppointmentSchedule', {
              idempotencyKey,
              pathParams: calendarPath(action),
              body: {
                calendarRevision: action.calendarRevision,
                weekday: action.weekday,
                startMinute: action.startMinute,
                endMinute: action.endMinute,
                validFrom: action.validFrom,
                validUntil: action.validUntil,
              },
              validate: resourceValidator(toScheduleIdResult),
            }),
            toScheduleIdResult,
          );
        case 'retireSchedule':
          return idResult(
            await call('retireAppointmentSchedule', {
              idempotencyKey,
              pathParams: { ...calendarPath(action), scheduleId: action.scheduleId },
              body: { calendarRevision: action.calendarRevision },
              validate: resourceValidator(toScheduleIdResult),
            }),
            toScheduleIdResult,
          );
        case 'createException':
          return idResult(
            await call('createAppointmentException', {
              idempotencyKey,
              pathParams: calendarPath(action),
              body: { calendarRevision: action.calendarRevision, kind: action.exceptionKind, startsAt: action.startsAt, endsAt: action.endsAt },
              validate: resourceValidator(toExceptionIdResult),
            }),
            toExceptionIdResult,
          );
        case 'retireException':
          return idResult(
            await call('retireAppointmentException', {
              idempotencyKey,
              pathParams: { ...calendarPath(action), exceptionId: action.exceptionId },
              body: { calendarRevision: action.calendarRevision },
              validate: resourceValidator(toExceptionIdResult),
            }),
            toExceptionIdResult,
          );
      }
    },
  };
}

export type AppointmentApi = ReturnType<typeof createAppointmentApi>;

export function useAppointmentApi(): AppointmentApi {
  const call = useHospitalApi();
  return useMemo(() => createAppointmentApi(call), [call]);
}

/** Two actions are the same logical mutation when every field is equal (same key reused only then). */
export function sameAppointmentAction(a: AppointmentAction, b: AppointmentAction): boolean {
  const ka = Object.keys(a) as (keyof typeof a)[];
  return ka.length === Object.keys(b).length && ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}
