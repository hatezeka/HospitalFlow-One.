/**
 * Runtime validation and projection of the 26 published Appointment
 * operations (P09, verified INT-01 snapshot ea0aa30c, OpenAPI SHA-256
 * 6fdc76ba535817fff09002f4725da981d4d9f3febbf95fe5367a797de82e8805).
 * P16.06 MOB-OPS-02..10, P16.06.01 MOB-OPS-04.
 *
 * Every success body is validated before use and projected to the published
 * fields only. The contract publishes identifiers, codes, public doctor
 * names, appointment-type labels, statuses, UTC instants, versions and
 * calendar revisions. It publishes NO patient name, contact, diagnosis or
 * clinical record: none is requested or invented here. Reception sees a
 * patient only as `{ patientId, recordCode }` after an exact record-code
 * lookup.
 */
import { isLocalDate, type Instant, type LocalDate } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isBoundedText, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets

export const BOOKING_STATUSES = ['REQUESTED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
/** Reasons a person may choose (cancel, reject, reschedule). `HOLD_EXPIRED` is system-only. */
export const CHOOSABLE_REASONS = ['PATIENT_REQUEST', 'SCHEDULING_CHANGE', 'PROVIDER_UNAVAILABLE'] as const;
export type ChoosableReason = (typeof CHOOSABLE_REASONS)[number];
export const BOOKING_REASONS = [...CHOOSABLE_REASONS, 'HOLD_EXPIRED'] as const;
export type BookingReason = (typeof BOOKING_REASONS)[number];
export const EXCEPTION_KINDS = ['UNAVAILABLE', 'ADDITIONAL'] as const;
export type ExceptionKind = (typeof EXCEPTION_KINDS)[number];
export const BOOKING_WINDOWS = ['upcoming', 'history'] as const;
export type BookingWindow = (typeof BOOKING_WINDOWS)[number];

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
export const isBookingStatus = oneOf(BOOKING_STATUSES);
const isReason = oneOf(BOOKING_REASONS);
const isExceptionKind = oneOf(EXCEPTION_KINDS);
/** Published code pattern `^[A-Z0-9][A-Z0-9_-]*$`, 1..32. */
export const isCatalogCode = (v: unknown): v is string => typeof v === 'string' && v.length <= 32 && /^[A-Z0-9][A-Z0-9_-]*$/.test(v);
/** Decimal `bigint` calendar revision as text (`^(?:0|[1-9]\d*)$`, ≤ 19 digits). */
export const isCalendarRevision = (v: unknown): v is string => typeof v === 'string' && v.length <= 19 && /^(?:0|[1-9]\d*)$/.test(v);
const isZoneText = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;

// ---------------------------------------------------------------- records

export type AppointmentDepartment = { readonly departmentId: string; readonly code: string; readonly name: string };
export type AppointmentDoctor = { readonly departmentId: string; readonly providerId: string; readonly professionalName: string; readonly specializations: readonly string[] };
export type AppointmentType = {
  readonly appointmentTypeId: string;
  readonly code: string;
  readonly label: string;
  readonly durationMinutes: number;
  readonly requiresConfirmation: boolean;
  readonly specialization: string | null;
};
export type AvailabilitySlot = { readonly startsAt: Instant; readonly endsAt: Instant };
export type AppointmentBooking = {
  readonly appointmentId: string;
  readonly patientId: string;
  readonly providerId: string;
  readonly departmentId: string;
  readonly appointmentTypeId: string;
  readonly rescheduledFromId: string | null;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly timeZone: string;
  readonly durationMinutes: number;
  readonly status: BookingStatus;
  readonly holdUntil: Instant | null;
  readonly reason: BookingReason | null;
  readonly checkedInAt: Instant | null;
  readonly startedAt: Instant | null;
  readonly finishedAt: Instant | null;
  readonly version: number;
};
export type BookingEvent = {
  readonly eventId: string;
  readonly eventType: string;
  readonly occurredAt: Instant;
  readonly changes: {
    readonly from?: BookingStatus;
    readonly to?: BookingStatus;
    readonly reason?: BookingReason;
    readonly startsAt?: Instant;
    readonly endsAt?: Instant;
    readonly at?: Instant;
    readonly previousId?: string;
    readonly replacementId?: string;
  };
};
export type AppointmentCalendar = {
  readonly departmentId: string;
  readonly providerId: string;
  readonly departmentName: string;
  readonly calendarRevision: string;
  readonly timeZone: string;
};
export type AppointmentSchedule = {
  readonly scheduleId: string;
  readonly weekday: number;
  readonly startMinute: number;
  readonly endMinute: number;
  readonly validFrom: LocalDate;
  readonly validUntil: LocalDate;
  readonly retiredAt: Instant | null;
};
export type AppointmentException = {
  readonly exceptionId: string;
  readonly kind: ExceptionKind;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly retiredAt: Instant | null;
};
export type ReceptionPatient = { readonly patientId: string; readonly recordCode: string };

// ---------------------------------------------------------------- projections

export function toAppointmentDepartment(v: unknown): AppointmentDepartment | null {
  if (!isObject(v) || !isBackendUuid(v.departmentId) || !isBoundedText(v.code, 32) || !isBoundedText(v.name, 120)) return null;
  return { departmentId: v.departmentId, code: v.code, name: v.name };
}

export function toAppointmentDoctor(v: unknown): AppointmentDoctor | null {
  if (!isObject(v) || !isBackendUuid(v.departmentId) || !isBackendUuid(v.providerId) || !isBoundedText(v.professionalName, 120)) return null;
  if (!Array.isArray(v.specializations) || !v.specializations.every(isCatalogCode)) return null;
  return { departmentId: v.departmentId, providerId: v.providerId, professionalName: v.professionalName, specializations: [...(v.specializations as string[])] };
}

export function toAppointmentType(v: unknown): AppointmentType | null {
  if (!isObject(v) || !isBackendUuid(v.appointmentTypeId) || !isCatalogCode(v.code) || !isBoundedText(v.label, 120)) return null;
  if (!isInt(v.durationMinutes, 5, 480) || typeof v.requiresConfirmation !== 'boolean') return null;
  if (!(v.specialization === null || isCatalogCode(v.specialization))) return null;
  return {
    appointmentTypeId: v.appointmentTypeId,
    code: v.code,
    label: v.label,
    durationMinutes: v.durationMinutes,
    requiresConfirmation: v.requiresConfirmation,
    specialization: v.specialization as string | null,
  };
}

export function toAvailabilitySlot(v: unknown): AvailabilitySlot | null {
  if (!isObject(v) || !isInstant(v.startsAt) || !isInstant(v.endsAt)) return null;
  if (Date.parse(v.endsAt) <= Date.parse(v.startsAt)) return null;
  return { startsAt: v.startsAt, endsAt: v.endsAt };
}

export function toAppointmentBooking(v: unknown): AppointmentBooking | null {
  if (!isObject(v)) return null;
  if (![v.appointmentId, v.patientId, v.providerId, v.departmentId, v.appointmentTypeId].every(isBackendUuid) || !isNullableUuid(v.rescheduledFromId)) return null;
  if (!isInstant(v.startsAt) || !isInstant(v.endsAt) || !isZoneText(v.timeZone) || !isInt(v.durationMinutes, 5, 480)) return null;
  if (!isBookingStatus(v.status) || !(v.reason === null || isReason(v.reason)) || !isVersion(v.version)) return null;
  if (![v.holdUntil, v.checkedInAt, v.startedAt, v.finishedAt].every(isNullableInstant)) return null;
  return {
    appointmentId: v.appointmentId as string,
    patientId: v.patientId as string,
    providerId: v.providerId as string,
    departmentId: v.departmentId as string,
    appointmentTypeId: v.appointmentTypeId as string,
    rescheduledFromId: v.rescheduledFromId,
    startsAt: v.startsAt,
    endsAt: v.endsAt,
    timeZone: v.timeZone,
    durationMinutes: v.durationMinutes,
    status: v.status,
    holdUntil: v.holdUntil as Instant | null,
    reason: v.reason as BookingReason | null,
    checkedInAt: v.checkedInAt as Instant | null,
    startedAt: v.startedAt as Instant | null,
    finishedAt: v.finishedAt as Instant | null,
    version: v.version,
  };
}

const CHANGE_KEYS = ['from', 'to', 'reason', 'startsAt', 'endsAt', 'at', 'previousId', 'replacementId'] as const;

export function toBookingEvent(v: unknown): BookingEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || !isInstant(v.occurredAt) || !isObject(v.changes)) return null;
  if (typeof v.eventType !== 'string' || !/^appointment\.booking\.[a-z_]+$/.test(v.eventType)) return null;
  const c = v.changes;
  if (Object.keys(c).some((k) => !(CHANGE_KEYS as readonly string[]).includes(k))) return null;
  if (c.from !== undefined && !isBookingStatus(c.from)) return null;
  if (c.to !== undefined && !isBookingStatus(c.to)) return null;
  if (c.reason !== undefined && !isReason(c.reason)) return null;
  for (const k of ['startsAt', 'endsAt', 'at'] as const) if (c[k] !== undefined && !isInstant(c[k])) return null;
  for (const k of ['previousId', 'replacementId'] as const) if (c[k] !== undefined && !isBackendUuid(c[k])) return null;
  return { eventId: v.eventId, eventType: v.eventType, occurredAt: v.occurredAt, changes: { ...(c as BookingEvent['changes']) } };
}

export function toAppointmentCalendar(v: unknown): AppointmentCalendar | null {
  if (!isObject(v) || !isBackendUuid(v.departmentId) || !isBackendUuid(v.providerId) || !isBoundedText(v.departmentName, 120)) return null;
  if (!isCalendarRevision(v.calendarRevision) || !isZoneText(v.timeZone)) return null;
  return { departmentId: v.departmentId, providerId: v.providerId, departmentName: v.departmentName, calendarRevision: v.calendarRevision, timeZone: v.timeZone };
}

export function toAppointmentSchedule(v: unknown): AppointmentSchedule | null {
  if (!isObject(v) || !isBackendUuid(v.scheduleId) || !isInt(v.weekday, 1, 7) || !isInt(v.startMinute, 0, 1439) || !isInt(v.endMinute, 1, 1440)) return null;
  if (!isLocalDate(v.validFrom) || !isLocalDate(v.validUntil) || !isNullableInstant(v.retiredAt)) return null;
  return { scheduleId: v.scheduleId, weekday: v.weekday, startMinute: v.startMinute, endMinute: v.endMinute, validFrom: v.validFrom, validUntil: v.validUntil, retiredAt: v.retiredAt };
}

export function toAppointmentException(v: unknown): AppointmentException | null {
  if (!isObject(v) || !isBackendUuid(v.exceptionId) || !isExceptionKind(v.kind) || !isInstant(v.startsAt) || !isInstant(v.endsAt) || !isNullableInstant(v.retiredAt)) return null;
  return { exceptionId: v.exceptionId, kind: v.kind, startsAt: v.startsAt, endsAt: v.endsAt, retiredAt: v.retiredAt };
}

export function toReceptionPatient(v: unknown): ReceptionPatient | null {
  if (!isObject(v) || !isBackendUuid(v.patientId) || !isCatalogCode(v.recordCode)) return null;
  return { patientId: v.patientId, recordCode: v.recordCode };
}

export const toAppointmentIdResult = idOf('appointmentId');
export const toScheduleIdResult = idOf('scheduleId');
export const toExceptionIdResult = idOf('exceptionId');

// ---------------------------------------------------------------- operation inventory

/** The 26 published Appointment operations, by screen concern. */
export const APPOINTMENT_OPERATIONS = {
  departments: 'listAppointmentDepartments',
  doctors: 'listAppointmentDoctors',
  types: 'listAppointmentTypes',
  availability: 'searchAppointmentAvailability',
  bookings: 'listAppointmentBookings',
  booking: 'getAppointmentBooking',
  bookingHistory: 'listAppointmentBookingHistory',
  bookSelf: 'bookOwnAppointment',
  bookAssisted: 'bookAssistedAppointment',
  lookupPatient: 'lookupAppointmentPatient',
  confirm: 'confirmAppointmentBooking',
  reject: 'rejectAppointmentBooking',
  cancel: 'cancelAppointmentBooking',
  reschedule: 'rescheduleAppointmentBooking',
  checkIn: 'checkInAppointment',
  noShow: 'recordAppointmentNoShow',
  start: 'startAppointmentVisit',
  complete: 'completeAppointmentVisit',
  calendars: 'listOwnAppointmentCalendars',
  calendar: 'getAppointmentCalendar',
  schedules: 'listAppointmentSchedules',
  createSchedule: 'createAppointmentSchedule',
  retireSchedule: 'retireAppointmentSchedule',
  exceptions: 'listAppointmentExceptions',
  createException: 'createAppointmentException',
  retireException: 'retireAppointmentException',
} as const satisfies Record<string, OperationId>;

export type AppointmentOperationKey = keyof typeof APPOINTMENT_OPERATIONS;

export type OpsCriterion = `MOB-OPS-${'01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10' | '11' | '12' | '13' | '14' | '15' | '16' | '17' | '18' | '19' | '20'}`;

/** Primary acceptance criterion each Appointment operation serves (traceability). */
export const APPOINTMENT_OPERATION_CRITERIA: Record<AppointmentOperationKey, OpsCriterion> = {
  departments: 'MOB-OPS-03',
  doctors: 'MOB-OPS-03',
  types: 'MOB-OPS-03',
  availability: 'MOB-OPS-04',
  bookings: 'MOB-OPS-05',
  booking: 'MOB-OPS-05',
  bookingHistory: 'MOB-OPS-09',
  bookSelf: 'MOB-OPS-05',
  bookAssisted: 'MOB-OPS-06',
  lookupPatient: 'MOB-OPS-06',
  confirm: 'MOB-OPS-08',
  reject: 'MOB-OPS-08',
  cancel: 'MOB-OPS-08',
  reschedule: 'MOB-OPS-08',
  checkIn: 'MOB-OPS-09',
  noShow: 'MOB-OPS-09',
  start: 'MOB-OPS-09',
  complete: 'MOB-OPS-09',
  calendars: 'MOB-OPS-07',
  calendar: 'MOB-OPS-07',
  schedules: 'MOB-OPS-07',
  createSchedule: 'MOB-OPS-07',
  retireSchedule: 'MOB-OPS-07',
  exceptions: 'MOB-OPS-07',
  createException: 'MOB-OPS-07',
  retireException: 'MOB-OPS-07',
};
