/**
 * P16.06 / P16.06.01 scenarios A–N, end to end through the REAL typed client
 * (`createApiClient`, generated from the verified INT-01 snapshot), the REAL
 * runtime validators and the REAL feature APIs (`createAppointmentApi`,
 * `createCleaningApi`), against a labelled MOCK backend
 * (`src/test-utils/ops-backend.ts`) that enforces x-authorization, hospital
 * context, idempotency, opaque scoped cursors, versions and the published
 * lifecycles. Distinct synthetic actors; no real backend, no PostgreSQL, no
 * real concurrency or transactional guarantee is claimed.
 */
import type { LocalDate, LocalTime } from '@/design-system/components/forms/date-time-values';
import type { ApiClient, ApiResult } from '@/services/api/client/api-client';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createIdentityApi } from '@/services/identity/identity-api';
import { hospitalTimezoneFromApi } from '@/session/hospital-timezone';
import { createOpsBackend, OPS, OPS_CODES, type Actor, type OpsBackend } from '@/test-utils/ops-backend';

import { ApiPageError, type HospitalCall } from '../care/api-helpers';
import { createAppointmentApi, type AppointmentAction } from '../appointments/appointment-api';
import { createCleaningApi, type CleaningAction } from '../cleaning/cleaning-api';
import { canChangeCleaningPriority } from './ops-access';
import { hospitalDayWindow, resolveHospitalLocal, resolveMoment } from './hospital-time';
import { parseEffectivePermissions } from '@/access/permissions';

const D = (s: string) => s as LocalDate;
const T = (s: string) => s as LocalTime;
let keySeq = 0;
/** A fresh synthetic Idempotency-Key per logical action. */
const key = () => `5e000000-0000-4000-9000-${String(++keySeq).padStart(12, '0')}`;

/** The `useHospitalApi()` contract without React: same hospital on every call. */
function bind(client: ApiClient, hospitalId: string): HospitalCall {
  return ((op: never, options: object) => client.call(op, { ...options, hospitalId } as never)) as unknown as HospitalCall;
}

const ACTORS = {
  patient: { name: 'patient', codes: { [OPS.h1]: OPS_CODES.patient }, patientId: OPS.patient1 },
  reception: { name: 'reception', codes: { [OPS.h1]: OPS_CODES.reception }, receptionDepartments: [OPS.dept1] },
  doctor: { name: 'doctor', codes: { [OPS.h1]: OPS_CODES.doctor }, providerId: OPS.doctor1 },
  nurse: { name: 'nurse', codes: { [OPS.h1]: OPS_CODES.nurse }, nurseEncounters: [OPS.enc1] },
  worker: { name: 'worker', codes: { [OPS.h1]: OPS_CODES.worker }, workerRecords: [{ staffId: OPS.worker1, departmentId: OPS.dept1 }] },
  supervisor: { name: 'supervisor', codes: { [OPS.h1]: OPS_CODES.supervisor }, supervisorDepartments: [OPS.dept1], staffId: OPS.supervisorStaff },
  admin: { name: 'admin', codes: { [OPS.h1]: OPS_CODES.admin } },
} satisfies Record<string, Actor>;

function setup(actor: Actor = ACTORS.patient) {
  const backend = createOpsBackend({ actor });
  const client = backend.client();
  const as = (a: Actor, hospitalId: string = OPS.h1) => {
    backend.setActor(a);
    const call = bind(client, hospitalId);
    return { appointments: createAppointmentApi(call), cleaning: createCleaningApi(call) };
  };
  return { backend, client, as };
}
const data = <T,>(r: ApiResult<T>): T => {
  if (!r.ok) throw new Error(`expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
};
const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const signal = () => new AbortController().signal;
const all = <T,>(fetchPage: Parameters<typeof collectAllPages<T>>[0], getKey: (x: T) => string) => collectAllPages(fetchPage, { getKey, signal: signal() });

/** Offered slots on the fall-back day 2027-10-31 (Europe/Berlin): 02:30 CEST, 02:30 CET, 10:00 CET. */
function offerFallBackSlots(b: OpsBackend) {
  b.state.slotStarts[OPS.doctor1] = ['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z', '2027-10-31T09:00:00.000Z'];
  b.state.slotStarts[OPS.doctor2] = ['2027-10-31T09:00:00.000Z', '2027-10-31T09:30:00.000Z'];
}

describe('A — patient appointment discovery and booking', () => {
  it('discovers department, type and doctor, searches the hospital-local day and books a slot', async () => {
    const { backend, as } = setup();
    offerFallBackSlots(backend);
    const { appointments: api } = as(ACTORS.patient);
    const departments = await all(api.departmentsPage, (d) => d.departmentId);
    expect(departments.items.map((d) => d.code)).toEqual(['CARD', 'DERM']);
    const types = await all(api.typesPage(OPS.dept1), (x) => x.appointmentTypeId);
    expect(types.items.map((x) => [x.code, x.requiresConfirmation])).toEqual([['CONSULT', false], ['ECHO', true]]);
    const doctors = await all(api.doctorsPage(OPS.dept1, null), (d) => d.providerId);
    expect(doctors.items.map((d) => d.professionalName)).toEqual(['Dr. Synthetic One', 'Dr. Synthetic Two']);
    // The day window is computed in the AUTHORITATIVE hospital zone (25 h on the fall-back day).
    const window = hospitalDayWindow(D('2027-10-31'), 'Europe/Berlin');
    const slots = await all(api.availabilityPage({ providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, ...window }), (s) => s.startsAt);
    expect(slots.items.map((s) => s.startsAt)).toEqual(['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z', '2027-10-31T09:00:00.000Z']);
    const booked = data(await api.run({ kind: 'bookSelf', providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, startsAt: slots.items[1].startsAt }, key()));
    const b = data(await api.booking(booked.id, 'self', null));
    expect(b).toMatchObject({ status: 'CONFIRMED', startsAt: '2027-10-31T01:30:00.000Z', timeZone: 'Europe/Berlin', patientId: OPS.patient1 });
    const mine = await all(api.bookingsPage({ perspective: 'self', departmentId: null, status: null, window: 'upcoming' }), (x) => x.appointmentId);
    expect(mine.items.map((x) => x.appointmentId)).toEqual([booked.id]);
    const history = await all(api.historyPage(booked.id, 'self', null), (e) => e.eventId);
    expect(history.items[0]).toMatchObject({ eventType: 'appointment.booking.created', changes: { to: 'CONFIRMED' } });
  });

  it('never sends a patient identity on self-booking (no identity substitution)', async () => {
    const { backend, as } = setup();
    offerFallBackSlots(backend);
    await as(ACTORS.patient).appointments.run({ kind: 'bookSelf', providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, startsAt: '2027-10-31T09:00:00.000Z' }, key());
    const post = backend.calls.find((c) => c.method === 'POST')!;
    expect(Object.keys(post.body as object).sort()).toEqual(['appointmentTypeId', 'providerId', 'startsAt']);
  });
});

describe('B — reception-assisted booking, confirmation and check-in', () => {
  it('looks up by exact record code, books a held request, confirms it and checks the patient in', async () => {
    const { backend, as } = setup(ACTORS.reception);
    offerFallBackSlots(backend);
    const { appointments: api } = as(ACTORS.reception);
    expect(code(await api.lookupPatient(OPS.dept1, 'MRN-9999'))).toBe('RESOURCE_NOT_FOUND');
    const patient = data(await api.lookupPatient(OPS.dept1, 'MRN-0001'));
    expect(patient).toEqual({ patientId: OPS.patient1, recordCode: 'MRN-0001' });
    const created = data(await api.run({ kind: 'bookAssisted', providerId: OPS.doctor2, appointmentTypeId: OPS.typeHeld, startsAt: '2027-10-31T09:30:00.000Z', patientId: patient.patientId }, key()));
    let b = data(await api.booking(created.id, 'reception', OPS.dept1));
    expect(b.status).toBe('REQUESTED');
    expect(b.holdUntil).not.toBeNull();
    const queue = await all(api.bookingsPage({ perspective: 'reception', departmentId: OPS.dept1, status: 'REQUESTED', window: null }), (x) => x.appointmentId);
    expect(queue.items.map((x) => x.appointmentId)).toEqual([created.id]);
    data(await api.run({ kind: 'confirm', appointmentId: b.appointmentId, version: b.version }, key()));
    b = data(await api.booking(created.id, 'reception', OPS.dept1));
    expect(b).toMatchObject({ status: 'CONFIRMED', holdUntil: null });
    data(await api.run({ kind: 'checkIn', appointmentId: b.appointmentId, version: b.version }, key()));
    expect(data(await api.booking(created.id, 'reception', OPS.dept1)).status).toBe('CHECKED_IN');
  });

  it('a reception view of another department is not visible (department scope is the server’s)', async () => {
    const { as } = setup(ACTORS.reception);
    const r = await as(ACTORS.reception).appointments.bookingsPage({ perspective: 'reception', departmentId: OPS.dept2, status: null, window: null })({ cursor: null, limit: 20 });
    expect(r.items).toEqual([]);
  });
});

describe('C — doctor visit start and completion', () => {
  it('starts and completes only the assigned doctor’s checked-in visit', async () => {
    const { backend, as } = setup(ACTORS.patient);
    offerFallBackSlots(backend);
    const id = data(await as(ACTORS.patient).appointments.run({ kind: 'bookSelf', providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, startsAt: '2027-10-31T09:00:00.000Z' }, key())).id;
    const rec = as(ACTORS.reception).appointments;
    data(await rec.run({ kind: 'checkIn', appointmentId: id, version: 1 }, key()));
    const doc = as(ACTORS.doctor).appointments;
    const visits = await all(doc.bookingsPage({ perspective: 'doctor', departmentId: null, status: null, window: 'upcoming' }), (x) => x.appointmentId);
    expect(visits.items.map((x) => x.status)).toEqual(['CHECKED_IN']);
    data(await doc.run({ kind: 'start', appointmentId: id, version: 2 }, key()));
    data(await doc.run({ kind: 'complete', appointmentId: id, version: 3 }, key()));
    expect(data(await doc.booking(id, 'doctor', null))).toMatchObject({ status: 'COMPLETED' });
    const history = await all(doc.bookingsPage({ perspective: 'doctor', departmentId: null, status: null, window: 'history' }), (x) => x.appointmentId);
    expect(history.items).toHaveLength(1);
    // A different doctor cannot start or read it.
    backend.state.bookings.get(id)!.status = 'CHECKED_IN';
    const other = as({ ...ACTORS.doctor, name: 'doctor2', providerId: OPS.doctor2 }).appointments;
    expect(code(await other.booking(id, 'doctor', null))).toBe('RESOURCE_NOT_FOUND');
  });
});

describe('D — conflicts, stale versions and failed rescheduling', () => {
  it('refuses a taken interval, a stale version, and keeps the original on a failed reschedule', async () => {
    const { backend, as } = setup(ACTORS.patient);
    offerFallBackSlots(backend);
    const api = as(ACTORS.patient).appointments;
    const first = data(await api.run({ kind: 'bookSelf', providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, startsAt: '2027-10-31T09:00:00.000Z' }, key())).id;
    const other = as({ ...ACTORS.patient, name: 'patient2', patientId: OPS.patient2 }).appointments;
    expect(code(await other.run({ kind: 'bookSelf', providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, startsAt: '2027-10-31T09:00:00.000Z' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const second = data(await other.run({ kind: 'bookSelf', providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, startsAt: '2027-10-31T00:30:00.000Z' }, key())).id;
    as(ACTORS.patient);
    expect(code(await api.run({ kind: 'cancel', appointmentId: first, version: 99, reason: 'PATIENT_REQUEST' }, key()))).toBe('EXPECTED_VERSION_CONFLICT');
    // Reschedule onto the interval patient2 holds: refused atomically, original untouched.
    const before = { ...backend.state.bookings.get(first)! };
    expect(code(await api.run({ kind: 'reschedule', appointmentId: first, version: 1, reason: 'SCHEDULING_CHANGE', providerId: OPS.doctor1, startsAt: '2027-10-31T00:30:00.000Z' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const after = data(await api.booking(first, 'self', null));
    expect(after).toMatchObject({ status: 'CONFIRMED', version: before.version, startsAt: before.startsAt });
    void second;
    // A successful reschedule links the replacement and marks the original RESCHEDULED (not CANCELLED).
    const replacement = data(await api.run({ kind: 'reschedule', appointmentId: first, version: 1, reason: 'SCHEDULING_CHANGE', providerId: OPS.doctor1, startsAt: '2027-10-31T01:30:00.000Z' }, key())).id;
    expect(data(await api.booking(first, 'self', null)).status).toBe('RESCHEDULED');
    expect(data(await api.booking(replacement, 'self', null))).toMatchObject({ status: 'CONFIRMED', rescheduledFromId: first });
  });

  it('refuses a stale calendar revision and accepts the refreshed one', async () => {
    const { as } = setup(ACTORS.doctor);
    const api = as(ACTORS.doctor).appointments;
    const cal = data(await api.calendar({ providerId: OPS.doctor1, departmentId: OPS.dept1 }));
    const schedule = (calendarRevision: string): AppointmentAction => ({ kind: 'createSchedule', providerId: OPS.doctor1, departmentId: OPS.dept1, calendarRevision, weekday: 1, startMinute: 540, endMinute: 720, validFrom: D('2027-11-01'), validUntil: D('2027-12-31') });
    data(await api.run(schedule(cal.calendarRevision), key()));
    expect(code(await api.run(schedule(cal.calendarRevision), key()))).toBe('EXPECTED_VERSION_CONFLICT');
    const fresh = data(await api.calendar({ providerId: OPS.doctor1, departmentId: OPS.dept1 }));
    expect(BigInt(fresh.calendarRevision)).toBe(BigInt(cal.calendarRevision) + 1n);
    const rows = await all(api.schedulesPage({ providerId: OPS.doctor1, departmentId: OPS.dept1 }), (s) => s.scheduleId);
    expect(rows.items.map((s) => [s.weekday, s.startMinute, s.endMinute])).toEqual([[1, 540, 720]]);
    data(await api.run({ kind: 'retireSchedule', providerId: OPS.doctor1, departmentId: OPS.dept1, scheduleId: rows.items[0].scheduleId, calendarRevision: fresh.calendarRevision }, key()));
  });
});

describe('E — authoritative time zone and daylight-saving transitions', () => {
  it('uses the metadata zone; exceptions are sent with the hospital offset and repeated hours are distinguished', async () => {
    const { client, as } = setup(ACTORS.doctor);
    const identity = createIdentityApi(client);
    const m = data(await identity.getContextMetadata!(OPS.h1));
    expect(m.hospital).toEqual({ hospitalId: OPS.h1, name: 'Synthetic General Hospital', timeZone: 'Europe/Berlin' });
    const zone = hospitalTimezoneFromApi(m.hospital.timeZone);
    if (zone.status !== 'available') throw new Error('zone');
    const api = as(ACTORS.doctor).appointments;
    const cal = data(await api.calendar({ providerId: OPS.doctor1, departmentId: OPS.dept1 }));
    // Second occurrence of 02:30 on the fall-back day (CET, +01:00).
    const start = resolveMoment({ date: D('2027-10-31'), time: T('02:30'), offset: '60' }, zone.iana).value!;
    const end = resolveMoment({ date: D('2027-10-31'), time: T('03:30'), offset: null }, zone.iana).value!;
    expect(start.input).toBe('2027-10-31T02:30:00+01:00');
    data(await api.run({ kind: 'createException', providerId: OPS.doctor1, departmentId: OPS.dept1, calendarRevision: cal.calendarRevision, exceptionKind: 'UNAVAILABLE', startsAt: start.input, endsAt: end.input }, key()));
    const rows = await all(api.exceptionsPage({ providerId: OPS.doctor1, departmentId: OPS.dept1 }), (e) => e.exceptionId);
    expect(rows.items[0]).toMatchObject({ startsAt: '2027-10-31T01:30:00.000Z', endsAt: '2027-10-31T02:30:00.000Z' });
    // A nonexistent local time has no value on the client; a wrong offset is refused by the server.
    expect(resolveMoment({ date: D('2027-03-28'), time: T('02:30'), offset: null }, zone.iana).value).toBeNull();
    const fresh = data(await api.calendar({ providerId: OPS.doctor1, departmentId: OPS.dept1 }));
    expect(code(await api.run({ kind: 'createException', providerId: OPS.doctor1, departmentId: OPS.dept1, calendarRevision: fresh.calendarRevision, exceptionKind: 'ADDITIONAL', startsAt: '2027-07-01T10:00:00+01:00', endsAt: '2027-07-01T11:00:00+01:00' }, key()))).toBe('REQUEST_VALIDATION_FAILED');
  });

  it('a second hospital has its own name and zone; the same wall time is a different instant there', async () => {
    const { client } = setup({ ...ACTORS.doctor, codes: { [OPS.h1]: OPS_CODES.doctor, [OPS.h2]: OPS_CODES.doctor } });
    const identity = createIdentityApi(client);
    expect(data(await identity.getContextMetadata!(OPS.h2)).hospital).toEqual({ hospitalId: OPS.h2, name: 'Synthetic East Hospital', timeZone: 'Asia/Tokyo' });
    const berlin = resolveHospitalLocal(D('2027-07-01'), T('09:00'), 'Europe/Berlin');
    const tokyo = resolveHospitalLocal(D('2027-07-01'), T('09:00'), 'Asia/Tokyo');
    expect(berlin.kind === 'unique' && tokyo.kind === 'unique' && berlin.instant !== tokyo.instant).toBe(true);
  });
});

describe('F — patient and nurse cleaning requests', () => {
  it('creates requests for the current encounter only (no room substitution) and reads progress per perspective', async () => {
    const { as } = setup(ACTORS.patient);
    const patient = as(ACTORS.patient).cleaning;
    const own = data(await patient.run({ kind: 'createSelf', encounterId: OPS.enc1 }, key())).id;
    expect(code(await patient.run({ kind: 'createSelf', encounterId: OPS.enc2 }, key()))).toBe('RESOURCE_NOT_FOUND');
    const mine = await all(patient.requestsPage('patient', null), (r) => r.requestId);
    expect(mine.items).toEqual([expect.objectContaining({ requestId: own, category: 'ROOM_CLEANING', locationCode: 'R101', status: 'OPEN', taskStatus: 'PENDING' })]);
    const nurse = as(ACTORS.nurse).cleaning;
    const raised = data(await nurse.run({ kind: 'createAssisted', encounterId: OPS.enc1 }, key())).id;
    const originator = await all(nurse.requestsPage('originator', null), (r) => r.requestId);
    expect(originator.items.map((r) => r.requestId)).toEqual([raised]);
    expect(code(await nurse.request(own, 'originator'))).toBe('RESOURCE_NOT_FOUND');
  });
});

/** Creates a request, assigns worker1 and walks it to IN_PROGRESS. */
async function taskInProgress(as: ReturnType<typeof setup>['as']) {
  const sup = as(ACTORS.supervisor).cleaning;
  data(await sup.run({ kind: 'createOperational', locationId: OPS.loc1, categoryId: OPS.catRoom }, key()));
  let task = (await all(sup.tasksPage(OPS.dept1, 'supervisor', null), (t) => t.taskId)).items[0];
  data(await sup.run({ kind: 'assign', taskId: task.taskId, version: task.taskVersion, workerId: OPS.worker1, replaceActive: false }, key()));
  const worker = as(ACTORS.worker).cleaning;
  task = data(await worker.task(task.taskId, 'worker'));
  const assignment = (await all(worker.assignmentsPage(task.taskId, 'worker'), (a) => a.assignmentId)).items[0];
  data(await worker.run({ kind: 'respond', assignmentId: assignment.assignmentId, version: task.taskVersion, accept: true }, key()));
  task = data(await worker.task(task.taskId, 'worker'));
  data(await worker.run({ kind: 'start', taskId: task.taskId, version: task.taskVersion }, key()));
  return data(await worker.task(task.taskId, 'worker'));
}

async function recordAll(worker: ReturnType<typeof createCleaningApi>, taskId: string, outcomes: Record<string, 'PASS' | 'FAILED' | 'NOT_APPLICABLE'>) {
  for (const [code, outcome] of Object.entries(outcomes)) {
    const t = data(await worker.task(taskId, 'worker'));
    const list = data(await worker.checklist(taskId, 'worker', t.attemptId));
    const item = list.items.find((i) => i.code === code)!;
    data(await worker.run({ kind: 'recordItem', taskId, attemptId: t.attemptId!, itemId: item.itemId, version: t.taskVersion, outcome }, key()));
  }
}

describe('G — worker assignment, execution and checklist submission', () => {
  it('accepts, starts, records immutable evidence and submits only when the mandatory steps are recorded', async () => {
    const { as } = setup(ACTORS.supervisor);
    const task = await taskInProgress(as);
    expect(task.taskStatus).toBe('IN_PROGRESS');
    const worker = as(ACTORS.worker).cleaning;
    const ctx = await all(worker.workerContextPage, (w) => w.staffId);
    expect(ctx.items.map((w) => w.staffCode)).toEqual(['CLN-01']);
    expect(code(await worker.run({ kind: 'submit', taskId: task.taskId, version: task.taskVersion }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    await recordAll(worker, task.taskId, { SURFACES: 'PASS' });
    // Immutable: the same step cannot be recorded twice.
    const t1 = data(await worker.task(task.taskId, 'worker'));
    const item = data(await worker.checklist(task.taskId, 'worker', t1.attemptId)).items.find((i) => i.code === 'SURFACES')!;
    expect(item.outcome).toBe('PASS');
    expect(code(await worker.run({ kind: 'recordItem', taskId: task.taskId, attemptId: t1.attemptId!, itemId: item.itemId, version: t1.taskVersion, outcome: 'FAILED' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    await recordAll(worker, task.taskId, { FLOOR: 'PASS' });
    const t2 = data(await worker.task(task.taskId, 'worker'));
    data(await worker.run({ kind: 'submit', taskId: task.taskId, version: t2.taskVersion }, key()));
    expect(data(await worker.task(task.taskId, 'worker')).taskStatus).toBe('PENDING_VERIFICATION');
  });
});

describe('H — independent inspection, rejection and corrective cleaning', () => {
  it('rejects into a corrective attempt that keeps the failed evidence, then approves and closes', async () => {
    const { as } = setup(ACTORS.supervisor);
    const task = await taskInProgress(as);
    const worker = as(ACTORS.worker).cleaning;
    await recordAll(worker, task.taskId, { SURFACES: 'PASS', FLOOR: 'FAILED' });
    let t = data(await worker.task(task.taskId, 'worker'));
    data(await worker.run({ kind: 'submit', taskId: t.taskId, version: t.taskVersion }, key()));
    const sup = as(ACTORS.supervisor).cleaning;
    const pending = await all(sup.inspectionsPage(OPS.dept1), (x) => x.taskId);
    expect(pending.items.map((x) => x.taskId)).toEqual([task.taskId]);
    t = data(await sup.task(task.taskId, 'supervisor'));
    expect(code(await sup.run({ kind: 'approve', taskId: t.taskId, version: t.taskVersion }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    data(await sup.run({ kind: 'reject', taskId: t.taskId, version: t.taskVersion, reason: 'WORK_INCOMPLETE' }, key()));
    const attempts = (await all(sup.attemptsPage(task.taskId, 'supervisor'), (a) => a.attemptId)).items;
    expect(attempts.map((a) => [a.attemptNumber, a.inspectionStatus, a.rejectionReason])).toEqual([
      [1, 'REJECTED', 'WORK_INCOMPLETE'],
      [2, null, null],
    ]);
    expect(attempts[1].correctsVerificationId).toBe(attempts[0].verificationId);
    // The failed evidence of attempt 1 is still readable.
    const old = data(await sup.checklist(task.taskId, 'supervisor', attempts[0].attemptId));
    expect(old.items.find((i) => i.code === 'FLOOR')?.outcome).toBe('FAILED');
    await recordAll(as(ACTORS.worker).cleaning, task.taskId, { SURFACES: 'PASS', FLOOR: 'PASS' });
    t = data(await as(ACTORS.worker).cleaning.task(task.taskId, 'worker'));
    data(await as(ACTORS.worker).cleaning.run({ kind: 'submit', taskId: t.taskId, version: t.taskVersion }, key()));
    t = data(await as(ACTORS.supervisor).cleaning.task(task.taskId, 'supervisor'));
    data(await sup.run({ kind: 'approve', taskId: t.taskId, version: t.taskVersion }, key()));
    t = data(await sup.task(task.taskId, 'supervisor'));
    expect(t.taskStatus).toBe('VERIFIED');
    data(await sup.run({ kind: 'finish', requestId: t.requestId, cancel: false, taskVersion: t.taskVersion, requestVersion: t.requestVersion }, key()));
    expect(data(await sup.task(task.taskId, 'supervisor'))).toMatchObject({ taskStatus: 'COMPLETED', requestStatus: 'COMPLETED' });
    const history = await all(sup.requestHistoryPage(t.requestId), (e) => e.eventId);
    expect(history.items.map((e) => e.eventType)).toContain('cleaning.request.completed');
  });

  it('refuses self-approval by the person whose work is inspected', async () => {
    const { as } = setup(ACTORS.supervisor);
    const task = await taskInProgress(as);
    const worker = as(ACTORS.worker).cleaning;
    await recordAll(worker, task.taskId, { SURFACES: 'PASS', FLOOR: 'PASS' });
    const t = data(await worker.task(task.taskId, 'worker'));
    data(await worker.run({ kind: 'submit', taskId: t.taskId, version: t.taskVersion }, key()));
    const both = as({ ...ACTORS.supervisor, name: 'dual', workerRecords: [{ staffId: OPS.worker1, departmentId: OPS.dept1 }] }).cleaning;
    const s = data(await both.task(task.taskId, 'supervisor'));
    expect(code(await both.run({ kind: 'approve', taskId: s.taskId, version: s.taskVersion }, key()))).toBe('PERMISSION_DENIED');
  });
});

describe('I — authorized supervisor without a cleaning-worker identity (SD-P16.06-02)', () => {
  it('reads its departments and department work with no worker record; checklist catalogue stays denied', async () => {
    const { as } = setup(ACTORS.supervisor);
    const sup = as(ACTORS.supervisor).cleaning;
    expect((await all(sup.supervisorDepartmentsPage, (d) => d.departmentId)).items).toEqual([{ departmentId: OPS.dept1, code: 'CARD', name: 'Cardiology' }]);
    await expect(sup.workerContextPage({ cursor: null, limit: 20 })).rejects.toThrow(ApiPageError);
    expect((await all(sup.tasksPage(OPS.dept1, 'supervisor', null), (t) => t.taskId)).items).toEqual([]);
    const denied = await sup.templatesPage({ cursor: null, limit: 20 }).catch((e: ApiPageError) => e.failure.error.code);
    expect(denied).toBe('PERMISSION_DENIED');
    // A supervisor in another department sees nothing of this one.
    const other = as({ ...ACTORS.supervisor, name: 'sup2', supervisorDepartments: [OPS.dept2] }).cleaning;
    expect((await all(other.supervisorDepartmentsPage, (d) => d.departmentId)).items.map((d) => d.code)).toEqual(['DERM']);
  });

  it('revocation of cleaning.schedule.manage removes the supervisor context on the next request', async () => {
    const { as } = setup(ACTORS.supervisor);
    const revoked = as({ ...ACTORS.supervisor, name: 'revoked', codes: { [OPS.h1]: OPS_CODES.supervisor.filter((c) => c !== 'cleaning.schedule.manage') } }).cleaning;
    const r = await revoked.supervisorDepartmentsPage({ cursor: null, limit: 20 }).catch((e: ApiPageError) => e.failure.error.code);
    expect(r).toBe('PERMISSION_DENIED');
  });

  it('the administrator publishes a checklist revision; existing work keeps its revision', async () => {
    const { as } = setup(ACTORS.admin);
    const admin = as(ACTORS.admin).cleaning;
    const templates = await all(admin.templatesPage, (x) => x.categoryId);
    const room = templates.items.find((x) => x.category === 'ROOM_CLEANING')!;
    const action: CleaningAction = { kind: 'publishRevision', templateId: room.templateId!, version: room.version, items: [{ code: 'SURFACES', label: 'Disinfect surfaces', mandatory: true }] };
    data(await admin.run(action, key()));
    expect(code(await admin.run(action, key()))).toBe('EXPECTED_VERSION_CONFLICT');
    const revisions = await all(admin.revisionsPage(room.templateId!), (r) => r.revisionId);
    expect(revisions.items.map((r) => r.version)).toEqual([2, 1]);
    const bath = templates.items.find((x) => x.category === 'BATHROOM_CLEANING')!;
    expect(bath.templateId).toBeNull();
    data(await admin.run({ kind: 'createTemplate', categoryId: bath.categoryId, code: 'BATH-STD', name: 'Standard bathroom' }, key()));
  });
});

describe('J — periodic schedules and manual occurrence generation', () => {
  it('creates, generates one occurrence per date, refuses DST gaps, wrong days and duplicates, and keeps revisions', async () => {
    const { as } = setup(ACTORS.supervisor);
    const sup = as(ACTORS.supervisor).cleaning;
    const id = data(await sup.run({ kind: 'createSchedule', locationId: OPS.loc1, categoryId: OPS.catRoom, active: true, effectiveFrom: D('2027-03-01'), effectiveTo: D('2027-12-31'), localTime: '02:30:00', weekday: 7 }, key())).id;
    let s = data(await sup.schedule(id));
    expect(s).toMatchObject({ weekday: 7, localTime: '02:30:00', timeZone: 'Europe/Berlin', version: 1 });
    // 2027-03-28 is a Sunday whose 02:30 does not exist in Europe/Berlin: the client already knows.
    expect(resolveHospitalLocal(D('2027-03-28'), T('02:30'), 'Europe/Berlin').kind).toBe('nonexistent');
    expect(code(await sup.run({ kind: 'generateOccurrence', scheduleId: id, version: 1, localDate: D('2027-03-28') }, key()))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await sup.run({ kind: 'generateOccurrence', scheduleId: id, version: 1, localDate: D('2027-04-05') }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    data(await sup.run({ kind: 'generateOccurrence', scheduleId: id, version: 1, localDate: D('2027-04-04') }, key()));
    expect(code(await sup.run({ kind: 'generateOccurrence', scheduleId: id, version: 1, localDate: D('2027-04-04') }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const occ = await all(sup.occurrencesPage(id), (o) => o.occurrenceId);
    expect(occ.items).toEqual([expect.objectContaining({ localDate: '2027-04-04', dueAt: '2027-04-04T00:30:00.000Z', scheduleVersion: 1 })]);
    // Revision with the expected version; the stale one is refused; history keeps both.
    data(await sup.run({ kind: 'reviseSchedule', scheduleId: id, version: 1, locationId: OPS.loc1, categoryId: OPS.catRoom, active: false, effectiveFrom: D('2027-03-01'), effectiveTo: D('2027-12-31'), localTime: '06:00:00', weekday: null }, key()));
    expect(code(await sup.run({ kind: 'reviseSchedule', scheduleId: id, version: 1, locationId: OPS.loc1, categoryId: OPS.catRoom, active: true, effectiveFrom: D('2027-03-01'), effectiveTo: D('2027-12-31'), localTime: '07:00:00', weekday: null }, key()))).toBe('EXPECTED_VERSION_CONFLICT');
    s = data(await sup.schedule(id));
    expect(s).toMatchObject({ active: false, version: 2, weekday: null });
    expect((await all(sup.scheduleRevisionsPage(id), (r) => r.revisionId)).items.map((r) => r.version)).toEqual([2, 1]);
  });
});

describe('K — all three priority permissions and incomplete combinations (server and client agree)', () => {
  const PRIORITY = ['cleaning.priority.manage', 'workflow.request.priority.manage', 'workflow.task.priority.manage'];
  const BASE = OPS_CODES.supervisor.filter((c) => !PRIORITY.includes(c));
  it.each([0, 1, 2, 3, 4, 5, 6, 7].map((m) => [m]))('mask %s', async (mask) => {
    const codes = PRIORITY.filter((_, i) => (mask as number) & (1 << i));
    const { as } = setup(ACTORS.supervisor);
    const sup = as(ACTORS.supervisor).cleaning;
    data(await sup.run({ kind: 'createOperational', locationId: OPS.loc1, categoryId: OPS.catRoom }, key()));
    const t = (await all(sup.tasksPage(OPS.dept1, 'supervisor', null), (x) => x.taskId)).items[0];
    const actor = { ...ACTORS.supervisor, name: `sup-${mask}`, codes: { [OPS.h1]: [...BASE, ...codes] } };
    const r = await as(actor).cleaning.run({ kind: 'priority', taskId: t.taskId, priority: 'URGENT', taskVersion: t.taskVersion, requestVersion: t.requestVersion }, key());
    const client = canChangeCleaningPriority(parseEffectivePermissions(OPS.h1, { permissions: actor.codes[OPS.h1] }));
    expect(client).toBe(codes.length === 3);
    expect(code(r)).toBe(codes.length === 3 ? 'OK' : 'PERMISSION_DENIED');
  });
});

describe('L — collections exceeding 100 records', () => {
  it('pages 257 bookings with opaque cursors (no truncation, no duplicates) and refuses a cursor from another filter', async () => {
    const { backend, as } = setup(ACTORS.patient);
    for (let i = 0; i < 257; i += 1) {
      const id = `5e000000-0000-4000-8000-9${String(i).padStart(11, '0')}`;
      backend.state.bookings.set(id, {
        appointmentId: id,
        patientId: OPS.patient1,
        providerId: OPS.doctor1,
        departmentId: OPS.dept1,
        appointmentTypeId: OPS.typeConsult,
        rescheduledFromId: null,
        startsAt: new Date(Date.parse('2027-11-01T08:00:00Z') + i * 1_800_000).toISOString(),
        endsAt: new Date(Date.parse('2027-11-01T08:30:00Z') + i * 1_800_000).toISOString(),
        timeZone: 'Europe/Berlin',
        durationMinutes: 30,
        status: 'CONFIRMED',
        holdUntil: null,
        reason: null,
        checkedInAt: null,
        startedAt: null,
        finishedAt: null,
        version: 1,
        events: [],
      });
    }
    const api = as(ACTORS.patient).appointments;
    const page = api.bookingsPage({ perspective: 'self', departmentId: null, status: null, window: 'upcoming' });
    const result = await collectAllPages(page, { getKey: (b) => b.appointmentId, signal: signal(), limit: 100 });
    expect(result).toMatchObject({ truncated: false, pages: 3 });
    expect(new Set(result.items.map((b) => b.appointmentId)).size).toBe(257);
    const first = await page({ cursor: null, limit: 100 });
    expect(first.hasMore).toBe(true);
    const otherFilter = api.bookingsPage({ perspective: 'self', departmentId: null, status: 'CONFIRMED', window: 'upcoming' });
    const refused = await otherFilter({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code);
    expect(refused).toBe('CURSOR_INVALID');
    // The same opaque cursor is sent back unchanged.
    expect(backend.calls.filter((c) => c.query.get('cursor')).every((c) => c.query.get('cursor')!.startsWith('v1.'))).toBe(true);
  });

  it('a bounded selector traversal reports truncation instead of silently cutting', async () => {
    const { backend, as } = setup(ACTORS.patient);
    for (let i = 0; i < 230; i += 1) backend.state.departments[OPS.h1].push({ departmentId: `5e000000-0000-4000-8000-8${String(i).padStart(11, '0')}`, code: `D${i}`, name: `Department ${i}` });
    const api = as(ACTORS.patient).appointments;
    const full = await collectAllPages(api.departmentsPage, { getKey: (d) => d.departmentId, signal: signal(), limit: 100 });
    expect(full).toMatchObject({ truncated: false, pages: 3 });
    expect(full.items).toHaveLength(232);
    const bounded = await collectAllPages(api.departmentsPage, { getKey: (d) => d.departmentId, signal: signal(), limit: 100, maxPages: 2 });
    expect(bounded).toMatchObject({ truncated: true, pages: 2 });
  });
});

describe('M — authorization denial and hospital isolation', () => {
  it('refuses operations without their codes and a hospital outside the membership', async () => {
    const { as } = setup(ACTORS.patient);
    const patient = as(ACTORS.patient).appointments;
    const r = await patient.bookingsPage({ perspective: 'reception', departmentId: OPS.dept1, status: null, window: null })({ cursor: null, limit: 20 }).then(
      (p) => p.items.length,
      (e: ApiPageError) => e.failure.error.code,
    );
    // Holding a read code passes the shared ANY filter, but the reception perspective shows nothing to a patient.
    expect(r).toBe(0);
    expect(code(await patient.run({ kind: 'confirm', appointmentId: OPS.patient1, version: 1 }, key()))).toBe('PERMISSION_DENIED');
    const foreign = as(ACTORS.patient, OPS.h2).appointments;
    const denied = await foreign.departmentsPage({ cursor: null, limit: 20 }).catch((e: ApiPageError) => e.failure.error.code);
    expect(denied).toBe('HOSPITAL_ACCESS_DENIED');
  });

  it('the same member sees only the selected hospital’s rows', async () => {
    const both = { ...ACTORS.patient, name: 'multi', codes: { [OPS.h1]: OPS_CODES.patient, [OPS.h2]: OPS_CODES.patient } };
    const { as } = setup(both);
    expect((await all(as(both, OPS.h1).appointments.departmentsPage, (d) => d.departmentId)).items.map((d) => d.code)).toEqual(['CARD', 'DERM']);
    expect((await all(as(both, OPS.h2).appointments.departmentsPage, (d) => d.departmentId)).items.map((d) => d.code)).toEqual(['EAST']);
  });
});

describe('N — idempotency and unknown outcomes', () => {
  it('a lost response is resolved by re-sending the SAME key and body: one booking, the same id', async () => {
    const { backend, as } = setup(ACTORS.patient);
    offerFallBackSlots(backend);
    const api = as(ACTORS.patient).appointments;
    const action: AppointmentAction = { kind: 'bookSelf', providerId: OPS.doctor1, appointmentTypeId: OPS.typeConsult, startsAt: '2027-10-31T09:00:00.000Z' };
    const k = key();
    backend.loseResponse((r) => r.method === 'POST');
    const lost = await api.run(action, k);
    expect(lost.ok).toBe(false);
    expect(!lost.ok && lost.outcomeUnknown).toBe(true);
    const again = data(await api.run(action, k));
    expect(backend.state.bookings.size).toBe(1);
    expect(backend.state.bookings.has(again.id)).toBe(true);
    // The same key with a different body is refused (never a silent second booking).
    expect(code(await api.run({ ...action, startsAt: '2027-10-31T00:30:00.000Z' }, k))).toBe('IDEMPOTENCY_CONFLICT');
    expect(backend.calls.filter((c) => c.method === 'POST').every((c) => c.headers['Idempotency-Key'] === k)).toBe(true);
  });

  it('every command carries X-Hospital-Id and Idempotency-Key; reads carry no key', async () => {
    const { backend, as } = setup(ACTORS.supervisor);
    await taskInProgress(as);
    for (const c of backend.calls) {
      expect(c.headers['X-Hospital-Id']).toBe(OPS.h1);
      if (c.method === 'POST') expect(c.headers['Idempotency-Key']).toBeTruthy();
      else expect(c.headers['Idempotency-Key']).toBeUndefined();
    }
  });
});
