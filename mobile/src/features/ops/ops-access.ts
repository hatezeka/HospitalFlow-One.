/**
 * Presentation authorization for the Appointment and Cleaning workspaces
 * (P16.06 / P16.06.01, MOB-OPS-03, MOB-OPS-16, MOB-OPS-17, SD-P16.06-01).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (verified INT-01 snapshot);
 *  - the published PERSPECTIVE tables of the backend contract documents,
 *    where one operation serves several perspectives with `ANY` codes:
 *      docs/architecture/appointment-management-api.md § Perspektivat e rezervimit
 *      docs/architecture/cleaning-management-api.md   § Privatësia dhe integriteti
 *    (pinned through the INT-01 manifest; see docs/p16-06/CONTRACT_SOURCE.md).
 *
 * No role label (RECEPTIONIST, CLEANER, CLEANING_SUPERVISOR, HOSPITAL_ADMIN)
 * is ever read or inferred on the client. The staff role, department
 * assignment and patient link are verified by PostgreSQL on every request.
 * This decides VISIBILITY only, and fails closed.
 */
import { isPermissionCode, satisfies, type EffectivePermissions, type PermissionCode, type PermissionRequirement } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

export type Perms = EffectivePermissions | null;

/** May the UI offer this permission-protected operation? (x-authorization, ALL/ANY). */
export const canOp = (permissions: Perms, id: OperationId): boolean => canPresentOperation(permissions, id);

type Requirement = { readonly mode: 'ALL' | 'ANY'; readonly codes: readonly string[] };

/** Requirement codes of an operation that the caller does NOT hold (for explanations; ALL requirements only). */
export function missingCodes(permissions: Perms, id: OperationId): readonly string[] {
  const auth = OPERATIONS[id].authorization;
  if (!auth || auth.boundary !== 'permission-protected') return [];
  const held = (c: string) => !!permissions && isPermissionCode(c) && permissions.known.has(c);
  return (auth.requirements as readonly Requirement[]).flatMap((r) => (r.mode === 'ALL' ? r.codes.filter((c) => !held(c)) : r.codes.some(held) ? [] : r.codes));
}

// ---------------------------------------------------------------- Appointment perspectives

export type AppointmentPerspective = 'self' | 'doctor' | 'reception';

/** appointment-management-api.md § Perspektivat e rezervimit. */
export const APPOINTMENT_PERSPECTIVE_REQUIREMENT: Readonly<Record<AppointmentPerspective, PermissionRequirement>> = {
  self: { all: ['identity.membership.read.self', 'appointment.booking.read.self'] },
  doctor: { all: ['encounter.read.assigned', 'appointment.booking.read.assigned'] },
  reception: { all: ['appointment.booking.read.reception'] },
};

export function canAppointmentPerspective(permissions: Perms, perspective: AppointmentPerspective): boolean {
  return satisfies(permissions, APPOINTMENT_PERSPECTIVE_REQUIREMENT[perspective]) && canOp(permissions, 'listAppointmentBookings');
}

export function appointmentPerspectives(permissions: Perms): AppointmentPerspective[] {
  return (['self', 'reception', 'doctor'] as const).filter((p) => canAppointmentPerspective(permissions, p));
}

/** Commands of an appointment, each governed by its own operation (self vs manage variants via ANY). */
export type AppointmentCommand = 'confirm' | 'reject' | 'cancel' | 'reschedule' | 'checkIn' | 'noShow' | 'start' | 'complete';

const APPOINTMENT_COMMAND_OPERATION: Readonly<Record<AppointmentCommand, OperationId>> = {
  confirm: 'confirmAppointmentBooking',
  reject: 'rejectAppointmentBooking',
  cancel: 'cancelAppointmentBooking',
  reschedule: 'rescheduleAppointmentBooking',
  checkIn: 'checkInAppointment',
  noShow: 'recordAppointmentNoShow',
  start: 'startAppointmentVisit',
  complete: 'completeAppointmentVisit',
};

/**
 * Which perspective may offer which command (contract documents): the
 * patient cancels and reschedules their own booking (`*.self`); reception
 * confirms, rejects, cancels, reschedules (`*.manage`), checks in and
 * records no-shows; only the assigned doctor starts and completes a visit.
 * A self code never unlocks a reception command and vice versa.
 */
const PERSPECTIVE_COMMAND_CODES: Readonly<Record<AppointmentPerspective, Partial<Record<AppointmentCommand, PermissionRequirement>>>> = {
  self: {
    cancel: { all: ['appointment.booking.cancel.self'] },
    reschedule: { all: ['appointment.booking.reschedule.self'] },
  },
  reception: {
    confirm: { all: ['appointment.booking.confirm'] },
    reject: { all: ['appointment.booking.confirm'] },
    cancel: { all: ['appointment.booking.cancel.manage'] },
    reschedule: { all: ['appointment.booking.reschedule.manage'] },
    checkIn: { all: ['appointment.check.in'] },
    noShow: { all: ['appointment.no.show'] },
  },
  doctor: {
    start: { all: ['appointment.execute'] },
    complete: { all: ['appointment.execute'] },
  },
};

export function canAppointmentCommand(permissions: Perms, perspective: AppointmentPerspective, command: AppointmentCommand): boolean {
  const req = PERSPECTIVE_COMMAND_CODES[perspective][command];
  return !!req && canAppointmentPerspective(permissions, perspective) && satisfies(permissions, req) && canOp(permissions, APPOINTMENT_COMMAND_OPERATION[command]);
}

/** Patient self-service booking (bookOwnAppointment: identity.membership.read.self + appointment.booking.create.self). */
export const canBookSelf = (p: Perms) => canOp(p, 'bookOwnAppointment') && canOp(p, 'listAppointmentDepartments') && canOp(p, 'searchAppointmentAvailability');
/** Reception-assisted booking (bookAssistedAppointment + record-code lookup). */
export const canBookAssisted = (p: Perms) =>
  canOp(p, 'bookAssistedAppointment') && canOp(p, 'lookupAppointmentPatient') && canOp(p, 'listAppointmentDepartments') && canOp(p, 'searchAppointmentAvailability');
/** Own calendar administration (doctor): own calendars list + schedule/exception commands. */
export const canManageOwnCalendar = (p: Perms) => canOp(p, 'listOwnAppointmentCalendars') && canOp(p, 'getAppointmentCalendar');

// ---------------------------------------------------------------- Cleaning perspectives

export type CleaningRequestPerspective = 'patient' | 'originator';
export type CleaningTaskPerspective = 'worker' | 'supervisor';

/**
 * cleaning-management-api.md: `patient` progress through the verified link
 * (a patient creates requests with `cleaning.request.create.self`);
 * `originator` for staff who raised the request (assisted or operational).
 */
export function canCleaningRequestPerspective(p: Perms, perspective: CleaningRequestPerspective): boolean {
  if (!canOp(p, 'listCleaningRequests')) return false;
  return perspective === 'patient'
    ? satisfies(p, { all: ['cleaning.request.create.self'] })
    : satisfies(p, { any: ['cleaning.request.create.assisted', 'cleaning.request.create.operational'] });
}

const TASK_PERSPECTIVE_CODE: Readonly<Record<CleaningTaskPerspective, PermissionCode>> = {
  worker: 'cleaning.task.read.assigned',
  supervisor: 'cleaning.task.read.department',
};

export function canCleaningTaskPerspective(p: Perms, perspective: CleaningTaskPerspective): boolean {
  return satisfies(p, { all: [TASK_PERSPECTIVE_CODE[perspective]] }) && canOp(p, 'listCleaningTasks');
}

/** Own cleaning-worker context (`/workers/me`, CLEANER). */
export const canWorkerContext = (p: Perms) => canOp(p, 'listOwnCleaningWorkerContext');
/**
 * Supervisor department context (INT-01 `/supervisors/me/departments`,
 * `cleaning.schedule.manage`). Independent of any cleaning-worker record:
 * no worker identity is created or required (SD-P16.06-02).
 */
export const canSupervisorContext = (p: Perms) => canOp(p, 'listOwnCleaningSupervisorDepartments');
/**
 * Priority change (SD-P16.06-01): ALL of cleaning.priority.manage,
 * workflow.request.priority.manage and workflow.task.priority.manage, read
 * from the synchronized x-authorization, never hard-coded per role.
 */
export const canChangeCleaningPriority = (p: Perms) => canOp(p, 'changeCleaningPriority');
/**
 * Checklist catalogue and publication: `cleaning.checklist.manage`
 * (HOSPITAL_ADMIN, verified by the server). Supervisor context NEVER implies
 * it; the two are evaluated separately even for a member holding both.
 */
export const canChecklistAdministration = (p: Perms) => canOp(p, 'listCleaningChecklistTemplates');
export const canPublishChecklist = (p: Perms) => canOp(p, 'publishCleaningChecklistRevision');
