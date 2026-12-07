/**
 * P16.06 / P16.06.01 unit evidence: presentation authorization (scenarios K,
 * M), perspective separation (MOB-OPS-17), contract projections (MOB-OPS-02)
 * and the command rules of the Appointment and Cleaning lifecycles.
 * Synthetic identifiers only.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';
import { canEnterWorkspace, visibleWorkspaces, workspaceById } from '@/navigation/workspace-catalog';

import { APPOINTMENT_OPERATION_CRITERIA, APPOINTMENT_OPERATIONS, toAppointmentBooking, toAppointmentCalendar, toAvailabilitySlot, toBookingEvent, toReceptionPatient, type AppointmentBooking } from '../appointments/appointment-contracts';
import { offeredCommands } from '../appointments/appointment-presentation';
import { CLEANING_OPERATION_CRITERIA, CLEANING_OPERATIONS, toAttempt, toCleaningDepartment, toCleaningTask, toTaskChecklist, type CleaningTask, type TaskChecklist } from '../cleaning/cleaning-contracts';
import { mandatoryPassed, mandatoryRecorded, offeredTaskCommands, validateRevisionDraft } from '../cleaning/cleaning-presentation';
import {
  appointmentPerspectives,
  canAppointmentCommand,
  canBookAssisted,
  canBookSelf,
  canChangeCleaningPriority,
  canChecklistAdministration,
  canCleaningRequestPerspective,
  canCleaningTaskPerspective,
  canSupervisorContext,
  canWorkerContext,
  missingCodes,
} from './ops-access';

const H = '5e000000-0000-4000-8000-0000000000a1';
const perms = (...codes: string[]) => parseEffectivePermissions(H, { permissions: codes });
const U = (n: number) => `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = '2027-10-31T01:30:00.000Z';

const PATIENT = ['identity.membership.read.self', 'appointment.directory.read', 'appointment.availability.read', 'appointment.booking.create.self', 'appointment.booking.read.self', 'appointment.booking.cancel.self', 'appointment.booking.reschedule.self'];
const RECEPTION = ['appointment.directory.read', 'appointment.availability.read', 'appointment.booking.create.assisted', 'appointment.booking.read.reception', 'appointment.booking.confirm', 'appointment.booking.cancel.manage', 'appointment.booking.reschedule.manage', 'appointment.check.in', 'appointment.no.show'];
const DOCTOR = ['encounter.read.assigned', 'appointment.booking.read.assigned', 'appointment.execute', 'appointment.schedule.manage.self'];
const PRIORITY = ['cleaning.priority.manage', 'workflow.request.priority.manage', 'workflow.task.priority.manage'];
const SUPERVISOR = ['cleaning.schedule.manage', 'cleaning.task.read.department', 'cleaning.task.assign', 'cleaning.task.verify'];
const WORKER = ['cleaning.task.read.assigned', 'cleaning.task.accept', 'cleaning.task.execute', 'cleaning.checklist.record', 'cleaning.task.completion.submit'];

describe('operation inventory (MOB-OPS-02, verified INT-01 snapshot)', () => {
  it('maps every published Appointment and Cleaning operation exactly once', () => {
    const appointment = Object.keys(OPERATIONS).filter((op) => OPERATIONS[op as keyof typeof OPERATIONS].path.startsWith('/api/v1/hospitals/appointments'));
    const cleaning = Object.keys(OPERATIONS).filter((op) => OPERATIONS[op as keyof typeof OPERATIONS].path.startsWith('/api/v1/hospitals/cleaning'));
    expect(Object.values(APPOINTMENT_OPERATIONS).sort()).toEqual(appointment.sort());
    expect(Object.values(CLEANING_OPERATIONS).sort()).toEqual(cleaning.sort());
    expect(Object.keys(APPOINTMENT_OPERATIONS)).toHaveLength(26);
    expect(Object.keys(CLEANING_OPERATIONS)).toHaveLength(36);
    expect(Object.keys(APPOINTMENT_OPERATION_CRITERIA).sort()).toEqual(Object.keys(APPOINTMENT_OPERATIONS).sort());
    expect(Object.keys(CLEANING_OPERATION_CRITERIA).sort()).toEqual(Object.keys(CLEANING_OPERATIONS).sort());
    expect(workspaceById('appointments').operations).toEqual([...appointment].sort());
  });
});

describe('priority authorization (SD-P16.06-01, scenario K)', () => {
  const combos = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => PRIORITY.filter((_, i) => mask & (1 << i)));

  it.each(combos.map((c) => [c.join('+') || '(none)', c]))('combination %s: offered only with ALL three codes', (_label, codes) => {
    const p = perms(...SUPERVISOR, ...(codes as string[]));
    expect(canChangeCleaningPriority(p)).toBe((codes as string[]).length === 3);
  });

  it('reads the requirement from the synchronized x-authorization, not from a role', () => {
    expect(OPERATIONS.changeCleaningPriority.authorization.requirements).toEqual([{ mode: 'ALL', codes: PRIORITY }]);
    expect(canChangeCleaningPriority(perms(...PRIORITY))).toBe(true);
    expect(missingCodes(perms(...SUPERVISOR, 'cleaning.priority.manage'), 'changeCleaningPriority')).toEqual(['workflow.request.priority.manage', 'workflow.task.priority.manage']);
    expect(missingCodes(perms(...PRIORITY), 'changeCleaningPriority')).toEqual([]);
  });
});

describe('appointment perspectives (MOB-OPS-03/05/06/07, MOB-OPS-17)', () => {
  it('separates patient, reception and doctor; a label never grants a perspective', () => {
    expect(appointmentPerspectives(perms(...PATIENT))).toEqual(['self']);
    expect(appointmentPerspectives(perms(...RECEPTION))).toEqual(['reception']);
    expect(appointmentPerspectives(perms(...DOCTOR))).toEqual(['doctor']);
    expect(appointmentPerspectives(perms(...PATIENT, ...RECEPTION, ...DOCTOR))).toEqual(['self', 'reception', 'doctor']);
    expect(appointmentPerspectives(perms('appointment.booking.read.self'))).toEqual([]); // no verified membership code
    expect(appointmentPerspectives(perms('appointment.booking.read.assigned'))).toEqual([]); // no assigned-encounter code
    expect(appointmentPerspectives(null)).toEqual([]);
  });

  it('offers commands only through the perspective that owns them', () => {
    const all = perms(...PATIENT, ...RECEPTION, ...DOCTOR);
    expect(canAppointmentCommand(all, 'self', 'cancel')).toBe(true);
    expect(canAppointmentCommand(all, 'self', 'confirm')).toBe(false);
    expect(canAppointmentCommand(all, 'self', 'start')).toBe(false);
    expect(canAppointmentCommand(all, 'reception', 'checkIn')).toBe(true);
    expect(canAppointmentCommand(all, 'reception', 'complete')).toBe(false);
    expect(canAppointmentCommand(all, 'doctor', 'complete')).toBe(true);
    expect(canAppointmentCommand(all, 'doctor', 'cancel')).toBe(false);
    // A patient's self codes never unlock reception management and vice versa.
    expect(canAppointmentCommand(perms(...PATIENT), 'reception', 'cancel')).toBe(false);
    expect(canAppointmentCommand(perms(...RECEPTION), 'self', 'cancel')).toBe(false);
  });

  it('booking entry points follow their own operations', () => {
    expect(canBookSelf(perms(...PATIENT))).toBe(true);
    expect(canBookSelf(perms(...RECEPTION))).toBe(false);
    expect(canBookAssisted(perms(...RECEPTION))).toBe(true);
    expect(canBookAssisted(perms(...PATIENT))).toBe(false);
  });

  it('the Appointment workspace is shared: patients and professionals enter it, administrators do not', () => {
    expect(canEnterWorkspace(perms(...PATIENT), 'appointments')).toBe(true);
    expect(canEnterWorkspace(perms(...RECEPTION), 'appointments')).toBe(true);
    expect(canEnterWorkspace(perms('organization.hospital.manage', 'identity.role.assign'), 'appointments')).toBe(false);
    // identity.membership.read.self also opens the patient workspace; both are offered.
    expect(visibleWorkspaces(perms(...PATIENT)).map((w) => w.id)).toEqual(['patient', 'appointments']);
  });
});

describe('cleaning perspectives (MOB-OPS-11/12/16/17, SD-P16.06-02)', () => {
  it('supervisor context is independent of any cleaning-worker record', () => {
    const supervisor = perms(...SUPERVISOR, 'cleaning.audit.read');
    expect(canSupervisorContext(supervisor)).toBe(true);
    expect(canWorkerContext(supervisor)).toBe(false);
    expect(canCleaningTaskPerspective(supervisor, 'supervisor')).toBe(true);
    expect(canCleaningTaskPerspective(supervisor, 'worker')).toBe(false);
  });

  it('checklist administration is never implied by supervisor context; both are kept separately', () => {
    expect(canChecklistAdministration(perms(...SUPERVISOR, ...PRIORITY))).toBe(false);
    expect(canChecklistAdministration(perms('cleaning.checklist.manage'))).toBe(true);
    const both = perms(...SUPERVISOR, 'cleaning.checklist.manage');
    expect(canChecklistAdministration(both) && canSupervisorContext(both)).toBe(true);
  });

  it('patient and originator request perspectives come from their own create codes', () => {
    expect(canCleaningRequestPerspective(perms('cleaning.request.read.self', 'cleaning.request.create.self'), 'patient')).toBe(true);
    expect(canCleaningRequestPerspective(perms('cleaning.request.read.self', 'cleaning.request.create.self'), 'originator')).toBe(false);
    expect(canCleaningRequestPerspective(perms('cleaning.request.read.self', 'cleaning.request.create.assisted'), 'originator')).toBe(true);
    expect(canCleaningRequestPerspective(perms('cleaning.request.create.self'), 'patient')).toBe(false); // no read code
  });

  it('worker perspective needs the assigned-read code', () => {
    expect(canCleaningTaskPerspective(perms(...WORKER), 'worker')).toBe(true);
    expect(canWorkerContext(perms(...WORKER))).toBe(true);
  });
});

// ---------------------------------------------------------------- contracts

const booking = (over: Partial<Record<keyof AppointmentBooking, unknown>> = {}) => ({
  appointmentId: U(1),
  patientId: U(2),
  providerId: U(3),
  departmentId: U(4),
  appointmentTypeId: U(5),
  rescheduledFromId: null,
  startsAt: AT,
  endsAt: '2027-10-31T02:00:00.000Z',
  timeZone: 'Europe/Berlin',
  durationMinutes: 30,
  status: 'CONFIRMED',
  holdUntil: null,
  reason: null,
  checkedInAt: null,
  startedAt: null,
  finishedAt: null,
  version: 3,
  ...over,
});

describe('appointment projections (MOB-OPS-02)', () => {
  it('accepts the published shape and drops unknown fields', () => {
    const b = toAppointmentBooking({ ...booking(), diagnosis: 'never shown' });
    expect(b).toMatchObject({ status: 'CONFIRMED', version: 3 });
    expect(b && 'diagnosis' in b).toBe(false);
  });

  it('rejects unknown statuses, invalid versions, malformed instants and ids', () => {
    expect(toAppointmentBooking(booking({ status: 'SOMETHING' }))).toBeNull();
    expect(toAppointmentBooking(booking({ version: -1 }))).toBeNull();
    expect(toAppointmentBooking(booking({ startsAt: '2027-10-31T02:30' }))).toBeNull();
    expect(toAppointmentBooking(booking({ patientId: '00000000-0000-0000-0000-000000000000' }))).toBeNull();
    expect(toAppointmentBooking(booking({ durationMinutes: 481 }))).toBeNull();
  });

  it('validates slots, events, calendar revisions (bigint text) and the reception lookup', () => {
    expect(toAvailabilitySlot({ startsAt: AT, endsAt: AT })).toBeNull();
    expect(toAvailabilitySlot({ startsAt: AT, endsAt: '2027-10-31T02:00:00.000Z' })).not.toBeNull();
    expect(toBookingEvent({ eventId: U(9), eventType: 'appointment.booking.cancelled', occurredAt: AT, changes: { from: 'CONFIRMED', to: 'CANCELLED', reason: 'PATIENT_REQUEST' } })).not.toBeNull();
    expect(toBookingEvent({ eventId: U(9), eventType: 'appointment.booking.x', occurredAt: AT, changes: { secret: 'x' } })).toBeNull();
    expect(toAppointmentCalendar({ departmentId: U(4), providerId: U(3), departmentName: 'Cardiology', calendarRevision: '9007199254740993', timeZone: 'Europe/Berlin' })?.calendarRevision).toBe('9007199254740993');
    expect(toAppointmentCalendar({ departmentId: U(4), providerId: U(3), departmentName: 'Cardiology', calendarRevision: '01', timeZone: 'Europe/Berlin' })).toBeNull();
    expect(toReceptionPatient({ patientId: U(2), recordCode: 'MRN-0001' })).toEqual({ patientId: U(2), recordCode: 'MRN-0001' });
    expect(toReceptionPatient({ patientId: U(2), recordCode: 'mrn 1' })).toBeNull();
  });
});

describe('appointment commands offered per status (MOB-OPS-08/09)', () => {
  const all = perms(...PATIENT, ...RECEPTION, ...DOCTOR);
  const b = (status: string, endsAt = '2027-10-31T02:00:00.000Z') => toAppointmentBooking(booking({ status, endsAt }))!;
  const now = Date.parse('2027-10-31T03:00:00.000Z');

  it('follows the P09 lifecycle for each perspective', () => {
    expect(offeredCommands(all, 'reception', b('REQUESTED'), now)).toEqual(['confirm', 'reject', 'reschedule', 'cancel']);
    expect(offeredCommands(all, 'self', b('REQUESTED'), now)).toEqual(['reschedule', 'cancel']);
    expect(offeredCommands(all, 'reception', b('CONFIRMED'), now)).toEqual(['checkIn', 'reschedule', 'cancel', 'noShow']);
    expect(offeredCommands(all, 'doctor', b('CHECKED_IN'), now)).toEqual(['start']);
    expect(offeredCommands(all, 'doctor', b('IN_PROGRESS'), now)).toEqual(['complete']);
    for (const s of ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED']) expect(offeredCommands(all, 'reception', b(s), now)).toEqual([]);
  });

  it('offers a no-show only after the booked interval ended', () => {
    expect(offeredCommands(all, 'reception', b('CONFIRMED', '2027-10-31T04:00:00.000Z'), now)).not.toContain('noShow');
  });
});

// ---------------------------------------------------------------- cleaning

const task = (over: Partial<Record<keyof CleaningTask, unknown>> = {}) =>
  toCleaningTask({
    taskId: U(11),
    requestId: U(12),
    departmentId: U(4),
    roomId: U(13),
    roomCode: '101',
    category: 'ROOM_CLEANING',
    locationCode: 'R101',
    priority: 'NORMAL',
    requestStatus: 'OPEN',
    taskStatus: 'PENDING_VERIFICATION',
    taskVersion: 7,
    requestVersion: 2,
    assignmentId: U(14),
    attemptId: U(15),
    pendingVerificationId: U(16),
    createdAt: AT,
    ...over,
  })!;
const checklist = (outcomes: (string | null)[]): TaskChecklist =>
  toTaskChecklist({
    taskId: U(11),
    revisionId: U(17),
    revision: 1,
    attemptId: U(15),
    items: outcomes.map((o, i) => ({ itemId: U(20 + i), code: `S${i}`, label: `Step ${i}`, position: i + 1, mandatory: i < 2, outcome: o, recordedAt: o ? AT : null })),
  })!;

describe('cleaning projections', () => {
  it('validates tasks, attempts, checklists and supervisor departments', () => {
    expect(task()).not.toBeNull();
    expect(toCleaningTask({ ...task(), priority: 'CRITICAL' })).toBeNull();
    expect(toAttempt({ attemptId: U(15), attemptNumber: 2, assignmentId: U(14), revisionId: U(17), openedAt: AT, correctsVerificationId: U(16), verificationId: null, inspectionStatus: null, submittedAt: null, decidedAt: null, rejectionReason: null })).not.toBeNull();
    expect(toAttempt({ attemptId: U(15), attemptNumber: 0, assignmentId: U(14), revisionId: U(17), openedAt: AT, correctsVerificationId: null, verificationId: null, inspectionStatus: null, submittedAt: null, decidedAt: null, rejectionReason: null })).toBeNull();
    expect(checklist(['PASS', null, null]).items.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(toCleaningDepartment({ departmentId: U(4), code: 'CARD', name: 'Cardiology' })).toEqual({ departmentId: U(4), code: 'CARD', name: 'Cardiology' });
    expect(toCleaningDepartment({ departmentId: U(4), code: '', name: 'Cardiology' })).toBeNull();
  });
});

describe('cleaning commands (MOB-OPS-12..16)', () => {
  const sup = perms(...SUPERVISOR, ...PRIORITY, 'cleaning.audit.read');
  const assignment = { assignmentId: U(14), staffId: U(30), status: 'ACCEPTED' as const, createdAt: AT as Instant, endedAt: null };

  it('approval needs every mandatory step PASS; rejection is always possible to an independent supervisor', () => {
    expect(offeredTaskCommands(sup, { perspective: 'supervisor', task: task(), assignment, attempt: null, checklist: checklist(['PASS', 'PASS', null]), ownStaffIds: [] })).toEqual(['priority', 'approve', 'reject', 'cancel']);
    expect(offeredTaskCommands(sup, { perspective: 'supervisor', task: task(), assignment, attempt: null, checklist: checklist(['PASS', 'FAILED', null]), ownStaffIds: [] })).toEqual(['priority', 'reject', 'cancel']);
  });

  it('never offers an inspection decision to the person whose work is inspected (no self-approval)', () => {
    const cmds = offeredTaskCommands(perms(...SUPERVISOR, ...WORKER), { perspective: 'supervisor', task: task(), assignment, attempt: null, checklist: checklist(['PASS', 'PASS', 'PASS']), ownStaffIds: [U(30)] });
    expect(cmds).not.toContain('approve');
    expect(cmds).not.toContain('reject');
  });

  it('priority is hidden with any incomplete combination of the three codes', () => {
    const cmds = offeredTaskCommands(perms(...SUPERVISOR, 'cleaning.priority.manage', 'workflow.task.priority.manage'), { perspective: 'supervisor', task: task({ taskStatus: 'PENDING' }), assignment: null, attempt: null, checklist: null, ownStaffIds: [] });
    expect(cmds).toEqual(['assign', 'cancel']);
    expect(cmds).not.toContain('priority');
  });

  it('worker: respond only to an own offer; submit only when every mandatory step is recorded', () => {
    const w = perms(...WORKER);
    const offered = { ...assignment, status: 'OFFERED' as const };
    expect(offeredTaskCommands(w, { perspective: 'worker', task: task({ taskStatus: 'ASSIGNED' }), assignment: offered, attempt: null, checklist: null, ownStaffIds: [U(30)] })).toEqual(['accept', 'decline']);
    expect(offeredTaskCommands(w, { perspective: 'worker', task: task({ taskStatus: 'ASSIGNED' }), assignment: offered, attempt: null, checklist: null, ownStaffIds: [U(31)] })).toEqual([]);
    expect(offeredTaskCommands(w, { perspective: 'worker', task: task({ taskStatus: 'IN_PROGRESS' }), assignment, attempt: null, checklist: checklist(['PASS', null, null]), ownStaffIds: [U(30)] })).toEqual(['record']);
    expect(offeredTaskCommands(w, { perspective: 'worker', task: task({ taskStatus: 'IN_PROGRESS' }), assignment, attempt: null, checklist: checklist(['PASS', 'FAILED', null]), ownStaffIds: [U(30)] })).toEqual(['record', 'submit']);
  });

  it('closed or cancelled work offers nothing; a verified task offers closing', () => {
    expect(offeredTaskCommands(sup, { perspective: 'supervisor', task: task({ taskStatus: 'COMPLETED', requestStatus: 'COMPLETED' }), assignment, attempt: null, checklist: null, ownStaffIds: [] })).toEqual([]);
    expect(offeredTaskCommands(sup, { perspective: 'supervisor', task: task({ taskStatus: 'VERIFIED' }), assignment, attempt: null, checklist: null, ownStaffIds: [] })).toEqual(['priority', 'close']);
  });

  it('checklist helpers and revision drafts mirror the published rules', () => {
    expect(mandatoryRecorded(checklist(['PASS', 'FAILED', null]))).toBe(true);
    expect(mandatoryPassed(checklist(['PASS', 'FAILED', null]))).toBe(false);
    expect(validateRevisionDraft([])).toBe('ops.cleaning.publish.count');
    expect(validateRevisionDraft([{ code: 'A', label: 'x', mandatory: false }])).toBe('ops.cleaning.publish.noMandatory');
    expect(validateRevisionDraft([{ code: 'A', label: 'x', mandatory: true }, { code: 'A', label: 'y', mandatory: false }])).toBe('ops.cleaning.publish.duplicate');
    expect(validateRevisionDraft([{ code: 'a', label: 'x', mandatory: true }])).toBe('ops.cleaning.publish.invalidItem');
    expect(validateRevisionDraft([{ code: 'A', label: ' x', mandatory: true }])).toBe('ops.cleaning.publish.invalidItem');
    expect(validateRevisionDraft([{ code: 'A', label: 'Wipe', mandatory: true }])).toBeNull();
  });
});
