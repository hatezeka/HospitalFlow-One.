/**
 * P16.08-C scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned P15 contract), the REAL runtime validators and
 * the REAL laboratory API (`createLaboratoryApi`), against the labelled MOCK
 * services backend (`src/test-utils/services-backend/`): the 37 Laboratory
 * operations with the narrative lifecycle preconditions, sharing the ONE
 * canonical asset registry and reservation table with Equipment.
 *
 *   A  the full lifecycle: order → review → specimen custody → assignment →
 *      processing on a canonical analyzer → result → verification → release
 *      → acknowledgement → completion; the chain of custody and the history
 *   B  the acknowledgement policy: required / not required / NOT SPECIFIED
 *      (never read as "not required"); reading never acknowledges
 *   C  a correction never inherits an acknowledgement; a superseded release
 *      cannot be acknowledged; the policy is inherited and a conflicting
 *      declaration is refused
 *   D  exact decimals: 20 + 18 digits round-trip as text; invalid input is
 *      refused locally and by the server
 *   E  specimens: rejection and one replacement; exact accession; occurredAt
 *      bounds; cancellation guards; dependencies
 *   F  assignment, decline, explicit replacement; verification by another
 *      specialist; rejection returns the task to work
 *   G  cross-domain: an Equipment restriction of the analyzer in use makes the
 *      run INTERRUPTION_REQUIRED; finish is blocked; interruption keeps the
 *      reservation; reservation rules at preparation
 *   R  idempotent replay and key conflict; expected-version conflict (server,
 *      and local before sending, never auto-resubmitted); unknown outcome
 *      reconciled by reading
 *   I  hospital isolation and context visibility
 *   L  403 for every missing code of every operation; client presentation
 *      agrees with server authorization; perspectives
 *   M  pagination beyond 100 rows; cursor binding
 *   Z  every one of the 37 operations answered 2xx at least once
 *
 * Synthetic actors, identifiers (`5e730000-`), accessions and values. No real
 * backend, PostgreSQL concurrency, production authorization or clinical
 * validation is claimed; nothing here interprets a result.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { equipmentApiAs, readAsset } from '@/test-utils/equipment-flow';
import { acknowledge, correctAndRelease, createLabOrder, labAccession, labKey, laboratoryApiAs, labOrderTo, ok, orderStep, readItem, readOrder, VALUES, type LabFlow } from '@/test-utils/laboratory-flow';
import { createServicesBackend, EQ_ACTORS, LAB, LAB_ACTORS, LAB_CODES, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';

import { ApiPageError } from '../care/api-helpers';
import { displayDecimal } from '../hospital-services/decimal';
import { canOp, missingCodes } from '../ops/ops-access';
import { canOpenLaboratoryHome, laboratoryPerspectives, laboratoryScreens } from './laboratory-access';
import type { LaboratoryAction } from './laboratory-api';
import { LABORATORY_OPERATION_IDS, LABORATORY_OPERATIONS, type Order, type ResultRelease } from './laboratory-contracts';
import { ackPolicyText, acknowledgeOffered, checkValues, correctOffered, itemCommands, recordOffered, runCommands, specimenCommand, versionCommands } from './laboratory-presentation';

const { doctorA: DOCTOR, doctorOff: DOCTOR_OFF, nurseA: NURSE, techA: TECH, techB: TECH_B, specialist: SPEC, techLab2: TECH_LAB2, techNoReserve: TECH_NO_RESERVE, doctorH2: DOCTOR_H2, techH2: TECH_H2 } = LAB_ACTORS;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: ServiceActor, h: string = LAB.h1) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });
const signal = () => new AbortController().signal;
const posts = (b: ServicesBackend) => b.calls.filter((c) => c.method !== 'GET');
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
const api = (b: ServicesBackend, actor: ServiceActor) => laboratoryApiAs(b, actor);
const t = ((k: string) => k) as never;
/** Raw typed-client call (server enforcement without the app's re-read). */
function raw(backend: ServicesBackend, actor: ServiceActor, op: OperationId, options: { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string>; idempotencyKey?: string }, hospitalId: string = LAB.h1) {
  const client = backend.client();
  backend.setActor(actor);
  return client.call(op, { hospitalId, idempotencyKey: OPERATIONS[op].method === 'GET' ? undefined : labKey(), validate: anyBody, ...options } as never) as Promise<ApiResult<unknown>>;
}

const backends: ServicesBackend[] = [];
function setup(actor: ServiceActor = DOCTOR): ServicesBackend {
  const b = createServicesBackend({ actor });
  backends.push(b);
  return b;
}
/** Sends one action as `actor`, built from a fresh read of the order as `reader`; returns the raw result. */
async function attempt(b: ServicesBackend, actor: ServiceActor, orderId: string, build: (o: Order) => LaboratoryAction, reader: ServiceActor = actor) {
  const o = await readOrder(b, orderId, reader);
  return api(b, actor).send(build(o), labKey());
}
const releases = async (b: ServicesBackend, orderId: string, actor: ServiceActor = DOCTOR, includeHistory = false) =>
  (await collectAllPages(api(b, actor).releasesPage(includeHistory)(orderId), { getKey: (r) => r.releaseId, signal: signal() })).items;
const custodyOf = async (b: ServicesBackend, specimenId: string, actor: ServiceActor = NURSE) => (await collectAllPages(api(b, actor).custodyPage(specimenId), { getKey: (e) => e.eventId, signal: signal() })).items;
const historyOf = async (b: ServicesBackend, orderId: string, actor: ServiceActor = TECH) => (await collectAllPages(api(b, actor).historyPage(orderId), { getKey: (e) => `${e.eventType}|${e.resourceId}|${e.recordedAt}`, signal: signal() })).items;
const runsOf = async (b: ServicesBackend, itemId: string, actor: ServiceActor = TECH) => (await collectAllPages(api(b, actor).processingPage(itemId), { getKey: (r) => r.processingId, signal: signal() })).items;
const versionsOf = async (b: ServicesBackend, itemId: string, actor: ServiceActor = TECH) => ok(await api(b, actor).allVersions(itemId), 'versions').versions;
const lastBody = (b: ServicesBackend, suffix: string) => posts(b).filter((c) => c.path.endsWith(suffix)).slice(-1)[0]?.body as Record<string, unknown>;
const effective = (rs: readonly ResultRelease[], itemId: string) => rs.find((r) => r.itemId === itemId && r.effective)!;

afterEach(() => {
  for (const b of backends) {
    expect(b.violations).toEqual([]);
    expect(b.unimplemented).toEqual([]);
  }
});

// ---------------------------------------------------------------- A

describe('A — the full lifecycle', () => {
  it('order → review → custody → assignment → processing on an analyzer → result → verification → release → acknowledgement → completion', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'RELEASED', { testId: LAB.testB, acknowledgementRequired: true, important: true });
    const order = await readOrder(b, flow.orderId);
    expect(order).toMatchObject({ status: 'OPEN', totalItems: 1, resolvedItems: 1, pendingRequiredAcknowledgements: 1, patientId: LAB.patient1, encounterId: LAB.encounter1, requesterStaffId: LAB.doctorA });
    expect(order.reviewedAt).not.toBeNull();
    const item = await readItem(b, flow.orderId, flow.itemId);
    expect(item).toMatchObject({ testCode: 'SYN_PANEL_B', taskStatus: 'COMPLETED', processingStatus: 'COMPLETED', specimenId: flow.specimenId, effectiveReleaseId: flow.releaseId });
    // The processing run held an exclusive LABORATORY reservation of the canonical analyzer, released at finish.
    const [run] = await runsOf(b, flow.itemId);
    expect(run).toMatchObject({ processingId: flow.processingId, assetId: LAB.analyzer1, status: 'COMPLETED' });
    expect(run.reservationId).not.toBeNull();
    const reservation = b.laboratory.reservation(flow.processingId!)!;
    expect(reservation).toMatchObject({ reservationId: run.reservationId, purpose: 'LABORATORY', assetId: LAB.analyzer1, requestId: flow.orderId, endReason: 'RELEASED' });
    expect(reservation.releasedAt).not.toBeNull();
    // Completion waits for the required acknowledgement.
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'completeOrder', orderId: flow.orderId, version: o.version })))).toBe('BUSINESS_STATE_CONFLICT');
    const [release] = await releases(b, flow.orderId);
    expect(release).toMatchObject({ releaseId: flow.releaseId, number: 1, effective: true, important: true, acknowledgedAt: null, acknowledgementRequired: true, acknowledgementPolicyNumber: 1, acknowledgementSatisfied: false });
    expect(acknowledgeOffered(perms(DOCTOR), release)).toBe(true);
    await acknowledge(b, flow.orderId, flow.releaseId!);
    expect((await readOrder(b, flow.orderId)).pendingRequiredAcknowledgements).toBe(0);
    await orderStep(b, TECH, flow.orderId, (o) => ({ kind: 'completeOrder', orderId: flow.orderId, version: o.version }));
    const done = await readOrder(b, flow.orderId);
    expect(done.status).toBe('COMPLETED');
    // The chain of custody, in recording order, ends with the processing event of the run.
    const chain = await custodyOf(b, flow.specimenId!);
    expect(chain.map((e) => e.kind)).toEqual(['REGISTERED', 'COLLECTED', 'HANDED_OVER', 'IN_TRANSIT', 'RECEIVED', 'ACCEPTED', 'PROCESSED']);
    expect(chain[6].processingId).toBe(flow.processingId);
    expect(chain.every((e) => e.sourceDepartmentId === LAB.wardA || e.kind === 'PROCESSED')).toBe(true);
    expect(chain.every((e) => e.destinationDepartmentId === LAB.labDept)).toBe(true);
    // Every applied command raised the order version by one and appended one history event (MOCK assumption 1).
    const history = await historyOf(b, flow.orderId);
    expect(history).toHaveLength(done.version);
    expect(history[0].eventType).toBe('laboratory.order.completed');
    expect(history[history.length - 1].eventType).toBe('laboratory.order.created');
    // A completed order offers nothing and refuses further commands.
    expect(itemCommands(perms(DOCTOR), done, await readItem(b, flow.orderId, flow.itemId))).toEqual([]);
    expect(code(await attempt(b, DOCTOR, flow.orderId, (o) => ({ kind: 'acknowledge', orderId: flow.orderId, version: o.version, releaseId: flow.releaseId! }), DOCTOR))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('an order adds items before review only; review needs an active item; a cancelled-only order completes as CANCELLED', async () => {
    const b = setup();
    const orderId = await createLabOrder(b, [LAB.testA]);
    await orderStep(b, DOCTOR, orderId, (o) => ({ kind: 'addItem', orderId, version: o.version, testId: LAB.testD }));
    // The same test twice is refused (MOCK assumption 5); an inactive test is refused.
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'addItem', orderId, version: o.version, testId: LAB.testD })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'addItem', orderId, version: o.version, testId: LAB.testC })))).toBe('BUSINESS_STATE_CONFLICT');
    const items = ok(await api(b, DOCTOR).items(orderId));
    expect(items.map((i) => i.testCode)).toEqual(['SYN_PANEL_A', 'SYN_PANEL_D']);
    for (const i of items) await orderStep(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: i.itemId, reason: 'DUPLICATE_REQUEST' }));
    expect(code(await attempt(b, TECH, orderId, (o) => ({ kind: 'reviewOrder', orderId, version: o.version })))).toBe('BUSINESS_STATE_CONFLICT');
    // A second order: reviewed, then the only item cancelled: completion gives CANCELLED.
    const second = await createLabOrder(b, [LAB.testA]);
    await orderStep(b, TECH, second, (o) => ({ kind: 'reviewOrder', orderId: second, version: o.version }));
    expect(code(await attempt(b, DOCTOR, second, (o) => ({ kind: 'addItem', orderId: second, version: o.version, testId: LAB.testD })))).toBe('BUSINESS_STATE_CONFLICT');
    const [only] = ok(await api(b, DOCTOR).items(second));
    await orderStep(b, DOCTOR, second, (o) => ({ kind: 'cancelItem', orderId: second, version: o.version, itemId: only.itemId, reason: 'ORDERING_REVIEW' }));
    await orderStep(b, TECH, second, (o) => ({ kind: 'completeOrder', orderId: second, version: o.version }));
    expect((await readOrder(b, second)).status).toBe('CANCELLED');
    // The ordering context: a doctor outside the Care team is refused; a foreign patient is a conflict.
    const draft = { patientId: LAB.patient1, encounterId: LAB.encounter1, sourceDepartmentId: LAB.wardA, departmentId: LAB.labDept, testIds: [LAB.testA] };
    expect(code(await api(b, DOCTOR_OFF).send({ kind: 'createOrder', draft }, labKey()))).toBe('PERMISSION_DENIED');
    expect(code(await api(b, DOCTOR).send({ kind: 'createOrder', draft: { ...draft, patientId: LAB.patient2 } }, labKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api(b, DOCTOR).send({ kind: 'createOrder', draft: { ...draft, departmentId: LAB.wardA } }, labKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('the catalog lists the active tests of one laboratory department; components belong to the test revision', async () => {
    const b = setup();
    const catalog = (await collectAllPages(api(b, DOCTOR).catalogPage(LAB.labDept), { getKey: (c) => c.testId, signal: signal() })).items;
    expect(catalog.map((c) => c.code)).toEqual(['SYN_PANEL_A', 'SYN_PANEL_B', 'SYN_PANEL_D']);
    expect(catalog.find((c) => c.code === 'SYN_PANEL_B')).toMatchObject({ equipmentCategory: 'LABORATORY_EQUIPMENT', equipmentCapability: 'SPECIMEN_PROCESSING' });
    expect(catalog.find((c) => c.code === 'SYN_PANEL_A')).toMatchObject({ equipmentCategory: null, equipmentCapability: null });
    const components = ok(await api(b, TECH).components(LAB.revA));
    expect(components.map((c) => [c.code, c.kind, c.required, c.unit])).toEqual([
      ['VALUE_A', 'NUMERIC', true, 'unit-a'],
      ['CODE_A', 'CODED', true, null],
      ['NOTE_A', 'TEXT', false, null],
    ]);
    expect(code(await api(b, DOCTOR).components(LAB.revH2))).toBe('RESOURCE_NOT_FOUND');
  });
});

// ---------------------------------------------------------------- B

describe('B — the acknowledgement policy: required / not required / not specified', () => {
  it('true is required and blocks completion; false is not required; unspecified is NOT "not required" and is never sent as false', async () => {
    const b = setup();
    const required = await labOrderTo(b, 'RELEASED', { acknowledgementRequired: true });
    expect(lastBody(b, '/release')).toMatchObject({ acknowledgementRequired: true });
    const notRequired = await labOrderTo(b, 'RELEASED', { acknowledgementRequired: false });
    expect(lastBody(b, '/release')).toMatchObject({ acknowledgementRequired: false });
    const unspecified = await labOrderTo(b, 'RELEASED', { acknowledgementRequired: null });
    expect('acknowledgementRequired' in lastBody(b, '/release')).toBe(false);

    const r1 = effective(await releases(b, required.orderId), required.itemId);
    const r2 = effective(await releases(b, notRequired.orderId), notRequired.itemId);
    const r3 = effective(await releases(b, unspecified.orderId), unspecified.itemId);
    expect([r1.acknowledgementRequired, r2.acknowledgementRequired, r3.acknowledgementRequired]).toEqual([true, false, null]);
    expect([r1.acknowledgementPolicyNumber, r2.acknowledgementPolicyNumber, r3.acknowledgementPolicyNumber]).toEqual([1, 1, null]);
    expect([ackPolicyText(t, r1.acknowledgementRequired), ackPolicyText(t, r2.acknowledgementRequired), ackPolicyText(t, r3.acknowledgementRequired)]).toEqual([
      'lab.ack.policy.required',
      'lab.ack.policy.notRequired',
      'lab.ack.policy.unspecified',
    ]);
    expect((await readOrder(b, required.orderId)).pendingRequiredAcknowledgements).toBe(1);
    expect((await readOrder(b, notRequired.orderId)).pendingRequiredAcknowledgements).toBe(0);
    expect((await readOrder(b, unspecified.orderId)).pendingRequiredAcknowledgements).toBe(0);
    // Not required / unspecified: completion does not wait; the acknowledgement is still offered and possible.
    await orderStep(b, TECH, notRequired.orderId, (o) => ({ kind: 'completeOrder', orderId: notRequired.orderId, version: o.version }));
    expect(acknowledgeOffered(perms(DOCTOR), r3)).toBe(true);
    await acknowledge(b, unspecified.orderId, unspecified.releaseId!);
    expect(effective(await releases(b, unspecified.orderId), unspecified.itemId)).toMatchObject({ acknowledgementRequired: null, acknowledgementSatisfied: true });
  });

  it('reading never acknowledges; one Care acknowledgement satisfies; acknowledgedAt is the reader’s own; a second one by the same actor is refused', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'RELEASED', { acknowledgementRequired: true });
    for (let n = 0; n < 3; n += 1) expect(effective(await releases(b, flow.orderId, DOCTOR), flow.itemId)).toMatchObject({ acknowledgedAt: null, acknowledgementSatisfied: false });
    expect((await readOrder(b, flow.orderId)).pendingRequiredAcknowledgements).toBe(1);
    await acknowledge(b, flow.orderId, flow.releaseId!, NURSE);
    const byNurse = effective(await releases(b, flow.orderId, NURSE), flow.itemId);
    const byDoctor = effective(await releases(b, flow.orderId, DOCTOR), flow.itemId);
    expect(byNurse.acknowledgedAt).not.toBeNull();
    expect(byNurse.acknowledgementSatisfied).toBe(true);
    // MOCK assumption 20: acknowledgedAt is per reader; the doctor has not acknowledged and may still do so.
    expect(byDoctor).toMatchObject({ acknowledgedAt: null, acknowledgementSatisfied: true });
    expect(acknowledgeOffered(perms(NURSE), byNurse)).toBe(false);
    expect(acknowledgeOffered(perms(DOCTOR), byDoctor)).toBe(true);
    expect((await readOrder(b, flow.orderId)).pendingRequiredAcknowledgements).toBe(0);
    expect(code(await attempt(b, NURSE, flow.orderId, (o) => ({ kind: 'acknowledge', orderId: flow.orderId, version: o.version, releaseId: flow.releaseId! })))).toBe('BUSINESS_STATE_CONFLICT');
    // Laboratory staff neither read released results nor acknowledge them (Care context only).
    expect(code(await raw(b, TECH, 'readLaboratoryReleases', { pathParams: { orderId: flow.orderId } }))).toBe('PERMISSION_DENIED');
  });
});

// ---------------------------------------------------------------- C

describe('C — corrections never inherit an acknowledgement', () => {
  it('the corrected release starts unacknowledged with the inherited policy; the superseded release cannot be acknowledged', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'RELEASED', { acknowledgementRequired: true });
    await acknowledge(b, flow.orderId, flow.releaseId!);
    expect((await readOrder(b, flow.orderId)).pendingRequiredAcknowledgements).toBe(0);
    // While the correction is open, the prior release stays effective; completion waits for the open version.
    const correction = await orderStep(b, TECH, flow.orderId, (o) => ({ kind: 'correct', orderId: flow.orderId, version: o.version, itemId: flow.itemId, priorReleaseId: flow.releaseId!, reason: 'VALUE_CORRECTION', values: { VALUE_A: { value: '13', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_2' } } }));
    expect(effective(await releases(b, flow.orderId), flow.itemId).releaseId).toBe(flow.releaseId);
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'completeOrder', orderId: flow.orderId, version: o.version })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(correctOffered(perms(TECH), await readOrder(b, flow.orderId), await readItem(b, flow.orderId, flow.itemId), await versionsOf(b, flow.itemId))).toBe(false);
    await orderStep(b, TECH, flow.orderId, (o) => ({ kind: 'submit', orderId: flow.orderId, version: o.version, versionId: correction }));
    await orderStep(b, SPEC, flow.orderId, (o) => ({ kind: 'verify', orderId: flow.orderId, version: o.version, versionId: correction, approve: true }));
    // A declaration that conflicts with the inherited policy is refused.
    expect(code(await attempt(b, SPEC, flow.orderId, (o) => ({ kind: 'release', orderId: flow.orderId, version: o.version, versionId: correction, important: false, acknowledgementRequired: false })))).toBe('BUSINESS_STATE_CONFLICT');
    const second = await orderStep(b, SPEC, flow.orderId, (o) => ({ kind: 'release', orderId: flow.orderId, version: o.version, versionId: correction, important: false, acknowledgementRequired: null }));
    const all = await releases(b, flow.orderId, DOCTOR, true);
    const first = all.find((r) => r.releaseId === flow.releaseId)!;
    const now = all.find((r) => r.releaseId === second)!;
    expect(first).toMatchObject({ effective: false, number: 1 });
    expect(first.acknowledgedAt).not.toBeNull();
    expect(now).toMatchObject({ effective: true, number: 2, versionId: correction, acknowledgedAt: null, acknowledgementRequired: true, acknowledgementPolicyNumber: 1, acknowledgementSatisfied: false });
    expect(now.componentValues.VALUE_A).toEqual({ kind: 'NUMERIC', value: '13.000000000000000000', unit: 'unit-a' });
    expect((await readOrder(b, flow.orderId)).pendingRequiredAcknowledgements).toBe(1);
    // Without includeHistory only the effective release is returned.
    expect((await releases(b, flow.orderId)).map((r) => r.releaseId)).toEqual([second]);
    // The superseded release is not offered and is refused by the server.
    expect(acknowledgeOffered(perms(DOCTOR), first)).toBe(false);
    expect(code(await attempt(b, DOCTOR, flow.orderId, (o) => ({ kind: 'acknowledge', orderId: flow.orderId, version: o.version, releaseId: flow.releaseId! })))).toBe('BUSINESS_STATE_CONFLICT');
    await acknowledge(b, flow.orderId, second);
    expect((await readOrder(b, flow.orderId)).pendingRequiredAcknowledgements).toBe(0);
    // A correction must name the EXACT effective release.
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'correct', orderId: flow.orderId, version: o.version, itemId: flow.itemId, priorReleaseId: flow.releaseId!, reason: 'VERIFIER_REQUEST', values: VALUES[LAB.testA] })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('a correction of a release without a declared policy may declare one; the helper path inherits it afterwards', async () => {
    const b = setup();
    const flow: LabFlow = await labOrderTo(b, 'RELEASED', { acknowledgementRequired: null });
    const declared = await correctAndRelease(b, flow, { VALUE_A: { value: '1', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_1' } }, true);
    expect(effective(await releases(b, flow.orderId), flow.itemId)).toMatchObject({ releaseId: declared.releaseId, number: 2, acknowledgementRequired: true, acknowledgementPolicyNumber: 2, acknowledgementSatisfied: false });
    const inherited = await correctAndRelease(b, { ...flow, releaseId: declared.releaseId }, { VALUE_A: { value: '2', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_1' } }, null);
    expect(effective(await releases(b, flow.orderId), flow.itemId)).toMatchObject({ releaseId: inherited.releaseId, number: 3, acknowledgementRequired: true, acknowledgementPolicyNumber: 2 });
  });
});

// ---------------------------------------------------------------- D

describe('D — exact decimals', () => {
  it('20 integer and 18 fractional digits round-trip as exact text through record, verification, release and display', async () => {
    const b = setup();
    const exact = '12345678901234567890.123456789012345678';
    const tiny = '0.100000000000000001';
    const typed = checkValues(ok(await api(b, TECH).components(LAB.revB)), { VALUE_B: '12345678901234567890,123456789012345678' });
    expect(typed).toEqual({ values: { VALUE_B: { value: exact } }, invalid: [], missingRequired: [] });
    const flow = await labOrderTo(b, 'RELEASED', { testId: LAB.testB, values: typed.values, acknowledgementRequired: false });
    expect(lastBody(b, '/results')).toEqual({ version: expect.any(Number), values: { VALUE_B: { value: exact } } });
    const [version] = await versionsOf(b, flow.itemId);
    expect(version.componentValues.VALUE_B).toEqual({ kind: 'NUMERIC', value: exact, unit: null });
    const release = effective(await releases(b, flow.orderId), flow.itemId);
    expect(release.componentValues.VALUE_B.value).toBe(exact);
    expect(displayDecimal(release.componentValues.VALUE_B.value, 'sq')).toBe('12345678901234567890,123456789012345678');
    expect(displayDecimal(release.componentValues.VALUE_B.value, 'en')).toBe(exact);
    // The first run released analyzer 1 at finish, so the second run takes it again.
    const second = await labOrderTo(b, 'RELEASED', { testId: LAB.testB, acknowledgementRequired: false });
    const r2 = effective(await releases(b, second.orderId), second.itemId);
    expect(r2.componentValues.VALUE_B.value).toBe(tiny);
    expect(r2.componentValues.VALUE_B.value).not.toBe('0.1');
  });

  it('invalid numbers are refused locally (nothing sent) and by the server (400); a unit mismatch is a 400', async () => {
    const b = setup();
    const components = ok(await api(b, TECH).components(LAB.revA));
    for (const bad of ['1e5', '1,000.5', '+1', '123456789012345678901', '0.1234567890123456789', '1.2.3', 'NaN', ' ']) {
      const c = checkValues(components, { VALUE_A: bad, CODE_A: 'CHOICE_1' });
      if (bad.trim() === '') expect(c.missingRequired).toEqual(['VALUE_A']);
      else expect({ bad, invalid: c.invalid }).toEqual({ bad, invalid: ['VALUE_A'] });
    }
    expect(checkValues(components, { VALUE_A: '1', CODE_A: 'CHOICE_9' }).invalid).toEqual(['CODE_A']);
    const flow = await labOrderTo(b, 'FINISHED');
    const record = (values: Record<string, { value: string; unit?: string }>) => attempt(b, TECH, flow.orderId, (o) => ({ kind: 'record', orderId: flow.orderId, version: o.version, itemId: flow.itemId, values }));
    expect(code(await record({ VALUE_A: { value: '1e5', unit: 'unit-a' } }))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await record({ VALUE_A: { value: '1', unit: 'unit-b' } }))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await record({ VALUE_A: { value: '1' } }))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await record({ UNKNOWN_X: { value: '1' } }))).toBe('REQUEST_VALIDATION_FAILED');
    // Negative zero is stored as zero (MOCK assumption 17); a partial result is a draft that cannot be submitted.
    const v = ok(await record({ VALUE_A: { value: '-0.0', unit: 'unit-a' } }), 'record');
    expect((await versionsOf(b, flow.itemId))[0].componentValues.VALUE_A.value).toBe('0.000000000000000000');
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'submit', orderId: flow.orderId, version: o.version, versionId: v.id })))).toBe('BUSINESS_STATE_CONFLICT');
    // One open version at a time.
    expect(recordOffered(perms(TECH), await readOrder(b, flow.orderId), await readItem(b, flow.orderId, flow.itemId), await versionsOf(b, flow.itemId))).toBe(false);
    expect(code(await record(VALUES[LAB.testA]))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- E

describe('E — specimens and custody', () => {
  it('a rejected specimen gets exactly one replacement that re-links the unresolved items; the replacement runs the chain again', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'RECEIVED');
    const o0 = await readOrder(b, flow.orderId);
    const specimen0 = ok(await api(b, TECH).specimen(flow.orderId, flow.specimenId!));
    expect(specimenCommand(perms(TECH), o0, specimen0)).toBe('evaluate');
    expect(specimenCommand(perms(NURSE), o0, specimen0)).toBeNull();
    await orderStep(b, TECH, flow.orderId, (o) => ({ kind: 'evaluate', orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession: flow.accession, occurredAt: null, decision: 'REJECTED', reason: 'TYPE_MISMATCH' }));
    const rejected = ok(await api(b, NURSE).specimen(flow.orderId, flow.specimenId!));
    expect(rejected.stage).toBe('REJECTED');
    expect(specimenCommand(perms(NURSE), await readOrder(b, flow.orderId, NURSE), rejected)).toBe('replace');
    const chain = await custodyOf(b, flow.specimenId!);
    expect(chain[chain.length - 1]).toMatchObject({ kind: 'REJECTED', rejectionReason: 'TYPE_MISMATCH', actorStaffId: LAB.techA });
    // The accession must be unique in the hospital.
    expect(code(await attempt(b, NURSE, flow.orderId, (o) => ({ kind: 'replaceSpecimen', orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession: flow.accession })))).toBe('BUSINESS_STATE_CONFLICT');
    const accession = labAccession();
    const replacement = await orderStep(b, NURSE, flow.orderId, (o) => ({ kind: 'replaceSpecimen', orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession }));
    expect(ok(await api(b, NURSE).specimen(flow.orderId, replacement))).toMatchObject({ stage: 'REGISTERED', replacesId: flow.specimenId, accession });
    expect((await readItem(b, flow.orderId, flow.itemId)).specimenId).toBe(replacement);
    expect(code(await attempt(b, NURSE, flow.orderId, (o) => ({ kind: 'replaceSpecimen', orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession: labAccession() })))).toBe('BUSINESS_STATE_CONFLICT');
    // A specimen outside the order is the local "not found" (the contract has no single-specimen read).
    expect(code(await api(b, NURSE).specimen(flow.orderId, LAB.patient1))).toBe('RESOURCE_NOT_FOUND');
    const specimens = (await collectAllPages(api(b, NURSE).specimensPage(flow.orderId), { getKey: (s) => s.specimenId, signal: signal() })).items;
    expect(specimens.map((s) => s.stage)).toEqual(['REJECTED', 'REGISTERED']);
  });

  it('each stage happens once and in order; receipt needs the exact accession; occurredAt is neither future nor before the previous event', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'REGISTERED');
    const custody = (actor: ServiceActor, kind: 'collect' | 'handover' | 'transfer', extra: { accession?: string | null; occurredAt?: string | null } = {}) =>
      attempt(b, actor, flow.orderId, (o) => ({ kind, orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession: extra.accession ?? null, occurredAt: extra.occurredAt ?? null }));
    expect(code(await custody(NURSE, 'handover'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await custody(NURSE, 'collect', { occurredAt: '2027-05-11T07:00:00Z' }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await custody(NURSE, 'collect', { occurredAt: '2027-05-09T07:00:00Z' }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await custody(NURSE, 'collect', { accession: 'SYN-OTHER-1' }))).toBe('BUSINESS_STATE_CONFLICT');
    const registered = (await custodyOf(b, flow.specimenId!))[0];
    ok(await custody(NURSE, 'collect', { accession: flow.accession, occurredAt: registered.recordedAt }), 'collect at the registration instant');
    expect((await custodyOf(b, flow.specimenId!))[1]).toMatchObject({ kind: 'COLLECTED', occurredAt: registered.recordedAt });
    expect(lastBody(b, '/collection')).toEqual({ version: expect.any(Number), accession: flow.accession, occurredAt: registered.recordedAt });
    expect(code(await custody(NURSE, 'collect'))).toBe('BUSINESS_STATE_CONFLICT');
    // Laboratory staff do not hand over; Care staff do not receive.
    expect(code(await custody(TECH, 'handover'))).toBe('PERMISSION_DENIED');
    ok(await custody(NURSE, 'handover'));
    expect(lastBody(b, '/handover')).toEqual({ version: expect.any(Number) });
    ok(await custody(NURSE, 'transfer'));
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'receive', orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession: 'SYN-OTHER-1', occurredAt: null })))).toBe('BUSINESS_STATE_CONFLICT');
    // Another laboratory department's staff is outside the context.
    expect(code(await attempt(b, TECH_LAB2, flow.orderId, (o) => ({ kind: 'receive', orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession: flow.accession, occurredAt: null }), TECH))).toBe('PERMISSION_DENIED');
    ok(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'receive', orderId: flow.orderId, version: o.version, specimenId: flow.specimenId!, accession: flow.accession, occurredAt: null })));
  });

  it('cancellation is refused while the specimen is in custody, while a reservation is held and while successors depend on the item', async () => {
    const b = setup();
    const orderId = await createLabOrder(b, [LAB.testA, LAB.testB]);
    const [a, bItem] = ok(await api(b, DOCTOR).items(orderId));
    await orderStep(b, TECH, orderId, (o) => ({ kind: 'addDependency', orderId, version: o.version, itemId: bItem.itemId, predecessorId: a.itemId, rule: 'FINISH_TO_START' }));
    // No reverse edge, no self edge.
    expect(code(await attempt(b, TECH, orderId, (o) => ({ kind: 'addDependency', orderId, version: o.version, itemId: a.itemId, predecessorId: bItem.itemId, rule: 'FINISH_TO_FINISH' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, TECH, orderId, (o) => ({ kind: 'addDependency', orderId, version: o.version, itemId: a.itemId, predecessorId: a.itemId, rule: 'FINISH_TO_START' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: a.itemId, reason: 'ORDERING_REVIEW' })))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, TECH, orderId, (o) => ({ kind: 'reviewOrder', orderId, version: o.version }));
    const accession = labAccession();
    const specimenId = await orderStep(b, NURSE, orderId, (o) => ({ kind: 'registerSpecimen', orderId, version: o.version, patientId: LAB.patient1, encounterId: LAB.encounter1, typeRevisionId: LAB.typeMain, accession, itemIds: [a.itemId, bItem.itemId] }));
    await orderStep(b, NURSE, orderId, (o) => ({ kind: 'collect', orderId, version: o.version, specimenId, accession: null, occurredAt: null }));
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: bItem.itemId, reason: 'SPECIMEN_UNAVAILABLE' })))).toBe('BUSINESS_STATE_CONFLICT');
    for (const kind of ['handover', 'transfer'] as const) await orderStep(b, NURSE, orderId, (o) => ({ kind, orderId, version: o.version, specimenId, accession: null, occurredAt: null }));
    await orderStep(b, TECH, orderId, (o) => ({ kind: 'receive', orderId, version: o.version, specimenId, accession, occurredAt: null }));
    await orderStep(b, TECH, orderId, (o) => ({ kind: 'evaluate', orderId, version: o.version, specimenId, accession: null, occurredAt: null, decision: 'ACCEPTED' }));
    // B waits for A (FINISH_TO_START): preparation of B is refused until A's run is complete.
    const assignB = await orderStep(b, TECH, orderId, (o) => ({ kind: 'assign', orderId, version: o.version, itemId: bItem.itemId, staffId: LAB.techB, replaceActive: false }));
    await orderStep(b, TECH_B, orderId, (o) => ({ kind: 'respond', orderId, version: o.version, itemId: bItem.itemId, assignmentId: assignB, accept: true }), TECH);
    expect(code(await attempt(b, TECH_B, orderId, (o) => ({ kind: 'prepare', orderId, version: o.version, itemId: bItem.itemId, specimenId, assetId: LAB.analyzer1 }), TECH))).toBe('BUSINESS_STATE_CONFLICT');
    // Item A runs manually; while A is prepared nothing changes for B; A's cancellation is refused while B depends on it.
    const assignA = await orderStep(b, TECH, orderId, (o) => ({ kind: 'assign', orderId, version: o.version, itemId: a.itemId, staffId: LAB.techA, replaceActive: false }));
    await orderStep(b, TECH, orderId, (o) => ({ kind: 'respond', orderId, version: o.version, itemId: a.itemId, assignmentId: assignA, accept: true }));
    const runA = await orderStep(b, TECH, orderId, (o) => ({ kind: 'prepare', orderId, version: o.version, itemId: a.itemId, specimenId, assetId: null }));
    await orderStep(b, TECH, orderId, (o) => ({ kind: 'start', orderId, version: o.version, processingId: runA }));
    await orderStep(b, TECH, orderId, (o) => ({ kind: 'finish', orderId, version: o.version, processingId: runA }));
    // Now B is prepared on the analyzer: with the specimen ACCEPTED and the reservation held, B's cancellation is refused.
    const runB = await orderStep(b, TECH_B, orderId, (o) => ({ kind: 'prepare', orderId, version: o.version, itemId: bItem.itemId, specimenId, assetId: LAB.analyzer1 }), TECH);
    expect(b.laboratory.reservation(runB)!.releasedAt).toBeNull();
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: bItem.itemId, reason: 'ORDERING_REVIEW' })))).toBe('BUSINESS_STATE_CONFLICT');
    // Cancelling the preparation releases the reservation and keeps the task ACCEPTED (MOCK assumption 14).
    const prepared = (await runsOf(b, bItem.itemId))[0];
    expect(runCommands(perms(TECH_B), await readOrder(b, orderId), prepared)).toEqual(['start', 'cancelPreparation']);
    await orderStep(b, TECH_B, orderId, (o) => ({ kind: 'cancelPreparation', orderId, version: o.version, processingId: runB }), TECH);
    expect(b.laboratory.reservation(runB)!.releasedAt).not.toBeNull();
    expect(await readItem(b, orderId, bItem.itemId)).toMatchObject({ taskStatus: 'ACCEPTED', processingStatus: 'CANCELLED' });
    // The reservation is released, but the linked specimen is still ACCEPTED: the cancellation stays refused ([LC] § Mostra).
    expect(code(await attempt(b, DOCTOR, orderId, (o) => ({ kind: 'cancelItem', orderId, version: o.version, itemId: bItem.itemId, reason: 'ORDERING_REVIEW' })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- F

describe('F — assignment, verification, release', () => {
  it('only a technician of the laboratory is assigned; replacement is explicit; only the offered technician answers; a decline returns the task', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'ACCEPTED');
    const assign = (staffId: string, replaceActive = false) => attempt(b, TECH, flow.orderId, (o) => ({ kind: 'assign', orderId: flow.orderId, version: o.version, itemId: flow.itemId, staffId, replaceActive }));
    expect(code(await assign(LAB.techLab2))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await assign(LAB.nurseA))).toBe('BUSINESS_STATE_CONFLICT');
    const first = ok(await assign(LAB.techA)).id;
    expect(await readItem(b, flow.orderId, flow.itemId)).toMatchObject({ taskStatus: 'ASSIGNED', assignmentId: first });
    expect(itemCommands(perms(TECH), await readOrder(b, flow.orderId), await readItem(b, flow.orderId, flow.itemId))).toEqual(['assign', 'respond', 'dependency']);
    expect(code(await assign(LAB.techB))).toBe('BUSINESS_STATE_CONFLICT');
    const second = ok(await assign(LAB.techB, true)).id;
    // The replaced offer can no longer be answered by its former holder; another technician never answers it.
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'respond', orderId: flow.orderId, version: o.version, itemId: flow.itemId, assignmentId: first, accept: true })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, SPEC, flow.orderId, (o) => ({ kind: 'respond', orderId: flow.orderId, version: o.version, itemId: flow.itemId, assignmentId: second, accept: true })))).toBe('PERMISSION_DENIED');
    await orderStep(b, TECH_B, flow.orderId, (o) => ({ kind: 'respond', orderId: flow.orderId, version: o.version, itemId: flow.itemId, assignmentId: second, accept: false }), TECH);
    expect(await readItem(b, flow.orderId, flow.itemId)).toMatchObject({ taskStatus: 'PENDING', assignmentId: null });
    const third = ok(await assign(LAB.techA)).id;
    expect(third).not.toBe(first);
  });

  it('the author never verifies or releases; a rejection keeps its reason and returns the task to work; a new version follows', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'SUBMITTED');
    const [v1] = await versionsOf(b, flow.itemId);
    expect(versionCommands(perms(SPEC), await readOrder(b, flow.orderId), v1)).toEqual(['verify']);
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'verify', orderId: flow.orderId, version: o.version, versionId: flow.versionId!, approve: true })))).toBe('PERMISSION_DENIED');
    await orderStep(b, SPEC, flow.orderId, (o) => ({ kind: 'verify', orderId: flow.orderId, version: o.version, versionId: flow.versionId!, approve: false, reason: 'EVIDENCE_REVIEW' }));
    expect(lastBody(b, '/verification')).toEqual({ version: expect.any(Number), approve: false, reason: 'EVIDENCE_REVIEW' });
    expect((await versionsOf(b, flow.itemId))[0]).toMatchObject({ approved: false, rejectionReason: 'EVIDENCE_REVIEW', releaseId: null });
    expect((await readItem(b, flow.orderId, flow.itemId)).taskStatus).toBe('IN_PROGRESS');
    expect(recordOffered(perms(TECH), await readOrder(b, flow.orderId), await readItem(b, flow.orderId, flow.itemId), await versionsOf(b, flow.itemId))).toBe(true);
    // Only the technician of the completed run records.
    expect(code(await attempt(b, TECH_B, flow.orderId, (o) => ({ kind: 'record', orderId: flow.orderId, version: o.version, itemId: flow.itemId, values: VALUES[LAB.testA] }), TECH))).toBe('PERMISSION_DENIED');
    const v2 = await orderStep(b, TECH, flow.orderId, (o) => ({ kind: 'record', orderId: flow.orderId, version: o.version, itemId: flow.itemId, values: VALUES[LAB.testA] }));
    await orderStep(b, TECH, flow.orderId, (o) => ({ kind: 'submit', orderId: flow.orderId, version: o.version, versionId: v2 }));
    // TECH_B verifies (not the author); the author cannot release; the verifier can.
    await orderStep(b, TECH_B, flow.orderId, (o) => ({ kind: 'verify', orderId: flow.orderId, version: o.version, versionId: v2, approve: true }), TECH);
    expect((await readItem(b, flow.orderId, flow.itemId)).taskStatus).toBe('VERIFIED');
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'release', orderId: flow.orderId, version: o.version, versionId: v2, important: false, acknowledgementRequired: true })))).toBe('PERMISSION_DENIED');
    await orderStep(b, TECH_B, flow.orderId, (o) => ({ kind: 'release', orderId: flow.orderId, version: o.version, versionId: v2, important: false, acknowledgementRequired: true }), TECH);
    expect((await versionsOf(b, flow.itemId)).map((v) => [v.number, v.approved, v.releaseId !== null])).toEqual([
      [1, false, false],
      [2, true, true],
    ]);
    // A released result never offers a new record; only the correction.
    const item = await readItem(b, flow.orderId, flow.itemId);
    const versions = await versionsOf(b, flow.itemId);
    expect(recordOffered(perms(TECH), await readOrder(b, flow.orderId), item, versions)).toBe(false);
    expect(correctOffered(perms(TECH), await readOrder(b, flow.orderId), item, versions)).toBe(true);
  });
});

// ---------------------------------------------------------------- G

describe('G — cross-domain: the canonical analyzer', () => {
  it('an Equipment restriction of the analyzer in use projects INTERRUPTION_REQUIRED; finish is blocked; the interruption keeps the reservation', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'RUNNING', { testId: LAB.testB });
    const reservation = b.laboratory.reservation(flow.processingId!)!;
    expect(reservation).toMatchObject({ purpose: 'LABORATORY', assetId: LAB.analyzer1, releasedAt: null });
    expect(reservation.startedAt).not.toBeNull();
    expect((await runsOf(b, flow.itemId))[0].status).toBe('RUNNING');
    // Equipment (hospital scope) restricts the analyzer through its own published operation.
    const a = await readAsset(b, LAB.analyzer1, EQ_ACTORS.hospitalAdmin);
    ok(await equipmentApiAs(b, EQ_ACTORS.hospitalAdmin).send({ kind: 'restrict', assetId: LAB.analyzer1, version: a.version, reason: 'SAFETY_CONCERN' }, labKey()), 'restrict');
    expect(b.equipment.eligible(LAB.analyzer1)).toBe(false);
    expect(b.equipment.events(LAB.analyzer1).some((e) => e.eventType === 'equipment.laboratory.attention_required')).toBe(true);
    const [run] = await runsOf(b, flow.itemId);
    expect(run.status).toBe('INTERRUPTION_REQUIRED');
    expect((await readItem(b, flow.orderId, flow.itemId)).processingStatus).toBe('INTERRUPTION_REQUIRED');
    expect(runCommands(perms(TECH), await readOrder(b, flow.orderId), run)).toEqual(['interrupt']);
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'finish', orderId: flow.orderId, version: o.version, processingId: flow.processingId! })))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, TECH, flow.orderId, (o) => ({ kind: 'interrupt', orderId: flow.orderId, version: o.version, processingId: flow.processingId! }));
    expect((await runsOf(b, flow.itemId))[0].status).toBe('INTERRUPTED');
    expect(b.laboratory.reservation(flow.processingId!)!.releasedAt).toBeNull();
    // Nothing else is recorded for that run (no disposition contract): no record, no cancellation, no second interruption.
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'record', orderId: flow.orderId, version: o.version, itemId: flow.itemId, values: VALUES[LAB.testB] })))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'cancelPreparation', orderId: flow.orderId, version: o.version, processingId: flow.processingId! })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, TECH, flow.orderId, (o) => ({ kind: 'interrupt', orderId: flow.orderId, version: o.version, processingId: flow.processingId! })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('a new safety generation after the start also requires interruption; a restriction before the start refuses the start', async () => {
    const b = setup();
    const prepared = await labOrderTo(b, 'PREPARED', { testId: LAB.testB, assetId: LAB.analyzer2 });
    const a = await readAsset(b, LAB.analyzer2, EQ_ACTORS.hospitalAdmin);
    ok(await equipmentApiAs(b, EQ_ACTORS.hospitalAdmin).send({ kind: 'restrict', assetId: LAB.analyzer2, version: a.version, reason: 'SAFETY_CONCERN' }, labKey()));
    expect((await runsOf(b, prepared.itemId))[0].status).toBe('PREPARED');
    expect(code(await attempt(b, TECH, prepared.orderId, (o) => ({ kind: 'start', orderId: prepared.orderId, version: o.version, processingId: prepared.processingId! })))).toBe('BUSINESS_STATE_CONFLICT');
    await orderStep(b, TECH, prepared.orderId, (o) => ({ kind: 'cancelPreparation', orderId: prepared.orderId, version: o.version, processingId: prepared.processingId! }));
    expect(b.laboratory.reservation(prepared.processingId!)!).toMatchObject({ endReason: 'RELEASED' });
  });

  it('preparation needs reserve rights, a matching, stewarded, eligible and free analyzer for an equipment test, and none for a manual test', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'TASK_ACCEPTED', { testId: LAB.testB });
    const prepare = (actor: ServiceActor, assetId: string | null) => attempt(b, actor, flow.orderId, (o) => ({ kind: 'prepare', orderId: flow.orderId, version: o.version, itemId: flow.itemId, specimenId: flow.specimenId!, assetId }), TECH);
    expect(code(await prepare(TECH, null))).toBe('BUSINESS_STATE_CONFLICT');
    expect(lastBody(b, '/processing')).toEqual({ version: expect.any(Number), specimenId: flow.specimenId });
    expect(code(await prepare(TECH_NO_RESERVE, LAB.analyzer1))).toBe('PERMISSION_DENIED');
    expect(code(await prepare(TECH, LAB.analyzerLab2))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await prepare(TECH, LAB.patient1))).toBe('BUSINESS_STATE_CONFLICT');
    // Another run already holds analyzer 1: it is not free.
    await labOrderTo(b, 'PREPARED', { testId: LAB.testB, technician: TECH_B });
    expect(code(await prepare(TECH, LAB.analyzer1))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await prepare(TECH, LAB.analyzer2), 'prepare on the free analyzer');
    // A manual test refuses an analyzer.
    const manual = await labOrderTo(b, 'TASK_ACCEPTED');
    expect(code(await attempt(b, TECH, manual.orderId, (o) => ({ kind: 'prepare', orderId: manual.orderId, version: o.version, itemId: manual.itemId, specimenId: manual.specimenId!, assetId: LAB.analyzer2 })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- R

describe('R — idempotency, expected versions, unknown outcome', () => {
  it('the same key and body replays the stored result; the same key with another body is an idempotency conflict', async () => {
    const b = setup();
    const doctor = api(b, DOCTOR);
    const key = labKey();
    const draft = { patientId: LAB.patient1, encounterId: LAB.encounter1, sourceDepartmentId: LAB.wardA, departmentId: LAB.labDept, testIds: [LAB.testA] };
    const first = ok(await doctor.send({ kind: 'createOrder', draft }, key)).id;
    expect(ok(await doctor.send({ kind: 'createOrder', draft }, key)).id).toBe(first);
    const mine = (await collectAllPages(doctor.ordersPage({ departmentId: null, encounterId: LAB.encounter1 }), { getKey: (o) => o.orderId, signal: signal() })).items;
    expect(mine.map((o) => o.orderId)).toEqual([first]);
    expect(code(await doctor.send({ kind: 'createOrder', draft: { ...draft, testIds: [LAB.testD] } }, key))).toBe('IDEMPOTENCY_CONFLICT');
    // Only an applied (2xx) result is stored: after a stale refusal the same key carries the corrected request once.
    const reviewKey = labKey();
    const o = await readOrder(b, first);
    expect(code(await api(b, TECH).send({ kind: 'reviewOrder', orderId: first, version: o.version + 5 }, reviewKey))).toBe('EXPECTED_VERSION_CONFLICT');
    ok(await api(b, TECH).send({ kind: 'reviewOrder', orderId: first, version: o.version }, reviewKey), 'review after the refusal');
    ok(await api(b, TECH).send({ kind: 'reviewOrder', orderId: first, version: o.version }, reviewKey), 'replay');
    expect((await readOrder(b, first)).version).toBe(o.version + 1);
    b.calls.length = 0;
    expect(code(await raw(b, DOCTOR, 'createOrderLaboratory', { body: draft, idempotencyKey: 'not-a-uuid' }))).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(posts(b)).toEqual([]);
  });

  it('a stale version is refused by the server (409) and, for consequential acts, locally before sending; never resubmitted', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'CREATED');
    const stale = await readOrder(b, flow.orderId, DOCTOR);
    await orderStep(b, DOCTOR, flow.orderId, (o) => ({ kind: 'addItem', orderId: flow.orderId, version: o.version, testId: LAB.testD }));
    const doctor = api(b, DOCTOR);
    b.calls.length = 0;
    const cancel: LaboratoryAction = { kind: 'cancelItem', orderId: flow.orderId, itemId: flow.itemId, version: stale.version, reason: 'ORDERING_REVIEW' };
    const local = await doctor.run(cancel, labKey());
    expect(code(local)).toBe('EXPECTED_VERSION_CONFLICT');
    expect(local.ok ? true : local.outcomeUnknown).toBe(false);
    expect(posts(b)).toEqual([]);
    // The re-read is the only request; the act is not resubmitted with the new version.
    expect(b.calls.map((c) => c.method)).toEqual(['GET']);
    expect((await readItem(b, flow.orderId, flow.itemId, DOCTOR)).taskStatus).toBe('PENDING');
    // A non-consequential command is sent and refused by the server.
    b.calls.length = 0;
    expect(code(await doctor.run({ kind: 'addItem', orderId: flow.orderId, version: stale.version, testId: LAB.testB }, labKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toHaveLength(1);
    // With the fresh version the same act is applied.
    const fresh = await readOrder(b, flow.orderId, DOCTOR);
    ok(await doctor.run({ ...cancel, version: fresh.version }, labKey()));
    expect((await readItem(b, flow.orderId, flow.itemId, DOCTOR)).taskStatus).toBe('CANCELLED');
  });

  it('a lost acknowledgement response is an unknown outcome; reading reconciles it; the same key replays without a second acknowledgement', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'RELEASED', { acknowledgementRequired: true });
    const o = await readOrder(b, flow.orderId, DOCTOR);
    const doctor = api(b, DOCTOR);
    const key = labKey();
    const act: LaboratoryAction = { kind: 'acknowledge', orderId: flow.orderId, version: o.version, releaseId: flow.releaseId! };
    b.loseResponse((c) => c.method === 'POST' && c.path.endsWith('/acknowledgement'));
    const lost = await doctor.run(act, key);
    expect(lost.ok).toBe(false);
    expect(lost.ok ? false : lost.outcomeUnknown).toBe(true);
    const read = effective(await releases(b, flow.orderId), flow.itemId);
    expect(read.acknowledgedAt).not.toBeNull();
    expect(read.acknowledgementSatisfied).toBe(true);
    const after = await readOrder(b, flow.orderId, DOCTOR);
    expect(after).toMatchObject({ version: o.version + 1, pendingRequiredAcknowledgements: 0 });
    const replay = ok(await doctor.send(act, key), 'replay');
    expect(replay.id).toMatch(/^5e730000-/);
    expect((await readOrder(b, flow.orderId, DOCTOR)).version).toBe(o.version + 1);
    expect(b.laboratory.release(flow.releaseId!).acks.size).toBe(1);
    b.calls.length = 0;
    expect(code(await doctor.run(act, labKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
  });
});

// ---------------------------------------------------------------- I

describe('I — hospital isolation and context visibility', () => {
  it('another hospital finds nothing of this one; a member of one hospital is denied in the other', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'REVIEWED');
    const h2Doctor = laboratoryApiAs(b, DOCTOR_H2, LAB.h2);
    const h2Order = ok(await h2Doctor.send({ kind: 'createOrder', draft: { patientId: LAB.patientH2, encounterId: LAB.encounterH2, sourceDepartmentId: LAB.wardH2, departmentId: LAB.labDeptH2, testIds: [LAB.testH2] } }, labKey())).id;
    const h2Tech = laboratoryApiAs(b, TECH_H2, LAB.h2);
    const listed = (await collectAllPages(h2Tech.ordersPage({ departmentId: null, encounterId: null }), { getKey: (o) => o.orderId, signal: signal() })).items.map((o) => o.orderId);
    expect(listed).toEqual([h2Order]);
    expect(code(await h2Tech.order(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Tech.items(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Tech.specimen(flow.orderId, LAB.patient1))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await laboratoryApiAs(b, DOCTOR_H2, LAB.h1).order(flow.orderId))).toBe('HOSPITAL_ACCESS_DENIED');
    expect(code(await laboratoryApiAs(b, DOCTOR, LAB.h2).order(h2Order))).toBe('HOSPITAL_ACCESS_DENIED');
    // The catalog of another hospital's laboratory is "not found".
    await expect(api(b, DOCTOR).catalogPage(LAB.labDeptH2)({ cursor: null, limit: 20 })).rejects.toBeInstanceOf(ApiPageError);
  });

  it('an order is visible in its Care or Laboratory context only', async () => {
    const b = setup();
    const flow = await labOrderTo(b, 'CREATED');
    expect(code(await api(b, DOCTOR_OFF).order(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await api(b, TECH_LAB2).order(flow.orderId))).toBe('RESOURCE_NOT_FOUND');
    expect((await readOrder(b, flow.orderId, NURSE)).orderId).toBe(flow.orderId);
    expect((await readOrder(b, flow.orderId, TECH)).orderId).toBe(flow.orderId);
    const offList = (await collectAllPages(api(b, DOCTOR_OFF).ordersPage({ departmentId: null, encounterId: null }), { getKey: (o) => o.orderId, signal: signal() })).items;
    expect(offList).toEqual([]);
    // Result versions are a laboratory read; Care never reads drafts.
    expect(code(await raw(b, DOCTOR, 'readLaboratoryVersions', { pathParams: { itemId: flow.itemId } }))).toBe('PERMISSION_DENIED');
  });
});

// ---------------------------------------------------------------- L

const ALL_CODES = [...new Set([...LAB_CODES.doctor, ...LAB_CODES.laboratory])];
const X = LAB.patient2;

/** A request-shaped call for every operation (authorization is checked before any business rule). */
function probe(op: OperationId): { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string> } {
  const v = { version: 1 };
  const bodies: Partial<Record<OperationId, unknown>> = {
    createOrderLaboratory: { patientId: LAB.patient1, encounterId: LAB.encounter1, sourceDepartmentId: LAB.wardA, departmentId: LAB.labDept, testIds: [LAB.testA] },
    addItemLaboratory: { ...v, testId: LAB.testA },
    addDependencyLaboratory: { ...v, predecessorId: X, rule: 'FINISH_TO_START' },
    cancelItemLaboratory: { ...v, reason: 'ORDERING_REVIEW' },
    registerSpecimenLaboratory: { ...v, patientId: LAB.patient1, encounterId: LAB.encounter1, typeRevisionId: LAB.typeMain, accession: 'SYN-PROBE-1', itemIds: [X] },
    receiveSpecimenLaboratory: { ...v, accession: 'SYN-PROBE-1' },
    evaluateSpecimenLaboratory: { ...v, decision: 'ACCEPTED' },
    replaceSpecimenLaboratory: { ...v, accession: 'SYN-PROBE-2' },
    assignProcessingLaboratory: { ...v, staffId: LAB.techA, replaceActive: false },
    respondAssignmentLaboratory: { ...v, accept: true },
    prepareProcessingLaboratory: { ...v, specimenId: X },
    recordResultLaboratory: { ...v, values: { VALUE_A: { value: '1', unit: 'unit-a' } } },
    verifyResultLaboratory: { ...v, approve: true },
    releaseResultLaboratory: { ...v, important: false },
    correctResultLaboratory: { ...v, values: { VALUE_A: { value: '1', unit: 'unit-a' } }, priorReleaseId: X, reason: 'VALUE_CORRECTION' },
  };
  const params: Record<string, string> = { departmentId: LAB.labDept, testRevisionId: LAB.revA };
  const m = OPERATIONS[op];
  const pathParams: Record<string, string> = {};
  for (const name of m.pathParams as readonly string[]) pathParams[name] = params[name] ?? X;
  return {
    ...(Object.keys(pathParams).length > 0 ? { pathParams } : {}),
    ...(m.hasRequestBody ? { body: bodies[op] ?? v } : {}),
  };
}

describe('L — authorization: 403 for every missing code; presentation agrees with the server', () => {
  const cases = LABORATORY_OPERATION_IDS.flatMap((op) => {
    const auth = OPERATIONS[op].authorization;
    const reqs = auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { mode: 'ALL' | 'ANY'; codes: readonly string[] }[]) : [];
    return reqs.flatMap((req) => (req.mode === 'ALL' ? req.codes.map((c) => [op, [c]] as const) : [[op, req.codes] as const]));
  });

  it('covers all 37 operations, each with ONE ALL code', () => {
    expect(LABORATORY_OPERATION_IDS).toHaveLength(37);
    expect(cases).toHaveLength(37);
    expect(new Set(cases.map(([op]) => op)).size).toBe(37);
  });

  it.each(cases)('%s without %j is refused with 403 and never offered', async (op, missing) => {
    const backend = setup();
    const actor: ServiceActor = { name: `missing-${missing.join('+')}`, codes: { [LAB.h1]: ALL_CODES.filter((c) => !missing.includes(c)) }, staffId: LAB.doctorA };
    expect(canOp(perms(actor), op)).toBe(false);
    expect(missingCodes(perms(actor), op).length).toBeGreaterThan(0);
    const r = await raw(backend, actor, op, probe(op));
    expect(r.ok ? 200 : r.status).toBe(403);
    expect(code(r)).toBe('PERMISSION_DENIED');
  });

  // A presented operation may still be refused by the server's CONTEXT rules (Care team, laboratory department,
  // offered / accepted technician, author): presentation decides visibility only. The strict direction is checked:
  // never presented ⇒ always 403.
  it.each(Object.entries(LAB_ACTORS))('every operation the client does not present to %s is refused with 403 by the server', async (_, actor) => {
    const backend = setup(actor);
    backend.setActor(actor);
    for (const op of LABORATORY_OPERATION_IDS) {
      const hospitalId = Object.keys(actor.codes)[0];
      const m = OPERATIONS[op];
      const p = probe(op);
      const path = m.path.replace(/\{(\w+)\}/g, (_x, name: string) => p.pathParams![name]);
      const reply = backend.route({ method: m.method, path, query: new URLSearchParams(p.query ?? {}), headers: { 'X-Hospital-Id': hospitalId, ...(m.idempotencyKey ? { 'Idempotency-Key': labKey() } : {}) }, body: p.body });
      const status = reply === 'network' ? 0 : reply.status;
      if (!canPresentOperation(perms(actor, hospitalId), op)) expect({ op, status }).toEqual({ op, status: 403 });
      else expect({ op, hospitalDenied: reply !== 'network' && JSON.stringify(reply.body).includes('HOSPITAL_ACCESS_DENIED') }).toEqual({ op, hospitalDenied: false });
    }
  });

  it('perspectives and screens follow from codes', () => {
    expect(laboratoryPerspectives(perms(DOCTOR))).toEqual(['orderReader', 'catalogReader', 'orderer', 'canceller', 'specimenHandler', 'courier', 'resultReader', 'acknowledger', 'historyReader']);
    expect(laboratoryPerspectives(perms(NURSE))).toEqual(['orderReader', 'catalogReader', 'specimenHandler', 'courier', 'resultReader', 'acknowledger', 'historyReader']);
    expect(laboratoryPerspectives(perms(TECH))).toEqual(['orderReader', 'catalogReader', 'receiver', 'evaluator', 'reviewer', 'coordinator', 'technician', 'recorder', 'verifier', 'releaser', 'corrector', 'closer', 'historyReader']);
    expect(laboratoryPerspectives(perms(LAB_ACTORS.none))).toEqual([]);
    expect(laboratoryScreens(perms(DOCTOR))).toMatchObject({ create: true, results: false, releases: true, processing: true });
    expect(laboratoryScreens(perms(TECH))).toMatchObject({ create: false, results: true, releases: false, registerSpecimen: false });
    expect(canOpenLaboratoryHome(perms(NURSE))).toBe(true);
    expect(canOpenLaboratoryHome(perms(LAB_ACTORS.none))).toBe(false);
    expect(Object.keys(LABORATORY_OPERATIONS)).toHaveLength(37);
  });
});

// ---------------------------------------------------------------- M

describe('M — pagination beyond 100 rows', () => {
  it('collects 231 orders in three pages of at most 100 without truncation, newest first; a cursor is bound to its filters and actor', async () => {
    const b = setup();
    b.laboratory.bulkOrders(230);
    const created = await createLabOrder(b, [LAB.testA]);
    const tech = api(b, TECH);
    const filters = { departmentId: LAB.labDept, encounterId: null } as const;
    const all = await collectAllPages(tech.ordersPage(filters), { getKey: (o) => o.orderId, signal: signal(), limit: 100 });
    expect(all.truncated).toBe(false);
    expect(all.pages).toBe(3);
    expect(all.items).toHaveLength(231);
    expect(all.items[0].orderId).toBe(created);
    const instants = all.items.map((o) => o.orderedAt);
    expect(instants).toEqual([...instants].sort().reverse());
    const first = await tech.ordersPage(filters)({ cursor: null, limit: 100 });
    expect(first.items).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    await expect(tech.ordersPage({ ...filters, encounterId: LAB.encounter1 })({ cursor: first.nextCursor, limit: 100 })).rejects.toBeInstanceOf(ApiPageError);
    await expect(api(b, DOCTOR).ordersPage(filters)({ cursor: first.nextCursor, limit: 100 })).rejects.toBeInstanceOf(ApiPageError);
    expect(b.served.filter((s) => s.op === 'readLaboratoryOrders' && s.status === 400)).toHaveLength(2);
    // The doctor sees the same 231 (Care team of encounter 1); the nurse too.
    expect((await collectAllPages(api(b, NURSE).ordersPage({ departmentId: null, encounterId: LAB.encounter1 }), { getKey: (o) => o.orderId, signal: signal(), limit: 100 })).items).toHaveLength(231);
  });
});

// ---------------------------------------------------------------- Z

describe('Z — operation coverage', () => {
  it('every one of the 37 Laboratory operations answered 2xx at least once in these scenarios', () => {
    const succeeded = new Set(backends.flatMap((b) => b.served.filter((s) => s.status >= 200 && s.status < 300).map((s) => s.op)));
    const missing = LABORATORY_OPERATION_IDS.filter((op) => !succeeded.has(op));
    expect(missing).toEqual([]);
  });
});
