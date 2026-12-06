import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { boundedInteger, uuidInput } from '../../http/request-fields.js';
import {
  instantInput,
  localDateInput,
  utcTimestampText,
} from '../../http/time-fields.js';
import {
  encounterContextPermissions,
  patientContextPermissions,
} from '../contextual-access/care-context.service.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const appointmentsPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/appointments';
export const directoryPermissions = [
  'appointment.directory.read',
] as const satisfies OperationPermissions;
export const availabilityPermissions = [
  'appointment.availability.read',
] as const satisfies OperationPermissions;
export const ownCalendarPermissions = [
  ...encounterContextPermissions,
  'appointment.schedule.manage.self',
] as const satisfies OperationPermissions;
export const calendarPermissions = [
  'appointment.schedule.manage.self',
  'appointment.schedule.manage',
] as const satisfies OperationPermissions;
export const assistedBookingPermissions = [
  'appointment.booking.create.assisted',
] as const satisfies OperationPermissions;
export const ownBookingPermissions = [
  ...patientContextPermissions,
  'appointment.booking.create.self',
] as const satisfies OperationPermissions;
export const readBookingPermissions = [
  'appointment.booking.read.self',
  'appointment.booking.read.assigned',
  'appointment.booking.read.reception',
] as const satisfies OperationPermissions;
export const bookingPerspectivePermissions = {
  self: [...patientContextPermissions, 'appointment.booking.read.self'],
  doctor: [...encounterContextPermissions, 'appointment.booking.read.assigned'],
  reception: ['appointment.booking.read.reception'],
} as const satisfies Record<string, OperationPermissions>;
export const confirmationPermissions = [
  'appointment.booking.confirm',
] as const satisfies OperationPermissions;
export const cancellationPermissions = [
  'appointment.booking.cancel.self',
  'appointment.booking.cancel.manage',
] as const satisfies OperationPermissions;
export const reschedulingPermissions = [
  'appointment.booking.reschedule.self',
  'appointment.booking.reschedule.manage',
] as const satisfies OperationPermissions;
export const checkInPermissions = [
  'appointment.check.in',
] as const satisfies OperationPermissions;
export const executionPermissions = [
  'appointment.execute',
] as const satisfies OperationPermissions;
export const noShowPermissions = [
  'appointment.no.show',
] as const satisfies OperationPermissions;

export const appointmentId = z.strictObject({ appointmentId: uuidInput });
export const appointmentDepartment = z.strictObject({
  departmentId: uuidInput,
});
export const providerCalendar = appointmentDepartment.extend({
  providerId: uuidInput,
});
export const scheduleId = z.strictObject({ scheduleId: uuidInput });
export const exceptionId = z.strictObject({ exceptionId: uuidInput });
export const calendarSchedule = providerCalendar.extend(scheduleId.shape);
export const calendarException = providerCalendar.extend(exceptionId.shape);
export const emptyAppointmentQuery = z.strictObject({});
export const appointmentPage = paginationQuery();

const publicCode = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[A-Z0-9][A-Z0-9_-]*$/);
export const doctorDirectoryPage = appointmentPage.extend({
  specialization: publicCode.optional(),
});
export const receptionSearch = z.strictObject({ recordCode: publicCode });

export const appointmentInstant = z
  .string()
  .max(29)
  .refine((value) => instantInput.safeParse(value).success, {
    message: 'Use an ISO timestamp with Z or an explicit hospital offset.',
  })
  .meta({
    ...instantInput.meta(),
    description:
      'An ISO instant with Z or an offset that must match the hospital wall time. PostgreSQL validates the offset.',
  });
export const availabilityPage = appointmentPage.extend({
  providerId: uuidInput,
  appointmentTypeId: uuidInput,
  from: appointmentInstant,
  until: appointmentInstant,
});

const calendarRevision = z
  .string()
  .max(19)
  .regex(/^(?:0|[1-9]\d*)$/)
  .refine((value) => value.length < 19 || value <= '9223372036854775807')
  .describe(
    'The current hospital calendar revision as an exact decimal string.',
  );
export const revisionBody = z.strictObject({ calendarRevision });
const weekday = boundedInteger(1, 7);
const startMinute = boundedInteger(0, 1439);
const endMinute = boundedInteger(1, 1440);
export const createScheduleBody = revisionBody.extend({
  weekday,
  startMinute,
  endMinute,
  validFrom: localDateInput,
  validUntil: localDateInput,
});
const exceptionKind = z.enum(['UNAVAILABLE', 'ADDITIONAL']);
const windowFields = {
  startsAt: appointmentInstant,
  endsAt: appointmentInstant,
};
export const createExceptionBody = revisionBody.extend({
  kind: exceptionKind,
  ...windowFields,
});
export const bookAppointmentBody = z.strictObject({
  providerId: uuidInput,
  appointmentTypeId: uuidInput,
  startsAt: appointmentInstant,
});
export const assistedAppointmentBody = bookAppointmentBody.extend({
  patientId: uuidInput,
});
const schedulingReason = z.enum([
  'PATIENT_REQUEST',
  'SCHEDULING_CHANGE',
  'PROVIDER_UNAVAILABLE',
]);
const changeReason = z.enum([...schedulingReason.options, 'HOLD_EXPIRED']);
export const appointmentVersionBody = versionBody;
export const reasonBody = versionBody.extend({ reason: schedulingReason });
export const rescheduleBody = reasonBody.extend({
  providerId: uuidInput,
  startsAt: appointmentInstant,
});

export const appointmentStatus = z.enum([
  'REQUESTED',
  'CONFIRMED',
  'CHECKED_IN',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'NO_SHOW',
  'RESCHEDULED',
  'EXPIRED',
]);
const scopeFields = {
  perspective: z.enum(['self', 'doctor', 'reception']),
  departmentId: uuidInput.optional(),
};
function validBookingScope(value: z.output<typeof bookingScopeFields>) {
  return (value.perspective === 'reception') === Boolean(value.departmentId);
}
const bookingScopeFields = z.strictObject(scopeFields);
const scopeRequirement = { message: 'Only reception requires a departmentId.' };
export const bookingScope = bookingScopeFields.refine(
  validBookingScope,
  scopeRequirement,
);
export const appointmentHistoryPage = appointmentPage
  .extend(scopeFields)
  .refine(validBookingScope, scopeRequirement);
export const bookingPage = appointmentPage
  .extend({
    ...scopeFields,
    status: appointmentStatus.optional(),
    window: z.enum(['upcoming', 'history']).optional(),
  })
  .refine(validBookingScope, scopeRequirement);

const label = z.string().min(1).max(120);
export const appointmentDepartmentView = appointmentDepartment.extend({
  code: z.string().min(1).max(32),
  name: label,
});
export const providerDirectoryView = providerCalendar.extend({
  professionalName: label,
  specializations: z.array(publicCode),
});
export const appointmentTypeView = z.strictObject({
  appointmentTypeId: uuidInput,
  code: publicCode,
  label,
  durationMinutes: boundedInteger(5, 480),
  requiresConfirmation: z.boolean(),
  specialization: publicCode.nullable(),
});
export const appointmentSlotView = z.strictObject({
  startsAt: utcTimestampText,
  endsAt: utcTimestampText,
});
export const calendarView = providerCalendar.extend({
  departmentName: label,
  calendarRevision,
  timeZone: z.string().min(1).max(64),
});
export const scheduleView = scheduleId.extend({
  weekday,
  startMinute,
  endMinute,
  validFrom: localDateInput,
  validUntil: localDateInput,
  retiredAt: utcTimestampText.nullable(),
});
export const exceptionView = exceptionId.extend({
  kind: exceptionKind,
  ...appointmentSlotView.shape,
  retiredAt: utcTimestampText.nullable(),
});
export const receptionPatientView = z.strictObject({
  patientId: uuidInput,
  recordCode: publicCode,
});
const nullableTime = utcTimestampText.nullable();
export const bookingView = appointmentId.extend({
  patientId: uuidInput,
  providerId: uuidInput,
  departmentId: uuidInput,
  appointmentTypeId: uuidInput,
  rescheduledFromId: uuidInput.nullable(),
  ...appointmentSlotView.shape,
  timeZone: z.string().min(1).max(64),
  durationMinutes: boundedInteger(5, 480),
  status: appointmentStatus,
  holdUntil: nullableTime,
  reason: changeReason.nullable(),
  checkedInAt: nullableTime,
  startedAt: nullableTime,
  finishedAt: nullableTime,
  version: versionBody.shape.version,
});
export const appointmentEventView = z.strictObject({
  eventId: uuidInput,
  eventType: z.string().regex(/^appointment\.booking\.[a-z_]+$/),
  occurredAt: utcTimestampText,
  changes: z.strictObject({
    from: appointmentStatus.optional(),
    to: appointmentStatus.optional(),
    reason: changeReason.optional(),
    startsAt: utcTimestampText.optional(),
    endsAt: utcTimestampText.optional(),
    at: utcTimestampText.optional(),
    previousId: uuidInput.optional(),
    replacementId: uuidInput.optional(),
  }),
});

export const appointmentReadErrors = [
  'RESOURCE_NOT_FOUND',
  'CURSOR_INVALID',
  'REQUEST_VALIDATION_FAILED',
] as const;
export const appointmentCommandErrors = [
  'RESOURCE_NOT_FOUND',
  'REQUEST_VALIDATION_FAILED',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_INVALID',
  'IDEMPOTENCY_CONFLICT',
  'BUSINESS_STATE_CONFLICT',
  'EXPECTED_VERSION_CONFLICT',
  'DATABASE_TRANSACTION_CONFLICT',
  'TRANSACTION_OUTCOME_UNKNOWN',
] as const;
