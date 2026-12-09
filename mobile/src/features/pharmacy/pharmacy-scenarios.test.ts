/**
 * P16.08-E scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned P15 contract), the REAL runtime validators and
 * the REAL pharmacy API (`createPharmacyApi`), against the labelled MOCK
 * services backend (`src/test-utils/services-backend/pharmacy.ts`): the 45
 * Pharmacy operations with the narrative lifecycle preconditions.
 *
 *   A  the full lifecycle: Care request → review → offer and acceptance →
 *      SERVER FEFO reservation → preparation → independent verification →
 *      issue (ISSUE ledger debits) → receipt by the named receiver → return
 *      to quarantine → closure; history grows with every applied command
 *   C  the catalog: units, products, revisions and conversions; versions
 *   S  stock: availability in FEFO order with classifications, receipt,
 *      transfer (one transaction), disposal, counts and approval by another
 *      actor, restrictions and clearance by another actor, reconciliation
 *   Q  quarantine, recall and restriction: never reserved, never usable
 *   X  exact decimals beyond binary floating point precision
 *   V  independent verification: the preparer is refused (403)
 *   H  issue ≠ receipt ≠ administration
 *   R  idempotent replay and key conflict; expected-version conflict (server,
 *      and local before sending, never auto-resubmitted); unknown outcome
 *      reconciled by reading
 *   I  hospital isolation and context visibility
 *   L  403 for every missing code of every operation; client presentation
 *      agrees with server authorization; perspectives
 *   M  pagination beyond 100 rows with a bound cursor; bounded lot scans
 *   Z  every one of the 45 operations answered 2xx at least once
 *
 * Synthetic actors, identifiers (`5e750000-`), products ("SYN-PRODUCT-A")
 * and lot codes only. No real backend, PostgreSQL concurrency, production
 * authorization or pharmaceutical / clinical validation is claimed; nothing
 * here prescribes, doses, substitutes or administers.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createPhRequest, lineA, ok, pharmacyApiAs, phKey, phLot, phRequestTo, readItem, readRequest, requestStep } from '@/test-utils/pharmacy-flow';
import { createServicesBackend, fixedId, PH, PH_ACTORS, PH_CODES, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';

import { ApiPageError } from '../care/api-helpers';
import { canOp, missingCodes } from '../ops/ops-access';
import { canOpenPharmacyHome, pharmacyPerspectives, pharmacyScreens } from './pharmacy-access';
import type { PharmacyAction, RevisionDraft } from './pharmacy-api';
import { PHARMACY_OPERATION_IDS, PHARMACY_OPERATIONS, type Allocation, type StockRow } from './pharmacy-contracts';
import { closeOffered, isUsable, itemCommands, prepareOffered, reservationsToPrepare, verifyOffered } from './pharmacy-presentation';

const { doctorA: DOCTOR, doctorOff: DOCTOR_OFF, nurseA: NURSE, pharmA: PHARM_A, pharmB: PHARM_B, pharmOther: PHARM_OTHER, admin: ADMIN, doctorH2: DOCTOR_H2, pharmH2: PHARM_H2 } = PH_ACTORS;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: ServiceActor, h: string = PH.h1) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });
const signal = () => new AbortController().signal;
const posts = (b: ServicesBackend) => b.calls.filter((c) => c.method !== 'GET');
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
const api = (b: ServicesBackend, actor: ServiceActor) => pharmacyApiAs(b, actor);
/** Raw typed-client call (server enforcement without the app's re-read). */
function raw(backend: ServicesBackend, actor: ServiceActor, op: OperationId, options: { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string>; idempotencyKey?: string }, hospitalId: string = PH.h1) {
  const client = backend.client();
  backend.setActor(actor);
  return client.call(op, { hospitalId, idempotencyKey: OPERATIONS[op].method === 'GET' ? undefined : phKey(), validate: anyBody, ...options } as never) as Promise<ApiResult<unknown>>;
}

const backends: ServicesBackend[] = [];
function setup(actor: ServiceActor = DOCTOR): ServicesBackend {
  const b = createServicesBackend({ actor });
  backends.push(b);
  return b;
}
const stockAt = async (b: ServicesBackend, locationId: string, actor: ServiceActor = PHARM_A): Promise<StockRow[]> =>
  [...(await collectAllPages(api(b, actor).availabilityPage(locationId), { getKey: (s) => s.batchId, signal: signal(), limit: 99 })).items];
const rowOf = async (b: ServicesBackend, locationId: string, batchId: string) => (await stockAt(b, locationId)).find((s) => s.batchId === batchId)!;
const ledgerAt = async (b: ServicesBackend, locationId: string, batchId: string | null = null) =>
  (await collectAllPages(api(b, PHARM_A).ledgerPage(locationId, batchId), { getKey: (e) => e.entryId, signal: signal(), limit: 99 })).items;
const allocationsOf = async (b: ServicesBackend, itemId: string, actor: ServiceActor = PHARM_A): Promise<readonly Allocation[]> => ok(await api(b, actor).allAllocations(itemId), 'allocations').allocations;
const historyOf = async (b: ServicesBackend, requestId: string, actor: ServiceActor = PHARM_A) =>
  (await collectAllPages(api(b, actor).historyPage(requestId), { getKey: (e) => `${e.recordedAt}|${e.eventType}|${e.resourceId}`, signal: signal(), limit: 99 })).items;
const preparationsOf = async (b: ServicesBackend, itemId: string) => (await collectAllPages(api(b, PHARM_A).preparationsPage(itemId), { getKey: (x) => x.preparationId, signal: signal(), limit: 99 })).items;
const linesOf = async (b: ServicesBackend, handoverId: string, actor: ServiceActor = PHARM_A) =>
  (await collectAllPages(api(b, actor).handoverLinesPage(handoverId), { getKey: (x) => x.lineId, signal: signal(), limit: 99 })).items;
/** Registers a new synthetic lot of product A (revision A) in the main pharmacy department. */
const registerLot = async (b: ServicesBackend, expiresOn: string | null = '2027-11-01') =>
  ok(await api(b, PHARM_A).send({ kind: 'registerBatch', departmentId: PH.pharmDept, revisionId: PH.revA, lotCode: phLot(), expiresOn, provenanceReference: null }, phKey()), 'registerBatch').id;
const receive = (b: ServicesBackend, batchId: string, locationId: string, unitId: string, quantity: string) =>
  api(b, PHARM_A).send({ kind: 'receiveStock', batchId, locationId, unitId, quantity, reference: null }, phKey());
/** Sends one action as `actor`, built from a fresh read of the request; returns the raw result. */
async function attempt(b: ServicesBackend, actor: ServiceActor, requestId: string, build: (version: number) => PharmacyAction, reader: ServiceActor = actor) {
  const r = await readRequest(b, requestId, reader);
  return api(b, actor).send(build(r.version), phKey());
}

afterEach(() => {
  for (const b of backends) {
    expect(b.violations).toEqual([]);
    expect(b.unimplemented).toEqual([]);
  }
});

// ---------------------------------------------------------------- A

describe('A — the full lifecycle', () => {
  it('Care request → review → offer → acceptance → server FEFO reservation → preparation → independent verification → issue → receipt → return to quarantine → closure', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'RESERVED');
    const { requestId, itemId } = flow;
    // Server FEFO: the earliest-expiring ELIGIBLE lot first; the recalled and the expired lots are never used.
    const allocations = await allocationsOf(b, itemId);
    expect(allocations.map((a) => [a.lotCode, a.quantity, a.status])).toEqual([
      ['SYN-LOT-EARLY', '4.000000', 'ACTIVE'],
      ['SYN-LOT-LATE', '1.000000', 'ACTIVE'],
    ]);
    expect(allocations.map((a) => a.batchId)).not.toContain(PH.batchRecalled);
    expect(allocations.map((a) => a.batchId)).not.toContain(PH.batchExpired);
    let item = await readItem(b, requestId, itemId);
    expect(item).toMatchObject({ allocationStatus: 'RESERVED', reservedQuantity: '5.000000', baseQuantity: '5.000000', taskStatus: 'IN_PROGRESS' });
    expect(prepareOffered(perms(PHARM_A), await readRequest(b, requestId), item)).toBe(true);
    expect(reservationsToPrepare(allocations)).toEqual(allocations.map((a) => a.reservationId));

    // Preparation (A) of the exact reservations and the full quantity, verification (B), issue (B) to nurse A.
    const ledgerBefore = b.pharmacy.ledger().length;
    const preparationId = await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'prepareItem', requestId, version: r.version, itemId, reservationIds: reservationsToPrepare(allocations)!, quantity: item.baseQuantity }));
    await requestStep(b, PHARM_B, requestId, (r) => ({ kind: 'verifyPreparation', requestId, version: r.version, preparationId, approve: true }));
    expect(b.pharmacy.ledger()).toHaveLength(ledgerBefore);
    const handoverId = await requestStep(b, PHARM_B, requestId, (r) => ({ kind: 'issueItem', requestId, version: r.version, preparationId, receiverStaffId: PH.nurseA }));
    const issued = { ...flow, preparationId, handoverId };
    const issueEntries = b.pharmacy.ledger().slice(ledgerBefore).filter((e) => e.kind === 'ISSUE');
    expect(issueEntries.map((e) => [e.batchId, e.signedQuantity])).toEqual([
      [PH.batchEarly, -4_000_000n],
      [PH.batchLate, -1_000_000n],
    ]);
    expect(new Set(issueEntries.map((e) => e.transactionId)).size).toBe(1);
    const h = ok(await api(b, NURSE).handover(issued.handoverId!), 'handover');
    expect(h).toMatchObject({ issuedQuantity: '5.000000', receiverStaffId: PH.nurseA, issuedByStaffId: PH.pharmB, accepted: null, receivedQuantity: null });
    // Issue is not receipt, and neither is administration: no field of the contract records administration.
    expect(Object.keys(h).filter((k) => /administ/i.test(k))).toEqual([]);
    item = await readItem(b, issued.requestId, issued.itemId, NURSE);
    expect(item).toMatchObject({ custodyStatus: 'PENDING_RECEIPT', allocationStatus: 'ISSUED', taskStatus: 'COMPLETED' });
    expect(Object.keys(item).filter((k) => /administ/i.test(k))).toEqual([]);
    expect(closeOffered(perms(PHARM_A), await readRequest(b, issued.requestId), [item])).toBe(false);
    expect((await allocationsOf(b, issued.itemId)).map((a) => [a.status, a.endReason])).toEqual([
      ['ENDED', 'ISSUED'],
      ['ENDED', 'ISSUED'],
    ]);

    // The named receiver accepts the issued quantity: custody, not administration; no ledger entry.
    const beforeReceipt = b.pharmacy.ledger().length;
    await requestStep(b, NURSE, issued.requestId, (r) => ({ kind: 'confirmHandover', requestId: issued.requestId, version: r.version, handoverId: issued.handoverId!, accepted: true, quantity: h.issuedQuantity }));
    expect(b.pharmacy.ledger()).toHaveLength(beforeReceipt);
    const lines = await linesOf(b, issued.handoverId!, NURSE);
    expect(lines.map((l) => [l.lotCode, l.issuedQuantity, l.returnedQuantity, l.receiptStatus])).toEqual([
      ['SYN-LOT-EARLY', '4.000000', '0.000000', 'ACCEPTED'],
      ['SYN-LOT-LATE', '1.000000', '0.000000', 'ACCEPTED'],
    ]);
    expect((await readItem(b, issued.requestId, issued.itemId)).custodyStatus).toBe('RECEIVED');

    // A return goes to QUARANTINE only (RETURN credit) and is never usable stock by itself.
    const late = lines[1];
    ok(
      await api(b, PHARM_A).send(
        { kind: 'recordReturn', requestId: issued.requestId, lineId: late.lineId, productId: late.productId, batchId: late.batchId, quarantineLocationId: PH.locQuarantine, unitId: PH.unitBase, quantity: '1', condition: 'SEALED_REPORTED', reference: 'SYN-RETURN-1' },
        phKey(),
      ),
      'return',
    );
    expect((await linesOf(b, issued.handoverId!))[1].returnedQuantity).toBe('1.000000');
    expect((await ledgerAt(b, PH.locQuarantine, PH.batchLate)).map((e) => [e.kind, e.signedQuantity])).toEqual([['RETURN', '1.000000']]);
    const returned = await rowOf(b, PH.locQuarantine, PH.batchLate);
    expect(returned).toMatchObject({ classification: 'QUARANTINED', physicalQuantity: '1.000000', eligibleQuantity: '0.000000', availableQuantity: '0.000000' });
    expect(isUsable(returned)).toBe(false);
    // A second return beyond the issued quantity of the line is refused.
    expect(
      code(
        await api(b, PHARM_A).send(
          { kind: 'recordReturn', requestId: issued.requestId, lineId: late.lineId, productId: late.productId, batchId: late.batchId, quarantineLocationId: PH.locQuarantine, unitId: PH.unitBase, quantity: '0.000001', condition: 'UNRESOLVED', reference: 'SYN-RETURN-2' },
          phKey(),
        ),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');
    // An ordinary location is no return destination.
    expect(
      code(
        await api(b, PHARM_A).send(
          { kind: 'recordReturn', requestId: issued.requestId, lineId: lines[0].lineId, productId: lines[0].productId, batchId: lines[0].batchId, quarantineLocationId: PH.locMain, unitId: PH.unitBase, quantity: '1', condition: 'UNRESOLVED', reference: 'SYN-RETURN-3' },
          phKey(),
        ),
      ),
    ).toBe('BUSINESS_STATE_CONFLICT');

    // Closure: every item issued with a recorded receipt.
    const items = ok(await api(b, PHARM_A).items(issued.requestId));
    expect(closeOffered(perms(PHARM_A), await readRequest(b, issued.requestId), items)).toBe(true);
    expect(closeOffered(perms(NURSE), await readRequest(b, issued.requestId), items)).toBe(false);
    await requestStep(b, PHARM_A, issued.requestId, (r) => ({ kind: 'closeRequest', requestId: issued.requestId, version: r.version }));
    const closed = await readRequest(b, issued.requestId);
    expect(closed.status).toBe('COMPLETED');
    const history = await historyOf(b, issued.requestId);
    expect(history).toHaveLength(closed.version + 1);
    expect(history.map((e) => e.eventType)).toEqual([
      'pharmacy.request.created',
      'pharmacy.item.reviewed',
      'pharmacy.assignment.offered',
      'pharmacy.assignment.accepted',
      'pharmacy.stock.reserved',
      'pharmacy.preparation.recorded',
      'pharmacy.preparation.verified',
      'pharmacy.handover.issued',
      'pharmacy.handover.received',
      'pharmacy.return.recorded',
      'pharmacy.request.completed',
    ]);
    // A closed request accepts no further request command.
    expect(code(await attempt(b, PHARM_A, issued.requestId, (version) => ({ kind: 'closeRequest', requestId: issued.requestId, version })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(itemCommands(perms(PHARM_A), closed, items[0])).toEqual([]);
  });

  it('review: clarification and rejection need a reason; Care corrects an unreviewed item (a new row) and cancels before issue; a dependency names another item once', async () => {
    const b = setup();
    const requestId = await createPhRequest(b, [lineA('2'), lineA('1', PH.unitPack)], 'URGENT');
    const r0 = await readRequest(b, requestId, DOCTOR);
    expect(r0).toMatchObject({ version: 0, status: 'OPEN', priority: 'URGENT', patientId: PH.patient1, encounterId: PH.encounter1, orderedByStaffId: PH.doctorA });
    const [first, second] = ok(await api(b, DOCTOR).items(requestId));
    expect([first.orderedQuantity, first.baseQuantity, second.orderedUnitId, second.orderedQuantity, second.baseQuantity]).toEqual(['2.000000', '2.000000', PH.unitPack, '1.000000', '10.000000']);
    // A reason is required for CLARIFICATION and REJECTED, and forbidden for APPROVED (server 400).
    expect(code(await raw(b, PHARM_A, 'reviewItemPharmacy', { pathParams: { itemId: first.itemId }, body: { decision: 'REJECTED', version: r0.version } }))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await raw(b, PHARM_A, 'reviewItemPharmacy', { pathParams: { itemId: first.itemId }, body: { decision: 'APPROVED', reason: 'ORDERING_REVIEW', version: r0.version } }))).toBe('REQUEST_VALIDATION_FAILED');
    // Dependency: the second item after the first, once; never on itself.
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'addDependency', requestId, version: r.version, itemId: second.itemId, predecessorId: first.itemId, rule: 'FINISH_TO_START' }));
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'addDependency', requestId, version, itemId: second.itemId, predecessorId: first.itemId, rule: 'FINISH_TO_FINISH' })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'addDependency', requestId, version, itemId: first.itemId, predecessorId: first.itemId, rule: 'FINISH_TO_START' })))).toBe('BUSINESS_STATE_CONFLICT');
    // Clarification, then Care corrects: the original ends (QUANTITY_CORRECTION), a replacement row is created.
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'reviewItem', requestId, version: r.version, itemId: first.itemId, decision: 'CLARIFICATION', reason: 'QUANTITY_CORRECTION' }));
    expect(itemCommands(perms(DOCTOR), await readRequest(b, requestId, DOCTOR), await readItem(b, requestId, first.itemId, DOCTOR))).toEqual(['correct', 'cancel']);
    const replacement = await requestStep(b, DOCTOR, requestId, (r) => ({ kind: 'correctItem', requestId, version: r.version, itemId: first.itemId, unitId: PH.unitBase, quantity: '3' }));
    const items = ok(await api(b, DOCTOR).items(requestId));
    expect(items).toHaveLength(3);
    expect(items.find((i) => i.itemId === first.itemId)).toMatchObject({ taskStatus: 'CANCELLED', dispositionReason: 'QUANTITY_CORRECTION', orderedQuantity: '2.000000' });
    expect(items.find((i) => i.itemId === replacement)).toMatchObject({ replacesId: first.itemId, orderedQuantity: '3.000000', reviewDecision: null, itemPosition: 3 });
    // An approved item is not corrected.
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'reviewItem', requestId, version: r.version, itemId: replacement, decision: 'APPROVED' }));
    expect(code(await attempt(b, DOCTOR, requestId, (version) => ({ kind: 'correctItem', requestId, version, itemId: replacement, unitId: PH.unitBase, quantity: '4' })))).toBe('BUSINESS_STATE_CONFLICT');
    // Rejection ends the item with its reason; a rejected item is not reviewed again.
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'reviewItem', requestId, version: r.version, itemId: second.itemId, decision: 'REJECTED', reason: 'PRODUCT_UNAVAILABLE' }));
    expect(await readItem(b, requestId, second.itemId)).toMatchObject({ reviewDecision: 'REJECTED', taskStatus: 'CANCELLED', dispositionReason: 'PRODUCT_UNAVAILABLE' });
    // Care cancels the replacement before issue; it is then closable (every item cancelled).
    await requestStep(b, DOCTOR, requestId, (r) => ({ kind: 'cancelItem', requestId, version: r.version, itemId: replacement, reason: 'DUPLICATE_REQUEST' }));
    expect(code(await attempt(b, DOCTOR, requestId, (version) => ({ kind: 'cancelItem', requestId, version, itemId: replacement, reason: 'DUPLICATE_REQUEST' })))).toBe('BUSINESS_STATE_CONFLICT');
    const all = ok(await api(b, PHARM_A).items(requestId));
    expect(closeOffered(perms(PHARM_A), await readRequest(b, requestId), all)).toBe(true);
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'closeRequest', requestId, version: r.version }));
    expect((await readRequest(b, requestId)).status).toBe('COMPLETED');
  });

  it('responsibility: only a pharmacist of the department is offered; replacement is explicit; only the offered pharmacist answers; a decline returns the task', async () => {
    const b = setup();
    const { requestId, itemId } = await phRequestTo(b, 'REVIEWED');
    const assign = (staffId: string, replaceActive = false) => attempt(b, PHARM_A, requestId, (version) => ({ kind: 'assignItem', requestId, version, itemId, staffId, replaceActive }));
    expect(code(await assign(PH.pharmOther))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await assign(PH.nurseA))).toBe('BUSINESS_STATE_CONFLICT');
    const offerB = ok(await assign(PH.pharmB)).id;
    expect(code(await assign(PH.pharmA))).toBe('BUSINESS_STATE_CONFLICT');
    // Only the offered pharmacist answers.
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'respondAssignment', requestId, version, itemId, assignmentId: offerB, accept: true })))).toBe('PERMISSION_DENIED');
    await requestStep(b, PHARM_B, requestId, (r) => ({ kind: 'respondAssignment', requestId, version: r.version, itemId, assignmentId: offerB, accept: false }));
    expect((await readItem(b, requestId, itemId)).taskStatus).toBe('PENDING');
    const offerA = ok(await assign(PH.pharmA)).id;
    const offerA2 = ok(await assign(PH.pharmA, true)).id;
    expect(offerA2).not.toBe(offerA);
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'respondAssignment', requestId, version, itemId, assignmentId: offerA, accept: true })))).toBe('BUSINESS_STATE_CONFLICT');
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'respondAssignment', requestId, version: r.version, itemId, assignmentId: offerA2, accept: true }));
    expect((await readItem(b, requestId, itemId)).taskStatus).toBe('ACCEPTED');
    // Release after reservation returns the stock; the item can be reserved again.
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'reserveStock', requestId, version: r.version, itemId, locationId: PH.locMain, allowPartial: false }));
    expect((await rowOf(b, PH.locMain, PH.batchEarly)).availableQuantity).toBe('0.000000');
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'releaseStock', requestId, version: r.version, itemId }));
    expect(await readItem(b, requestId, itemId)).toMatchObject({ allocationStatus: 'RELEASED', reservedQuantity: '0.000000' });
    expect((await rowOf(b, PH.locMain, PH.batchEarly)).availableQuantity).toBe('4.000000');
    expect((await allocationsOf(b, itemId)).map((a) => [a.status, a.endReason])).toEqual([
      ['ENDED', 'RELEASED'],
      ['ENDED', 'RELEASED'],
    ]);
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'releaseStock', requestId, version, itemId })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- C

describe('C — the catalog', () => {
  it('units by code; a unit and a product are configured by the administrator only; a revision publishes conversions; product versions are checked', async () => {
    const b = setup(ADMIN);
    const admin = api(b, ADMIN);
    expect(ok(await admin.units()).map((u) => [u.code, u.decimalPlaces])).toEqual([
      ['SYN_BASE', 6],
      ['SYN_PACK', 0],
      ['SYN_WHOLE', 0],
    ]);
    ok(await admin.send({ kind: 'configureUnit', code: 'SYN_STRIP', label: 'Synthetic strip', decimalPlaces: 2 }, phKey()), 'unit');
    expect(ok(await admin.units()).map((u) => u.code)).toEqual(['SYN_BASE', 'SYN_PACK', 'SYN_STRIP', 'SYN_WHOLE']);
    expect(code(await admin.send({ kind: 'configureUnit', code: 'SYN_STRIP', label: 'Synthetic strip again', decimalPlaces: 1 }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api(b, DOCTOR).send({ kind: 'configureUnit', code: 'SYN_OTHER', label: 'Synthetic other', decimalPlaces: 0 }, phKey()))).toBe('PERMISSION_DENIED');
    expect(code(await api(b, PHARM_A).send({ kind: 'configureProduct', code: 'SYN_PRODUCT_P', baseUnitId: PH.unitBase, active: true, version: 0, revisionId: null }, phKey()))).toBe('PERMISSION_DENIED');

    // A new product starts at version 0 → 1 and is not listed before its first revision.
    const productId = ok(await admin.send({ kind: 'configureProduct', code: 'SYN_PRODUCT_N', baseUnitId: PH.unitBase, active: true, version: 0, revisionId: null }, phKey()), 'product').id;
    expect(code(await admin.send({ kind: 'configureProduct', code: 'SYN_PRODUCT_N', baseUnitId: PH.unitBase, active: true, version: 0, revisionId: null }, phKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    const listed = async () => (await collectAllPages(admin.catalogPage, { getKey: (e) => e.productId, signal: signal(), limit: 99 })).items;
    expect((await listed()).map((e) => e.code)).toEqual(['SYN_PRODUCT_A', 'SYN_PRODUCT_B']);
    const draft: RevisionDraft = {
      displayName: 'SYN-PRODUCT-N',
      formCode: 'SYN_FORM_2',
      strengthLabel: 'SYN-STRENGTH-2',
      ingredientReference: null,
      sourceCode: 'SYN_SOURCE',
      sourceReference: 'SYN-SOURCE-1',
      specializationId: PH.specA,
      conversions: [{ unitId: PH.unitPack, kind: 'PACKAGE', factor: '12.5' }],
    };
    // A factor of zero, the base unit as a conversion and an unknown specialization are refused.
    expect(code(await admin.send({ kind: 'publishProduct', productId, version: 1, revisionId: null, draft: { ...draft, conversions: [{ unitId: PH.unitPack, kind: 'PACKAGE', factor: '0' }] } }, phKey()))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await admin.send({ kind: 'publishProduct', productId, version: 1, revisionId: null, draft: { ...draft, conversions: [{ unitId: PH.unitBase, kind: 'PACKAGE', factor: '2' }] } }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await admin.send({ kind: 'publishProduct', productId, version: 1, revisionId: null, draft: { ...draft, specializationId: PH.specH2 } }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    const revisionId = ok(await admin.send({ kind: 'publishProduct', productId, version: 1, revisionId: null, draft }, phKey()), 'publish').id;
    const revision = ok(await admin.revision(revisionId));
    expect(revision).toMatchObject({ productId, revision: 1, displayName: 'SYN-PRODUCT-N', baseUnitId: PH.unitBase, active: true, productVersion: 2 });
    expect(ok(await admin.conversions(revisionId)).map((c) => [c.inputUnitId, c.kind, c.factor])).toEqual([[PH.unitPack, 'PACKAGE', '12.500000']]);
    expect((await listed()).map((e) => e.code)).toEqual(['SYN_PRODUCT_A', 'SYN_PRODUCT_B', 'SYN_PRODUCT_N']);
    // A stale product version: refused by the server, and locally before sending once a revision is known.
    expect(code(await admin.send({ kind: 'publishProduct', productId, version: 1, revisionId: null, draft }, phKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    b.calls.length = 0;
    expect(code(await admin.run({ kind: 'publishProduct', productId, version: 1, revisionId, draft }, phKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
    // A second revision is a new immutable row; the first is no longer active.
    const second = ok(await admin.run({ kind: 'publishProduct', productId, version: 2, revisionId, draft: { ...draft, conversions: [] } }, phKey()), 'second revision').id;
    expect(ok(await admin.revision(second))).toMatchObject({ revision: 2, active: true, productVersion: 3 });
    expect(ok(await admin.revision(revisionId))).toMatchObject({ revision: 1, active: false, productVersion: 3 });
    expect(ok(await admin.conversions(revisionId))).toHaveLength(1);
    // Deactivation stops new requests: the product is no longer listed or orderable.
    ok(await admin.run({ kind: 'configureProduct', code: 'SYN_PRODUCT_N', baseUnitId: PH.unitBase, active: false, version: 3, revisionId: second }, phKey()), 'deactivate');
    expect((await listed()).map((e) => e.code)).toEqual(['SYN_PRODUCT_A', 'SYN_PRODUCT_B']);
    const doctor = api(b, DOCTOR);
    const draftOf = (productIdX: string) => ({ kind: 'createRequest' as const, draft: { patientId: PH.patient1, encounterId: PH.encounter1, sourceDepartmentId: PH.wardA, departmentId: PH.pharmDept, priority: 'NORMAL' as const, items: [{ productId: productIdX, unitId: PH.unitBase, quantity: '1' }] } });
    expect(code(await doctor.send(draftOf(productId), phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await doctor.send(draftOf(PH.productInactive), phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // The base unit of an existing product never changes.
    expect(code(await admin.send({ kind: 'configureProduct', code: 'SYN_PRODUCT_N', baseUnitId: PH.unitWhole, active: true, version: 4, revisionId: null }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('locations: the administrator configures them by code and version; the kind of a location holding stock never changes', async () => {
    const b = setup(ADMIN);
    const admin = api(b, ADMIN);
    const before = ok(await admin.locations(PH.pharmDept));
    expect(before.map((l) => [l.code, l.kind, l.version])).toEqual([
      ['SYN_MAIN', 'ORDINARY', 1],
      ['SYN_QUARANTINE', 'QUARANTINE', 1],
      ['SYN_SECOND', 'ORDINARY', 1],
    ]);
    const base = { kind: 'configureLocation' as const, departmentId: PH.pharmDept, roomId: null, label: 'Synthetic third store', locationKind: 'ORDINARY' as const, active: true };
    const locationId = ok(await admin.run({ ...base, locationId: null, code: 'SYN_THIRD', version: 0 }, phKey()), 'location').id;
    expect(ok(await admin.locations(PH.pharmDept)).find((l) => l.locationId === locationId)).toMatchObject({ code: 'SYN_THIRD', version: 1, active: true });
    ok(await admin.run({ ...base, locationId, code: 'SYN_THIRD', version: 1, label: 'Synthetic third store (renamed)', roomId: PH.room1 }, phKey()), 'update');
    b.calls.length = 0;
    expect(code(await admin.run({ ...base, locationId, code: 'SYN_THIRD', version: 1 }, phKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
    const main = before[0];
    expect(code(await admin.run({ ...base, locationId: main.locationId, code: 'SYN_MAIN', version: main.version, locationKind: 'QUARANTINE' }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // A department administrator reads and configures locations; a doctor neither.
    expect(ok(await api(b, PH_ACTORS.departmentAdmin).locations(PH.pharmDept))).toHaveLength(4);
    expect(code(await api(b, DOCTOR).locations(PH.pharmDept))).toBe('PERMISSION_DENIED');
    expect(code(await api(b, PHARM_OTHER).locations(PH.pharmDept))).toBe('RESOURCE_NOT_FOUND');
  });
});

// ---------------------------------------------------------------- S

describe('S — stock: availability, receipt, transfer, disposal, counts, restrictions, reconciliation', () => {
  it('availability is returned in FEFO order with the server classification; only ELIGIBLE stock is usable', async () => {
    const b = setup(PHARM_A);
    const rows = await stockAt(b, PH.locMain);
    expect(rows.map((s) => [s.lotCode, s.expiresOn, s.classification, s.physicalQuantity, s.availableQuantity])).toEqual([
      ['SYN-LOT-EXPIRED', '2027-05-01', 'EXPIRED', '3.000000', '0.000000'],
      ['SYN-LOT-EARLY', '2027-06-01', 'ELIGIBLE', '4.000000', '4.000000'],
      ['SYN-LOT-RECALLED', '2027-07-01', 'RECALLED', '7.000000', '0.000000'],
      ['SYN-LOT-LATE', '2027-09-01', 'ELIGIBLE', '10.000000', '10.000000'],
      ['SYN-LOT-B', '2027-12-01', 'ELIGIBLE', '5.000000', '5.000000'],
    ]);
    expect(rows.filter(isUsable).map((s) => s.lotCode)).toEqual(['SYN-LOT-EARLY', 'SYN-LOT-LATE', 'SYN-LOT-B']);
    const filtered = (await collectAllPages(api(b, PHARM_A).availabilityPage(PH.locMain, PH.productB), { getKey: (s) => s.batchId, signal: signal(), limit: 99 })).items;
    expect(filtered.map((s) => s.lotCode)).toEqual(['SYN-LOT-B']);
    const quarantine = await stockAt(b, PH.locQuarantine);
    expect(quarantine.map((s) => [s.lotCode, s.expiresOn, s.classification, s.availableQuantity])).toEqual([['SYN-LOT-NOEXP', null, 'QUARANTINED', '0.000000']]);
    expect(quarantine.some(isUsable)).toBe(false);
    // Recall evidence is readable (read-only); it was not recorded in this session.
    expect((await collectAllPages(api(b, PHARM_A).restrictionsPage(PH.batchRecalled), { getKey: (x) => x.restrictionId, signal: signal(), limit: 99 })).items.map((x) => [x.reason, x.clearedAt])).toEqual([['RECALL', null]]);
  });

  it('receipt in a conversion unit, transfer as one transaction, disposal of unreserved stock only; quarantine never moves to ordinary stock', async () => {
    const b = setup(PHARM_A);
    const lot = await registerLot(b);
    expect(code(await api(b, PHARM_A).send({ kind: 'registerBatch', departmentId: PH.pharmDept, revisionId: PH.revA, lotCode: 'SYN-LOT-EARLY', expiresOn: null, provenanceReference: null }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await receive(b, lot, PH.locSecond, PH.unitPack, '2'), 'receive');
    const [receipt] = await ledgerAt(b, PH.locSecond, lot);
    expect(receipt).toMatchObject({ kind: 'RECEIPT', inputUnitId: PH.unitPack, conversionId: PH.convPackA, inputQuantity: '2.000000', signedQuantity: '20.000000', baseUnitId: PH.unitBase });
    // A lot without expiry is quarantine-only.
    const noExpiry = await registerLot(b, null);
    expect(code(await receive(b, noExpiry, PH.locSecond, PH.unitBase, '1'))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await receive(b, noExpiry, PH.locQuarantine, PH.unitBase, '1'), 'receive to quarantine');
    expect((await rowOf(b, PH.locQuarantine, noExpiry)).classification).toBe('QUARANTINED');

    const transfer = ok(await api(b, PHARM_A).send({ kind: 'transferStock', batchId: lot, sourceLocationId: PH.locSecond, destinationLocationId: PH.locMain, unitId: PH.unitBase, quantity: '5', reference: 'SYN-TRANSFER-1' }, phKey()), 'transfer').id;
    const moved = b.pharmacy.ledger().filter((e) => e.transactionId === transfer);
    expect(moved.map((e) => [e.kind, e.locationId, e.signedQuantity])).toEqual([
      ['TRANSFER', PH.locSecond, -5_000_000n],
      ['TRANSFER', PH.locMain, 5_000_000n],
    ]);
    expect((await rowOf(b, PH.locSecond, lot)).physicalQuantity).toBe('15.000000');
    expect((await rowOf(b, PH.locMain, lot)).physicalQuantity).toBe('5.000000');
    // Quarantine → ordinary is refused; so is more than the unreserved stock.
    expect(code(await api(b, PHARM_A).send({ kind: 'transferStock', batchId: PH.batchNoExpiry, sourceLocationId: PH.locQuarantine, destinationLocationId: PH.locSecond, unitId: PH.unitBase, quantity: '1', reference: null }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api(b, PHARM_A).send({ kind: 'transferStock', batchId: lot, sourceLocationId: PH.locSecond, destinationLocationId: PH.locMain, unitId: PH.unitBase, quantity: '15.000001', reference: null }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');

    // Reserved stock is neither disposed of nor transferred.
    await phRequestTo(b, 'RESERVED', { line: lineA('14') });
    expect((await rowOf(b, PH.locMain, PH.batchEarly)).reservedQuantity).toBe('4.000000');
    expect(code(await api(b, PHARM_A).send({ kind: 'recordDisposal', batchId: PH.batchEarly, locationId: PH.locMain, unitId: PH.unitBase, quantity: '1', reference: 'SYN-DISPOSAL-1' }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api(b, PHARM_A).send({ kind: 'transferStock', batchId: PH.batchLate, sourceLocationId: PH.locMain, destinationLocationId: PH.locSecond, unitId: PH.unitBase, quantity: '1', reference: null }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // Expired, unreserved stock is disposed of: a DISPOSAL debit; the balance is zero.
    ok(await api(b, PHARM_A).send({ kind: 'recordDisposal', batchId: PH.batchExpired, locationId: PH.locMain, unitId: PH.unitBase, quantity: '3', reference: 'SYN-DISPOSAL-2' }, phKey()), 'dispose');
    expect((await ledgerAt(b, PH.locMain, PH.batchExpired)).map((e) => [e.kind, e.signedQuantity])).toEqual([
      ['RECEIPT', '3.000000'],
      ['DISPOSAL', '-3.000000'],
    ]);
    expect((await rowOf(b, PH.locMain, PH.batchExpired)).physicalQuantity).toBe('0.000000');
    // Reconciliation: the recorded balances equal the ledger sums; the reserved totals equal the allocations.
    const recon = (await collectAllPages(api(b, PHARM_A).reconciliationPage(PH.locMain), { getKey: (x) => x.batchId, signal: signal(), limit: 99 })).items;
    expect(recon.every((x) => x.consistent && x.recordedQuantity === x.ledgerQuantity && x.recordedReservedQuantity === x.allocationQuantity)).toBe(true);
    expect(recon.find((x) => x.batchId === PH.batchLate)).toMatchObject({ recordedReservedQuantity: '10.000000' });
  });

  it('the ledger is append-only: no operation writes it directly; earlier entries never change; corrections are new entries', async () => {
    const b = setup(PHARM_A);
    const ledgerOps = PHARMACY_OPERATION_IDS.filter((op) => OPERATIONS[op].path.includes('/ledger'));
    expect(ledgerOps).toEqual(['readPharmacyLedger']);
    expect(OPERATIONS.readPharmacyLedger.method).toBe('GET');
    const before = b.pharmacy.ledger();
    await phRequestTo(b, 'RECEIVED');
    const lot = await registerLot(b);
    ok(await receive(b, lot, PH.locSecond, PH.unitBase, '2'));
    const row = await rowOf(b, PH.locSecond, lot);
    const countId = ok(await api(b, PHARM_A).run({ kind: 'recordCount', batchId: lot, locationId: PH.locSecond, quantity: '1.5', reason: 'COUNT_VARIANCE', replacesId: null, balanceVersion: row.balanceVersion }, phKey())).id;
    ok(await api(b, PHARM_B).run({ kind: 'approveCount', batchId: lot, locationId: PH.locSecond, countId, balanceVersion: row.balanceVersion }, phKey()));
    const after = b.pharmacy.ledger();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.slice(-1)[0]).toMatchObject({ kind: 'ADJUSTMENT', signedQuantity: -500_000n });
  });

  it('a count is approved by ANOTHER pharmacist (an ADJUSTMENT on a difference); one open count per lot; the count pends the lot', async () => {
    const b = setup(PHARM_A);
    const lot = await registerLot(b);
    ok(await receive(b, lot, PH.locSecond, PH.unitBase, '15'));
    const row = await rowOf(b, PH.locSecond, lot);
    const count = (quantity: string, replacesId: string | null, balanceVersion = row.balanceVersion) =>
      api(b, PHARM_A).run({ kind: 'recordCount', batchId: lot, locationId: PH.locSecond, quantity, reason: 'COUNT_VARIANCE', replacesId, balanceVersion }, phKey());
    expect(code(await count('14', null, row.balanceVersion + 1))).toBe('EXPECTED_VERSION_CONFLICT');
    const first = ok(await count('13', null)).id;
    expect((await rowOf(b, PH.locSecond, lot)).classification).toBe('COUNT_PENDING');
    expect(code(await count('14', null))).toBe('BUSINESS_STATE_CONFLICT');
    const second = ok(await count('14', first)).id;
    const counts = (await collectAllPages(api(b, PHARM_A).countsPage(PH.locSecond, lot), { getKey: (c) => c.countId, signal: signal(), limit: 99 })).items;
    expect(counts.map((c) => [c.countId, c.disposition, c.priorId, c.recordedQuantity, c.countedQuantity])).toEqual([
      [first, 'SUPERSEDED', null, '15.000000', '13.000000'],
      [second, null, first, '15.000000', '14.000000'],
    ]);
    // The recorder never approves (403); another pharmacist does: one ADJUSTMENT of the exact difference.
    expect(code(await api(b, PHARM_A).run({ kind: 'approveCount', batchId: lot, locationId: PH.locSecond, countId: second, balanceVersion: row.balanceVersion }, phKey()))).toBe('PERMISSION_DENIED');
    ok(await api(b, PHARM_B).run({ kind: 'approveCount', batchId: lot, locationId: PH.locSecond, countId: second, balanceVersion: row.balanceVersion }, phKey()), 'approve');
    expect((await ledgerAt(b, PH.locSecond, lot)).map((e) => [e.kind, e.signedQuantity])).toEqual([
      ['RECEIPT', '15.000000'],
      ['ADJUSTMENT', '-1.000000'],
    ]);
    const after = await rowOf(b, PH.locSecond, lot);
    expect(after).toMatchObject({ classification: 'ELIGIBLE', physicalQuantity: '14.000000' });
    expect(code(await api(b, PHARM_B).send({ kind: 'approveCount', batchId: lot, locationId: PH.locSecond, countId: second, balanceVersion: after.balanceVersion }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // A count equal to the balance is CONFIRMED without a ledger entry.
    const same = ok(await count('14', null, after.balanceVersion)).id;
    ok(await api(b, PHARM_B).run({ kind: 'approveCount', batchId: lot, locationId: PH.locSecond, countId: same, balanceVersion: after.balanceVersion }, phKey()));
    expect(await ledgerAt(b, PH.locSecond, lot)).toHaveLength(2);
  });

  it('a restriction takes the lot out of usable stock at once; it is cleared by ANOTHER pharmacist with the current generation', async () => {
    const b = setup(PHARM_A);
    const lot = await registerLot(b);
    ok(await receive(b, lot, PH.locSecond, PH.unitBase, '3'));
    const row = await rowOf(b, PH.locSecond, lot);
    expect(row.safetyGeneration).toBe(0);
    const restrictionId = ok(await api(b, PHARM_A).run({ kind: 'restrictBatch', batchId: lot, locationId: PH.locSecond, reason: 'QUARANTINE', evidenceReference: 'SYN-EVIDENCE-1', safetyGeneration: 0 }, phKey()), 'restrict').id;
    const restricted = await rowOf(b, PH.locSecond, lot);
    expect(restricted).toMatchObject({ classification: 'QUARANTINED', safetyGeneration: 1, availableQuantity: '0.000000', physicalQuantity: '3.000000' });
    expect(isUsable(restricted)).toBe(false);
    // A stale generation is refused locally before sending.
    b.calls.length = 0;
    expect(code(await api(b, PHARM_B).run({ kind: 'clearRestriction', batchId: lot, locationId: PH.locSecond, restrictionId, clearanceReference: 'SYN-CLEARANCE-1', safetyGeneration: 0 }, phKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
    expect(code(await api(b, PHARM_A).run({ kind: 'clearRestriction', batchId: lot, locationId: PH.locSecond, restrictionId, clearanceReference: 'SYN-CLEARANCE-1', safetyGeneration: 1 }, phKey()))).toBe('PERMISSION_DENIED');
    ok(await api(b, PHARM_B).run({ kind: 'clearRestriction', batchId: lot, locationId: PH.locSecond, restrictionId, clearanceReference: 'SYN-CLEARANCE-1', safetyGeneration: 1 }, phKey()), 'clear');
    expect(await rowOf(b, PH.locSecond, lot)).toMatchObject({ classification: 'ELIGIBLE', safetyGeneration: 2, availableQuantity: '3.000000' });
    const list = (await collectAllPages(api(b, PHARM_A).restrictionsPage(lot), { getKey: (x) => x.restrictionId, signal: signal(), limit: 99 })).items;
    expect(list).toHaveLength(1);
    expect(list[0].clearedAt).not.toBeNull();
    // "Already cleared" is probed by the independent pharmacist: for the recorder (PHARM_A) the separation refusal (403, asserted
    // above) and the state refusal both apply, and the narrative (pharmacy-coordination.md, cleared_by_staff_id <> recorded_by_staff_id)
    // does not order them. With PHARM_B only the state refusal applies, so the 409 is attributable to the cleared restriction.
    expect(code(await api(b, PHARM_B).send({ kind: 'clearRestriction', batchId: lot, locationId: PH.locSecond, restrictionId, clearanceReference: 'SYN-CLEARANCE-2', safetyGeneration: 2 }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- Q

describe('Q — quarantined, recalled, expired or restricted stock is never reserved or usable', () => {
  it('a shortfall with allowPartial=false reserves nothing; allowPartial reserves only ELIGIBLE lots by FEFO; a quarantine location is never reserved', async () => {
    const b = setup();
    const { requestId, itemId } = await phRequestTo(b, 'ACCEPTED', { line: lineA('15') });
    const reserve = (locationId: string, allowPartial: boolean) => attempt(b, PHARM_A, requestId, (version) => ({ kind: 'reserveStock', requestId, version, itemId, locationId, allowPartial }));
    // Eligible at the main location: 4 (early) + 10 (late) = 14 < 15 (recalled 7 and expired 3 never count).
    expect(code(await reserve(PH.locMain, false))).toBe('BUSINESS_STATE_CONFLICT');
    expect(await allocationsOf(b, itemId)).toEqual([]);
    expect((await readItem(b, requestId, itemId)).allocationStatus).toBe('UNALLOCATED');
    expect(code(await reserve(PH.locQuarantine, true))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await reserve(PH.locDept2, true))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await reserve(PH.locMain, true), 'partial');
    const allocations = await allocationsOf(b, itemId);
    expect(allocations.map((a) => [a.batchId, a.quantity])).toEqual([
      [PH.batchEarly, '4.000000'],
      [PH.batchLate, '10.000000'],
    ]);
    const item = await readItem(b, requestId, itemId);
    expect(item).toMatchObject({ allocationStatus: 'PARTIAL', reservedQuantity: '14.000000' });
    // A partial reservation is not prepared.
    expect(prepareOffered(perms(PHARM_A), await readRequest(b, requestId), item)).toBe(false);
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'prepareItem', requestId, version, itemId, reservationIds: allocations.map((a) => a.reservationId), quantity: item.baseQuantity })))).toBe('BUSINESS_STATE_CONFLICT');
    // Nothing more is eligible.
    expect(code(await reserve(PH.locMain, true))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('a restriction after reservation makes the reservation REVIEW_REQUIRED: the item needs attention, preparation is withheld and refused', async () => {
    const b = setup();
    const { requestId, itemId } = await phRequestTo(b, 'RESERVED');
    const late = await rowOf(b, PH.locMain, PH.batchLate);
    ok(await api(b, PHARM_B).run({ kind: 'restrictBatch', batchId: PH.batchLate, locationId: PH.locMain, reason: 'QUALITY', evidenceReference: 'SYN-EVIDENCE-2', safetyGeneration: late.safetyGeneration }, phKey()), 'restrict');
    expect((await rowOf(b, PH.locMain, PH.batchLate)).classification).toBe('RESTRICTED');
    const allocations = await allocationsOf(b, itemId);
    expect(allocations.map((a) => [a.lotCode, a.status])).toEqual([
      ['SYN-LOT-EARLY', 'ACTIVE'],
      ['SYN-LOT-LATE', 'REVIEW_REQUIRED'],
    ]);
    const item = await readItem(b, requestId, itemId);
    expect(item.allocationStatus).toBe('ATTENTION_REQUIRED');
    expect(reservationsToPrepare(allocations)).toBeNull();
    const r = await readRequest(b, requestId);
    expect(prepareOffered(perms(PHARM_A), r, item)).toBe(false);
    expect(itemCommands(perms(PHARM_A), r, item)).toContain('release');
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'prepareItem', requestId, version, itemId, reservationIds: allocations.map((a) => a.reservationId), quantity: item.baseQuantity })))).toBe('BUSINESS_STATE_CONFLICT');
    // Release; the restricted lot is not reserved again (only 4 eligible remain for 5).
    await requestStep(b, PHARM_A, requestId, (x) => ({ kind: 'releaseStock', requestId, version: x.version, itemId }));
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'reserveStock', requestId, version, itemId, locationId: PH.locMain, allowPartial: false })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('a recall after verification refuses the issue: the verified preparation is no longer issuable', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'VERIFIED');
    const early = await rowOf(b, PH.locMain, PH.batchEarly);
    ok(await api(b, PHARM_A).run({ kind: 'restrictBatch', batchId: PH.batchEarly, locationId: PH.locMain, reason: 'RECALL', evidenceReference: 'SYN-EVIDENCE-3', safetyGeneration: early.safetyGeneration }, phKey()));
    expect((await rowOf(b, PH.locMain, PH.batchEarly)).classification).toBe('RECALLED');
    expect(code(await attempt(b, PHARM_B, flow.requestId, (version) => ({ kind: 'issueItem', requestId: flow.requestId, version, preparationId: flow.preparationId!, receiverStaffId: PH.nurseA })))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await readItem(b, flow.requestId, flow.itemId)).handoverId).toBeNull();
  });
});

// ---------------------------------------------------------------- X

describe('X — exact decimals: no binary floating point touches a quantity', () => {
  it('a quantity beyond 2^53 with six fractional digits is stored and returned exactly', async () => {
    const b = setup(PHARM_A);
    const big = '9007199254740993.000001';
    // Binary floating point cannot represent it (the client never converts it).
    expect(String(Number(big))).not.toBe('9007199254740993.000001');
    const lot = await registerLot(b);
    ok(await receive(b, lot, PH.locSecond, PH.unitBase, big), 'receive');
    expect(await rowOf(b, PH.locSecond, lot)).toMatchObject({ physicalQuantity: big, availableQuantity: big, eligibleQuantity: big });
    expect((await ledgerAt(b, PH.locSecond, lot)).map((e) => [e.inputQuantity, e.signedQuantity])).toEqual([[big, big]]);
    ok(await receive(b, lot, PH.locSecond, PH.unitBase, '0.000001'));
    expect((await rowOf(b, PH.locSecond, lot)).physicalQuantity).toBe('9007199254740993.000002');
  });

  it('0.1 + 0.2 is 0.300000; a package of 3 is 30 base units; fractional packages and foreign units are refused', async () => {
    const b = setup(PHARM_A);
    const lot = await registerLot(b);
    ok(await receive(b, lot, PH.locSecond, PH.unitBase, '0.1'));
    ok(await receive(b, lot, PH.locSecond, PH.unitBase, '0.2'));
    expect((await rowOf(b, PH.locSecond, lot)).physicalQuantity).toBe('0.300000');
    const packs = await registerLot(b);
    ok(await receive(b, packs, PH.locSecond, PH.unitPack, '3'));
    expect((await ledgerAt(b, PH.locSecond, packs)).map((e) => [e.inputUnitId, e.inputQuantity, e.signedQuantity])).toEqual([[PH.unitPack, '3.000000', '30.000000']]);
    // SYN_PACK has 0 decimal places: 1.5 packages is a 400; a unit that is no conversion of the revision is a 409; zero is a 400.
    expect(code(await receive(b, packs, PH.locSecond, PH.unitPack, '1.5'))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await receive(b, packs, PH.locSecond, PH.unitWhole, '1'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await receive(b, packs, PH.locSecond, PH.unitBase, '0'))).toBe('REQUEST_VALIDATION_FAILED');
    // Seven fractional digits are outside the published decimal pattern (refused before any handler).
    const reply = b.route({ method: 'POST', path: `${OPERATIONS.receiveStockPharmacy.path.replace('{batchId}', packs)}`, query: new URLSearchParams(), headers: { 'X-Hospital-Id': PH.h1, 'Idempotency-Key': phKey() }, body: { locationId: PH.locSecond, unitId: PH.unitBase, quantity: '0.0000001' } });
    expect(reply === 'network' ? 0 : reply.status).toBe(400);
  });

  it('FEFO splits an exact quantity across lots without rounding', async () => {
    const b = setup();
    const { itemId } = await phRequestTo(b, 'RESERVED', { line: lineA('4.000001') });
    expect((await allocationsOf(b, itemId)).map((a) => [a.lotCode, a.quantity])).toEqual([
      ['SYN-LOT-EARLY', '4.000000'],
      ['SYN-LOT-LATE', '0.000001'],
    ]);
    expect((await rowOf(b, PH.locMain, PH.batchLate)).availableQuantity).toBe('9.999999');
  });
});

// ---------------------------------------------------------------- V

describe('V — independent verification', () => {
  it('the preparer is refused (403) and never offered; a rejection needs a reason and returns the item; a rejected preparation is never issued', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'PREPARED');
    const { requestId, itemId } = flow;
    const preparationId = flow.preparationId!;
    const [prep] = await preparationsOf(b, itemId);
    expect(prep).toMatchObject({ preparationId, preparedByStaffId: PH.pharmA, approved: null, quantity: '5.000000', revision: 1 });
    const r = await readRequest(b, requestId);
    expect(verifyOffered(perms(PHARM_A), r, prep, new Set([preparationId]))).toBe(false);
    expect(verifyOffered(perms(PHARM_B), r, prep, new Set())).toBe(true);
    expect(verifyOffered(perms(DOCTOR), r, prep, new Set())).toBe(false);
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'verifyPreparation', requestId, version, preparationId, approve: true })))).toBe('PERMISSION_DENIED');
    // Release is refused while the preparation awaits verification.
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'releaseStock', requestId, version, itemId })))).toBe('BUSINESS_STATE_CONFLICT');
    // A rejection without a reason is a 400.
    expect(code(await raw(b, PHARM_B, 'verifyPreparationPharmacy', { pathParams: { preparationId }, body: { approved: false, version: r.version } }))).toBe('REQUEST_VALIDATION_FAILED');
    await requestStep(b, PHARM_B, requestId, (x) => ({ kind: 'verifyPreparation', requestId, version: x.version, preparationId, approve: false, reason: 'ALLOCATION_REVIEW' }));
    expect(await readItem(b, requestId, itemId)).toMatchObject({ taskStatus: 'IN_PROGRESS', verified: false, preparationId });
    expect(code(await attempt(b, PHARM_B, requestId, (version) => ({ kind: 'issueItem', requestId, version, preparationId, receiverStaffId: PH.nurseA })))).toBe('BUSINESS_STATE_CONFLICT');
    // A new preparation on the same reservations; B approves it; it is issued.
    const ids = (await allocationsOf(b, itemId)).map((a) => a.reservationId);
    const second = await requestStep(b, PHARM_A, requestId, (x) => ({ kind: 'prepareItem', requestId, version: x.version, itemId, reservationIds: ids, quantity: '5.000000' }));
    expect((await preparationsOf(b, itemId)).map((x) => [x.revision, x.approved, x.rejectionReason])).toEqual([
      [1, false, 'ALLOCATION_REVIEW'],
      [2, null, null],
    ]);
    // The preparation names the exact live reservations and the full quantity.
    await requestStep(b, PHARM_B, requestId, (x) => ({ kind: 'verifyPreparation', requestId, version: x.version, preparationId: second, approve: true }));
    expect(code(await attempt(b, PHARM_B, requestId, (version) => ({ kind: 'issueItem', requestId, version, preparationId, receiverStaffId: PH.nurseA })))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await attempt(b, PHARM_B, requestId, (version) => ({ kind: 'issueItem', requestId, version, preparationId: second, receiverStaffId: PH.nurseA })), 'issue');
  });

  it('a preparation must name exactly the live reservations and the full quantity', async () => {
    const b = setup();
    const { requestId, itemId } = await phRequestTo(b, 'RESERVED');
    const ids = (await allocationsOf(b, itemId)).map((a) => a.reservationId);
    const prepare = (reservationIds: readonly string[], quantity: string) => attempt(b, PHARM_A, requestId, (version) => ({ kind: 'prepareItem', requestId, version, itemId, reservationIds, quantity }));
    expect(code(await prepare([ids[0]], '5'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await prepare(ids, '4.999999'))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await prepare([ids[0], ids[0]], '5'))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await prepare(ids, '5'));
  });
});

// ---------------------------------------------------------------- H

describe('H — issue is not receipt, and neither is administration', () => {
  it('the receiver is named from the Care team; only the named receiver records the receipt; acceptance states the issued quantity; a discrepancy is recorded with its reason', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'VERIFIED');
    const { requestId } = flow;
    const preparationId = flow.preparationId!;
    expect(code(await attempt(b, PHARM_B, requestId, (version) => ({ kind: 'issueItem', requestId, version, preparationId, receiverStaffId: PH.doctorOff })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(b, NURSE, requestId, (version) => ({ kind: 'issueItem', requestId, version, preparationId, receiverStaffId: PH.nurseA })))).toBe('PERMISSION_DENIED');
    const handoverId = ok(await attempt(b, PHARM_B, requestId, (version) => ({ kind: 'issueItem', requestId, version, preparationId, receiverStaffId: PH.nurseA })), 'issue').id;
    expect(code(await attempt(b, PHARM_B, requestId, (version) => ({ kind: 'issueItem', requestId, version, preparationId, receiverStaffId: PH.nurseA })))).toBe('BUSINESS_STATE_CONFLICT');
    // Doctor A is in the Care team but is not the named receiver.
    expect(code(await attempt(b, DOCTOR, requestId, (version) => ({ kind: 'confirmHandover', requestId, version, handoverId, accepted: true, quantity: '5.000000' })))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(b, NURSE, requestId, (version) => ({ kind: 'confirmHandover', requestId, version, handoverId, accepted: true, quantity: '4' })))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await attempt(b, NURSE, requestId, (version) => ({ kind: 'confirmHandover', requestId, version, handoverId, accepted: false, quantity: '5.000001', discrepancy: 'QUANTITY' })))).toBe('REQUEST_VALIDATION_FAILED');
    const ledgerBefore = b.pharmacy.ledger().length;
    ok(await attempt(b, NURSE, requestId, (version) => ({ kind: 'confirmHandover', requestId, version, handoverId, accepted: false, quantity: '4', discrepancy: 'QUANTITY' })), 'discrepancy');
    // The receipt records custody only: no ledger movement, no administration.
    expect(b.pharmacy.ledger()).toHaveLength(ledgerBefore);
    const h = ok(await api(b, NURSE).handover(handoverId));
    expect(h).toMatchObject({ accepted: false, receivedQuantity: '4.000000', receivedByStaffId: PH.nurseA, issuedQuantity: '5.000000' });
    expect((await linesOf(b, handoverId, NURSE)).map((l) => [l.receiptStatus, l.discrepancy])).toEqual([
      ['DISCREPANCY', 'QUANTITY'],
      ['DISCREPANCY', 'QUANTITY'],
    ]);
    expect((await readItem(b, requestId, flow.itemId, NURSE)).custodyStatus).toBe('DISCREPANCY');
    expect(code(await attempt(b, NURSE, requestId, (version) => ({ kind: 'confirmHandover', requestId, version, handoverId, accepted: true, quantity: '5.000000' })))).toBe('BUSINESS_STATE_CONFLICT');
    // A recorded discrepancy is a recorded receipt: the request closes.
    await requestStep(b, PHARM_A, requestId, (r) => ({ kind: 'closeRequest', requestId, version: r.version }));
    // Administration is not part of the contract: no operation, path or field names it.
    expect(PHARMACY_OPERATION_IDS.filter((op) => /administ/i.test(op) || /administ/i.test(OPERATIONS[op].path))).toEqual([]);
  });

  it('closure is refused while an issued item awaits its receipt', async () => {
    const b = setup();
    const { requestId } = await phRequestTo(b, 'ISSUED');
    expect(code(await attempt(b, PHARM_A, requestId, (version) => ({ kind: 'closeRequest', requestId, version })))).toBe('BUSINESS_STATE_CONFLICT');
    // The item id is read before the attempt: the action builder is synchronous.
    const itemId = ok(await api(b, DOCTOR).items(requestId))[0].itemId;
    expect(code(await attempt(b, DOCTOR, requestId, (version) => ({ kind: 'cancelItem', requestId, version, itemId, reason: 'ORDERING_REVIEW' })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- R

describe('R — idempotency, expected versions, unknown outcome', () => {
  it('the same key and body replays the stored result; the same key with another body is an idempotency conflict', async () => {
    const b = setup();
    const doctor = api(b, DOCTOR);
    const key = phKey();
    const action: PharmacyAction = { kind: 'createRequest', draft: { patientId: PH.patient1, encounterId: PH.encounter1, sourceDepartmentId: PH.wardA, departmentId: PH.pharmDept, priority: 'NORMAL', items: [lineA('2')] } };
    const first = ok(await doctor.send(action, key)).id;
    expect(ok(await doctor.send(action, key)).id).toBe(first);
    const mine = (await collectAllPages(doctor.requestsPage({ departmentId: null, encounterId: PH.encounter1 }), { getKey: (r) => r.requestId, signal: signal(), limit: 99 })).items;
    expect(mine.map((r) => r.requestId)).toEqual([first]);
    expect(code(await doctor.send({ ...action, draft: { ...action.draft, priority: 'HIGH' } }, key))).toBe('IDEMPOTENCY_CONFLICT');
    b.calls.length = 0;
    expect(code(await raw(b, DOCTOR, 'createRequestPharmacy', { body: action.draft, idempotencyKey: 'not-a-uuid' }))).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(posts(b)).toEqual([]);
  });

  it('a stale version is refused by the server (409) and, for consequential acts, locally before sending; never resubmitted', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'PREPARED');
    const { requestId } = flow;
    const stale = await readRequest(b, requestId);
    await requestStep(b, PHARM_B, requestId, (r) => ({ kind: 'verifyPreparation', requestId, version: r.version, preparationId: flow.preparationId!, approve: true }));
    const issuer = api(b, PHARM_B);
    b.calls.length = 0;
    const issue: PharmacyAction = { kind: 'issueItem', requestId, version: stale.version, preparationId: flow.preparationId!, receiverStaffId: PH.nurseA };
    const local = await issuer.run(issue, phKey());
    expect(code(local)).toBe('EXPECTED_VERSION_CONFLICT');
    expect(local.ok ? true : local.outcomeUnknown).toBe(false);
    expect(posts(b)).toEqual([]);
    // The re-read is the only request; the act is not resubmitted with the new version.
    expect(b.calls.map((c) => c.method)).toEqual(['GET']);
    expect((await readItem(b, requestId, flow.itemId)).handoverId).toBeNull();
    // A non-consequential command is sent and refused by the server.
    const other = await createPhRequest(b);
    const [otherItem] = ok(await api(b, DOCTOR).items(other));
    await requestStep(b, PHARM_A, other, (r) => ({ kind: 'reviewItem', requestId: other, version: r.version, itemId: otherItem.itemId, decision: 'APPROVED' }));
    b.calls.length = 0;
    expect(code(await api(b, PHARM_A).run({ kind: 'assignItem', requestId: other, version: 0, itemId: otherItem.itemId, staffId: PH.pharmA, replaceActive: false }, phKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toHaveLength(1);
    // With the fresh version the same act is applied.
    const fresh = await readRequest(b, requestId);
    ok(await issuer.run({ ...issue, version: fresh.version }, phKey()));
    expect((await readItem(b, requestId, flow.itemId)).handoverId).not.toBeNull();
  });

  it('a lost issue response is an unknown outcome; reading reconciles it; the same key replays the same handover without a second ledger debit', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'VERIFIED');
    const { requestId } = flow;
    const r = await readRequest(b, requestId, PHARM_B);
    const issuer = api(b, PHARM_B);
    const key = phKey();
    const act: PharmacyAction = { kind: 'issueItem', requestId, version: r.version, preparationId: flow.preparationId!, receiverStaffId: PH.nurseA };
    b.loseResponse((c) => c.method === 'POST' && c.path.endsWith('/issue'));
    const lost = await issuer.run(act, key);
    expect(lost.ok).toBe(false);
    expect(lost.ok ? false : lost.outcomeUnknown).toBe(true);
    // Reading reconciles: the item was issued once.
    const item = await readItem(b, requestId, flow.itemId);
    expect(item.handoverId).not.toBeNull();
    expect((await readRequest(b, requestId)).version).toBe(r.version + 1);
    const issues = () => b.pharmacy.ledger().filter((e) => e.kind === 'ISSUE');
    expect(issues()).toHaveLength(2);
    const replay = ok(await issuer.send(act, key), 'replay');
    expect(replay.id).toBe(item.handoverId);
    expect(issues()).toHaveLength(2);
    expect((await readRequest(b, requestId)).version).toBe(r.version + 1);
    // A new key with the old version is a local conflict: nothing is sent.
    b.calls.length = 0;
    expect(code(await issuer.run(act, phKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(b)).toEqual([]);
  });
});

// ---------------------------------------------------------------- I

describe('I — hospital isolation and context visibility', () => {
  it('another hospital finds nothing of this one; a member of one hospital is denied in the other', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'ISSUED');
    const h2Doctor = pharmacyApiAs(b, DOCTOR_H2, PH.h2);
    const h2Request = ok(await h2Doctor.send({ kind: 'createRequest', draft: { patientId: PH.patientH2, encounterId: PH.encounterH2, sourceDepartmentId: PH.wardH2, departmentId: PH.pharmDeptH2, priority: 'NORMAL', items: [{ productId: PH.productH2, unitId: PH.unitH2, quantity: '1' }] } }, phKey())).id;
    const h2Pharm = pharmacyApiAs(b, PHARM_H2, PH.h2);
    const listed = (await collectAllPages(h2Pharm.requestsPage({ departmentId: null, encounterId: null }), { getKey: (r) => r.requestId, signal: signal(), limit: 99 })).items.map((r) => r.requestId);
    expect(listed).toEqual([h2Request]);
    expect(code(await h2Pharm.request(flow.requestId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Pharm.items(flow.requestId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Pharm.handover(flow.handoverId!))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2Pharm.revision(PH.revA))).toBe('RESOURCE_NOT_FOUND');
    expect(ok(await h2Pharm.units()).map((u) => u.unitId)).toEqual([PH.unitH2]);
    await expect(h2Pharm.availabilityPage(PH.locMain)({ cursor: null, limit: 20 })).rejects.toBeInstanceOf(ApiPageError);
    expect((await h2Pharm.availabilityPage(PH.locH2)({ cursor: null, limit: 20 })).items.map((s) => s.lotCode)).toEqual(['SYN-LOT-H2']);
    // An h1 product is not orderable in h2.
    expect(code(await h2Doctor.send({ kind: 'createRequest', draft: { patientId: PH.patientH2, encounterId: PH.encounterH2, sourceDepartmentId: PH.wardH2, departmentId: PH.pharmDeptH2, priority: 'NORMAL', items: [lineA('1')] } }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await pharmacyApiAs(b, DOCTOR_H2, PH.h1).request(flow.requestId))).toBe('HOSPITAL_ACCESS_DENIED');
    expect(code(await pharmacyApiAs(b, DOCTOR, PH.h2).request(h2Request))).toBe('HOSPITAL_ACCESS_DENIED');
  });

  it('a request is visible in its Care or its Pharmacy context only; inventory is visible to the pharmacists of the department only', async () => {
    const b = setup();
    const flow = await phRequestTo(b, 'ISSUED');
    expect(code(await api(b, DOCTOR_OFF).request(flow.requestId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await api(b, PHARM_OTHER).request(flow.requestId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await api(b, PHARM_OTHER).handover(flow.handoverId!))).toBe('RESOURCE_NOT_FOUND');
    expect((await readRequest(b, flow.requestId, NURSE)).requestId).toBe(flow.requestId);
    expect((await readRequest(b, flow.requestId, PHARM_B)).requestId).toBe(flow.requestId);
    const offList = (await collectAllPages(api(b, DOCTOR_OFF).requestsPage({ departmentId: null, encounterId: null }), { getKey: (r) => r.requestId, signal: signal(), limit: 99 })).items;
    expect(offList).toEqual([]);
    expect(code(await raw(b, PHARM_OTHER, 'readPharmacyHistory', { pathParams: { requestId: flow.requestId } }))).toBe('RESOURCE_NOT_FOUND');
    await expect(api(b, PHARM_OTHER).availabilityPage(PH.locMain)({ cursor: null, limit: 20 })).rejects.toBeInstanceOf(ApiPageError);
    await expect(api(b, PHARM_OTHER).ledgerPage(PH.locMain)({ cursor: null, limit: 20 })).rejects.toBeInstanceOf(ApiPageError);
    // A doctor outside the Care team does not create a request for the encounter.
    expect(code(await api(b, DOCTOR_OFF).send({ kind: 'createRequest', draft: { patientId: PH.patient1, encounterId: PH.encounter1, sourceDepartmentId: PH.wardA, departmentId: PH.pharmDept, priority: 'NORMAL', items: [lineA()] } }, phKey()))).toBe('PERMISSION_DENIED');
    // A patient / encounter mismatch is refused.
    expect(code(await api(b, DOCTOR).send({ kind: 'createRequest', draft: { patientId: PH.patient2, encounterId: PH.encounter1, sourceDepartmentId: PH.wardA, departmentId: PH.pharmDept, priority: 'NORMAL', items: [lineA()] } }, phKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // The native transfer checks authorization in both stock departments before changing the ledger.
    const stockMove = { kind: 'transferStock', batchId: PH.batchEarly, sourceLocationId: PH.locMain, destinationLocationId: PH.locDept2, unitId: PH.unitBase, quantity: '1', reference: null } as const;
    const ledger = b.pharmacy.ledger().length;
    for (const actor of [PHARM_A, PHARM_OTHER]) {
      expect(code(await api(b, actor).send(stockMove, phKey()))).toBe('PERMISSION_DENIED');
    }
    expect(b.pharmacy.ledger()).toHaveLength(ledger);
    // A pharmacist of another department does not act on the request.
    expect(code(await attempt(b, PHARM_OTHER, flow.requestId, (version) => ({ kind: 'closeRequest', requestId: flow.requestId, version }), PHARM_A))).toBe('RESOURCE_NOT_FOUND');
  });
});

// ---------------------------------------------------------------- L

const ALL_CODES = [...new Set([...PH_CODES.doctor, ...PH_CODES.pharmacist, ...PH_CODES.hospitalAdmin])];
const X = PH.patient2;

/** A request-shaped call for every operation (authorization is checked before any business rule). */
function probe(op: OperationId): { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string> } {
  const v = { version: 1 };
  const q = { locationId: PH.locMain, unitId: PH.unitBase, quantity: '1' };
  const bodies: Partial<Record<OperationId, unknown>> = {
    configureUnitPharmacy: { code: 'SYN_PROBE', label: 'Synthetic probe', decimalPlaces: 0 },
    configureProductPharmacy: { code: 'SYN_PROBE', baseUnitId: PH.unitBase, active: true, version: 0 },
    publishProductPharmacy: { displayName: 'Synthetic probe', formCode: 'SYN_FORM', strengthLabel: 'SYN', sourceCode: 'SYN', specializationId: PH.specA, conversions: [], version: 99 },
    configureLocationPharmacy: { code: 'SYN_PROBE', label: 'Synthetic probe', kind: 'ORDINARY', active: true, version: 0 },
    registerBatchPharmacy: { revisionId: PH.revA, lotCode: 'SYN-LOT-PROBE' },
    receiveStockPharmacy: q,
    transferStockPharmacy: { sourceLocationId: PH.locMain, destinationLocationId: PH.locSecond, unitId: PH.unitBase, quantity: '1' },
    recordDisposalPharmacy: { ...q, reference: 'SYN-PROBE' },
    recordCountPharmacy: { locationId: PH.locMain, quantity: '1', reason: 'COUNT_VARIANCE', balanceVersion: 99 },
    approveCountPharmacy: { balanceVersion: 99 },
    restrictBatchPharmacy: { reason: 'QUALITY', evidenceReference: 'SYN-PROBE', safetyGeneration: 99 },
    clearRestrictionPharmacy: { clearanceReference: 'SYN-PROBE', safetyGeneration: 99 },
    createRequestPharmacy: { patientId: PH.patient1, encounterId: PH.encounter1, sourceDepartmentId: PH.wardA, departmentId: PH.pharmDept, items: [{ productId: PH.productA, unitId: PH.unitBase, quantity: '1' }], priority: 'NORMAL' },
    reviewItemPharmacy: { ...v, decision: 'APPROVED' },
    correctItemPharmacy: { ...v, unitId: PH.unitBase, quantity: '1' },
    cancelItemPharmacy: { ...v, reason: 'ORDERING_REVIEW' },
    addDependencyPharmacy: { ...v, predecessorId: X, rule: 'FINISH_TO_START' },
    assignItemPharmacy: { ...v, staffId: PH.pharmA, replaceActive: false },
    respondAssignmentPharmacy: { ...v, accepted: true },
    reserveStockPharmacy: { ...v, locationId: PH.locMain, allowPartial: false },
    prepareItemPharmacy: { ...v, reservationIds: [X], quantity: '1' },
    verifyPreparationPharmacy: { ...v, approved: true },
    issueItemPharmacy: { ...v, receiverStaffId: PH.nurseA },
    confirmHandoverPharmacy: { ...v, accepted: true, quantity: '1' },
    recordReturnPharmacy: { productId: PH.productA, batchId: PH.batchEarly, quarantineLocationId: PH.locQuarantine, unitId: PH.unitBase, quantity: '1', condition: 'UNRESOLVED', reference: 'SYN-PROBE' },
  };
  const params: Record<string, string> = { departmentId: PH.pharmDept, revisionId: PH.revA, productId: PH.productA, batchId: PH.batchEarly, locationId: PH.locMain };
  const m = OPERATIONS[op];
  const pathParams: Record<string, string> = {};
  for (const name of m.pathParams as readonly string[]) pathParams[name] = params[name] ?? X;
  return {
    ...(Object.keys(pathParams).length > 0 ? { pathParams } : {}),
    ...(m.hasRequestBody ? { body: bodies[op] ?? v } : {}),
  };
}

describe('L — authorization: 403 for every missing code; presentation agrees with the server', () => {
  const cases = PHARMACY_OPERATION_IDS.flatMap((op) => {
    const auth = OPERATIONS[op].authorization;
    const reqs = auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { mode: 'ALL' | 'ANY'; codes: readonly string[] }[]) : [];
    return reqs.flatMap((req) => (req.mode === 'ALL' ? req.codes.map((c) => [op, [c]] as const) : [[op, req.codes] as const]));
  });

  it('covers all 45 operations: 43 with one ALL code, the correction with two, the location read with one ANY pair', () => {
    expect(PHARMACY_OPERATION_IDS).toHaveLength(45);
    expect(cases).toHaveLength(46);
    expect(new Set(cases.map(([op]) => op)).size).toBe(45);
    expect(cases.filter(([op]) => op === 'correctItemPharmacy').map(([, c]) => c)).toEqual([['pharmacy.request.create'], ['pharmacy.request.cancel']]);
    expect(cases.filter(([op]) => op === 'readPharmacyLocations')).toEqual([['readPharmacyLocations', ['pharmacy.inventory.read', 'pharmacy.stock.location.manage']]]);
  });

  it.each(cases)('%s without %j is refused with 403 and never offered', async (op, missing) => {
    const backend = setup();
    const actor: ServiceActor = { name: `missing-${missing.join('+')}`, codes: { [PH.h1]: ALL_CODES.filter((c) => !missing.includes(c)) }, staffId: PH.pharmA };
    expect(canOp(perms(actor), op)).toBe(false);
    expect(canPresentOperation(perms(actor), op)).toBe(false);
    expect(missingCodes(perms(actor), op).length).toBeGreaterThan(0);
    const r = await raw(backend, actor, op, probe(op));
    expect(r.ok ? 200 : r.status).toBe(403);
    expect(code(r)).toBe('PERMISSION_DENIED');
  });

  // A presented operation may still be refused by the server's CONTEXT rules (Care team, pharmacy department,
  // offered pharmacist, independent verifier, named receiver): presentation decides visibility only. The strict
  // direction is checked: never presented ⇒ always 403.
  it.each(Object.entries(PH_ACTORS))('every operation the client does not present to %s is refused with 403 by the server', async (_, actor) => {
    const backend = setup(actor);
    backend.setActor(actor);
    for (const op of PHARMACY_OPERATION_IDS) {
      const hospitalId = Object.keys(actor.codes)[0];
      const m = OPERATIONS[op];
      const p = probe(op);
      const path = m.path.replace(/\{(\w+)\}/g, (_x, name: string) => p.pathParams![name]);
      const reply = backend.route({ method: m.method, path, query: new URLSearchParams(), headers: { 'X-Hospital-Id': hospitalId, ...(m.idempotencyKey ? { 'Idempotency-Key': phKey() } : {}) }, body: p.body });
      const st = reply === 'network' ? 0 : reply.status;
      if (!canPresentOperation(perms(actor, hospitalId), op)) expect({ op, status: st }).toEqual({ op, status: 403 });
      else expect({ op, hospitalDenied: reply !== 'network' && JSON.stringify(reply.body).includes('HOSPITAL_ACCESS_DENIED') }).toEqual({ op, hospitalDenied: false });
    }
  });

  it('perspectives and screens follow from codes', () => {
    expect(pharmacyPerspectives(perms(DOCTOR))).toEqual(['catalogReader', 'requestReader', 'orderer', 'canceller', 'handoverReceiver', 'historyReader']);
    expect(pharmacyPerspectives(perms(NURSE))).toEqual(['catalogReader', 'requestReader', 'handoverReceiver', 'historyReader']);
    expect(pharmacyPerspectives(perms(PHARM_A))).toEqual([
      'catalogReader',
      'inventoryReader',
      'batchRegistrar',
      'stockReceiver',
      'stockTransferrer',
      'disposer',
      'restrictor',
      'restrictionClearer',
      'counter',
      'adjuster',
      'requestReader',
      'reviewer',
      'coordinator',
      'assignee',
      'reserver',
      'releaser',
      'preparer',
      'verifier',
      'issuer',
      'returnRecorder',
      'closer',
      'historyReader',
    ]);
    expect(pharmacyPerspectives(perms(ADMIN))).toEqual(['catalogReader', 'catalogManager', 'locationManager']);
    expect(pharmacyPerspectives(perms(PH_ACTORS.departmentAdmin))).toEqual(['catalogReader', 'locationManager']);
    expect(pharmacyPerspectives(perms(PH_ACTORS.none))).toEqual([]);
    expect(pharmacyScreens(perms(DOCTOR))).toMatchObject({ requests: true, request: true, create: true, item: true, preparation: true, handover: true, stock: false, location: false, lot: false, catalogAdmin: false });
    expect(pharmacyScreens(perms(PHARM_A))).toMatchObject({ requests: true, create: false, stock: true, location: true, lot: true, catalogAdmin: false });
    expect(pharmacyScreens(perms(ADMIN))).toMatchObject({ requests: false, request: false, catalog: true, catalogAdmin: true, revision: true, stock: true, location: false });
    expect(canOpenPharmacyHome(perms(NURSE))).toBe(true);
    expect(canOpenPharmacyHome(perms(ADMIN))).toBe(true);
    expect(canOpenPharmacyHome(perms(PH_ACTORS.none))).toBe(false);
    expect(Object.keys(PHARMACY_OPERATIONS)).toHaveLength(45);
  });
});

// ---------------------------------------------------------------- M

describe('M — pagination beyond 100 rows; bounded scans never truncate silently', () => {
  it('collects 231 requests in three pages of at most 99 without truncation, newest first; a cursor is bound to its filters and actor; 100 is beyond the published limit', async () => {
    const b = setup();
    b.pharmacy.bulkRequests(230);
    const created = await createPhRequest(b);
    const pharm = api(b, PHARM_A);
    const filters = { departmentId: PH.pharmDept, encounterId: null } as const;
    const all = await collectAllPages(pharm.requestsPage(filters), { getKey: (r) => r.requestId, signal: signal(), limit: 99 });
    expect(all.truncated).toBe(false);
    expect(all.pages).toBe(3);
    expect(all.items).toHaveLength(231);
    expect(all.items[0].requestId).toBe(created);
    const instants = all.items.map((r) => r.orderedAt);
    expect(instants).toEqual([...instants].sort().reverse());
    // The API caps a requested 100 at the published 99.
    const first = await pharm.requestsPage(filters)({ cursor: null, limit: 100 });
    expect(first.items).toHaveLength(99);
    expect(first.hasMore).toBe(true);
    await expect(pharm.requestsPage({ ...filters, encounterId: PH.encounter1 })({ cursor: first.nextCursor, limit: 99 })).rejects.toBeInstanceOf(ApiPageError);
    await expect(api(b, PHARM_B).requestsPage(filters)({ cursor: first.nextCursor, limit: 99 })).rejects.toBeInstanceOf(ApiPageError);
    expect(b.served.filter((s) => s.op === 'readPharmacyRequests' && s.status === 400)).toHaveLength(2);
    // A raw limit of 100 is refused by the contract.
    expect(code(await raw(b, PHARM_A, 'readPharmacyRequests', { query: { limit: '100' } }))).toBe('REQUEST_VALIDATION_FAILED');
    // Care sees the same 231 (Care team of encounter 1).
    expect((await collectAllPages(api(b, NURSE).requestsPage({ departmentId: null, encounterId: PH.encounter1 }), { getKey: (r) => r.requestId, signal: signal(), limit: 99 })).items).toHaveLength(231);
  });

  it('a lot lookup distinguishes "complete scan, not found" from "scan limit reached"; a stock act on a lot beyond the scan is never sent', async () => {
    const b = setup(PHARM_A);
    b.pharmacy.bulkLots(1000);
    const pharm = api(b, PHARM_A);
    const firstBulk = fixedId('pharmacy', 'b31000');
    const lastBulk = fixedId('pharmacy', 'b31999');
    b.calls.length = 0;
    expect(ok(await pharm.lotLookup(PH.locSecond, firstBulk))).toMatchObject({ row: { batchId: firstBulk, classification: 'ELIGIBLE' }, scanLimitReached: false });
    expect(b.calls).toHaveLength(1);
    b.calls.length = 0;
    expect(ok(await pharm.lotLookup(PH.locSecond, lastBulk))).toEqual({ row: null, scanLimitReached: true });
    expect(b.calls).toHaveLength(10);
    expect(b.calls.every((c) => c.query.get('limit') === '99')).toBe(true);
    // A complete scan of a small location: not found, and no limit reached.
    expect(ok(await pharm.lotLookup(PH.locMain, lastBulk))).toEqual({ row: null, scanLimitReached: false });
    // A restriction on a lot beyond the scan is withheld: an unknown-category failure, nothing sent.
    b.calls.length = 0;
    const r = await pharm.run({ kind: 'restrictBatch', batchId: lastBulk, locationId: PH.locSecond, reason: 'QUALITY', evidenceReference: 'SYN-EVIDENCE-4', safetyGeneration: 0 }, phKey());
    expect(r.ok).toBe(false);
    expect(r.ok ? 0 : r.status).toBeNull();
    expect(posts(b)).toEqual([]);
    // All 1000 rows are reachable by paging (no silent truncation of the location itself).
    expect((await collectAllPages(pharm.availabilityPage(PH.locSecond), { getKey: (s) => s.batchId, signal: signal(), limit: 99, maxPages: 20 })).items).toHaveLength(1000);
  });
});

// ---------------------------------------------------------------- Z

describe('Z — operation coverage', () => {
  it('every one of the 45 Pharmacy operations answered 2xx at least once in these scenarios', () => {
    const succeeded = new Set(backends.flatMap((b) => b.served.filter((s) => s.status >= 200 && s.status < 300).map((s) => s.op)));
    const missing = PHARMACY_OPERATION_IDS.filter((op) => !succeeded.has(op));
    expect(missing).toEqual([]);
  });
});
