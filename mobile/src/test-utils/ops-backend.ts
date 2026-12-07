/**
 * Labelled MOCK: a contract-shaped synthetic backend for the Appointment
 * (P09), Cleaning (P10 + INT-01) and hospital-metadata (INT-01) operations
 * of the verified INT-01 snapshot (ea0aa30c), behind a fake `fetch` given to
 * the REAL typed client (`createApiClient`).
 *
 * What it enforces, so client behaviour is exercised against the published
 * rules rather than a permissive stub:
 *  - routing through the generated `OPERATIONS` table (method + path template);
 *  - `X-Hospital-Id` membership of the acting principal (403 HOSPITAL_ACCESS_DENIED);
 *  - each operation's `x-authorization` ALL/ANY requirements against the
 *    actor's codes IN THAT HOSPITAL (403 PERMISSION_DENIED), e.g. all three
 *    priority permissions;
 *  - Idempotency-Key replay (same key + same body → same reply; different
 *    body → 409 IDEMPOTENCY_CONFLICT);
 *  - opaque cursors bound to operation, hospital, actor and filters
 *    (400 CURSOR_INVALID otherwise), max 100 rows per page;
 *  - expected versions / calendar revisions (409 EXPECTED_VERSION_CONFLICT),
 *    interval conflicts (409 BUSINESS_STATE_CONFLICT), atomic reschedule,
 *    hospital-zone offset checks for time inputs, DST gaps (400), immutable
 *    checklist results, independent inspection (no self-approval).
 * It is NOT PostgreSQL and proves nothing about real concurrency,
 * transactions or the real backend: it is synthetic contract evidence only.
 * All identifiers use the reserved synthetic `5e000000-` prefix.
 */
import { satisfiesRequirements } from '@/navigation/operation-access';
import { parseEffectivePermissions } from '@/access/permissions';
import { createApiClient, type ApiClient } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

export const OPS_API_BASE = 'https://api.hf1.invalid';

let seq = 0;
const id = (block: string) => `5e000000-0000-4000-8000-${block}${String(++seq).padStart(12 - block.length, '0')}`;
const fixed = (n: string) => `5e000000-0000-4000-8000-${n.padStart(12, '0')}`;

export const OPS = {
  h1: fixed('a1'),
  h2: fixed('a2'),
  m1: fixed('b1'),
  m2: fixed('b2'),
  dept1: fixed('d0001'),
  dept2: fixed('d0002'),
  deptH2: fixed('d0009'),
  doctor1: fixed('f0001'),
  doctor2: fixed('f0002'),
  typeConsult: fixed('70001'),
  typeHeld: fixed('70002'),
  patient1: fixed('c0001'),
  patient2: fixed('c0002'),
  enc1: fixed('e0001'),
  enc2: fixed('e0002'),
  room1: fixed('1001'),
  loc1: fixed('1101'),
  loc2: fixed('1102'),
  catRoom: fixed('2001'),
  catBath: fixed('2002'),
  worker1: fixed('3001'),
  worker2: fixed('3002'),
  supervisorStaff: fixed('3101'),
  template: fixed('4001'),
} as const;

export type Actor = {
  readonly name: string;
  /** Effective permission codes per hospital. */
  readonly codes: Readonly<Record<string, readonly string[]>>;
  readonly patientId?: string;
  readonly providerId?: string;
  readonly receptionDepartments?: readonly string[];
  readonly workerRecords?: readonly { readonly staffId: string; readonly departmentId: string }[];
  readonly supervisorDepartments?: readonly string[];
  /** Staff id used as inspector identity (supervisor). */
  readonly staffId?: string;
  readonly nurseEncounters?: readonly string[];
};

export type SyntheticRequest = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body?: unknown } | 'network';

const NOW = Date.parse('2027-10-30T08:00:00.000Z');

type Booking = {
  appointmentId: string;
  patientId: string;
  providerId: string;
  departmentId: string;
  appointmentTypeId: string;
  rescheduledFromId: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  durationMinutes: number;
  status: string;
  holdUntil: string | null;
  reason: string | null;
  checkedInAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  version: number;
  events: { eventId: string; eventType: string; occurredAt: string; changes: Record<string, string> }[];
};
type Task = {
  taskId: string;
  requestId: string;
  departmentId: string;
  roomId: string;
  roomCode: string;
  category: string;
  locationCode: string;
  priority: string;
  requestStatus: string;
  taskStatus: string;
  taskVersion: number;
  requestVersion: number;
  assignmentId: string | null;
  attemptId: string | null;
  pendingVerificationId: string | null;
  createdAt: string;
  originator: string;
  patientId: string | null;
};
type Assignment = { assignmentId: string; taskId: string; staffId: string; status: string; createdAt: string; endedAt: string | null };
type Attempt = {
  attemptId: string;
  taskId: string;
  attemptNumber: number;
  assignmentId: string;
  revisionId: string;
  openedAt: string;
  correctsVerificationId: string | null;
  verificationId: string | null;
  inspectionStatus: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  results: Map<string, { outcome: string; recordedAt: string }>;
  submittedBy: string | null;
};
type Schedule = {
  scheduleId: string;
  departmentId: string;
  revisions: {
    revisionId: string;
    locationId: string;
    categoryId: string;
    active: boolean;
    effectiveFrom: string;
    effectiveTo: string;
    localTime: string;
    weekday: number | null;
    version: number;
    createdAt: string;
  }[];
  occurrences: { requestId: string; occurrenceId: string; scheduleVersion: number; localDate: string; dueAt: string }[];
};

/** Copy of `o` without `keys` (projection to the published row shape). */
function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...o };
  for (const k of keys) delete copy[k];
  return copy;
}

const zoneParts = (ms: number, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
};

/** PostgreSQL-like check: the offset in a time input must match the hospital wall time. */
function parseHospitalTime(input: string, zone: string): { ms: number } | { error: string } {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}):\d{2}(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(input);
  if (!m) return { error: 'REQUEST_VALIDATION_FAILED' };
  const ms = Date.parse(input);
  if (Number.isNaN(ms)) return { error: 'REQUEST_VALIDATION_FAILED' };
  if (m[2] !== 'Z' && zoneParts(ms, zone) !== m[1]) return { error: 'REQUEST_VALIDATION_FAILED' };
  return { ms };
}

export function createOpsBackend(options: { readonly actor: Actor; readonly zones?: Readonly<Record<string, string>>; readonly names?: Readonly<Record<string, string>> }) {
  let actor = options.actor;
  const zones: Record<string, string> = { [OPS.h1]: 'Europe/Berlin', [OPS.h2]: 'Asia/Tokyo', ...options.zones };
  const names: Record<string, string> = { [OPS.h1]: 'Synthetic General Hospital', [OPS.h2]: 'Synthetic East Hospital', ...options.names };
  const calls: SyntheticRequest[] = [];
  const faults: { match: (r: SyntheticRequest) => boolean; fault: (r: SyntheticRequest) => Reply | undefined; once: boolean }[] = [];
  const idem = new Map<string, { body: string; reply: Reply }>();
  const iso = (ms: number) => new Date(ms).toISOString();

  // ---------------------------------------------------------------- data (per hospital)
  const departments: Record<string, { departmentId: string; code: string; name: string }[]> = {
    [OPS.h1]: [
      { departmentId: OPS.dept1, code: 'CARD', name: 'Cardiology' },
      { departmentId: OPS.dept2, code: 'DERM', name: 'Dermatology' },
    ],
    [OPS.h2]: [{ departmentId: OPS.deptH2, code: 'EAST', name: 'East Clinic' }],
  };
  const doctors = [
    { departmentId: OPS.dept1, providerId: OPS.doctor1, professionalName: 'Dr. Synthetic One', specializations: ['CARDIOLOGY'] },
    { departmentId: OPS.dept1, providerId: OPS.doctor2, professionalName: 'Dr. Synthetic Two', specializations: ['CARDIOLOGY', 'ECHO'] },
  ];
  const types = [
    { departmentId: OPS.dept1, appointmentTypeId: OPS.typeConsult, code: 'CONSULT', label: 'Consultation', durationMinutes: 30, requiresConfirmation: false, specialization: null as string | null },
    { departmentId: OPS.dept1, appointmentTypeId: OPS.typeHeld, code: 'ECHO', label: 'Echocardiography', durationMinutes: 30, requiresConfirmation: true, specialization: 'ECHO' },
  ];
  /** Offered slot starts (UTC instants) per provider; tests may replace them. */
  const slotStarts: Record<string, string[]> = { [OPS.doctor1]: [], [OPS.doctor2]: [] };
  const bookings = new Map<string, Booking>();
  const patients = [
    { patientId: OPS.patient1, recordCode: 'MRN-0001', departmentId: OPS.dept1 },
    { patientId: OPS.patient2, recordCode: 'MRN-0002', departmentId: OPS.dept1 },
  ];
  const calendars = new Map<string, { providerId: string; departmentId: string; departmentName: string; revision: bigint }>([
    [`${OPS.doctor1}|${OPS.dept1}`, { providerId: OPS.doctor1, departmentId: OPS.dept1, departmentName: 'Cardiology', revision: 41n }],
  ]);
  const schedulesA: { key: string; scheduleId: string; weekday: number; startMinute: number; endMinute: number; validFrom: string; validUntil: string; retiredAt: string | null }[] = [];
  const exceptionsA: { key: string; exceptionId: string; kind: string; startsAt: string; endsAt: string; retiredAt: string | null }[] = [];

  const locations = [
    { departmentId: OPS.dept1, locationId: OPS.loc1, code: 'R101', kind: 'ROOM', roomId: OPS.room1, roomCode: '101' },
    { departmentId: OPS.dept1, locationId: OPS.loc2, code: 'B101', kind: 'BATHROOM', roomId: OPS.room1, roomCode: '101' },
  ];
  const categories = [
    { departmentId: OPS.dept1, categoryId: OPS.catRoom, code: 'ROOM_CLEANING', name: 'Room cleaning', kind: 'ROOM' },
    { departmentId: OPS.dept1, categoryId: OPS.catBath, code: 'BATHROOM_CLEANING', name: 'Bathroom cleaning', kind: 'BATHROOM' },
  ];
  const encounters = [
    { encounterId: OPS.enc1, patientId: OPS.patient1, locationId: OPS.loc1, active: true },
    { encounterId: OPS.enc2, patientId: OPS.patient2, locationId: OPS.loc1, active: false },
  ];
  const workerRecords = [
    { departmentId: OPS.dept1, staffId: OPS.worker1, staffCode: 'CLN-01', departmentName: 'Cardiology' },
    { departmentId: OPS.dept1, staffId: OPS.worker2, staffCode: 'CLN-02', departmentName: 'Cardiology' },
  ];
  const templates = [
    {
      categoryId: OPS.catRoom,
      category: 'ROOM_CLEANING',
      templateId: OPS.template as string | null,
      code: 'ROOM-STD' as string | null,
      name: 'Standard room' as string | null,
      version: 1,
      revisions: [
        {
          revisionId: fixed('4101'),
          version: 1,
          publishedAt: '2027-01-01T00:00:00.000Z',
          items: [
            { itemId: fixed('4201'), code: 'SURFACES', label: 'Disinfect surfaces', position: 1, mandatory: true },
            { itemId: fixed('4202'), code: 'FLOOR', label: 'Clean floor', position: 2, mandatory: true },
            { itemId: fixed('4203'), code: 'FLOWERS', label: 'Remove old flowers', position: 3, mandatory: false },
          ],
        },
      ],
    },
    { categoryId: OPS.catBath, category: 'BATHROOM_CLEANING', templateId: null as string | null, code: null as string | null, name: null as string | null, version: 0, revisions: [] as never[] },
  ];
  const tasks = new Map<string, Task>();
  const assignments = new Map<string, Assignment>();
  const attempts = new Map<string, Attempt>();
  const requestEvents = new Map<string, { eventId: string; eventType: string; resourceId: string; occurredAt: string }[]>();
  const schedules = new Map<string, Schedule>();

  // ---------------------------------------------------------------- envelopes
  const meta = () => ({ requestId: id('0000b') });
  const resource = (data: unknown): Reply => ({ status: 200, body: { data, meta: meta() } });
  const error = (status: number, code: string): Reply => ({ status, body: { error: { code, message: code }, meta: meta() } });

  function page<T>(rows: readonly T[], req: SyntheticRequest, op: string): Reply {
    const limit = Math.min(100, Math.max(1, Number(req.query.get('limit') ?? '20')));
    const scopeQuery = new URLSearchParams([...req.query.entries()].filter(([k]) => k !== 'cursor' && k !== 'limit').sort());
    const scope = `${op}|${req.headers['X-Hospital-Id']}|${actor.name}|${scopeQuery.toString()}`;
    let start = 0;
    const cursor = req.query.get('cursor');
    if (cursor) {
      const m = /^v1\.(\d+)\.(.+)$/.exec(cursor);
      if (!m || m[2] !== btoa(scope).replace(/=+$/, '')) return error(400, 'CURSOR_INVALID');
      start = Number(m[1]);
    }
    const slice = rows.slice(start, start + limit);
    const hasMore = start + limit < rows.length;
    return {
      status: 200,
      body: { data: slice, meta: { ...meta(), pagination: { limit, hasMore, nextCursor: hasMore ? `v1.${start + limit}.${btoa(scope).replace(/=+$/, '')}` : null } } },
    };
  }

  // ---------------------------------------------------------------- routing through the generated contract
  const ROUTES = (Object.keys(OPERATIONS) as OperationId[])
    .filter((op) => /\/(appointments|cleaning)\b/.test(OPERATIONS[op].path) || op === 'getHospitalContextMetadata')
    .map((op) => ({
      op,
      method: OPERATIONS[op].method,
      re: new RegExp(`^${OPERATIONS[op].path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`),
    }));

  function authorize(op: OperationId, hospitalId: string | undefined): Reply | null {
    const meta = OPERATIONS[op];
    if (meta.hospitalContext) {
      if (!hospitalId || !(hospitalId in actor.codes)) return error(403, 'HOSPITAL_ACCESS_DENIED');
    }
    const auth = meta.authorization;
    if (auth && auth.boundary === 'permission-protected') {
      const perms = parseEffectivePermissions(hospitalId ?? '', { permissions: actor.codes[hospitalId ?? ''] ?? [] });
      if (!satisfiesRequirements(perms, auth.requirements as never)) return error(403, 'PERMISSION_DENIED');
    }
    return null;
  }

  const bookingRow = (b: Booking) => omit(b, 'events');
  const event = (b: Booking, type: string, changes: Record<string, string>) => b.events.push({ eventId: id('0e'), eventType: `appointment.booking.${type}`, occurredAt: iso(NOW), changes });
  const overlaps = (providerId: string, s: number, e: number, except?: string) =>
    [...bookings.values()].some((b) => b.providerId === providerId && b.appointmentId !== except && ['REQUESTED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'].includes(b.status) && Date.parse(b.startsAt) < e && s < Date.parse(b.endsAt));
  const visibleBooking = (b: Booking, perspective: string | null, departmentId: string | null) =>
    perspective === 'self'
      ? b.patientId === actor.patientId
      : perspective === 'doctor'
        ? b.providerId === actor.providerId
        : perspective === 'reception'
          ? !!departmentId && b.departmentId === departmentId && (actor.receptionDepartments ?? []).includes(departmentId)
          : false;
  const TERMINAL = ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED'];

  function makeBooking(hospitalId: string, patientId: string, providerId: string, typeId: string, startsAt: string, rescheduledFromId: string | null): { readonly booking: Booking } | { readonly refused: Reply } {
    const type = types.find((x) => x.appointmentTypeId === typeId);
    const doctor = doctors.find((d) => d.providerId === providerId && d.departmentId === type?.departmentId);
    if (!type || !doctor) return { refused: error(404, 'RESOURCE_NOT_FOUND') };
    const parsed = parseHospitalTime(startsAt, zones[hospitalId]);
    if ('error' in parsed) return { refused: error(400, parsed.error) };
    const end = parsed.ms + type.durationMinutes * 60_000;
    if (!slotStarts[providerId].includes(iso(parsed.ms)) || overlaps(providerId, parsed.ms, end, rescheduledFromId ?? undefined)) return { refused: error(409, 'BUSINESS_STATE_CONFLICT') };
    const booking: Booking = {
      appointmentId: id('0a'),
      patientId,
      providerId,
      departmentId: type.departmentId,
      appointmentTypeId: typeId,
      rescheduledFromId,
      startsAt: iso(parsed.ms),
      endsAt: iso(end),
      timeZone: zones[hospitalId],
      durationMinutes: type.durationMinutes,
      status: type.requiresConfirmation ? 'REQUESTED' : 'CONFIRMED',
      holdUntil: type.requiresConfirmation ? iso(Math.min(NOW + 15 * 60_000, parsed.ms)) : null,
      reason: null,
      checkedInAt: null,
      startedAt: null,
      finishedAt: null,
      version: 1,
      events: [],
    };
    return { booking };
  }

  const taskRow = (t: Task) => omit(t, 'originator', 'patientId');
  const requestRow = (t: Task) => ({ requestId: t.requestId, category: t.category, locationCode: t.locationCode, priority: t.priority, status: t.requestStatus, taskStatus: t.taskStatus, createdAt: t.createdAt });
  const recordEvent = (t: Task, type: string, resourceId: string) => {
    const list = requestEvents.get(t.requestId) ?? [];
    list.push({ eventId: id('0f'), eventType: type, resourceId, occurredAt: iso(NOW) });
    requestEvents.set(t.requestId, list);
  };
  function createTask(locationId: string, categoryId: string, originator: string, patientId: string | null): Task {
    const loc = locations.find((l) => l.locationId === locationId)!;
    const cat = categories.find((c) => c.categoryId === categoryId)!;
    const t: Task = {
      taskId: id('0c'),
      requestId: id('0d'),
      departmentId: loc.departmentId,
      roomId: loc.roomId,
      roomCode: loc.roomCode,
      category: cat.code,
      locationCode: loc.code,
      priority: 'NORMAL',
      requestStatus: 'OPEN',
      taskStatus: 'PENDING',
      taskVersion: 1,
      requestVersion: 1,
      assignmentId: null,
      attemptId: null,
      pendingVerificationId: null,
      createdAt: iso(NOW),
      originator,
      patientId,
    };
    tasks.set(t.taskId, t);
    recordEvent(t, 'cleaning.request.created', t.requestId);
    return t;
  }
  const revisionOf = (t: Task) => templates.find((x) => x.category === t.category)?.revisions.at(-1);
  const myStaff = () => (actor.workerRecords ?? []).map((w) => w.staffId);
  const workerSees = (t: Task) => {
    const a = t.assignmentId ? assignments.get(t.assignmentId) : null;
    return !!a && myStaff().includes(a.staffId);
  };
  const supervisorSees = (t: Task) => (actor.supervisorDepartments ?? []).includes(t.departmentId);
  const taskVisible = (t: Task, perspective: string | null) => (perspective === 'worker' ? workerSees(t) : perspective === 'supervisor' ? supervisorSees(t) : false);
  const bump = (t: Task) => {
    t.taskVersion += 1;
  };

  function handle(op: OperationId, req: SyntheticRequest, p: Record<string, string>, hospitalId: string): Reply {
    const q = req.query;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const zone = zones[hospitalId];
    const inH1 = hospitalId === OPS.h1;
    switch (op) {
      case 'getHospitalContextMetadata':
        return { status: 200, body: { hospital: { hospitalId, name: names[hospitalId], timeZone: zone } } };
      // ---------------- appointments: directory and availability
      case 'listAppointmentDepartments':
        return page(departments[hospitalId] ?? [], req, op);
      case 'listAppointmentDoctors':
        return page(inH1 ? doctors.filter((d) => d.departmentId === p.departmentId && (!q.get('specialization') || d.specializations.includes(q.get('specialization')!))) : [], req, op);
      case 'listAppointmentTypes':
        return page(inH1 ? types.filter((x) => x.departmentId === p.departmentId).map((x) => omit(x, 'departmentId')) : [], req, op);
      case 'searchAppointmentAvailability': {
        const from = parseHospitalTime(q.get('from') ?? '', zone);
        const until = parseHospitalTime(q.get('until') ?? '', zone);
        if ('error' in from || 'error' in until || until.ms <= from.ms || until.ms - from.ms > 31 * 86_400_000) return error(400, 'REQUEST_VALIDATION_FAILED');
        const type = types.find((x) => x.appointmentTypeId === q.get('appointmentTypeId'));
        if (!type) return error(404, 'RESOURCE_NOT_FOUND');
        const providerId = q.get('providerId')!;
        const free = (slotStarts[providerId] ?? [])
          .map(Date.parse)
          .filter((s) => s >= from.ms && s < until.ms && !overlaps(providerId, s, s + type.durationMinutes * 60_000))
          .sort((x, y) => x - y)
          .map((s) => ({ startsAt: iso(s), endsAt: iso(s + type.durationMinutes * 60_000) }));
        return page(free, req, op);
      }
      // ---------------- appointments: bookings
      case 'listAppointmentBookings': {
        const persp = q.get('perspective');
        if (persp === 'reception' && !q.get('departmentId')) return error(400, 'REQUEST_VALIDATION_FAILED');
        const rows = [...bookings.values()]
          .filter((x) => visibleBooking(x, persp, q.get('departmentId')))
          .filter((x) => !q.get('status') || x.status === q.get('status'))
          .filter((x) => (q.get('window') === 'history' ? TERMINAL.includes(x.status) : q.get('window') === 'upcoming' ? !TERMINAL.includes(x.status) : true))
          .sort((x, y) => Date.parse(x.startsAt) - Date.parse(y.startsAt));
        return page(rows.map(bookingRow), req, op);
      }
      case 'getAppointmentBooking': {
        const bk = bookings.get(p.appointmentId);
        return bk && visibleBooking(bk, q.get('perspective'), q.get('departmentId')) ? resource(bookingRow(bk)) : error(404, 'RESOURCE_NOT_FOUND');
      }
      case 'listAppointmentBookingHistory': {
        const bk = bookings.get(p.appointmentId);
        return bk && visibleBooking(bk, q.get('perspective'), q.get('departmentId')) ? page(bk.events, req, op) : error(404, 'RESOURCE_NOT_FOUND');
      }
      case 'lookupAppointmentPatient': {
        if (!(actor.receptionDepartments ?? []).includes(p.departmentId)) return error(404, 'RESOURCE_NOT_FOUND');
        const pt = patients.find((x) => x.recordCode === q.get('recordCode') && x.departmentId === p.departmentId);
        return pt ? resource({ patientId: pt.patientId, recordCode: pt.recordCode }) : error(404, 'RESOURCE_NOT_FOUND');
      }
      case 'bookOwnAppointment':
      case 'bookAssistedAppointment': {
        const patientId = op === 'bookOwnAppointment' ? actor.patientId : (b.patientId as string);
        if (!patientId) return error(404, 'RESOURCE_NOT_FOUND');
        if (op === 'bookOwnAppointment' && 'patientId' in b) return error(400, 'REQUEST_BODY_INVALID');
        const made = makeBooking(hospitalId, patientId, b.providerId as string, b.appointmentTypeId as string, b.startsAt as string, null);
        if ('refused' in made) return made.refused;
        const bk = made.booking;
        event(bk, 'created', { to: bk.status });
        bookings.set(bk.appointmentId, bk);
        return resource({ appointmentId: bk.appointmentId });
      }
      case 'confirmAppointmentBooking':
      case 'rejectAppointmentBooking':
      case 'cancelAppointmentBooking':
      case 'checkInAppointment':
      case 'recordAppointmentNoShow':
      case 'startAppointmentVisit':
      case 'completeAppointmentVisit':
      case 'rescheduleAppointmentBooking': {
        const bk = bookings.get(p.appointmentId);
        if (!bk) return error(404, 'RESOURCE_NOT_FOUND');
        if (bk.version !== b.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        const allowed: Record<string, string[]> = {
          confirmAppointmentBooking: ['REQUESTED'],
          rejectAppointmentBooking: ['REQUESTED'],
          cancelAppointmentBooking: ['REQUESTED', 'CONFIRMED'],
          rescheduleAppointmentBooking: ['REQUESTED', 'CONFIRMED'],
          checkInAppointment: ['CONFIRMED'],
          recordAppointmentNoShow: ['CONFIRMED'],
          startAppointmentVisit: ['CHECKED_IN'],
          completeAppointmentVisit: ['IN_PROGRESS'],
        };
        if (!allowed[op].includes(bk.status)) return error(409, 'BUSINESS_STATE_CONFLICT');
        if ((op === 'startAppointmentVisit' || op === 'completeAppointmentVisit') && bk.providerId !== actor.providerId) return error(404, 'RESOURCE_NOT_FOUND');
        if (op === 'recordAppointmentNoShow' && Date.parse(bk.endsAt) > NOW) return error(409, 'BUSINESS_STATE_CONFLICT');
        if (op === 'rescheduleAppointmentBooking') {
          // Atomic: the replacement is created only if the new interval is accepted; otherwise nothing changes.
          const made = makeBooking(hospitalId, bk.patientId, b.providerId as string, bk.appointmentTypeId, b.startsAt as string, bk.appointmentId);
          if ('refused' in made) return made.refused;
          const next = made.booking;
          bk.status = 'RESCHEDULED';
          bk.reason = b.reason as string;
          bk.version += 1;
          event(bk, 'rescheduled', { from: 'CONFIRMED', to: 'RESCHEDULED', replacementId: next.appointmentId });
          event(next, 'created', { to: next.status, previousId: bk.appointmentId });
          bookings.set(next.appointmentId, next);
          return resource({ appointmentId: next.appointmentId });
        }
        const to: Record<string, string> = {
          confirmAppointmentBooking: 'CONFIRMED',
          rejectAppointmentBooking: 'REJECTED',
          cancelAppointmentBooking: 'CANCELLED',
          checkInAppointment: 'CHECKED_IN',
          recordAppointmentNoShow: 'NO_SHOW',
          startAppointmentVisit: 'IN_PROGRESS',
          completeAppointmentVisit: 'COMPLETED',
        };
        const from = bk.status;
        bk.status = to[op];
        bk.version += 1;
        if (b.reason) bk.reason = b.reason as string;
        if (op === 'confirmAppointmentBooking') bk.holdUntil = null;
        if (op === 'checkInAppointment') bk.checkedInAt = iso(NOW);
        if (op === 'startAppointmentVisit') bk.startedAt = iso(NOW);
        if (op === 'completeAppointmentVisit') bk.finishedAt = iso(NOW);
        event(bk, to[op].toLowerCase(), { from, to: bk.status, ...(b.reason ? { reason: b.reason as string } : {}) });
        return resource({ appointmentId: bk.appointmentId });
      }
      // ---------------- appointments: calendars
      case 'listOwnAppointmentCalendars':
        return page(
          [...calendars.values()].filter((c) => c.providerId === actor.providerId).map((c) => ({ departmentId: c.departmentId, providerId: c.providerId, departmentName: c.departmentName, calendarRevision: String(c.revision), timeZone: zone })),
          req,
          op,
        );
      case 'getAppointmentCalendar':
      case 'listAppointmentSchedules':
      case 'createAppointmentSchedule':
      case 'retireAppointmentSchedule':
      case 'listAppointmentExceptions':
      case 'createAppointmentException':
      case 'retireAppointmentException': {
        const key = `${p.providerId}|${p.departmentId}`;
        const cal = calendars.get(key);
        if (!cal || !inH1) return error(404, 'RESOURCE_NOT_FOUND');
        if (op === 'getAppointmentCalendar') return resource({ departmentId: cal.departmentId, providerId: cal.providerId, departmentName: cal.departmentName, calendarRevision: String(cal.revision), timeZone: zone });
        if (op === 'listAppointmentSchedules') return page(schedulesA.filter((s) => s.key === key).map((s) => omit(s, 'key')), req, op);
        if (op === 'listAppointmentExceptions') return page(exceptionsA.filter((s) => s.key === key).map((s) => omit(s, 'key')), req, op);
        if (b.calendarRevision !== String(cal.revision)) return error(409, 'EXPECTED_VERSION_CONFLICT');
        if (op === 'createAppointmentSchedule') {
          const s = { key, scheduleId: id('5a'), weekday: b.weekday as number, startMinute: b.startMinute as number, endMinute: b.endMinute as number, validFrom: b.validFrom as string, validUntil: b.validUntil as string, retiredAt: null };
          schedulesA.push(s);
          cal.revision += 1n;
          return resource({ scheduleId: s.scheduleId });
        }
        if (op === 'retireAppointmentSchedule') {
          const s = schedulesA.find((x) => x.scheduleId === p.scheduleId && x.key === key);
          if (!s || s.retiredAt) return error(409, 'BUSINESS_STATE_CONFLICT');
          s.retiredAt = iso(NOW);
          cal.revision += 1n;
          return resource({ scheduleId: s.scheduleId });
        }
        if (op === 'createAppointmentException') {
          const s = parseHospitalTime(b.startsAt as string, zone);
          const e = parseHospitalTime(b.endsAt as string, zone);
          if ('error' in s || 'error' in e || e.ms <= s.ms) return error(400, 'REQUEST_VALIDATION_FAILED');
          const x = { key, exceptionId: id('5b'), kind: b.kind as string, startsAt: iso(s.ms), endsAt: iso(e.ms), retiredAt: null };
          exceptionsA.push(x);
          cal.revision += 1n;
          return resource({ exceptionId: x.exceptionId });
        }
        const x = exceptionsA.find((e) => e.exceptionId === p.exceptionId && e.key === key);
        if (!x || x.retiredAt) return error(409, 'BUSINESS_STATE_CONFLICT');
        x.retiredAt = iso(NOW);
        cal.revision += 1n;
        return resource({ exceptionId: x.exceptionId });
      }
      // ---------------- cleaning: requests
      case 'listCleaningCategories':
        return page(inH1 ? categories.filter((c) => c.departmentId === p.departmentId).map((c) => omit(c, 'departmentId')) : [], req, op);
      case 'listCleaningLocations':
        return page(inH1 ? locations.filter((l) => l.departmentId === p.departmentId).map((l) => omit(l, 'departmentId')) : [], req, op);
      case 'createOwnCleaningRequest': {
        const enc = encounters.find((e) => e.encounterId === b.encounterId && e.patientId === actor.patientId && e.active);
        if (!enc || !inH1) return error(404, 'RESOURCE_NOT_FOUND');
        return resource({ requestId: createTask(enc.locationId, OPS.catRoom, actor.name, enc.patientId).requestId });
      }
      case 'createNurseAssistedCleaningRequest': {
        const enc = encounters.find((e) => e.encounterId === b.encounterId && (actor.nurseEncounters ?? []).includes(e.encounterId) && e.active);
        if (!enc || !inH1) return error(404, 'RESOURCE_NOT_FOUND');
        return resource({ requestId: createTask(enc.locationId, OPS.catRoom, actor.name, null).requestId });
      }
      case 'createOperationalCleaningRequest': {
        const loc = locations.find((l) => l.locationId === b.locationId);
        const cat = categories.find((c) => c.categoryId === b.categoryId);
        if (!loc || !cat || loc.kind !== cat.kind || !inH1) return error(409, 'BUSINESS_STATE_CONFLICT');
        return resource({ requestId: createTask(loc.locationId, cat.categoryId, actor.name, null).requestId });
      }
      case 'listCleaningRequests':
      case 'getCleaningRequest': {
        const persp = q.get('perspective');
        const mine = (t: Task) => (persp === 'patient' ? t.patientId !== null && t.patientId === actor.patientId : persp === 'originator' ? t.originator === actor.name && t.patientId === null : false);
        if (op === 'getCleaningRequest') {
          const t = [...tasks.values()].find((x) => x.requestId === p.requestId);
          return t && mine(t) ? resource(requestRow(t)) : error(404, 'RESOURCE_NOT_FOUND');
        }
        return page([...tasks.values()].filter(mine).filter((t) => !q.get('status') || t.requestStatus === q.get('status')).map(requestRow), req, op);
      }
      case 'listCleaningRequestHistory':
        return page(requestEvents.get(p.requestId) ?? [], req, op);
      case 'finishCleaningRequest': {
        const t = [...tasks.values()].find((x) => x.requestId === p.requestId);
        if (!t || !supervisorSees(t)) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.taskVersion || t.requestVersion !== b.requestVersion) return error(409, 'EXPECTED_VERSION_CONFLICT');
        if (!b.cancel && t.taskStatus !== 'VERIFIED') return error(409, 'BUSINESS_STATE_CONFLICT');
        t.taskStatus = b.cancel ? 'CANCELLED' : 'COMPLETED';
        t.requestStatus = b.cancel ? 'CANCELLED' : 'COMPLETED';
        bump(t);
        t.requestVersion += 1;
        recordEvent(t, b.cancel ? 'cleaning.request.cancelled' : 'cleaning.request.completed', t.requestId);
        return resource({ requestId: t.requestId });
      }
      // ---------------- cleaning: contexts
      case 'listOwnCleaningWorkerContext':
        return page(inH1 ? workerRecords.filter((w) => myStaff().includes(w.staffId)) : [], req, op);
      case 'listOwnCleaningSupervisorDepartments':
        return page((departments[hospitalId] ?? []).filter((d) => (actor.supervisorDepartments ?? []).includes(d.departmentId)), req, op);
      case 'listEligibleCleaningWorkers':
        return page(inH1 && supervisorSees({ departmentId: p.departmentId } as Task) ? workerRecords.filter((w) => w.departmentId === p.departmentId) : [], req, op);
      // ---------------- cleaning: tasks
      case 'listCleaningTasks': {
        const persp = q.get('perspective');
        const rows = [...tasks.values()].filter((t) => t.departmentId === p.departmentId && taskVisible(t, persp) && (!q.get('status') || t.taskStatus === q.get('status')));
        return page(rows.map(taskRow), req, op);
      }
      case 'listPendingCleaningInspections':
        return page([...tasks.values()].filter((t) => t.departmentId === p.departmentId && supervisorSees(t) && t.taskStatus === 'PENDING_VERIFICATION').map(taskRow), req, op);
      case 'getCleaningTask': {
        const t = tasks.get(p.taskId);
        return t && taskVisible(t, q.get('perspective')) ? resource(taskRow(t)) : error(404, 'RESOURCE_NOT_FOUND');
      }
      case 'listCleaningAssignments':
      case 'listCleaningAttempts': {
        const t = tasks.get(p.taskId);
        if (!t || !taskVisible(t, q.get('perspective'))) return error(404, 'RESOURCE_NOT_FOUND');
        if (op === 'listCleaningAssignments') return page([...assignments.values()].filter((a) => a.taskId === t.taskId).map((a) => omit(a, 'taskId')), req, op);
        return page([...attempts.values()].filter((a) => a.taskId === t.taskId).map((a) => omit(a, 'taskId', 'results', 'submittedBy')), req, op);
      }
      case 'getCleaningTaskChecklist': {
        const t = tasks.get(p.taskId);
        if (!t || !taskVisible(t, q.get('perspective'))) return error(404, 'RESOURCE_NOT_FOUND');
        const rev = revisionOf(t)!;
        const att = attempts.get(q.get('attemptId') ?? t.attemptId ?? '');
        return resource({
          taskId: t.taskId,
          revisionId: rev.revisionId,
          revision: rev.version,
          attemptId: att?.attemptId ?? null,
          items: rev.items.map((i) => ({ ...i, outcome: att?.results.get(i.itemId)?.outcome ?? null, recordedAt: att?.results.get(i.itemId)?.recordedAt ?? null })),
        });
      }
      case 'assignCleaningWorker': {
        const t = tasks.get(p.taskId);
        if (!t || !supervisorSees(t)) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        const current = t.assignmentId ? assignments.get(t.assignmentId) : null;
        if (current && ['OFFERED', 'ACCEPTED'].includes(current.status)) {
          if (!b.replaceActive) return error(409, 'BUSINESS_STATE_CONFLICT');
          current.status = 'REVOKED';
          current.endedAt = iso(NOW);
        }
        if (!workerRecords.some((w) => w.staffId === b.workerId && w.departmentId === t.departmentId)) return error(409, 'BUSINESS_STATE_CONFLICT');
        const a: Assignment = { assignmentId: id('0b'), taskId: t.taskId, staffId: b.workerId as string, status: 'OFFERED', createdAt: iso(NOW), endedAt: null };
        assignments.set(a.assignmentId, a);
        t.assignmentId = a.assignmentId;
        t.taskStatus = 'ASSIGNED';
        bump(t);
        recordEvent(t, 'cleaning.task.assigned', a.assignmentId);
        return resource({ assignmentId: a.assignmentId });
      }
      case 'respondToCleaningAssignment': {
        const a = assignments.get(p.assignmentId);
        const t = a ? tasks.get(a.taskId) : undefined;
        if (!a || !t || !myStaff().includes(a.staffId)) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        if (a.status !== 'OFFERED') return error(409, 'BUSINESS_STATE_CONFLICT');
        a.status = b.accept ? 'ACCEPTED' : 'REJECTED';
        if (!b.accept) {
          a.endedAt = iso(NOW);
          t.assignmentId = null;
        }
        t.taskStatus = b.accept ? 'ACCEPTED' : 'PENDING';
        bump(t);
        return resource({ assignmentId: a.assignmentId });
      }
      case 'startCleaningTask': {
        const t = tasks.get(p.taskId);
        if (!t || !workerSees(t)) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        if (t.taskStatus !== 'ACCEPTED') return error(409, 'BUSINESS_STATE_CONFLICT');
        const att: Attempt = {
          attemptId: id('0a1'),
          taskId: t.taskId,
          attemptNumber: [...attempts.values()].filter((x) => x.taskId === t.taskId).length + 1,
          assignmentId: t.assignmentId!,
          revisionId: revisionOf(t)!.revisionId,
          openedAt: iso(NOW),
          correctsVerificationId: null,
          verificationId: null,
          inspectionStatus: null,
          submittedAt: null,
          decidedAt: null,
          rejectionReason: null,
          results: new Map(),
          submittedBy: null,
        };
        attempts.set(att.attemptId, att);
        t.attemptId = att.attemptId;
        t.taskStatus = 'IN_PROGRESS';
        bump(t);
        return resource({ attemptId: att.attemptId });
      }
      case 'recordCleaningChecklistItem': {
        const t = tasks.get(p.taskId);
        const att = attempts.get(p.attemptId);
        if (!t || !att || !workerSees(t) || att.taskId !== t.taskId) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        const item = revisionOf(t)!.items.find((i) => i.itemId === p.itemId);
        if (!item) return error(404, 'RESOURCE_NOT_FOUND');
        if (att.results.has(item.itemId) || t.taskStatus !== 'IN_PROGRESS' || t.attemptId !== att.attemptId) return error(409, 'BUSINESS_STATE_CONFLICT');
        if (item.mandatory && b.outcome === 'NOT_APPLICABLE') return error(400, 'REQUEST_VALIDATION_FAILED');
        att.results.set(item.itemId, { outcome: b.outcome as string, recordedAt: iso(NOW) });
        bump(t);
        return resource({ resultId: id('0a2') });
      }
      case 'submitCleaningForInspection': {
        const t = tasks.get(p.taskId);
        const att = t?.attemptId ? attempts.get(t.attemptId) : undefined;
        if (!t || !att || !workerSees(t)) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        if (!revisionOf(t)!.items.filter((i) => i.mandatory).every((i) => att.results.has(i.itemId))) return error(409, 'BUSINESS_STATE_CONFLICT');
        att.verificationId = id('0a3');
        att.inspectionStatus = 'PENDING';
        att.submittedAt = iso(NOW);
        att.submittedBy = assignments.get(att.assignmentId)!.staffId;
        t.pendingVerificationId = att.verificationId;
        t.taskStatus = 'PENDING_VERIFICATION';
        bump(t);
        return resource({ verificationId: att.verificationId });
      }
      case 'decideCleaningInspection': {
        const t = tasks.get(p.taskId);
        const att = t?.attemptId ? attempts.get(t.attemptId) : undefined;
        if (!t || !att || !supervisorSees(t)) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        if (t.taskStatus !== 'PENDING_VERIFICATION') return error(409, 'BUSINESS_STATE_CONFLICT');
        if (att.submittedBy && (att.submittedBy === actor.staffId || myStaff().includes(att.submittedBy))) return error(403, 'PERMISSION_DENIED');
        const passed = revisionOf(t)!.items.filter((i) => i.mandatory).every((i) => att.results.get(i.itemId)?.outcome === 'PASS');
        att.decidedAt = iso(NOW);
        if (b.decision === 'APPROVE') {
          if (!passed) return error(409, 'BUSINESS_STATE_CONFLICT');
          att.inspectionStatus = 'APPROVED';
          t.taskStatus = 'VERIFIED';
        } else {
          att.inspectionStatus = 'REJECTED';
          att.rejectionReason = b.reason as string;
          // Corrective attempt on the SAME revision; the failed evidence stays.
          const next: Attempt = { ...att, attemptId: id('0a1'), attemptNumber: att.attemptNumber + 1, openedAt: iso(NOW), correctsVerificationId: att.verificationId, verificationId: null, inspectionStatus: null, submittedAt: null, decidedAt: null, rejectionReason: null, results: new Map(), submittedBy: null };
          attempts.set(next.attemptId, next);
          t.attemptId = next.attemptId;
          t.taskStatus = 'IN_PROGRESS';
        }
        t.pendingVerificationId = null;
        bump(t);
        return resource({ verificationId: att.verificationId });
      }
      case 'changeCleaningPriority': {
        const t = tasks.get(p.taskId);
        if (!t || !supervisorSees(t)) return error(404, 'RESOURCE_NOT_FOUND');
        if (t.taskVersion !== b.taskVersion || t.requestVersion !== b.requestVersion) return error(409, 'EXPECTED_VERSION_CONFLICT');
        t.priority = b.priority as string;
        bump(t);
        t.requestVersion += 1;
        return resource({ taskId: t.taskId });
      }
      // ---------------- cleaning: schedules
      case 'listCleaningSchedules':
        return page(
          supervisorSees({ departmentId: p.departmentId } as Task) ? [...schedules.values()].filter((s) => s.departmentId === p.departmentId).map((s) => scheduleRow(s, s.revisions.at(-1)!, zone)) : [],
          req,
          op,
        );
      case 'createCleaningSchedule': {
        const loc = locations.find((l) => l.locationId === b.locationId);
        if (!loc || !supervisorSees({ departmentId: loc.departmentId } as Task)) return error(404, 'RESOURCE_NOT_FOUND');
        const s: Schedule = { scheduleId: id('5c'), departmentId: loc.departmentId, revisions: [], occurrences: [] };
        s.revisions.push({ revisionId: id('5d'), locationId: loc.locationId, categoryId: b.categoryId as string, active: b.active as boolean, effectiveFrom: b.effectiveFrom as string, effectiveTo: b.effectiveTo as string, localTime: b.localTime as string, weekday: b.weekday as number | null, version: 1, createdAt: iso(NOW) });
        schedules.set(s.scheduleId, s);
        return resource({ scheduleId: s.scheduleId });
      }
      case 'getCleaningSchedule':
      case 'reviseCleaningSchedule':
      case 'listCleaningScheduleRevisions':
      case 'listCleaningOccurrences':
      case 'generateCleaningOccurrence': {
        const s = schedules.get(p.scheduleId);
        if (!s || !supervisorSees({ departmentId: s.departmentId } as Task)) return error(404, 'RESOURCE_NOT_FOUND');
        const cur = s.revisions.at(-1)!;
        if (op === 'getCleaningSchedule') return resource(scheduleRow(s, cur, zone));
        if (op === 'listCleaningScheduleRevisions') return page([...s.revisions].reverse().map((r) => scheduleRow(s, r, zone)), req, op);
        if (op === 'listCleaningOccurrences') return page(s.occurrences, req, op);
        if (b.version !== cur.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        if (op === 'reviseCleaningSchedule') {
          if (b.locationId !== cur.locationId || b.categoryId !== cur.categoryId) return error(409, 'BUSINESS_STATE_CONFLICT');
          s.revisions.push({ ...cur, revisionId: id('5d'), active: b.active as boolean, effectiveFrom: b.effectiveFrom as string, effectiveTo: b.effectiveTo as string, localTime: b.localTime as string, weekday: b.weekday as number | null, version: cur.version + 1, createdAt: iso(NOW) });
          return resource({ scheduleId: s.scheduleId });
        }
        const date = b.localDate as string;
        const wd = ((d) => (d === 0 ? 7 : d))(new Date(`${date}T00:00:00Z`).getUTCDay());
        if (!cur.active || date < cur.effectiveFrom || date > cur.effectiveTo || (cur.weekday !== null && cur.weekday !== wd)) return error(409, 'BUSINESS_STATE_CONFLICT');
        if (s.occurrences.some((o) => o.localDate === date)) return error(409, 'BUSINESS_STATE_CONFLICT');
        // DST gap: a nonexistent wall time is refused.
        const naive = Date.parse(`${date}T${cur.localTime}Z`);
        const due = [-14, -13, -12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
          .map((h) => naive - h * 3_600_000)
          .find((ms) => zoneParts(ms, zone) === `${date}T${cur.localTime.slice(0, 5)}`);
        if (due === undefined) return error(400, 'REQUEST_VALIDATION_FAILED');
        const t = createTask(cur.locationId, cur.categoryId, 'schedule', null);
        s.occurrences.push({ requestId: t.requestId, occurrenceId: id('5e'), scheduleVersion: cur.version, localDate: date, dueAt: iso(due) });
        return resource({ requestId: t.requestId });
      }
      // ---------------- cleaning: checklist catalogue
      case 'listCleaningChecklistTemplates':
        return page(inH1 ? templates.map((x) => omit(x, 'revisions')) : [], req, op);
      case 'createCleaningChecklistTemplate': {
        const x = templates.find((y) => y.categoryId === b.categoryId);
        if (!x || x.templateId) return error(409, 'BUSINESS_STATE_CONFLICT');
        x.templateId = id('4a');
        x.code = b.code as string;
        x.name = b.name as string;
        return resource({ templateId: x.templateId });
      }
      case 'listCleaningChecklistRevisions':
      case 'publishCleaningChecklistRevision': {
        const x = templates.find((y) => y.templateId === p.templateId);
        if (!x) return error(404, 'RESOURCE_NOT_FOUND');
        if (op === 'listCleaningChecklistRevisions') return page([...x.revisions].reverse(), req, op);
        if (b.version !== x.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
        const items = b.items as { code: string; label: string; mandatory: boolean }[];
        if (items.length < 1 || items.length > 64 || !items.some((i) => i.mandatory) || new Set(items.map((i) => i.code)).size !== items.length) return error(400, 'REQUEST_VALIDATION_FAILED');
        const rev = { revisionId: id('4b'), version: x.revisions.length + 1, publishedAt: iso(NOW), items: items.map((i, n) => ({ itemId: id('4c'), code: i.code, label: i.label, position: n + 1, mandatory: i.mandatory })) };
        (x.revisions as unknown[]).push(rev);
        x.version += 1;
        return resource({ revisionId: rev.revisionId });
      }
      default:
        return error(404, 'RESOURCE_NOT_FOUND');
    }
  }

  function scheduleRow(s: Schedule, r: Schedule['revisions'][number], zone: string) {
    return { scheduleId: s.scheduleId, revisionId: r.revisionId, departmentId: s.departmentId, locationId: r.locationId, categoryId: r.categoryId, active: r.active, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo, localTime: r.localTime, weekday: r.weekday, version: r.version, timeZone: zone, createdAt: r.createdAt };
  }

  function route(req: SyntheticRequest): Reply {
    const match = ROUTES.map((r) => ({ r, m: r.method === req.method ? r.re.exec(req.path) : null })).find((x) => x.m);
    if (!match) return error(404, 'RESOURCE_NOT_FOUND');
    const op = match.r.op;
    const hospitalId = req.headers['X-Hospital-Id'];
    const denied = authorize(op, hospitalId);
    if (denied) return denied;
    if (OPERATIONS[op].idempotencyKey) {
      const key = req.headers['Idempotency-Key'];
      if (!key) return error(400, 'IDEMPOTENCY_KEY_REQUIRED');
      const k = `${hospitalId}|${op}|${actor.name}|${key}`;
      const body = JSON.stringify(req.body ?? null);
      const seen = idem.get(k);
      if (seen) return seen.body === body ? seen.reply : error(409, 'IDEMPOTENCY_CONFLICT');
      const reply = handle(op, req, (match.m!.groups ?? {}) as Record<string, string>, hospitalId);
      if (reply !== 'network' && reply.status < 500) idem.set(k, { body, reply });
      return reply;
    }
    return handle(op, req, (match.m!.groups ?? {}) as Record<string, string>, hospitalId);
  }

  async function fetchImpl(url: string, init: RequestInit): Promise<Response> {
    const u = new URL(url);
    const req: SyntheticRequest = {
      method: init.method ?? 'GET',
      path: u.pathname,
      query: u.searchParams,
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(req);
    let reply: Reply | undefined;
    const i = faults.findIndex((f) => f.match(req));
    if (i >= 0) {
      reply = faults[i].fault(req);
      if (faults[i].once) faults.splice(i, 1);
    }
    reply ??= route(req);
    if (reply === 'network') throw new TypeError('Synthetic network failure');
    const text = reply.body === undefined ? '' : JSON.stringify(reply.body);
    return { status: reply.status, headers: { get: () => null }, text: async () => text } as unknown as Response;
  }

  return {
    calls,
    route,
    setActor(next: Actor) {
      actor = next;
    },
    /** One fault for the next matching request (e.g. `'network'` AFTER the server applied the write). */
    fault(match: (r: SyntheticRequest) => boolean, fault: (r: SyntheticRequest) => Reply | undefined, once = true) {
      faults.push({ match, fault, once });
    },
    /** Apply the request on the server, then lose the response (unknown outcome). */
    loseResponse(match: (r: SyntheticRequest) => boolean) {
      faults.push({ match, fault: (r) => (route(r), 'network'), once: true });
    },
    client(): ApiClient {
      return createApiClient({ baseUrl: OPS_API_BASE, getAccessToken: async () => 'synthetic-token', fetch: fetchImpl as unknown as typeof globalThis.fetch, createRequestId: () => id('0000c') });
    },
    state: { bookings, tasks, assignments, attempts, schedules, slotStarts, departments, calendars, templates, zones, names },
    NOW,
  };
}

export type OpsBackend = ReturnType<typeof createOpsBackend>;

/** Codes of each synthetic actor (exactly what their operations require, nothing more). */
export const OPS_CODES = {
  patient: ['identity.membership.read.self', 'appointment.directory.read', 'appointment.availability.read', 'appointment.booking.create.self', 'appointment.booking.read.self', 'appointment.booking.cancel.self', 'appointment.booking.reschedule.self', 'cleaning.request.create.self', 'cleaning.request.read.self'],
  reception: ['appointment.directory.read', 'appointment.availability.read', 'appointment.booking.create.assisted', 'appointment.booking.read.reception', 'appointment.booking.confirm', 'appointment.booking.cancel.manage', 'appointment.booking.reschedule.manage', 'appointment.check.in', 'appointment.no.show'],
  doctor: ['encounter.read.assigned', 'appointment.booking.read.assigned', 'appointment.execute', 'appointment.schedule.manage.self'],
  nurse: ['encounter.read.assigned', 'cleaning.request.create.assisted', 'cleaning.request.read.self'],
  worker: ['cleaning.task.read.assigned', 'cleaning.task.accept', 'cleaning.task.execute', 'cleaning.checklist.record', 'cleaning.task.completion.submit'],
  supervisor: ['cleaning.schedule.manage', 'cleaning.task.read.department', 'cleaning.task.assign', 'cleaning.task.verify', 'cleaning.audit.read', 'cleaning.request.create.operational', 'cleaning.priority.manage', 'workflow.request.priority.manage', 'workflow.task.priority.manage'],
  admin: ['cleaning.checklist.manage'],
} as const;
