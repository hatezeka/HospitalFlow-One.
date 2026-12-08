/**
 * P16.08-D scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned P15 contract), the REAL runtime validators and
 * the REAL radiology API (`createRadiologyApi`), against the labelled MOCK
 * services backend (`src/test-utils/services-backend/`): the 38 Radiology
 * operations with the narrative lifecycle preconditions, sharing the ONE
 * canonical asset registry and reservation table with Equipment and the
 * journeys of Internal Transport.
 *
 *   A  the full lifecycle: order → review → operator offer → reporter →
 *      schedule on a canonical modality → preparation → clearance → arrival
 *      → start → completion → study metadata → report → verification →
 *      release → acknowledgement → closure; review rejection and cancellation
 *   C  the catalog: configure, publish, deactivate; version and department rules
 *   D  the temporal gate: candidates; an Equipment maintenance window or an
 *      immediate hold refuses a schedule and a schedule refuses them; room and
 *      operator exclusivity; time input; reschedule, cancel, missed
 *   E  execution gates: arrival, preparation (latest evidence), clearance,
 *      operator, interval; an Equipment restriction before the start
 *      (REVIEW_REQUIRED) and during use (INTERRUPTION_REQUIRED)
 *   F  study references (metadata only) and reports: author / verifier /
 *      releaser separation, rejection, correction, narrative exactly as typed
 *   T  cross-domain Internal Transport: outbound and return links, arrival and
 *      start gated by the journey; plan revision change; return transport,
 *      report release and acknowledgement are independent
 *   R  idempotent replay and key conflict; expected-version conflict (server,
 *      and local before sending, never auto-resubmitted); unknown outcome
 *      reconciled by reading
 *   I  hospital isolation and context visibility
 *   L  403 for every missing code of every operation; client presentation
 *      agrees with server authorization; perspectives
 *   M  pagination beyond 100 rows; cursor binding
 *   Z  every one of the 38 operations answered 2xx at least once
 *
 * Synthetic actors, identifiers (`5e740000-`), accessions and narratives. No
 * real backend, PostgreSQL concurrency, production authorization or clinical
 * validation is claimed; nothing here interprets a report or shows an image.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { assetStep, equipmentApiAs, readAsset, readMaintenance, requestStep } from '@/test-utils/equipment-flow';
import { acknowledgeRelease, advanceTo, correctAndRelease, createRadOrder, NARRATIVE, ok, orderStep, radiologyApiAs, radKey, radOrderTo, readItem, readOrder, readSchedule, studyOf, type OrderContext } from '@/test-utils/radiology-flow';
import { createServicesBackend, EQ_ACTORS, IT, IT_ACTORS, RAD, RAD_ACTORS, RAD_CODES, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
import { createRequest, drive, step as transportStep, readRequest, temporaryDraft, type LegActors } from '@/test-utils/transport-flow';

import { ApiPageError } from '../care/api-helpers';
import { canOp, missingCodes } from '../ops/ops-access';
import { canOpenRadiologyHome, radiologyPerspectives, radiologyScreens } from './radiology-access';
import type { RadiologyAction, RevisionDraft } from './radiology-api';
import { RADIOLOGY_OPERATION_IDS, RADIOLOGY_OPERATIONS, type Order, type ReportRelease } from './radiology-contracts';
import { acknowledgeOffered, closeOffered, correctOffered, itemCommands, recordOffered, rescheduleOffered, scheduleCommands, scheduleOffered, versionCommands } from './radiology-presentation';

const { doctorA: DOCTOR, doctorOff: DOCTOR_OFF, nurseA: NURSE, operatorA: OP_A, operatorB: OP_B, radiologistA: RAD_A, radiologistB: RAD_B, radStaff2: STAFF_2, admin: ADMIN, admin2: ADMIN_2, doctorH2: DOCTOR_H2, radStaffH2: STAFF_H2 } = RAD_ACTORS;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const status = (r: ApiResult<unknown>) => r.status;
const perms = (a: ServiceActor, h: string = RAD.h1) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });
const signal = () => new AbortController().signal;
const posts = (b: ServicesBackend) => b.calls.filter((c) => c.method !== 'GET');
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
const api = (b: ServicesBackend, actor: ServiceActor) => radiologyApiAs(b, actor);
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60000;
/** Raw typed-client call (server enforcement without the app's re-read). */
function raw(backend: ServicesBackend, actor: ServiceActor, op: OperationId, options: { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string>; idempotencyKey?: string }, hospitalId: string = RAD.h1) {
  const client = backend.client();
  backend.setActor(actor);
  return client.call(op, { hospitalId, idempotencyKey: OPERATIONS[op].method === 'GET' ? undefined : radKey(), validate: anyBody, ...options } as never) as Promise<ApiResult<unknown>>;
}

const backends: ServicesBackend[] = [];
function setup(actor: ServiceActor = DOCTOR): ServicesBackend {
  const b = createServicesBackend({ actor });
  backends.push(b);
  b.radiology.commissionModalities();
  return b;
}
/** Sends one action as `actor`, built from a fresh read of the order as `reader`; returns the raw result. */
async function attempt(b: ServicesBackend, actor: ServiceActor, orderId: string, build: (o: Order) => RadiologyAction, reader: ServiceActor = actor) {
  const o = await readOrder(b, orderId, reader);
  return api(b, actor).send(build(o), radKey());
}
const releasesOf = async (b: ServicesBackend, orderId: string, actor: ServiceActor = DOCTOR, includeHistory = false) =>
  (await collectAllPages(api(b, actor).releasesPage(includeHistory)(orderId), { getKey: (r) => r.releaseId, signal: signal() })).items;
const historyOf = async (b: ServicesBackend, orderId: string, actor: ServiceActor = OP_A) => (await collectAllPages(api(b, actor).historyPage(orderId), { getKey: (e) => e.eventId, signal: signal() })).items;
const schedulesOf = async (b: ServicesBackend, itemId: string, actor: ServiceActor = OP_A) => (await collectAllPages(api(b, actor).schedulesPage(itemId), { getKey: (s) => s.scheduleId, signal: signal() })).items;
const versionsOf = async (b: ServicesBackend, itemId: string, actor: ServiceActor = RAD_A) => ok(await api(b, actor).allVersions(itemId), 'versions').versions;
const candidatesAt = async (b: ServicesBackend, itemId: string, roomId: string, startsAt: string) =>
  (await collectAllPages(api(b, OP_A).candidatesPage(itemId, roomId, startsAt), { getKey: (c) => c.assetId, signal: signal() })).items.map((c) => c.assetCode);
const effective = (rs: readonly ReportRelease[], itemId: string) => rs.find((r) => r.itemId === itemId && r.effective)!;
const schedule = (orderId: string, itemId: string, assetId: string, roomId: string, startsAt: string) => (o: Order): RadiologyAction => ({ kind: 'scheduleExam', orderId, version: o.version, itemId, assetId, roomId, startsAt });
const restrict = (b: ServicesBackend, assetId: string) => assetStep(b, EQ_ACTORS.hospitalAdmin, assetId, (a) => ({ kind: 'restrict', assetId, version: a.version, reason: 'SAFETY_CONCERN' }));

afterEach(() => {
  for (const b of backends) {
    expect(b.violations).toEqual([]);
    expect(b.unimplemented).toEqual([]);
  }
});

// ---------------------------------------------------------------- A

describe('A — the full lifecycle', () => {
  it('order → review → operator → reporter → schedule on a canonical modality → preparation → clearance → arrival → execution → study → report → release → acknowledgement → closure', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'RELEASED', { important: true, priority: 'HIGH' });
    const order = await readOrder(b, flow.orderId, DOCTOR);
    expect(order).toMatchObject({ status: 'OPEN', priority: 'HIGH', totalItems: 1, resolvedItems: 1, patientId: RAD.patient1, encounterId: RAD.encounter1, sourceDepartmentId: RAD.wardA, departmentId: RAD.radDept, requesterStaffId: RAD.doctorA });
    const item = await readItem(b, flow.orderId, flow.itemId);
    expect(item).toMatchObject({ code: 'SYN_XRAY_A', examRevisionId: RAD.revA, disposition: null, taskStatus: 'COMPLETED', executionId: flow.executionId, executionStatus: 'COMPLETED', latestScheduleId: flow.scheduleId, reservationPhase: 'COMPLETED', effectiveReleaseId: flow.releaseId });
    expect(item.arrivalId).not.toBeNull();
    // The schedule held ONE interval RADIOLOGY reservation of the canonical modality, released at completion.
    const reservation = b.radiology.reservation(flow.scheduleId!);
    expect(reservation).toMatchObject({ purpose: 'RADIOLOGY', assetId: RAD.modality1, requestId: flow.orderId, startsAt: flow.startsAt, endsAt: iso(Date.parse(flow.startsAt) + 900 * 1000), endReason: 'COMPLETED' });
    expect([reservation.confirmedAt, reservation.startedAt, reservation.releasedAt].every((x) => x !== null)).toBe(true);
    const s = await readSchedule(b, flow.itemId, flow.scheduleId!);
    expect(s).toMatchObject({ revision: 1, assetId: RAD.modality1, roomId: RAD.room1, operatorStaffId: RAD.operatorA, timeZone: 'Europe/Berlin', endReason: 'COMPLETED', reservationPhase: 'COMPLETED', executionId: flow.executionId, executionState: 'COMPLETED' });
    // The study is metadata only: no image, URL, viewer or finding field exists.
    const [study] = (await collectAllPages(api(b, OP_A).studiesPage(flow.executionId!), { getKey: (x) => x.studyId, signal: signal() })).items;
    expect(Object.keys(study).sort()).toEqual(['accession', 'registeredAt', 'sourceSystem', 'studyId']);
    expect(study).toMatchObject({ studyId: flow.studyId, sourceSystem: 'SYN_SOURCE' });
    // Care reads the released narrative exactly as written; reading never acknowledges.
    const before = await readOrder(b, flow.orderId, DOCTOR);
    const [release] = await releasesOf(b, flow.orderId);
    await releasesOf(b, flow.orderId);
    expect(release).toMatchObject({ releaseId: flow.releaseId, itemId: flow.itemId, versionId: flow.versionId, number: 1, effective: true, important: true, narrative: NARRATIVE, studyId: flow.studyId, acknowledgedAt: null });
    expect((await readOrder(b, flow.orderId, DOCTOR)).version).toBe(before.version);
    expect(acknowledgeOffered(perms(DOCTOR), release)).toBe(true);
    // The closure does NOT wait for the clinical acknowledgement.
    expect(closeOffered(perms(OP_A), order)).toBe(true);
    await orderStep(b, OP_A, flow.orderId, (o) => ({ kind: 'closeOrder', orderId: flow.orderId, version: o.version }));
    const closed = await readOrder(b, flow.orderId, DOCTOR);
    expect(closed.status).toBe('COMPLETED');
    // MOCK assumption 30: the acknowledgement stays possible after the closure; it is the reader's own.
    await acknowledgeRelease(b, flow.orderId, flow.releaseId!);
    expect(effective(await releasesOf(b, flow.orderId), flow.itemId).acknowledgedAt).not.toBeNull();
    expect(effective(await releasesOf(b, flow.orderId, NURSE), flow.itemId).acknowledgedAt).toBeNull();
    expect(code(await attempt(b, DOCTOR, flow.orderId, (o) => ({ kind: 'acknowledgeReport', orderId: flow.orderId, version: o.version, releaseId: flow.releaseId! })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(b.radiology.release(flow.releaseId!).acks.size).toBe(1);
    // Every applied command raised the order version by one and appended one history event (MOCK assumption 5).
    const done = await readOrder(b, flow.orderId, DOCTOR);
    const history = await historyOf(b, flow.orderId);
    expect(history).toHaveLength(done.version);
    expect(history[0].eventType).toBe('radiology.report.acknowledged');
    expect(history[history.length - 1].eventType).toBe('radiology.request.created');
    expect(history.map((h) => h.eventType)).toContain('radiology.examination.completed');
    // A closed order offers nothing else and refuses further commands.
    expect(itemCommands(perms(OP_A), done, await readItem(b, flow.orderId, flow.itemId))).toEqual([]);
    expect(closeOffered(perms(OP_A), done)).toBe(false);
    expect(code(await attempt(b, OP_A, flow.orderId, (o) => ({ kind: 'closeOrder', orderId: flow.orderId, version: o.version })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('review rejects with a reason; Care cancels an unscheduled item; an order of disposed items only closes as CANCELLED; nothing unresolved closes', async () => {
    const b = setup();
    const orderId = await createRadOrder(b, [RAD.typeA, RAD.typeB], 'URGENT');
    const [a, bItem] = ok(await api(b, DOCTOR).items(orderId));
    expect([a.code, bItem.code]).toEqual(['SYN_XRAY_A', 'SYN_SOUND_B']);
    expect(itemCommands(perms(OP_A), await readOrder(b, orderId), a)).toEqual(['review']);
    expect(itemCommands(perms(DOCTOR), await readOrder(b, orderId, DOCTOR), a)).toEqual(['cancel']);
    // Unresolved items block the closure.
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'closeOrder', orderId, version: o.version })))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'reviewItem', orderId, version: o.version, itemId: bItem.itemId, accept: false, reason: 'RESOURCE_UNAVAILABLE' }));
    expect(await readItem(b, orderId, bItem.itemId)).toMatchObject({ disposition: 'REJECTED', taskStatus: 'CANCELLED' });
    expect(posts(b).slice(-1)[0].body).toEqual({ version: expect.any(Number), accept: false, reason: 'RESOURCE_UNAVAILABLE' });
    // A second review is refused; an operator never cancels for Care (403); Care cancels with a reason.
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'reviewItem', orderId, version: o.version, itemId: bItem.itemId, accept: true })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: a.itemId, reason: 'ORDERING_REVIEW' })))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(b, NURSE, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: a.itemId, reason: 'ORDERING_REVIEW' })))).toBe('PERMISSION_DENIED');
    await orderStep(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: a.itemId, reason: 'ORDERING_REVIEW' }));
    expect(await readItem(b, orderId, a.itemId)).toMatchObject({ disposition: 'CANCELLED', taskStatus: 'CANCELLED' });
    expect((await readOrder(b, orderId)).resolvedItems).toBe(2);
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'closeOrder', orderId, version: o.version }));
    expect((await readOrder(b, orderId)).status).toBe('CANCELLED');
  });

  it('responsibility: only radiology staff of the department are offered; replacement is explicit; only the offered operator answers; a decline returns the task; the reporter needs the specialization', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'REVIEWED');
    const { orderId, itemId } = flow;
    const assign = (staffId: string, replaceActive = false) => attempt(b, OP_A, orderId, (o) => ({ kind: 'assignOperator', orderId, version: o.version, itemId, staffId, replaceActive }));
    expect(code(await assign(RAD.doctorA))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await assign(RAD.radStaff2))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await assign(RAD.operatorB, true))).toBe('BUSINESS_STATE_CONFLICT');
    const offerB = ok(await assign(RAD.operatorB)).id;
    expect((await readItem(b, orderId, itemId)).taskStatus).toBe('ASSIGNED');
    expect(code(await assign(RAD.operatorA))).toBe('BUSINESS_STATE_CONFLICT');
    const offerA = ok(await assign(RAD.operatorA, true)).id;
    // The replaced offer is no longer answerable; another actor never answers for the offered operator.
    expect(code(await attempt(b, OP_B, orderId, (o) => ({ kind: 'respondAssignment', orderId, version: o.version, itemId, assignmentId: offerB, accept: true })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_B, orderId, (o) => ({ kind: 'respondAssignment', orderId, version: o.version, itemId, assignmentId: offerA, accept: true })))).toBe('PERMISSION_DENIED');
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'respondAssignment', orderId, version: o.version, itemId, assignmentId: offerA, accept: false }));
    const declined = await readItem(b, orderId, itemId);
    expect(declined.taskStatus).toBe('PENDING');
    expect(scheduleOffered(perms(OP_A), await readOrder(b, orderId), declined)).toBe(false);
    const again = ok(await assign(RAD.operatorA)).id;
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'respondAssignment', orderId, version: o.version, itemId, assignmentId: again, accept: true }));
    const accepted = await readItem(b, orderId, itemId);
    expect(accepted.taskStatus).toBe('ACCEPTED');
    expect(scheduleOffered(perms(OP_A), await readOrder(b, orderId), accepted)).toBe(true);
    // The report author: a radiology professional of the department WITH the revision's specialization.
    const reporter = (staffId: string) => attempt(b, OP_A, orderId, (o) => ({ kind: 'assignReporter', orderId, version: o.version, itemId, staffId }));
    expect(code(await reporter(RAD.operatorB))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await reporter(RAD.radStaff2))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await reporter(RAD.radiologistB));
    expect(code(await reporter(RAD.radiologistB))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await reporter(RAD.radiologistA));
  });
});

// ---------------------------------------------------------------- C

const revisionDraft = (overrides: Partial<RevisionDraft> = {}): RevisionDraft => ({
  label: 'Synthetic new examination D',
  modality: 'CT',
  durationSeconds: 1800,
  equipmentCategory: 'RADIOLOGY_EQUIPMENT',
  equipmentCapability: 'IMAGING_SUPPORT',
  specializationId: RAD.specialization,
  requiresStudy: true,
  requirements: [
    { code: 'SYN_STEP_1', label: 'Synthetic step 1', required: true, validityMinutes: 60 },
    { code: 'SYN_STEP_2', label: 'Synthetic step 2', required: false, validityMinutes: null },
  ],
  ...overrides,
});

describe('C — the catalog', () => {
  it('lists the active types of one department by code; a new type starts at version 0 and is listed once published; deactivation stops new orders only', async () => {
    const b = setup(ADMIN);
    const catalog = async (actor: ServiceActor = DOCTOR) => (await collectAllPages(api(b, actor).catalogPage(RAD.radDept), { getKey: (c) => c.typeId, signal: signal() })).items;
    expect((await catalog()).map((c) => c.code)).toEqual(['SYN_SOUND_B', 'SYN_XRAY_A']);
    const rev = ok(await api(b, DOCTOR).revision(RAD.revA));
    expect(rev).toMatchObject({ typeId: RAD.typeA, departmentId: RAD.radDept, revision: 1, modality: 'XRAY', durationSeconds: 900, requiresStudy: true, specializationId: RAD.specialization });
    expect(rev.requirements.map((q) => [q.code, q.required, q.validityMinutes])).toEqual([
      ['SYN_FASTING', true, 240],
      ['SYN_FORM', true, null],
      ['SYN_NOTE', false, null],
    ]);
    const admin = api(b, ADMIN);
    // Configuration: the administrator's own department; the version of an absent type is 0 (MOCK assumption 10).
    expect(code(await api(b, ADMIN_2).send({ kind: 'configureType', departmentId: RAD.radDept, version: 0, code: 'SYN_NEW_D', active: true }, radKey()))).toBe('PERMISSION_DENIED');
    expect(code(await api(b, DOCTOR).send({ kind: 'configureType', departmentId: RAD.radDept, version: 0, code: 'SYN_NEW_D', active: true }, radKey()))).toBe('PERMISSION_DENIED');
    expect(code(await admin.send({ kind: 'configureType', departmentId: RAD.radDept, version: 1, code: 'SYN_NEW_D', active: true }, radKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    const typeId = ok(await admin.send({ kind: 'configureType', departmentId: RAD.radDept, version: 0, code: 'SYN_NEW_D', active: true }, radKey())).id;
    expect((await catalog()).map((c) => c.code)).toEqual(['SYN_SOUND_B', 'SYN_XRAY_A']);
    // Publication: an unconfigured category–capability pair, an unknown specialization or a repeated requirement code is refused.
    const publish = (draft: RevisionDraft, version = 0) => admin.send({ kind: 'publishRevision', typeId, version, draft }, radKey());
    expect(code(await publish(revisionDraft({ equipmentCategory: 'WHEELCHAIR' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await publish(revisionDraft({ equipmentCapability: 'PATIENT_MOVEMENT' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await publish(revisionDraft({ specializationId: RAD.specializationH2 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await publish(revisionDraft({ requirements: [revisionDraft().requirements[0], revisionDraft().requirements[0]] })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await publish(revisionDraft(), 3))).toBe('EXPECTED_VERSION_CONFLICT');
    const revisionId = ok(await publish(revisionDraft())).id;
    const listed = (await catalog()).find((c) => c.typeId === typeId)!;
    expect(listed).toMatchObject({ code: 'SYN_NEW_D', version: 1, revisionId, revision: 1, modality: 'CT', durationSeconds: 1800, requiresStudy: true });
    expect(posts(b).slice(-1)[0].body).toEqual({ version: 0, ...revisionDraft(), requirements: [{ code: 'SYN_STEP_1', label: 'Synthetic step 1', required: true, validityMinutes: 60 }, { code: 'SYN_STEP_2', label: 'Synthetic step 2', required: false }] });
    const second = ok(await publish(revisionDraft({ label: 'Synthetic new examination D2', durationSeconds: 600 }), 1)).id;
    expect(ok(await api(b, DOCTOR).revision(second)).revision).toBe(2);
    // An order made before the deactivation keeps its revision; new orders of the type are refused.
    const before = await createRadOrder(b, [RAD.typeB]);
    const typeB = (await catalog()).find((c) => c.typeId === RAD.typeB)!;
    expect(code(await admin.send({ kind: 'configureType', departmentId: RAD.radDept, version: typeB.version, code: 'SYN_SOUND_B', active: true }, radKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await admin.send({ kind: 'configureType', departmentId: RAD.radDept, version: typeB.version, code: 'SYN_SOUND_B', active: false }, radKey()));
    expect((await catalog()).map((c) => c.code)).toEqual(['SYN_NEW_D', 'SYN_XRAY_A']);
    expect(code(await api(b, DOCTOR).send({ kind: 'createOrder', draft: { patientId: RAD.patient1, encounterId: RAD.encounter1, sourceDepartmentId: RAD.wardA, departmentId: RAD.radDept, typeIds: [RAD.typeB], priority: 'LOW' } }, radKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await readItem(b, before, (ok(await api(b, DOCTOR).items(before)))[0].itemId)).examRevisionId).toBe(RAD.revB);
  });

  it('creation: Care team in the source department; distinct, active types of the one department; the encounter’s own patient', async () => {
    const b = setup();
    const create = (actor: ServiceActor, d: Partial<{ patientId: string; encounterId: string; sourceDepartmentId: string; departmentId: string; typeIds: string[] }>) =>
      api(b, actor).send({ kind: 'createOrder', draft: { patientId: RAD.patient1, encounterId: RAD.encounter1, sourceDepartmentId: RAD.wardA, departmentId: RAD.radDept, typeIds: [RAD.typeA], priority: 'NORMAL', ...d } }, radKey());
    expect(code(await create(DOCTOR_OFF, {}))).toBe('PERMISSION_DENIED');
    expect(code(await create(DOCTOR, { sourceDepartmentId: RAD.radDept }))).toBe('PERMISSION_DENIED');
    expect(code(await create(DOCTOR, { patientId: RAD.patient2 }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await create(DOCTOR, { typeIds: [RAD.typeA, RAD.typeA] }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await create(DOCTOR, { typeIds: [RAD.typeRetired] }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await create(DOCTOR, { typeIds: [RAD.typeDept2] }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await create(DOCTOR, { encounterId: RAD.encounterH2 }))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await create(NURSE, {}))).toBe('PERMISSION_DENIED');
    expect(code(await create(DOCTOR, {}))).toBe('OK');
  });
});

// ---------------------------------------------------------------- D

describe('D — the temporal gate: one canonical reservation table', () => {
  it('a maintenance window of Equipment refuses an overlapping schedule; adjacent bounds are allowed; Equipment refuses to plan over a schedule', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'REPORTER');
    const { orderId, itemId } = flow;
    const T = Date.parse(flow.startsAt);
    expect(await candidatesAt(b, itemId, RAD.room1, flow.startsAt)).toEqual(['RAD-SYN-01', 'RAD-SYN-02']);
    expect(await candidatesAt(b, itemId, RAD.room2, flow.startsAt)).toEqual(['RAD-SYN-03']);
    expect(await candidatesAt(b, itemId, RAD.roomH2, flow.startsAt)).toEqual([]);
    // Equipment plans an inspection window [T, T+60min) on modality 1 through its own published operations.
    const admin = EQ_ACTORS.deptAdminA;
    const maintenance = await assetStep(b, admin, RAD.modality1, (a) => ({ kind: 'createMaintenance', assetId: RAD.modality1, version: a.version, departmentId: a.stewardDepartmentId!, maintenanceKind: 'INSPECTION', defectId: null }));
    const windowId = await requestStep(b, admin, maintenance, (m) => ({ kind: 'plan', requestId: maintenance, version: m.version, startsAt: iso(T), endsAt: iso(T + 60 * MIN) }));
    expect(await candidatesAt(b, itemId, RAD.room1, iso(T + 30 * MIN))).toEqual(['RAD-SYN-02']);
    expect(code(await attempt(b, OP_A, orderId, schedule(orderId, itemId, RAD.modality1, RAD.room1, iso(T + 30 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    // [) bounds: the window ends exactly where the examination starts.
    const scheduleId = ok(await attempt(b, OP_A, orderId, schedule(orderId, itemId, RAD.modality1, RAD.room1, iso(T + 60 * MIN)))).id;
    expect(b.radiology.reservation(scheduleId)).toMatchObject({ purpose: 'RADIOLOGY', startsAt: iso(T + 60 * MIN), endsAt: iso(T + 75 * MIN), releasedAt: null });
    // Equipment: a second window over the scheduled examination is refused; after the radiology interval it is accepted.
    await requestStep(b, admin, maintenance, (m) => ({ kind: 'decidePlan', requestId: maintenance, version: m.version, reservationId: windowId, decision: 'CANCEL' }));
    const replan = async (from: number, to: number) => {
      const m = await readMaintenance(b, maintenance, admin);
      return code(await equipmentApiAs(b, admin).send({ kind: 'plan', requestId: maintenance, version: m.version, startsAt: iso(from), endsAt: iso(to) }, radKey()));
    };
    expect(await replan(T + 70 * MIN, T + 90 * MIN)).toBe('BUSINESS_STATE_CONFLICT');
    expect(await replan(T + 75 * MIN, T + 90 * MIN)).toBe('OK');
  });

  it('an immediate hold refuses every new plan and a plan refuses an immediate hold; the room and the operator are exclusive; time input is checked', async () => {
    const b = setup();
    const first = await radOrderTo(b, 'SCHEDULED');
    const T = Date.parse(first.startsAt);
    // Equipment cannot take an immediate hold of a modality with an unresolved radiology plan.
    const m1 = await readAsset(b, RAD.modality1, EQ_ACTORS.deptAdminA);
    expect(code(await equipmentApiAs(b, EQ_ACTORS.deptAdminA).send({ kind: 'reserve', assetId: RAD.modality1, version: m1.version, purpose: 'OPERATIONS' }, radKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // An immediate hold of modality 3 refuses a radiology plan at any time; after its release the plan is accepted.
    const hold = await assetStep(b, EQ_ACTORS.deptAdminA, RAD.modality3, (a) => ({ kind: 'reserve', assetId: RAD.modality3, version: a.version, purpose: 'OPERATIONS' }));
    const second = await radOrderTo(b, 'REPORTER', { operator: OP_B });
    const at3 = iso(T + 5 * 60 * MIN);
    expect(code(await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.modality3, RAD.room2, at3)))).toBe('BUSINESS_STATE_CONFLICT');
    await assetStep(b, EQ_ACTORS.deptAdminA, RAD.modality3, (a) => ({ kind: 'release', assetId: RAD.modality3, version: a.version, reservationId: hold }));
    // The room is exclusive: modality 2 shares room 1 with the first examination.
    expect(code(await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.modality2, RAD.room1, iso(T + 5 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    // The modality is exclusive: another schedule on modality 1 overlapping the first.
    expect(code(await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.modality1, RAD.room1, iso(T + 10 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    // A modality must be located in the scheduled room and match the revision (a patient id is no asset).
    expect(code(await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.modality3, RAD.room1, iso(T + 3 * 60 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.patient1, RAD.room2, iso(T + 3 * 60 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    // Time input: a past start is refused (MOCK assumption 8); an offset that is not the hospital zone's is a 400 (MOCK assumption 6).
    expect(code(await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.modality3, RAD.room2, iso(b.now() - 60 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    const offsetWrong = await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.modality3, RAD.room2, '2027-05-10T15:00:00+05:00'));
    expect([status(offsetWrong), code(offsetWrong)]).toEqual([400, 'REQUEST_VALIDATION_FAILED']);
    // Europe/Berlin is +02:00 in May: the same wall time with the right offset is the instant 13:00Z (operator B is free; operator A is not needed).
    const sid = ok(await attempt(b, OP_A, second.orderId, schedule(second.orderId, second.itemId, RAD.modality3, RAD.room2, '2027-05-10T15:00:00+02:00'))).id;
    expect(await readSchedule(b, second.itemId, sid)).toMatchObject({ startsAt: '2027-05-10T13:00:00.000Z', operatorStaffId: RAD.operatorB, timeZone: 'Europe/Berlin' });
    // The operator is exclusive: a third order offered to operator A overlapping operator A's first examination, in room 2.
    const third = await radOrderTo(b, 'REPORTER');
    expect(code(await attempt(b, OP_A, third.orderId, schedule(third.orderId, third.itemId, RAD.modality3, RAD.room2, iso(T + 5 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    // Scheduling needs the reservation right (403 before any rule).
    expect(code(await attempt(b, RAD_ACTORS.operatorNoReserve, third.orderId, schedule(third.orderId, third.itemId, RAD.modality3, RAD.room2, iso(T + 2 * 60 * MIN))))).toBe('PERMISSION_DENIED');
  });

  it('reschedule names the previous schedule and moves the reservation atomically; cancel and missed resolve an unstarted schedule; Care cancels only when no schedule is open', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'SCHEDULED');
    const { orderId, itemId, scheduleId } = flow;
    const T = Date.parse(flow.startsAt);
    const item = await readItem(b, orderId, itemId);
    expect(rescheduleOffered(perms(OP_A), await readOrder(b, orderId), item)).toBe(true);
    expect(scheduleOffered(perms(OP_A), await readOrder(b, orderId), item)).toBe(false);
    expect(itemCommands(perms(DOCTOR), await readOrder(b, orderId, DOCTOR), await readItem(b, orderId, itemId, DOCTOR))).toEqual([]);
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId, reason: 'ORDERING_REVIEW' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_A, orderId, schedule(orderId, itemId, RAD.modality2, RAD.room1, iso(T + 60 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    const reschedule = (previousScheduleId: string, startsAt: string) => (o: Order): RadiologyAction => ({ kind: 'rescheduleExam', orderId, version: o.version, itemId, previousScheduleId, assetId: RAD.modality2, roomId: RAD.room1, startsAt });
    expect(code(await attempt(b, OP_A, orderId, reschedule(RAD.patient1, iso(T + 60 * MIN))))).toBe('BUSINESS_STATE_CONFLICT');
    // The new interval may overlap the previous one: the previous reservation is the one being replaced.
    const next = ok(await attempt(b, OP_A, orderId, reschedule(scheduleId!, iso(T + 5 * MIN)))).id;
    expect(b.radiology.reservation(scheduleId!)).toMatchObject({ endReason: 'RELEASED' });
    expect(b.radiology.reservation(scheduleId!).releasedAt).not.toBeNull();
    const list = await schedulesOf(b, itemId);
    expect(list.map((s) => [s.scheduleId, s.revision, s.endReason])).toEqual([
      [next, 2, null],
      [scheduleId, 1, 'RESCHEDULED'],
    ]);
    expect((await readItem(b, orderId, itemId)).latestScheduleId).toBe(next);
    // Cancel the unstarted schedule: the reservation ends CANCELLED; Care may now cancel the item.
    const s = await readSchedule(b, itemId, next);
    expect(scheduleCommands(perms(OP_A), await readOrder(b, orderId), await readItem(b, orderId, itemId), s, [], false)).toEqual(['cancel', 'preparation', 'clearance', 'arrival']);
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'cancelSchedule', orderId, version: o.version, scheduleId: next, missed: true })))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'cancelSchedule', orderId, version: o.version, scheduleId: next, missed: false }));
    expect(b.radiology.reservation(next)).toMatchObject({ endReason: 'CANCELLED' });
    expect((await readItem(b, orderId, itemId)).reservationPhase).toBe('CANCELLED');
    // A new schedule after the cancellation; once its end passes without a start it is MISSED_PENDING, recorded as MISSED.
    const third = ok(await attempt(b, OP_A, orderId, schedule(orderId, itemId, RAD.modality1, RAD.room1, iso(T + 2 * 60 * MIN)))).id;
    advanceTo(b, iso(T + 2 * 60 * MIN + 16 * MIN));
    const pending = await readSchedule(b, itemId, third);
    expect(pending.reservationPhase).toBe('MISSED_PENDING');
    expect(scheduleCommands(perms(OP_A), await readOrder(b, orderId), await readItem(b, orderId, itemId), pending, [], false)).toEqual(['missed', 'preparation', 'clearance', 'arrival']);
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'cancelSchedule', orderId, version: o.version, scheduleId: third, missed: false })))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'cancelSchedule', orderId, version: o.version, scheduleId: third, missed: true }));
    expect(await readSchedule(b, itemId, third)).toMatchObject({ endReason: 'MISSED', reservationPhase: 'MISSED' });
    await orderStep(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId, reason: 'CONTEXT_UNRESOLVED' }));
    expect((await readItem(b, orderId, itemId)).disposition).toBe('CANCELLED');
  });
});

// ---------------------------------------------------------------- E

describe('E — execution gates and Equipment restrictions', () => {
  it('the start needs the arrival, every required preparation ready (latest evidence), an approved clearance, the accepted operator and the confirmed interval', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'SCHEDULED');
    const { orderId, itemId, scheduleId } = flow;
    const sid = scheduleId!;
    const start = (actor: ServiceActor = OP_A) => attempt(b, actor, orderId, (o) => ({ kind: 'startExam', orderId, version: o.version, scheduleId: sid }));
    const prep = (actor: ServiceActor, requirementId: string, ready: boolean) => orderStep(b, actor, orderId, (o) => ({ kind: 'recordPreparation', orderId, version: o.version, scheduleId: sid, requirementId, ready }));
    // Care of the ordering department and radiology staff record evidence; another ward doctor cannot.
    expect(code(await attempt(b, DOCTOR_OFF, orderId, (o) => ({ kind: 'recordPreparation', orderId, version: o.version, scheduleId: sid, requirementId: RAD.reqFasting, ready: true }), OP_A))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(b, NURSE, orderId, (o) => ({ kind: 'recordPreparation', orderId, version: o.version, scheduleId: sid, requirementId: RAD.patient1, ready: true })))).toBe('BUSINESS_STATE_CONFLICT');
    await prep(NURSE, RAD.reqFasting, true);
    await prep(OP_A, RAD.reqConsent, true);
    const preparation = ok(await api(b, DOCTOR).preparation(sid));
    const [fasting, consent, note] = preparation.requirements;
    expect(fasting.evidence).toMatchObject({ ready: true, recordedByStaffId: RAD.nurseA, expiresAt: iso(Date.parse(fasting.evidence!.recordedAt) + 240 * MIN) });
    expect(consent.evidence).toMatchObject({ ready: true, recordedByStaffId: RAD.operatorA, expiresAt: null });
    expect(note.evidence).toBeNull();
    // A later "not ready" replaces the earlier evidence (MOCK assumption 22: the latest counts).
    await prep(NURSE, RAD.reqFasting, false);
    // The clearance is a separate decision of a professional with the specialization.
    expect(code(await attempt(b, OP_B, orderId, (o) => ({ kind: 'recordClearance', orderId, version: o.version, scheduleId: sid, approved: true })))).toBe('PERMISSION_DENIED');
    await orderStep(b, RAD_A, orderId, (o) => ({ kind: 'recordClearance', orderId, version: o.version, scheduleId: sid, approved: false }));
    // The arrival names the order's patient, encounter and the scheduled room.
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'confirmArrival', orderId, version: o.version, scheduleId: sid, patientId: RAD.patient1, encounterId: RAD.encounter1, roomId: RAD.room2 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'confirmArrival', orderId, version: o.version, scheduleId: sid, patientId: RAD.patient2, encounterId: RAD.encounter1, roomId: RAD.room1 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await start())).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'confirmArrival', orderId, version: o.version, scheduleId: sid, patientId: RAD.patient1, encounterId: RAD.encounter1, roomId: RAD.room1 }));
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'confirmArrival', orderId, version: o.version, scheduleId: sid, patientId: RAD.patient1, encounterId: RAD.encounter1, roomId: RAD.room1 })))).toBe('BUSINESS_STATE_CONFLICT');
    // Before the interval: refused.
    expect(code(await start())).toBe('BUSINESS_STATE_CONFLICT');
    advanceTo(b, flow.startsAt);
    expect(code(await start())).toBe('BUSINESS_STATE_CONFLICT');
    await prep(NURSE, RAD.reqFasting, true);
    expect(code(await start())).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, RAD_A, orderId, (o) => ({ kind: 'recordClearance', orderId, version: o.version, scheduleId: sid, approved: true }));
    // Only the accepted operator of the schedule starts it.
    expect(code(await start(OP_B))).toBe('PERMISSION_DENIED');
    const s = await readSchedule(b, itemId, sid);
    const offered = scheduleCommands(perms(OP_A), await readOrder(b, orderId), await readItem(b, orderId, itemId), s, ok(await api(b, OP_A).transportLinks(sid)), true);
    expect(offered).toEqual(['cancel', 'preparation', 'clearance', 'start']);
    const executionId = ok(await start()).id;
    expect(await readItem(b, orderId, itemId)).toMatchObject({ taskStatus: 'IN_PROGRESS', executionId, executionStatus: 'RUNNING', reservationPhase: 'ACTIVE' });
    // Nothing is recorded on a running examination: preparation, clearance, a second start, a report.
    expect(code(await attempt(b, NURSE, orderId, (o) => ({ kind: 'recordPreparation', orderId, version: o.version, scheduleId: sid, requirementId: RAD.reqNote, ready: true })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await start())).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'endExam', orderId, version: o.version, executionId, interrupted: true })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_B, orderId, (o) => ({ kind: 'endExam', orderId, version: o.version, executionId, interrupted: false })))).toBe('PERMISSION_DENIED');
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'endExam', orderId, version: o.version, executionId, interrupted: false }));
    expect(await readItem(b, orderId, itemId)).toMatchObject({ taskStatus: 'IN_PROGRESS', executionStatus: 'COMPLETED', reservationPhase: 'COMPLETED' });
  });

  it('a restriction before the start projects REVIEW_REQUIRED (the stored phase is unchanged); the start is refused and not offered; the schedule can be cancelled', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'ARRIVED', { assetId: RAD.modality3, roomId: RAD.room2 });
    const { orderId, itemId } = flow;
    const sid = flow.scheduleId!;
    await restrict(b, RAD.modality3);
    expect(b.equipment.eligible(RAD.modality3)).toBe(false);
    const item = await readItem(b, orderId, itemId);
    expect(item.reservationPhase).toBe('REVIEW_REQUIRED');
    const s = await readSchedule(b, itemId, sid);
    expect(s.reservationPhase).toBe('CONFIRMED');
    advanceTo(b, flow.startsAt);
    expect(scheduleCommands(perms(OP_A), await readOrder(b, orderId), item, s, [], true)).not.toContain('start');
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'startExam', orderId, version: o.version, scheduleId: sid })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(rescheduleOffered(perms(OP_A), await readOrder(b, orderId), item)).toBe(true);
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'cancelSchedule', orderId, version: o.version, scheduleId: sid, missed: false }));
    expect(b.radiology.reservation(sid).endReason).toBe('CANCELLED');
  });

  it('a restriction during use projects INTERRUPTION_REQUIRED; completion is refused; the interruption keeps the reservation; no report follows an interrupted examination', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'STARTED');
    const { orderId, itemId } = flow;
    const executionId = flow.executionId!;
    await restrict(b, RAD.modality1);
    const item = await readItem(b, orderId, itemId);
    expect(item.executionStatus).toBe('INTERRUPTION_REQUIRED');
    const s = await readSchedule(b, itemId, flow.scheduleId!);
    expect(s.executionState).toBe('RUNNING');
    expect(scheduleCommands(perms(OP_A), await readOrder(b, orderId), item, s, [], true)).toEqual(['interrupt']);
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'endExam', orderId, version: o.version, executionId, interrupted: false })))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'endExam', orderId, version: o.version, executionId, interrupted: true }));
    expect((await readItem(b, orderId, itemId)).executionStatus).toBe('INTERRUPTED');
    expect(b.radiology.reservation(flow.scheduleId!).releasedAt).toBeNull();
    expect(code(await attempt(b, RAD_A, orderId, (o) => ({ kind: 'recordReport', orderId, version: o.version, itemId, narrative: NARRATIVE, studyId: null })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'registerStudy', orderId, version: o.version, executionId, patientId: RAD.patient1, encounterId: RAD.encounter1, study: studyOf() })))).toBe('BUSINESS_STATE_CONFLICT');
    // The interrupted examination keeps its reservation: the order cannot be closed.
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'closeOrder', orderId, version: o.version })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- F

describe('F — study references and reports', () => {
  it('a study is metadata of the completed execution: LOCAL has no external id and no UID; identifiers are unique', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'EXAM_COMPLETED');
    const { orderId } = flow;
    const executionId = flow.executionId!;
    const register = (study: { sourceSystem: string; accession: string; externalId: string | null; studyUid: string | null }, patientId: string = RAD.patient1, actor: ServiceActor = OP_A) =>
      attempt(b, actor, orderId, (o) => ({ kind: 'registerStudy', orderId, version: o.version, executionId, patientId, encounterId: RAD.encounter1, study }), OP_A);
    expect(code(await register({ sourceSystem: 'LOCAL', accession: 'SYN-L-1', externalId: 'syn-x', studyUid: null }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await register({ sourceSystem: 'LOCAL', accession: 'SYN-L-1', externalId: null, studyUid: '1.2.3' }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await register({ sourceSystem: 'SYN_SOURCE', accession: 'SYN-L-1', externalId: null, studyUid: null }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await register({ sourceSystem: 'LOCAL', accession: 'SYN-L-1', externalId: null, studyUid: null }, RAD.patient2))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await register({ sourceSystem: 'LOCAL', accession: 'SYN-L-1', externalId: null, studyUid: null }, RAD.patient1, DOCTOR))).toBe('PERMISSION_DENIED');
    ok(await register({ sourceSystem: 'LOCAL', accession: 'SYN-L-1', externalId: null, studyUid: null }));
    expect(posts(b).slice(-1)[0].body).toEqual({ version: expect.any(Number), patientId: RAD.patient1, encounterId: RAD.encounter1, sourceSystem: 'LOCAL', accession: 'SYN-L-1' });
    expect(code(await register({ sourceSystem: 'LOCAL', accession: 'SYN-L-1', externalId: null, studyUid: null }))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await register({ sourceSystem: 'SYN_SOURCE', accession: 'SYN-E-1', externalId: 'syn-e-1', studyUid: '1.2.840.99999.1' }));
    expect(code(await register({ sourceSystem: 'SYN_OTHER', accession: 'SYN-E-2', externalId: 'syn-e-2', studyUid: '1.2.840.99999.1' }))).toBe('BUSINESS_STATE_CONFLICT');
    const listed = (await collectAllPages(api(b, OP_A).studiesPage(executionId), { getKey: (x) => x.studyId, signal: signal() })).items;
    expect(listed.map((x) => [x.sourceSystem, x.accession])).toEqual([
      ['LOCAL', 'SYN-L-1'],
      ['SYN_SOURCE', 'SYN-E-1'],
    ]);
    // Care has no study read (code) — never a viewer link.
    expect(code(await raw(b, DOCTOR, 'readRadiologyStudies', { pathParams: { executionId } }))).toBe('PERMISSION_DENIED');
  });

  it('author, verifier and releaser are separated; a rejection keeps its reason and returns the task; drafts are the author’s; the study is required when the revision says so', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'STUDY');
    const { orderId, itemId } = flow;
    const record = (actor: ServiceActor, studyId: string | null, narrative = NARRATIVE) => attempt(b, actor, orderId, (o) => ({ kind: 'recordReport', orderId, version: o.version, itemId, narrative, studyId }));
    expect(code(await record(RAD_A, null))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await record(RAD_A, RAD.patient1))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await record(RAD_B, flow.studyId!))).toBe('PERMISSION_DENIED');
    const o0 = await readOrder(b, orderId);
    const i0 = await readItem(b, orderId, itemId);
    expect(recordOffered(perms(RAD_A), o0, i0, [])).toBe(true);
    const v1 = ok(await record(RAD_A, flow.studyId!)).id;
    expect(code(await record(RAD_A, flow.studyId!))).toBe('BUSINESS_STATE_CONFLICT');
    // Drafts are visible to the author only (MOCK assumption 27); other radiology staff see an empty list.
    expect((await versionsOf(b, itemId, RAD_A)).map((v) => v.versionId)).toEqual([v1]);
    expect(await versionsOf(b, itemId, RAD_B)).toEqual([]);
    expect(await versionsOf(b, itemId, OP_B)).toEqual([]);
    expect(code(await raw(b, DOCTOR, 'readRadiologyVersions', { pathParams: { itemId } }))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(b, RAD_B, orderId, (o) => ({ kind: 'submitReport', orderId, version: o.version, versionId: v1 })))).toBe('PERMISSION_DENIED');
    await orderStep(b, RAD_A, orderId, (o) => ({ kind: 'submitReport', orderId, version: o.version, versionId: v1 }));
    expect((await readItem(b, orderId, itemId)).taskStatus).toBe('PENDING_VERIFICATION');
    expect((await versionsOf(b, itemId, RAD_B)).map((v) => v.versionId)).toEqual([v1]);
    expect(await versionsOf(b, itemId, OP_B)).toEqual([]);
    // The author never verifies; the verifier rejects with a reason; nothing rejected is released.
    expect(versionCommands(perms(RAD_A), await readOrder(b, orderId), (await versionsOf(b, itemId, RAD_A))[0])).toEqual(['verify']);
    expect(code(await attempt(b, RAD_A, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId: v1, approve: true })))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(b, OP_B, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId: v1, approve: true })))).toBe('PERMISSION_DENIED');
    await orderStep(b, RAD_B, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId: v1, approve: false, reason: 'CONTENT_REVIEW' }));
    expect(posts(b).slice(-1)[0].body).toEqual({ version: expect.any(Number), approve: false, reason: 'CONTENT_REVIEW' });
    expect((await versionsOf(b, itemId, RAD_A))[0]).toMatchObject({ approved: false, rejectionReason: 'CONTENT_REVIEW', releaseId: null });
    expect((await readItem(b, orderId, itemId)).taskStatus).toBe('IN_PROGRESS');
    expect(code(await attempt(b, RAD_B, orderId, (o) => ({ kind: 'releaseReport', orderId, version: o.version, versionId: v1, important: false })))).toBe('BUSINESS_STATE_CONFLICT');
    // A new version follows the rejection; approval; the author never releases; the verifier may.
    const v2 = ok(await record(RAD_A, flow.studyId!, 'Synthetic report narrative 2.')).id;
    await orderStep(b, RAD_A, orderId, (o) => ({ kind: 'submitReport', orderId, version: o.version, versionId: v2 }));
    await orderStep(b, RAD_B, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId: v2, approve: true }));
    expect(code(await attempt(b, RAD_A, orderId, (o) => ({ kind: 'releaseReport', orderId, version: o.version, versionId: v2, important: false })))).toBe('PERMISSION_DENIED');
    const releaseId = ok(await attempt(b, RAD_B, orderId, (o) => ({ kind: 'releaseReport', orderId, version: o.version, versionId: v2, important: false }))).id;
    expect((await versionsOf(b, itemId, RAD_A)).map((v) => [v.number, v.releaseId])).toEqual([
      [1, null],
      [2, releaseId],
    ]);
    // After a release only a correction creates a version (MOCK assumption 28).
    expect(code(await record(RAD_A, flow.studyId!))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('a correction targets the exact effective release; the prior release stays effective until the new one; the new release starts unacknowledged; a superseded release cannot be acknowledged', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'RELEASED');
    const { orderId, itemId } = flow;
    await acknowledgeRelease(b, orderId, flow.releaseId!);
    expect(correctOffered(perms(RAD_A), await readOrder(b, orderId), await readItem(b, orderId, itemId), await versionsOf(b, itemId))).toBe(true);
    const correct = (priorReleaseId: string) => attempt(b, RAD_A, orderId, (o) => ({ kind: 'correctReport', orderId, version: o.version, itemId, priorReleaseId, reason: 'CONTENT_CORRECTION', narrative: 'Synthetic corrected narrative.', studyId: flow.studyId! }));
    expect(code(await correct(RAD.patient1))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, RAD_B, orderId, (o) => ({ kind: 'correctReport', orderId, version: o.version, itemId, priorReleaseId: flow.releaseId!, reason: 'CONTENT_CORRECTION', narrative: 'x', studyId: flow.studyId! })))).toBe('PERMISSION_DENIED');
    const v2 = ok(await correct(flow.releaseId!)).id;
    expect(posts(b).slice(-1)[0].body).toEqual({ version: expect.any(Number), studyId: flow.studyId, narrative: 'Synthetic corrected narrative.', priorReleaseId: flow.releaseId, reason: 'CONTENT_CORRECTION' });
    expect((await versionsOf(b, itemId)).find((v) => v.versionId === v2)).toMatchObject({ number: 2, replacesNumber: 1, correctionReason: 'CONTENT_CORRECTION', submitted: false });
    // The prior release stays effective (and acknowledged) while the correction is open; the open correction blocks the closure.
    expect(effective(await releasesOf(b, orderId), itemId)).toMatchObject({ releaseId: flow.releaseId, acknowledgedAt: expect.any(String) });
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'closeOrder', orderId, version: o.version })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await correct(flow.releaseId!))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, RAD_A, orderId, (o) => ({ kind: 'submitReport', orderId, version: o.version, versionId: v2 }));
    await orderStep(b, RAD_B, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId: v2, approve: true }));
    const r2 = ok(await attempt(b, RAD_B, orderId, (o) => ({ kind: 'releaseReport', orderId, version: o.version, versionId: v2, important: true }))).id;
    const current = await releasesOf(b, orderId);
    expect(current.map((r) => [r.releaseId, r.number, r.effective, r.acknowledgedAt])).toEqual([[r2, 2, true, null]]);
    const all = await releasesOf(b, orderId, DOCTOR, true);
    expect(all.map((r) => [r.number, r.effective])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(acknowledgeOffered(perms(DOCTOR), all[0])).toBe(false);
    expect(acknowledgeOffered(perms(DOCTOR), all[1])).toBe(true);
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'acknowledgeReport', orderId, version: o.version, releaseId: flow.releaseId! })))).toBe('BUSINESS_STATE_CONFLICT');
    await acknowledgeRelease(b, orderId, r2, NURSE);
    expect(effective(await releasesOf(b, orderId, NURSE), itemId).acknowledgedAt).not.toBeNull();
    expect(effective(await releasesOf(b, orderId, DOCTOR), itemId).acknowledgedAt).toBeNull();
    // A second correction through the helper (DOCUMENTATION_CORRECTION) supersedes release 2.
    const third = await correctAndRelease(b, { ...flow, releaseId: r2 });
    expect((await releasesOf(b, orderId)).map((r) => r.releaseId)).toEqual([third.releaseId]);
  });

  it('the narrative is stored and returned exactly as typed (whitespace, line breaks, non-ASCII); Care reads it only once released', async () => {
    const b = setup();
    const narrative = '  Synthetic narrative — line 1\n\tline 2: ë ç ü 中文 \u{1F600}  ';
    const flow = await radOrderTo(b, 'SUBMITTED', { narrative, typeId: RAD.typeB });
    expect(flow.studyId).toBeUndefined();
    expect(await releasesOf(b, flow.orderId)).toEqual([]);
    expect((await versionsOf(b, flow.itemId))[0].narrative).toBe(narrative);
    await orderStep(b, RAD_B, flow.orderId, (o) => ({ kind: 'verifyReport', orderId: flow.orderId, version: o.version, versionId: flow.versionId!, approve: true }));
    await orderStep(b, RAD_B, flow.orderId, (o) => ({ kind: 'releaseReport', orderId: flow.orderId, version: o.version, versionId: flow.versionId!, important: false }));
    const [release] = await releasesOf(b, flow.orderId);
    expect(release.narrative).toBe(narrative);
    expect(release.studyId).toBeNull();
    // Released reports are a Care read: radiology staff are not the audience of the releases list.
    expect(code(await raw(b, OP_A, 'readRadiologyReleases', { pathParams: { orderId: flow.orderId } }))).toBe('PERMISSION_DENIED');
  });
});

// ---------------------------------------------------------------- T

/** The Internal Transport clinician A also orders radiology for IT encounter 1 (source: IT department A). */
const IT_CONTEXT: OrderContext = { actor: RAD_ACTORS.itClinician, patientId: IT.patient1, encounterId: IT.enc1, sourceDepartmentId: IT.deptA };
/** Outbound leg: department A's coordinator and worker; operator A receives in the radiology department. */
const OUT_LEG: LegActors = { coord: IT_ACTORS.coordA, worker: IT_ACTORS.workerA1, pickup: IT_ACTORS.clinicianA, receiver: RAD_ACTORS.operatorTransport, receiverStaffId: RAD.operatorA, equipment: null };
/** Return leg: coordinated from the radiology department; clinician A receives on the ward. */
const RETURN_LEG: LegActors = { coord: RAD_ACTORS.porterCoord, worker: RAD_ACTORS.porter, pickup: RAD_ACTORS.operatorTransport, receiver: IT_ACTORS.clinicianA, receiverStaffId: IT.clinicianA, equipment: null };

describe('T — cross-domain: Internal Transport journeys', () => {
  it('outbound link → arrival after the transport arrives → start after the handover; return link; the return transport, the release and the acknowledgement are independent', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'CLEARED', { context: IT_CONTEXT });
    const { orderId, itemId } = flow;
    const sid = flow.scheduleId!;
    const care = RAD_ACTORS.itClinician;
    const link = (actor: ServiceActor, transportRequestId: string, leg: 'OUTBOUND' | 'RETURN') => attempt(b, actor, orderId, (o) => ({ kind: 'linkTransport', orderId, version: o.version, scheduleId: sid, transportRequestId, leg }), care);
    const outbound = await createRequest(b, temporaryDraft({ destinationRoomId: RAD.room1, modeId: IT.modeWalk }));
    const otherPatient = await createRequest(b, temporaryDraft({ patientId: IT.patient2, encounterId: IT.enc2, expectedLocationId: IT.loc2, destinationRoomId: RAD.room1, modeId: IT.modeWalk }));
    const elsewhere = await createRequest(b, temporaryDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3, destinationRoomId: IT.roomExam, modeId: IT.modeWalk }));
    // Linking: Care of the encounter with access to the transport plan; same patient; the scheduled room; the declared leg.
    expect(code(await link(DOCTOR, outbound, 'OUTBOUND'))).toBe('PERMISSION_DENIED');
    expect(code(await link(care, otherPatient, 'OUTBOUND'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await link(care, elsewhere, 'OUTBOUND'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await link(care, outbound, 'RETURN'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(scheduleCommands(perms(care), await readOrder(b, orderId, care), await readItem(b, orderId, itemId, care), await readSchedule(b, itemId, sid, care), [], false)).toContain('linkOutbound');
    ok(await link(care, outbound, 'OUTBOUND'));
    expect(code(await link(care, outbound, 'OUTBOUND'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(ok(await api(b, care).transportLinks(sid))).toEqual([{ transportRequestId: outbound, leg: 'OUTBOUND', linkedRevision: 1, effectiveRevision: 1, phase: 'REQUESTED' }]);
    // The arrival waits for the transport's arrival; a journey in progress blocks rescheduling.
    const arrive = () => attempt(b, OP_A, orderId, (o) => ({ kind: 'confirmArrival', orderId, version: o.version, scheduleId: sid, patientId: IT.patient1, encounterId: IT.enc1, roomId: RAD.room1 }));
    expect(code(await arrive())).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'rescheduleExam', orderId, version: o.version, itemId, previousScheduleId: sid, assetId: RAD.modality2, roomId: RAD.room1, startsAt: iso(Date.parse(flow.startsAt) + 60 * MIN) })))).toBe('BUSINESS_STATE_CONFLICT');
    await drive(b, outbound, 'ARRIVED', OUT_LEG);
    ok(await arrive());
    advanceTo(b, flow.startsAt);
    // The start waits for the handover.
    const start = () => attempt(b, OP_A, orderId, (o) => ({ kind: 'startExam', orderId, version: o.version, scheduleId: sid }));
    expect(code(await start())).toBe('BUSINESS_STATE_CONFLICT');
    await transportStep(b, OUT_LEG.worker, outbound, (r) => ({ kind: 'submitHandover', requestId: outbound, version: r.version, receivingStaffId: RAD.operatorA }));
    await transportStep(b, OUT_LEG.receiver, outbound, (r) => ({ kind: 'confirmHandover', requestId: outbound, version: r.version, submissionId: r.handoverSubmissionId! }));
    const executionId = ok(await start()).id;
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'endExam', orderId, version: o.version, executionId, interrupted: false }));
    // The outbound transport completes; the receiving operator creates the return (Transport's own operations).
    await transportStep(b, OUT_LEG.coord, outbound, (r) => ({ kind: 'complete', requestId: outbound, version: r.version }));
    const ret = await transportStep(b, RAD_ACTORS.operatorTransport, outbound, (r) => ({ kind: 'createReturn', requestId: outbound, version: r.version, modeId: IT.modeWalk, requestedAt: null }));
    // The RETURN links only to the linked outbound and the completed examination's room.
    const s = await readSchedule(b, itemId, sid, care);
    expect(s.endReason).toBe('COMPLETED');
    expect(scheduleCommands(perms(care), await readOrder(b, orderId, care), await readItem(b, orderId, itemId, care), s, ok(await api(b, care).transportLinks(sid)), true)).toEqual(['linkReturn']);
    expect(code(await link(care, ret, 'OUTBOUND'))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await link(care, ret, 'RETURN'));
    expect(ok(await api(b, care).transportLinks(sid)).map((l) => [l.leg, l.phase])).toEqual([
      ['OUTBOUND', 'COMPLETED'],
      ['RETURN', 'REQUESTED'],
    ]);
    // The report is recorded, verified and released while the return is still REQUESTED; Care acknowledges;
    // radiology closes the order — none of these waits for the return transport, and the return is not touched.
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'registerStudy', orderId, version: o.version, executionId, patientId: IT.patient1, encounterId: IT.enc1, study: studyOf() }));
    const study = (await collectAllPages(api(b, OP_A).studiesPage(executionId), { getKey: (x) => x.studyId, signal: signal() })).items[0].studyId;
    const v = await orderStep(b, RAD_A, orderId, (o) => ({ kind: 'recordReport', orderId, version: o.version, itemId, narrative: NARRATIVE, studyId: study }));
    await orderStep(b, RAD_A, orderId, (o) => ({ kind: 'submitReport', orderId, version: o.version, versionId: v }));
    await orderStep(b, RAD_B, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId: v, approve: true }));
    const releaseId = await orderStep(b, RAD_B, orderId, (o) => ({ kind: 'releaseReport', orderId, version: o.version, versionId: v, important: false }));
    await acknowledgeRelease(b, orderId, releaseId, care);
    await orderStep(b, OP_A, orderId, (o) => ({ kind: 'closeOrder', orderId, version: o.version }));
    expect((await readOrder(b, orderId, care)).status).toBe('COMPLETED');
    expect((await readRequest(b, ret, RETURN_LEG.coord)).phase).toBe('REQUESTED');
    // The return journey proceeds afterwards under Transport alone.
    await drive(b, ret, 'COMPLETED', RETURN_LEG);
    expect((await readRequest(b, ret, RETURN_LEG.coord)).phase).toBe('COMPLETED');
    expect(ok(await api(b, care).transportLinks(sid)).map((l) => l.phase)).toEqual(['COMPLETED', 'COMPLETED']);
  });

  it('a new transport plan revision makes the link stale: the arrival is refused on it', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'CLEARED', { context: IT_CONTEXT });
    const { orderId, itemId } = flow;
    const sid = flow.scheduleId!;
    const care = RAD_ACTORS.itClinician;
    const outbound = await createRequest(b, temporaryDraft({ destinationRoomId: RAD.room1, modeId: IT.modeWalk }));
    await orderStep(b, care, orderId, (o) => ({ kind: 'linkTransport', orderId, version: o.version, scheduleId: sid, transportRequestId: outbound, leg: 'OUTBOUND' }));
    // Transport's coordinator reschedules (a new effective plan revision with the same room).
    await transportStep(b, IT_ACTORS.coordA, outbound, (r) => ({ kind: 'reschedule', requestId: outbound, version: r.version, destinationRoomId: RAD.room1, destinationBedId: null, requestedAt: null }));
    const [l] = ok(await api(b, care).transportLinks(sid));
    expect([l.linkedRevision, l.effectiveRevision]).toEqual([1, 2]);
    await drive(b, outbound, 'ARRIVED', OUT_LEG);
    expect(code(await attempt(b, OP_A, orderId, (o) => ({ kind: 'confirmArrival', orderId, version: o.version, scheduleId: sid, patientId: IT.patient1, encounterId: IT.enc1, roomId: RAD.room1 })))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await readItem(b, orderId, itemId)).arrivalId).toBeNull();
  });
});

// ---------------------------------------------------------------- R

describe('R — idempotency, expected versions, unknown outcome', () => {
  it('the same key and body replays the stored result; the same key with another body is an idempotency conflict', async () => {
    const b = setup();
    const doctor = api(b, DOCTOR);
    const key = radKey();
    const draft = { patientId: RAD.patient1, encounterId: RAD.encounter1, sourceDepartmentId: RAD.wardA, departmentId: RAD.radDept, typeIds: [RAD.typeA], priority: 'NORMAL' as const };
    const first = ok(await doctor.send({ kind: 'createOrder', draft }, key)).id;
    expect(ok(await doctor.send({ kind: 'createOrder', draft }, key)).id).toBe(first);
    const mine = (await collectAllPages(doctor.ordersPage({ departmentId: null, encounterId: RAD.encounter1 }), { getKey: (o) => o.orderId, signal: signal() })).items;
    expect(mine.map((o) => o.orderId)).toEqual([first]);
    expect(code(await doctor.send({ kind: 'createOrder', draft: { ...draft, priority: 'URGENT' } }, key))).toBe('IDEMPOTENCY_CONFLICT');
    // Only an applied (2xx) result is stored: after a stale refusal the same key carries the corrected request once.
    const [item] = ok(await doctor.items(first));
    const reviewKey = radKey();
    const o = await readOrder(b, first);
    expect(code(await api(b, OP_A).send({ kind: 'reviewItem', orderId: first, itemId: item.itemId, version: o.version + 5, accept: true }, reviewKey))).toBe('EXPECTED_VERSION_CONFLICT');
    ok(await api(b, OP_A).send({ kind: 'reviewItem', orderId: first, itemId: item.itemId, version: o.version, accept: true }, reviewKey), 'review after the refusal');
    ok(await api(b, OP_A).send({ kind: 'reviewItem', orderId: first, itemId: item.itemId, version: o.version, accept: true }, reviewKey), 'replay');
    expect((await readOrder(b, first)).version).toBe(o.version + 1);
    b.calls.length = 0;
    expect(code(await raw(b, DOCTOR, 'createOrderRadiology', { body: draft, idempotencyKey: 'not-a-uuid' }))).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(posts(b)).toEqual([]);
  });

  it('a stale version is refused by the server (409) and, for consequential acts, locally before sending; never resubmitted', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'SCHEDULED');
    const { orderId } = flow;
    const sid = flow.scheduleId!;
    const stale = await readOrder(b, orderId);
    await orderStep(b, NURSE, orderId, (o) => ({ kind: 'recordPreparation', orderId, version: o.version, scheduleId: sid, requirementId: RAD.reqNote, ready: true }));
    const op = api(b, OP_A);
    b.calls.length = 0;
    const cancel: RadiologyAction = { kind: 'cancelSchedule', orderId, version: stale.version, scheduleId: sid, missed: false };
    const local = await op.run(cancel, radKey());
    expect(code(local)).toBe('EXPECTED_VERSION_CONFLICT');
    expect(local.ok ? true : local.outcomeUnknown).toBe(false);
    expect(posts(b)).toEqual([]);
    // The re-read is the only request; the act is not resubmitted with the new version.
    expect(b.calls.map((c) => c.method)).toEqual(['GET']);
    expect((await readSchedule(b, flow.itemId, sid)).endReason).toBeNull();
    // A non-consequential command is sent and refused by the server.
    b.calls.length = 0;
    expect(code(await op.run({ kind: 'recordPreparation', orderId, version: stale.version, scheduleId: sid, requirementId: RAD.reqNote, ready: false }, radKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toHaveLength(1);
    // With the fresh version the same act is applied.
    const fresh = await readOrder(b, orderId);
    ok(await op.run({ ...cancel, version: fresh.version }, radKey()));
    expect((await readSchedule(b, flow.itemId, sid)).endReason).toBe('CANCELLED');
  });

  it('a lost acknowledgement response is an unknown outcome; reading reconciles it; the same key replays without a second acknowledgement', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'RELEASED');
    const o = await readOrder(b, flow.orderId, DOCTOR);
    const doctor = api(b, DOCTOR);
    const key = radKey();
    const act: RadiologyAction = { kind: 'acknowledgeReport', orderId: flow.orderId, version: o.version, releaseId: flow.releaseId! };
    b.loseResponse((c) => c.method === 'POST' && c.path.endsWith('/acknowledgement'));
    const lost = await doctor.run(act, key);
    expect(lost.ok).toBe(false);
    expect(lost.ok ? false : lost.outcomeUnknown).toBe(true);
    expect(effective(await releasesOf(b, flow.orderId), flow.itemId).acknowledgedAt).not.toBeNull();
    expect((await readOrder(b, flow.orderId, DOCTOR)).version).toBe(o.version + 1);
    const replay = ok(await doctor.send(act, key), 'replay');
    expect(replay.id).toMatch(/^5e740000-/);
    expect((await readOrder(b, flow.orderId, DOCTOR)).version).toBe(o.version + 1);
    expect(b.radiology.release(flow.releaseId!).acks.size).toBe(1);
    b.calls.length = 0;
    expect(code(await doctor.run(act, radKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
  });
});

// ---------------------------------------------------------------- I

describe('I — hospital isolation and context visibility', () => {
  it('another hospital finds nothing of this one; a member of one hospital is denied in the other', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'SCHEDULED');
    const h2Doctor = radiologyApiAs(b, DOCTOR_H2, RAD.h2);
    const h2Order = ok(await h2Doctor.send({ kind: 'createOrder', draft: { patientId: RAD.patientH2, encounterId: RAD.encounterH2, sourceDepartmentId: RAD.wardH2, departmentId: RAD.radDeptH2, typeIds: [RAD.typeH2], priority: 'NORMAL' } }, radKey())).id;
    const h2Staff = radiologyApiAs(b, STAFF_H2, RAD.h2);
    const listed = (await collectAllPages(h2Staff.ordersPage({ departmentId: null, encounterId: null }), { getKey: (o) => o.orderId, signal: signal() })).items.map((o) => o.orderId);
    expect(listed).toEqual([h2Order]);
    expect(code(await h2Staff.order(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Staff.items(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Staff.preparation(flow.scheduleId!))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Staff.revision(RAD.revA))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await radiologyApiAs(b, DOCTOR_H2, RAD.h1).order(flow.orderId))).toBe('HOSPITAL_ACCESS_DENIED');
    expect(code(await radiologyApiAs(b, DOCTOR, RAD.h2).order(h2Order))).toBe('HOSPITAL_ACCESS_DENIED');
    await expect(api(b, DOCTOR).catalogPage(RAD.radDeptH2)({ cursor: null, limit: 20 })).rejects.toBeInstanceOf(ApiPageError);
    // An h1 modality is no candidate in h2.
    const [h2Item] = ok(await h2Staff.items(h2Order));
    expect((await h2Staff.candidatesPage(h2Item.itemId, RAD.roomH2, flow.startsAt)({ cursor: null, limit: 20 })).items).toEqual([]);
  });

  it('an order is visible in its Care or Radiology context only', async () => {
    const b = setup();
    const flow = await radOrderTo(b, 'CREATED');
    expect(code(await api(b, DOCTOR_OFF).order(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await api(b, STAFF_2).order(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect((await readOrder(b, flow.orderId, NURSE)).orderId).toBe(flow.orderId);
    expect((await readOrder(b, flow.orderId, OP_A)).orderId).toBe(flow.orderId);
    const offList = (await collectAllPages(api(b, DOCTOR_OFF).ordersPage({ departmentId: null, encounterId: null }), { getKey: (o) => o.orderId, signal: signal() })).items;
    expect(offList).toEqual([]);
    expect(code(await raw(b, STAFF_2, 'readRadiologyHistory', { pathParams: { orderId: flow.orderId } }))).toBe('RESOURCE_NOT_FOUND');
  });
});

// ---------------------------------------------------------------- L

const ALL_CODES = [...new Set([...RAD_CODES.doctor, ...RAD_CODES.radiology, ...RAD_CODES.admin])];
const X = RAD.patient2;

/** A request-shaped call for every operation (authorization is checked before any business rule). */
function probe(op: OperationId): { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string> } {
  const v = { version: 1 };
  const bodies: Partial<Record<OperationId, unknown>> = {
    configureExaminationRadiology: { version: 0, code: 'SYN_PROBE', active: true },
    publishExaminationRadiology: { ...v, label: 'Synthetic probe', modality: 'XRAY', durationSeconds: 60, equipmentCategory: 'RADIOLOGY_EQUIPMENT', equipmentCapability: 'IMAGING_SUPPORT', specializationId: RAD.specialization, requiresStudy: false, requirements: [] },
    createOrderRadiology: { patientId: RAD.patient1, encounterId: RAD.encounter1, sourceDepartmentId: RAD.wardA, departmentId: RAD.radDept, typeIds: [RAD.typeA], priority: 'NORMAL' },
    reviewItemRadiology: { ...v, accept: true },
    cancelItemRadiology: { ...v, reason: 'ORDERING_REVIEW' },
    assignOperatorRadiology: { ...v, staffId: RAD.operatorA, replaceActive: false },
    respondAssignmentRadiology: { ...v, accept: true },
    assignReporterRadiology: { ...v, staffId: RAD.radiologistA },
    scheduleExamRadiology: { ...v, assetId: X, roomId: X, startsAt: '2027-05-10T09:00:00Z' },
    rescheduleExamRadiology: { ...v, assetId: X, roomId: X, startsAt: '2027-05-10T09:00:00Z', previousScheduleId: X },
    cancelScheduleRadiology: { ...v, missed: false },
    recordPreparationRadiology: { ...v, requirementId: X, ready: true },
    recordClearanceRadiology: { ...v, approved: true },
    confirmArrivalRadiology: { ...v, patientId: X, encounterId: X, roomId: X },
    linkTransportRadiology: { ...v, transportRequestId: X, leg: 'OUTBOUND' },
    endExamRadiology: { ...v, interrupted: false },
    registerStudyRadiology: { ...v, patientId: X, encounterId: X, sourceSystem: 'LOCAL', accession: 'SYN-PROBE-1' },
    recordReportRadiology: { ...v, narrative: 'Synthetic probe' },
    verifyReportRadiology: { ...v, approve: true },
    releaseReportRadiology: { ...v, important: false },
    correctReportRadiology: { ...v, narrative: 'Synthetic probe', priorReleaseId: X, reason: 'CONTENT_CORRECTION' },
  };
  const params: Record<string, string> = { departmentId: RAD.radDept, revisionId: RAD.revA, typeId: RAD.typeA };
  const queries: Partial<Record<OperationId, Record<string, string>>> = { readRadiologyCandidates: { roomId: RAD.room1, startsAt: '2027-05-10T09:00:00Z' } };
  const m = OPERATIONS[op];
  const pathParams: Record<string, string> = {};
  for (const name of m.pathParams as readonly string[]) pathParams[name] = params[name] ?? X;
  return {
    ...(Object.keys(pathParams).length > 0 ? { pathParams } : {}),
    ...(m.hasRequestBody ? { body: bodies[op] ?? v } : {}),
    ...(queries[op] ? { query: queries[op] } : {}),
  };
}

describe('L — authorization: 403 for every missing code; presentation agrees with the server', () => {
  const cases = RADIOLOGY_OPERATION_IDS.flatMap((op) => {
    const auth = OPERATIONS[op].authorization;
    const reqs = auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { mode: 'ALL' | 'ANY'; codes: readonly string[] }[]) : [];
    return reqs.flatMap((req) => (req.mode === 'ALL' ? req.codes.map((c) => [op, [c]] as const) : [[op, req.codes] as const]));
  });

  it('covers all 38 operations: 35 with one ALL code, schedule and reschedule with two, the version read with one ANY pair', () => {
    expect(RADIOLOGY_OPERATION_IDS).toHaveLength(38);
    expect(cases).toHaveLength(40);
    expect(new Set(cases.map(([op]) => op)).size).toBe(38);
    expect(cases.filter(([op]) => op === 'readRadiologyVersions')).toEqual([['readRadiologyVersions', ['radiology.report.record', 'radiology.report.verify']]]);
  });

  it.each(cases)('%s without %j is refused with 403 and never offered', async (op, missing) => {
    const backend = setup();
    const actor: ServiceActor = { name: `missing-${missing.join('+')}`, codes: { [RAD.h1]: ALL_CODES.filter((c) => !missing.includes(c)) }, staffId: RAD.operatorA };
    expect(canOp(perms(actor), op)).toBe(false);
    expect(missingCodes(perms(actor), op).length).toBeGreaterThan(0);
    const r = await raw(backend, actor, op, probe(op));
    expect(r.ok ? 200 : r.status).toBe(403);
    expect(code(r)).toBe('PERMISSION_DENIED');
  });

  // A presented operation may still be refused by the server's CONTEXT rules (Care team, radiology department,
  // offered / accepted operator, assigned author, specialization): presentation decides visibility only. The strict
  // direction is checked: never presented ⇒ always 403.
  it.each(Object.entries(RAD_ACTORS))('every operation the client does not present to %s is refused with 403 by the server', async (_, actor) => {
    const backend = setup(actor);
    backend.setActor(actor);
    for (const op of RADIOLOGY_OPERATION_IDS) {
      const hospitalId = Object.keys(actor.codes)[0];
      const m = OPERATIONS[op];
      const p = probe(op);
      const path = m.path.replace(/\{(\w+)\}/g, (_x, name: string) => p.pathParams![name]);
      const reply = backend.route({ method: m.method, path, query: new URLSearchParams(p.query ?? {}), headers: { 'X-Hospital-Id': hospitalId, ...(m.idempotencyKey ? { 'Idempotency-Key': radKey() } : {}) }, body: p.body });
      const st = reply === 'network' ? 0 : reply.status;
      if (!canPresentOperation(perms(actor, hospitalId), op)) expect({ op, status: st }).toEqual({ op, status: 403 });
      else expect({ op, hospitalDenied: reply !== 'network' && JSON.stringify(reply.body).includes('HOSPITAL_ACCESS_DENIED') }).toEqual({ op, hospitalDenied: false });
    }
  });

  it('perspectives and screens follow from codes', () => {
    expect(radiologyPerspectives(perms(DOCTOR))).toEqual(['orderReader', 'catalogReader', 'orderer', 'canceller', 'preparer', 'transportCoordinator', 'reportReader', 'acknowledger', 'historyReader']);
    expect(radiologyPerspectives(perms(NURSE))).toEqual(['orderReader', 'catalogReader', 'preparer', 'transportCoordinator', 'reportReader', 'acknowledger', 'historyReader']);
    expect(radiologyPerspectives(perms(OP_A))).toEqual([
      'orderReader',
      'catalogReader',
      'reviewer',
      'operatorCoordinator',
      'operator',
      'scheduler',
      'rescheduler',
      'preparer',
      'clearance',
      'arrivalConfirmer',
      'executor',
      'completer',
      'studyRegistrar',
      'reporterCoordinator',
      'reporter',
      'verifier',
      'releaser',
      'corrector',
      'closer',
      'historyReader',
    ]);
    expect(radiologyPerspectives(perms(ADMIN))).toEqual(['catalogReader', 'catalogManager']);
    expect(radiologyPerspectives(perms(RAD_ACTORS.none))).toEqual([]);
    expect(radiologyPerspectives(perms(RAD_ACTORS.operatorNoReserve))).not.toContain('scheduler');
    expect(radiologyScreens(perms(DOCTOR))).toMatchObject({ create: true, report: false, releases: true, schedule: true, scheduleForm: false, catalogAdmin: false });
    expect(radiologyScreens(perms(OP_A))).toMatchObject({ create: false, report: true, releases: false, scheduleForm: true, catalogAdmin: false });
    expect(radiologyScreens(perms(ADMIN))).toMatchObject({ orders: false, order: false, catalog: true, catalogAdmin: true, revision: true });
    expect(canOpenRadiologyHome(perms(NURSE))).toBe(true);
    expect(canOpenRadiologyHome(perms(ADMIN))).toBe(true);
    expect(canOpenRadiologyHome(perms(RAD_ACTORS.none))).toBe(false);
    expect(Object.keys(RADIOLOGY_OPERATIONS)).toHaveLength(38);
  });
});

// ---------------------------------------------------------------- M

describe('M — pagination beyond 100 rows', () => {
  it('collects 231 orders in three pages of at most 100 without truncation, newest first; a cursor is bound to its filters and actor', async () => {
    const b = setup();
    b.radiology.bulkOrders(230);
    const created = await createRadOrder(b);
    const op = api(b, OP_A);
    const filters = { departmentId: RAD.radDept, encounterId: null } as const;
    const all = await collectAllPages(op.ordersPage(filters), { getKey: (o) => o.orderId, signal: signal(), limit: 100 });
    expect(all.truncated).toBe(false);
    expect(all.pages).toBe(3);
    expect(all.items).toHaveLength(231);
    expect(all.items[0].orderId).toBe(created);
    const instants = all.items.map((o) => o.orderedAt);
    expect(instants).toEqual([...instants].sort().reverse());
    const first = await op.ordersPage(filters)({ cursor: null, limit: 100 });
    expect(first.items).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    await expect(op.ordersPage({ ...filters, encounterId: RAD.encounter1 })({ cursor: first.nextCursor, limit: 100 })).rejects.toBeInstanceOf(ApiPageError);
    await expect(api(b, DOCTOR).ordersPage(filters)({ cursor: first.nextCursor, limit: 100 })).rejects.toBeInstanceOf(ApiPageError);
    expect(b.served.filter((s) => s.op === 'readRadiologyOrders' && s.status === 400)).toHaveLength(2);
    // Care sees the same 231 (Care team of encounter 1).
    expect((await collectAllPages(api(b, NURSE).ordersPage({ departmentId: null, encounterId: RAD.encounter1 }), { getKey: (o) => o.orderId, signal: signal(), limit: 100 })).items).toHaveLength(231);
  });
});

// ---------------------------------------------------------------- Z

describe('Z — operation coverage', () => {
  it('every one of the 38 Radiology operations answered 2xx at least once in these scenarios', () => {
    const succeeded = new Set(backends.flatMap((b) => b.served.filter((s) => s.status >= 200 && s.status < 300).map((s) => s.op)));
    const missing = RADIOLOGY_OPERATION_IDS.filter((op) => !succeeded.has(op));
    expect(missing).toEqual([]);
  });
});
