/**
 * P16.08-E units: the Pharmacy projections fail closed (an absent nullable
 * field, a quantity outside the exact grammar, a missing version, an
 * impossible date), exact quantities never pass through a binary number,
 * the perspectives and screens come from operation codes only, the
 * presentation keeps the boundaries (only ELIGIBLE stock is usable; server
 * FEFO; independent verification; issue ≠ receipt ≠ administration; no
 * clinical content), the API sends only the published fields with the
 * published page bound (99), re-reads before consequential acts and never
 * truncates a scan silently, every label exists in both languages with the
 * same placeholders and no clinical wording, and the 45 operations are
 * exactly the workspace's and the mapping document's.
 *
 * Synthetic identifiers only (`5e750000-`).
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import { hsEn } from '@/localization/resources/hs.en';
import { hsSq } from '@/localization/resources/hs.sq';
import { workspaceById } from '@/navigation/workspace-catalog';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { PH, PH_CODES } from '@/test-utils/services-backend';

import type { HospitalCall } from '../care/api-helpers';
import { canonicalQuantityInput, displayQuantity, sameQuantity } from '../hospital-services/decimal';
import { canOpenPharmacyHome, PHARMACY_PERSPECTIVES, pharmacyPerspectives, pharmacyScreens } from './pharmacy-access';
import { CONSEQUENTIAL_PHARMACY_ACTIONS, createPharmacyApi, PHARMACY_PAGE_MAX, pharmacyPageValidator, resultFieldOf, REVALIDATED_PHARMACY_ACTIONS, samePharmacyAction, SCAN_PAGES, type PharmacyAction } from './pharmacy-api';
import {
  CLASSIFICATIONS,
  CONVERSION_KINDS,
  COUNT_DISPOSITIONS,
  COUNT_REASONS,
  DEPENDENCY_RULES,
  DISCREPANCIES,
  isLocalDate,
  ITEM_REASONS,
  KNOWN_ALLOCATION_STATUSES,
  KNOWN_CUSTODY_STATUSES,
  KNOWN_RECEIPT_STATUSES,
  KNOWN_REQUEST_STATUSES,
  KNOWN_RESERVATION_STATUSES,
  KNOWN_TASK_STATUSES,
  LOCATION_KINDS,
  MOVEMENT_KINDS,
  PHARMACY_OPERATION_IDS,
  PHARMACY_OPERATIONS,
  PRIORITIES,
  RESTRICTION_REASONS,
  RETURN_CONDITIONS,
  REVIEW_DECISIONS,
  toAllocation,
  toCount,
  toHandover,
  toHandoverLine,
  toItems,
  toLedgerEntry,
  toPreparation,
  toReconciliation,
  toRequest,
  toRestriction,
  toRevision,
  toStockRow,
  toUnit,
  VERIFY_REASONS,
} from './pharmacy-contracts';
import {
  approveOffered,
  availableText,
  classification,
  clearOffered,
  closeOffered,
  confirmOffered,
  custodyStatus,
  eligibleText,
  issueOffered,
  isUsable,
  itemCommands,
  lotCommands,
  phRef,
  prepareOffered,
  quantityText,
  reservationsToPrepare,
  returnOffered,
  taskStatus,
  verifyOffered,
} from './pharmacy-presentation';

const ROOT = path.join(__dirname, '../../..');
const U = (n: string) => `5e750000-0000-4000-8000-${n.padStart(12, '0')}`;
const AT = '2027-05-10T07:00:00.000Z';
const perms = (...codes: readonly string[]) => parseEffectivePermissions(PH.h1, { permissions: [...codes] });
const DOCTOR = perms(...PH_CODES.doctor);
const NURSE = perms(...PH_CODES.nurse);
const PHARMACIST = perms(...PH_CODES.pharmacist);
const ADMIN = perms(...PH_CODES.hospitalAdmin);
const DEPT_ADMIN = perms(...PH_CODES.departmentAdmin);
const NONE = perms();
const t = ((k: string, v?: Record<string, string>) => (v ? `${k}${JSON.stringify(v)}` : k)) as never;
const without = (o: Record<string, unknown>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));

const STOCK = {
  batchId: U('b1'),
  lotCode: 'SYN-LOT-1',
  productId: U('e1'),
  revisionId: U('e2'),
  baseUnitId: U('c1'),
  expiresOn: '2027-06-01',
  classification: 'ELIGIBLE',
  physicalQuantity: '10.000000',
  eligibleQuantity: '10.000000',
  reservedQuantity: '3.000000',
  availableQuantity: '7.000000',
  balanceVersion: 2,
  safetyGeneration: 0,
};
const stock = (over: Record<string, unknown> = {}) => toStockRow({ ...STOCK, ...over })!;
const REQUEST = { requestId: U('1'), patientId: U('2'), encounterId: U('3'), departmentId: U('5'), sourceDepartmentId: U('6'), orderedByStaffId: U('4'), orderedAt: AT, version: 3, status: 'OPEN', priority: 'NORMAL' };
const request = (over: Record<string, unknown> = {}) => toRequest({ ...REQUEST, ...over })!;
const ITEM = {
  itemId: U('11'),
  itemPosition: 1,
  productId: U('e1'),
  revisionId: U('e2'),
  displayName: 'SYN-PRODUCT-A',
  orderedUnitId: U('c1'),
  orderedQuantity: '5.000000',
  baseUnitId: U('c1'),
  baseQuantity: '5.000000',
  reservedQuantity: '0.000000',
  reviewDecision: null,
  taskStatus: 'PENDING',
  allocationStatus: 'UNALLOCATED',
  preparationId: null,
  verified: null,
  handoverId: null,
  custodyStatus: null,
  replacesId: null,
  dispositionReason: null,
};
const item = (over: Record<string, unknown> = {}) => toItems({ items: [{ ...ITEM, ...over }] })!.items[0];
const ALLOCATION = { reservationId: U('21'), batchId: U('b1'), locationId: U('f1'), lotCode: 'SYN-LOT-1', quantity: '5.000000', baseUnitId: U('c1'), status: 'ACTIVE', endReason: null };
const allocation = (over: Record<string, unknown> = {}) => toAllocation({ ...ALLOCATION, ...over })!;
const PREPARATION = { preparationId: U('31'), revision: 1, quantity: '5.000000', preparedByStaffId: U('41'), preparedAt: AT, approved: null, rejectionReason: null, verifiedByStaffId: null, verifiedAt: null };
const HANDOVER = { handoverId: U('51'), preparationId: U('31'), issuedQuantity: '5.000000', issuedByStaffId: U('42'), receiverStaffId: U('43'), issuedAt: AT, accepted: null, receivedQuantity: null, receivedAt: null, receivedByStaffId: null };
const LINE = { lineId: U('61'), batchId: U('b1'), productId: U('e1'), baseUnitId: U('c1'), lotCode: 'SYN-LOT-1', issuedQuantity: '4.000000', returnedQuantity: '0.000000', issuedAt: AT, receiptStatus: 'PENDING', discrepancy: null };
const line = (over: Record<string, unknown> = {}) => toHandoverLine({ ...LINE, ...over })!;

// ---------------------------------------------------------------- projections

describe('projections fail closed', () => {
  it('stock rows: an absent expiry field, an impossible date, an unknown-shaped classification, a quantity outside the exact grammar or a missing version is refused', () => {
    expect(stock()).toMatchObject({ batchId: U('b1'), availableQuantity: '7.000000', expiresOn: '2027-06-01' });
    expect(toStockRow({ ...STOCK, expiresOn: null })).not.toBeNull();
    expect(toStockRow(without(STOCK, 'expiresOn'))).toBeNull();
    expect(toStockRow({ ...STOCK, expiresOn: '2027-02-29' })).toBeNull();
    expect(toStockRow({ ...STOCK, classification: 'eligible' })).toBeNull();
    for (const q of ['1e3', '0.1234567', '-1.000000', '1,5', ' 1', '', 7]) expect(toStockRow({ ...STOCK, availableQuantity: q })).toBeNull();
    expect(toStockRow(without(STOCK, 'balanceVersion'))).toBeNull();
    expect(toStockRow({ ...STOCK, safetyGeneration: -1 })).toBeNull();
    // A returned lot code is a plain string (the request pattern is not re-imposed on responses), but never empty.
    expect(toStockRow({ ...STOCK, lotCode: 'syn lot (returned)' })).not.toBeNull();
    expect(toStockRow({ ...STOCK, lotCode: ' ' })).toBeNull();
  });

  it('the ledger and the reconciliation accept a signed debit; the input quantity and the recorded balance are unsigned', () => {
    const entry = { entryId: U('71'), transactionId: U('72'), kind: 'ISSUE', batchId: U('b1'), baseUnitId: U('c1'), inputUnitId: U('c1'), conversionId: null, inputQuantity: '4.000000', signedQuantity: '-4.000000', recordedAt: AT };
    expect(toLedgerEntry(entry)).toMatchObject({ signedQuantity: '-4.000000' });
    expect(toLedgerEntry({ ...entry, inputQuantity: '-4.000000' })).toBeNull();
    expect(toLedgerEntry(without(entry, 'conversionId'))).toBeNull();
    const rec = { batchId: U('b1'), recordedQuantity: '1.000000', ledgerQuantity: '-1.000000', recordedReservedQuantity: '0.000000', allocationQuantity: '0.000000', consistent: false };
    expect(toReconciliation(rec)).toMatchObject({ ledgerQuantity: '-1.000000', consistent: false });
    expect(toReconciliation({ ...rec, recordedQuantity: '-1.000000' })).toBeNull();
    expect(toCount({ countId: U('81'), batchId: U('b1'), recordedQuantity: '4.000000', countedQuantity: '3.000000', reservedAtCount: '0.000000', disposition: null, priorId: null })).toBeNull();
  });

  it('requests, items, allocations, preparations, handovers and lines: every nullable field must be present; versions are whole numbers', () => {
    expect(request()).toMatchObject({ version: 3 });
    expect(toRequest({ ...REQUEST, version: 1.5 })).toBeNull();
    expect(toRequest(without(REQUEST, 'orderedByStaffId'))).toBeNull();
    expect(item()).toMatchObject({ itemId: U('11'), reservedQuantity: '0.000000' });
    for (const k of ['reviewDecision', 'preparationId', 'verified', 'handoverId', 'custodyStatus', 'replacesId', 'dispositionReason']) expect(toItems({ items: [without(ITEM, k)] })).toBeNull();
    expect(toItems({ items: [{ ...ITEM, baseQuantity: '0.0000001' }] })).toBeNull();
    expect(toAllocation(without(ALLOCATION, 'endReason'))).toBeNull();
    expect(toHandover(without(HANDOVER, 'receivedQuantity'))).toBeNull();
    expect(toHandover({ ...HANDOVER, accepted: true, receivedQuantity: '5.000000', receivedAt: AT, receivedByStaffId: U('43') })).toMatchObject({ accepted: true });
    expect(toHandoverLine(without(LINE, 'discrepancy'))).toBeNull();
    // No administration, dose or clinical field is projected from any response.
    for (const o of [item(), toHandover(HANDOVER)!, line(), allocation()]) expect(Object.keys(o).filter((k) => /administ|dose|dosing|prescri|substitut|therap/i.test(k))).toEqual([]);
  });

  it('catalog: a revision carries its PRODUCT version; a unit allows 0..6 decimal places; dates are real calendar dates', () => {
    const rev = { revisionId: U('e2'), productId: U('e1'), baseUnitId: U('c1'), revision: 1, displayName: 'SYN-PRODUCT-A', formCode: 'SYN_FORM_1', strengthLabel: 'SYN-STRENGTH-1', active: true, productVersion: 2 };
    expect(toRevision(rev)).toMatchObject({ productVersion: 2 });
    expect(toRevision(without(rev, 'productVersion'))).toBeNull();
    expect(toUnit({ unitId: U('c1'), code: 'SYN_BASE', label: 'Synthetic', decimalPlaces: 6 })).not.toBeNull();
    expect(toUnit({ unitId: U('c1'), code: 'SYN_BASE', label: 'Synthetic', decimalPlaces: 7 })).toBeNull();
    expect(isLocalDate('2028-02-29')).toBe(true);
    expect(isLocalDate('2027-02-29')).toBe(false);
    expect(isLocalDate('2027-13-01')).toBe(false);
  });
});

// ---------------------------------------------------------------- exact quantities

describe('exact quantities never pass through a binary number', () => {
  it('input is canonical decimal text within 18 + 6 digits; nothing is rounded', () => {
    expect(canonicalQuantityInput('0,1')).toBe('0.1');
    expect(canonicalQuantityInput('007.500000')).toBe('7.5');
    expect(canonicalQuantityInput('9007199254740993.000001')).toBe('9007199254740993.000001');
    for (const raw of ['1e3', '-1', '+1', '1.0000001', '1234567890123456789', '1 000', '1.', '.5', '']) expect({ raw, v: canonicalQuantityInput(raw) }).toEqual({ raw, v: null });
  });

  it('display keeps every digit beyond float precision; equality is textual', () => {
    expect(displayQuantity('9007199254740993.000001', 'sq')).toBe('9007199254740993,000001');
    expect(displayQuantity('9007199254740993.000001', 'en')).toBe('9007199254740993.000001');
    expect(Number('9007199254740993.000001').toString()).not.toBe('9007199254740993.000001'); // why text is required
    expect(displayQuantity('-4.000000', 'en', true)).toBe('-4');
    expect(displayQuantity('-4.000000', 'en')).toBeNull();
    expect(sameQuantity('1.000000', '1')).toBe(true);
    expect(sameQuantity('0.300000', '0.3')).toBe(true);
    expect(sameQuantity('0.300000', String(0.1 + 0.2))).toBe(false);
    expect(quantityText(t, 'en', 'not a number')).toBe('ph.quantity.unavailable');
  });

  it('the feature source never converts a quantity to a number (parseFloat, toFixed, Number(…) or quantity arithmetic)', () => {
    const files = [
      ...fs.readdirSync(__dirname).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => path.join(__dirname, f)),
      ...fs.readdirSync(path.join(__dirname, 'screens')).map((f) => path.join(__dirname, 'screens', f)),
    ];
    const code = (f: string) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const f of files) expect({ f: path.basename(f), hit: /parseFloat|toFixed|\bNumber\(|Quantity\s*[-+*/]|BigInt/.exec(code(f))?.[0] ?? null }).toEqual({ f: path.basename(f), hit: null });
    // Number.parseInt appears only on non-quantity whole numbers: date parts, decimal places and versions.
    const parseInts = files.flatMap((f) => (code(f).match(/Number\.parseInt\([^)]*\)/g) ?? []).map((m) => `${path.basename(f)}: ${m}`));
    expect(parseInts).toEqual(['pharmacy-contracts.ts: Number.parseInt(x, 10)', 'PhHomeScreens.tsx: Number.parseInt(version.trim()', 'PhHomeScreens.tsx: Number.parseInt(places!, 10)', 'PhHomeScreens.tsx: Number.parseInt(version.trim()']);
  });
});

// ---------------------------------------------------------------- access

describe('perspectives and screens come from operation codes', () => {
  it('lists every perspective in order and none without codes', () => {
    expect(PHARMACY_PERSPECTIVES).toHaveLength(27);
    expect(pharmacyPerspectives(NONE)).toEqual([]);
    expect(pharmacyPerspectives(DOCTOR)).toEqual(['catalogReader', 'requestReader', 'orderer', 'canceller', 'handoverReceiver', 'historyReader']);
    expect(pharmacyPerspectives(NURSE)).toEqual(['catalogReader', 'requestReader', 'handoverReceiver', 'historyReader']);
    expect(pharmacyPerspectives(ADMIN)).toEqual(['catalogReader', 'catalogManager', 'locationManager']);
    expect(pharmacyPerspectives(PHARMACIST)).not.toContain('orderer');
    expect(pharmacyPerspectives(PHARMACIST)).not.toContain('handoverReceiver');
    expect(pharmacyPerspectives(PHARMACIST)).toEqual(expect.arrayContaining(['reserver', 'preparer', 'verifier', 'issuer', 'restrictor', 'restrictionClearer', 'counter', 'adjuster', 'returnRecorder', 'closer']));
  });

  it('screens and the home entry; locations need ANY of the two codes; correction needs BOTH', () => {
    expect(pharmacyScreens(DOCTOR)).toMatchObject({ requests: true, create: true, item: true, preparation: true, handover: true, stock: false, location: false, catalogAdmin: false });
    expect(pharmacyScreens(NURSE)).toMatchObject({ create: false, handover: true });
    expect(pharmacyScreens(PHARMACIST)).toMatchObject({ create: false, stock: true, location: true, lot: true, catalogAdmin: false });
    expect(pharmacyScreens(ADMIN)).toMatchObject({ requests: false, catalogAdmin: true, stock: true, location: false });
    expect(pharmacyScreens(DEPT_ADMIN)).toMatchObject({ stock: true, catalogAdmin: false });
    expect(pharmacyScreens(perms('pharmacy.request.read', 'pharmacy.request.create'))).toMatchObject({ create: false });
    expect(itemCommands(perms('pharmacy.request.create'), request(), item())).toEqual([]);
    expect(itemCommands(perms('pharmacy.request.create', 'pharmacy.request.cancel'), request(), item())).toEqual(['correct', 'cancel']);
    expect(canOpenPharmacyHome(NURSE)).toBe(true);
    expect(canOpenPharmacyHome(DEPT_ADMIN)).toBe(true);
    expect(canOpenPharmacyHome(NONE)).toBe(false);
  });
});

// ---------------------------------------------------------------- presentation

describe('presentation keeps the boundaries', () => {
  it('only a returned ELIGIBLE row is usable; quarantined, recalled, expired or unknown stock never shows an available quantity', () => {
    expect(isUsable(stock())).toBe(true);
    expect(availableText(t, 'en', stock())).toBe('7');
    for (const c of CLASSIFICATIONS.filter((x) => x !== 'ELIGIBLE')) {
      // Even if a server row carried a positive available quantity, a non-eligible row is shown as NOT usable.
      const row = stock({ classification: c, availableQuantity: '7.000000', eligibleQuantity: '7.000000' });
      expect({ c, usable: isUsable(row), available: availableText(t, 'en', row), eligible: eligibleText(t, 'en', row) }).toEqual({ c, usable: false, available: 'ph.stock.notUsable', eligible: 'ph.stock.notUsable' });
      expect(classification(t, c).tone).not.toBe('success');
    }
    const unknown = stock({ classification: 'NEW_STATE' });
    expect(isUsable(unknown)).toBe(false);
    expect(classification(t, 'NEW_STATE').label).toBe('ph.status.unrecognised{"value":"NEW_STATE"}');
    expect(taskStatus(t, 'NEW').label).toContain('unrecognised');
    expect(custodyStatus(t, null).label).toBe('ph.custody.none');
    expect(phRef(U('ab'))).toBe('000000AB');
  });

  it('item commands follow the returned state; an unknown status offers nothing', () => {
    const r = request();
    expect(itemCommands(PHARMACIST, r, item())).toEqual(['review', 'dependency']);
    expect(itemCommands(DOCTOR, r, item())).toEqual(['correct', 'cancel']);
    expect(itemCommands(PHARMACIST, r, item({ reviewDecision: 'APPROVED' }))).toEqual(['dependency', 'assign']);
    expect(itemCommands(PHARMACIST, r, item({ reviewDecision: 'APPROVED', taskStatus: 'ASSIGNED' }))).toEqual(['dependency', 'assign', 'respond']);
    expect(itemCommands(PHARMACIST, r, item({ reviewDecision: 'APPROVED', taskStatus: 'ACCEPTED' }))).toEqual(['dependency', 'assign', 'reserve']);
    expect(itemCommands(PHARMACIST, r, item({ reviewDecision: 'APPROVED', taskStatus: 'IN_PROGRESS', allocationStatus: 'PARTIAL' }))).toEqual(['dependency', 'reserve', 'release']);
    expect(itemCommands(PHARMACIST, r, item({ reviewDecision: 'APPROVED', taskStatus: 'IN_PROGRESS', allocationStatus: 'ATTENTION_REQUIRED' }))).toEqual(['dependency', 'release']);
    expect(itemCommands(PHARMACIST, r, item({ reviewDecision: 'APPROVED', taskStatus: 'PENDING_VERIFICATION', allocationStatus: 'RESERVED' }))).toEqual(['dependency']);
    expect(itemCommands(DOCTOR, r, item({ reviewDecision: 'APPROVED', allocationStatus: 'RESERVED' }))).toEqual(['cancel']);
    expect(itemCommands(DOCTOR, r, item({ handoverId: U('51'), taskStatus: 'COMPLETED', allocationStatus: 'ISSUED' }))).toEqual([]);
    expect(itemCommands(PHARMACIST, r, item({ taskStatus: 'SOMETHING_NEW' }))).toEqual([]);
    expect(itemCommands(PHARMACIST, r, item({ taskStatus: 'CANCELLED' }))).toEqual([]);
    expect(itemCommands(PHARMACIST, request({ status: 'COMPLETED' }), item())).toEqual([]);
  });

  it('server FEFO: a preparation names the returned ACTIVE reservations only; a reservation needing review or with an unknown status withholds it', () => {
    expect(reservationsToPrepare([allocation(), allocation({ reservationId: U('22'), status: 'ENDED', endReason: 'RELEASED' })])).toEqual([U('21')]);
    expect(reservationsToPrepare([allocation(), allocation({ reservationId: U('22'), status: 'REVIEW_REQUIRED' })])).toBeNull();
    expect(reservationsToPrepare([allocation({ status: 'NEW_STATUS' })])).toBeNull();
    expect(reservationsToPrepare([])).toBeNull();
    const reserved = item({ reviewDecision: 'APPROVED', taskStatus: 'IN_PROGRESS', allocationStatus: 'RESERVED', reservedQuantity: '5.000000' });
    expect(prepareOffered(PHARMACIST, request(), reserved)).toBe(true);
    expect(prepareOffered(PHARMACIST, request(), item({ reviewDecision: 'APPROVED', taskStatus: 'IN_PROGRESS', allocationStatus: 'PARTIAL' }))).toBe(false);
    expect(prepareOffered(DOCTOR, request(), reserved)).toBe(false);
  });

  it('independent verification: never offered for a preparation of this session; issue ≠ receipt; return compares exact text', () => {
    // Built through the fail-closed projection (branded Instant), not a cast: the fixture itself must pass the contract guard.
    const x = toPreparation(PREPARATION)!;
    expect(x).not.toBeNull();
    expect(verifyOffered(PHARMACIST, request(), x, new Set())).toBe(true);
    expect(verifyOffered(PHARMACIST, request(), x, new Set([U('31')]))).toBe(false);
    expect(verifyOffered(PHARMACIST, request(), { ...x, approved: true }, new Set())).toBe(false);
    const prepared = item({ reviewDecision: 'APPROVED', taskStatus: 'VERIFIED', allocationStatus: 'RESERVED', preparationId: U('31'), verified: true });
    expect(issueOffered(PHARMACIST, request(), prepared, { ...x, approved: true })).toBe(true);
    expect(issueOffered(PHARMACIST, request(), prepared, { ...x, approved: false })).toBe(false);
    expect(issueOffered(PHARMACIST, request(), { ...prepared, preparationId: U('32') }, { ...x, approved: true })).toBe(false);
    const h = toHandover(HANDOVER)!;
    expect(confirmOffered(NURSE, request(), h)).toBe(true);
    expect(confirmOffered(PHARMACIST, request(), h)).toBe(false);
    expect(confirmOffered(NURSE, request(), { ...h, accepted: true })).toBe(false);
    expect(returnOffered(PHARMACIST, line())).toBe(true);
    // Fully returned: '4' and '4.000000' are the same exact quantity (canonical text equality, no subtraction).
    expect(returnOffered(PHARMACIST, line({ returnedQuantity: '4' }))).toBe(false);
    expect(returnOffered(PHARMACIST, line({ returnedQuantity: '3.999999' }))).toBe(true);
    expect(returnOffered(DOCTOR, line())).toBe(false);
  });

  it('closure needs every item cancelled or issued with a recorded receipt; lot commands, approval and clearance by code and session', () => {
    const issued = (custody: string) => item({ reviewDecision: 'APPROVED', taskStatus: 'COMPLETED', allocationStatus: 'ISSUED', handoverId: U('51'), custodyStatus: custody });
    expect(closeOffered(PHARMACIST, request(), [issued('PENDING_RECEIPT')])).toBe(false);
    expect(closeOffered(PHARMACIST, request(), [issued('RECEIVED'), item({ taskStatus: 'CANCELLED' })])).toBe(true);
    expect(closeOffered(PHARMACIST, request(), [issued('DISCREPANCY')])).toBe(true);
    expect(closeOffered(PHARMACIST, request(), [])).toBe(false);
    expect(closeOffered(DOCTOR, request(), [issued('RECEIVED')])).toBe(false);
    expect(lotCommands(PHARMACIST)).toEqual(['transfer', 'dispose', 'count', 'restrict']);
    expect(lotCommands(ADMIN)).toEqual([]);
    const count = toCount({ countId: U('81'), batchId: U('b1'), recordedQuantity: '4.000000', countedQuantity: '3.000000', reservedAtCount: '0.000000', disposition: null, priorId: null, transactionId: null })!;
    expect(approveOffered(PHARMACIST, count, new Set())).toBe(true);
    expect(approveOffered(PHARMACIST, count, new Set([U('81')]))).toBe(false);
    expect(approveOffered(PHARMACIST, { ...count, disposition: 'ADJUSTED' }, new Set())).toBe(false);
    const restriction = toRestriction({ restrictionId: U('91'), reason: 'QUALITY', recordedAt: AT, clearedAt: null })!;
    expect(restriction).not.toBeNull();
    expect(clearOffered(PHARMACIST, restriction, new Set())).toBe(true);
    expect(clearOffered(PHARMACIST, restriction, new Set([U('91')]))).toBe(false);
    expect(clearOffered(NURSE, restriction, new Set())).toBe(false);
  });
});

// ---------------------------------------------------------------- API

describe('the API sends only the published fields', () => {
  const sent: { op: string; body: unknown; pathParams: unknown; query: unknown; key: unknown }[] = [];
  const RESULT = Object.fromEntries(
    ['unitId', 'productId', 'revisionId', 'locationId', 'batchId', 'transactionId', 'countId', 'restrictionId', 'requestId', 'reviewId', 'itemId', 'dependencyId', 'assignmentId', 'preparationId', 'handoverId', 'returnId'].map((k, n) => [k, U(`a${n}`)]),
  );
  const fake = (pages?: (op: string, query: Record<string, string>) => unknown) =>
    (async (op: string, o: { body?: unknown; pathParams?: unknown; query?: Record<string, string>; idempotencyKey?: string }) => {
      sent.push({ op, body: o.body, pathParams: o.pathParams, query: o.query, key: o.idempotencyKey });
      if (op === 'readPharmacyRequest') return { ok: true, status: 200, data: { data: REQUEST }, requestId: 'r' };
      if (op === 'readPharmacyRevision') return { ok: true, status: 200, data: { data: { revisionId: U('e2'), productId: U('e1'), baseUnitId: U('c1'), revision: 1, displayName: 'SYN-PRODUCT-A', formCode: 'F', strengthLabel: 'S', active: true, productVersion: 4 } }, requestId: 'r' };
      if (op === 'readPharmacyLocations') return { ok: true, status: 200, data: { data: { items: [{ locationId: U('f1'), code: 'SYN_MAIN', label: 'Main', kind: 'ORDINARY', active: true, version: 2 }] } }, requestId: 'r' };
      if (pages && op.startsWith('readPharmacy')) return { ok: true, status: 200, data: pages(op, o.query ?? {}), requestId: 'r' };
      return { ok: true, status: 200, data: { data: RESULT }, requestId: 'r' };
    }) as unknown as HospitalCall;
  // meta.requestId is a backend UUID (the shared validator refuses anything else). The earlier fixture used 'r', so every page was
  // refused for the wrong reason and the two "refused" assertions below passed vacuously; with a valid id each assertion tests its bound.
  const page = (data: unknown[], hasMore: boolean, limit = 99) => ({ data, meta: { requestId: U('fe'), pagination: { limit, hasMore, nextCursor: hasMore ? `c${sent.length}` : null } } });
  beforeEach(() => {
    sent.length = 0;
  });

  it('bodies: optional fields are omitted when absent (never null); a reservation names a LOCATION only (server FEFO); each command sends exactly its published fields', async () => {
    const api = createPharmacyApi(fake());
    const on = { requestId: U('1'), version: 3, itemId: U('11') };
    const lot = { batchId: U('b1'), locationId: U('f1') };
    const actions: PharmacyAction[] = [
      { kind: 'configureUnit', code: 'SYN_NEW', label: 'Synthetic', decimalPlaces: 2 },
      { kind: 'configureProduct', code: 'SYN_P', baseUnitId: U('c1'), active: true, version: 0, revisionId: null },
      { kind: 'publishProduct', productId: U('e1'), version: 1, revisionId: null, draft: { displayName: 'SYN-PRODUCT-N', formCode: 'SYN_F', strengthLabel: 'SYN-S', ingredientReference: null, sourceCode: 'SYN_SRC', sourceReference: null, specializationId: U('5a'), conversions: [{ unitId: U('c2'), kind: 'PACKAGE', factor: '10' }] } },
      { kind: 'configureLocation', departmentId: U('d1'), locationId: null, roomId: null, code: 'SYN_L', label: 'L', locationKind: 'QUARANTINE', active: true, version: 0 },
      { kind: 'registerBatch', departmentId: U('d1'), revisionId: U('e2'), lotCode: 'SYN-LOT-9', expiresOn: null, provenanceReference: null },
      { kind: 'receiveStock', ...lot, unitId: U('c1'), quantity: '0.1', reference: null },
      { kind: 'transferStock', batchId: U('b1'), sourceLocationId: U('f1'), destinationLocationId: U('f2'), unitId: U('c1'), quantity: '2', reference: 'SYN-REF-1' },
      { kind: 'recordDisposal', ...lot, unitId: U('c1'), quantity: '1', reference: 'SYN-REF-2' },
      { kind: 'recordCount', ...lot, quantity: '3', reason: 'COUNT_VARIANCE', replacesId: null, balanceVersion: 2 },
      { kind: 'restrictBatch', ...lot, reason: 'RECALL', evidenceReference: 'SYN-EV-1', safetyGeneration: 0 },
      { kind: 'reviewItem', ...on, decision: 'APPROVED' },
      { kind: 'reviewItem', ...on, decision: 'CLARIFICATION', reason: 'ORDERING_REVIEW' },
      { kind: 'reserveStock', ...on, locationId: U('f1'), allowPartial: false },
      { kind: 'prepareItem', ...on, reservationIds: [U('21'), U('22')], quantity: '5.000000' },
      { kind: 'verifyPreparation', requestId: U('1'), version: 3, preparationId: U('31'), approve: false, reason: 'IDENTITY_REVIEW' },
      { kind: 'confirmHandover', requestId: U('1'), version: 3, handoverId: U('51'), accepted: true, quantity: '5.000000' },
      { kind: 'confirmHandover', requestId: U('1'), version: 3, handoverId: U('51'), accepted: false, quantity: '4', discrepancy: 'QUANTITY' },
      { kind: 'respondAssignment', ...on, assignmentId: U('13'), accept: true },
    ];
    for (const [n, a] of actions.entries()) await api.send(a, U(`9${n}`));
    expect(sent.map((s) => [s.op, s.body])).toEqual([
      ['configureUnitPharmacy', { code: 'SYN_NEW', label: 'Synthetic', decimalPlaces: 2 }],
      ['configureProductPharmacy', { code: 'SYN_P', baseUnitId: U('c1'), active: true, version: 0 }],
      ['publishProductPharmacy', { displayName: 'SYN-PRODUCT-N', formCode: 'SYN_F', strengthLabel: 'SYN-S', sourceCode: 'SYN_SRC', specializationId: U('5a'), conversions: [{ unitId: U('c2'), kind: 'PACKAGE', factor: '10' }], version: 1 }],
      ['configureLocationPharmacy', { code: 'SYN_L', label: 'L', kind: 'QUARANTINE', active: true, version: 0 }],
      ['registerBatchPharmacy', { revisionId: U('e2'), lotCode: 'SYN-LOT-9' }],
      ['receiveStockPharmacy', { locationId: U('f1'), unitId: U('c1'), quantity: '0.1' }],
      ['transferStockPharmacy', { sourceLocationId: U('f1'), destinationLocationId: U('f2'), unitId: U('c1'), quantity: '2', reference: 'SYN-REF-1' }],
      ['recordDisposalPharmacy', { locationId: U('f1'), unitId: U('c1'), quantity: '1', reference: 'SYN-REF-2' }],
      ['recordCountPharmacy', { locationId: U('f1'), quantity: '3', reason: 'COUNT_VARIANCE', balanceVersion: 2 }],
      ['restrictBatchPharmacy', { reason: 'RECALL', evidenceReference: 'SYN-EV-1', safetyGeneration: 0 }],
      ['reviewItemPharmacy', { decision: 'APPROVED', version: 3 }],
      ['reviewItemPharmacy', { decision: 'CLARIFICATION', reason: 'ORDERING_REVIEW', version: 3 }],
      ['reserveStockPharmacy', { locationId: U('f1'), allowPartial: false, version: 3 }],
      ['prepareItemPharmacy', { reservationIds: [U('21'), U('22')], quantity: '5.000000', version: 3 }],
      ['verifyPreparationPharmacy', { approved: false, reason: 'IDENTITY_REVIEW', version: 3 }],
      ['confirmHandoverPharmacy', { accepted: true, quantity: '5.000000', version: 3 }],
      ['confirmHandoverPharmacy', { accepted: false, quantity: '4', discrepancy: 'QUANTITY', version: 3 }],
      ['respondAssignmentPharmacy', { accepted: true, version: 3 }],
    ]);
    // Server FEFO: no lot, batch, expiry or order is ever sent with a reservation.
    expect(Object.keys(sent[12].body as object).sort()).toEqual(['allowPartial', 'locationId', 'version']);
    expect(sent[17].pathParams).toEqual({ itemId: U('11'), assignmentId: U('13') });
    expect(sent.every((s, n) => s.key === U(`9${n}`))).toBe(true);
    expect(sent.every((s) => !s.op.startsWith('read'))).toBe(true);
  });

  it('consequential acts re-read their governing version first and stop locally when it changed; transfer, disposal and return are confirmed but carry no version', async () => {
    const api = createPharmacyApi(fake());
    const stale = await api.run({ kind: 'closeRequest', requestId: U('1'), version: 2 }, U('99'));
    expect(stale.ok ? '' : stale.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(stale.ok ? true : stale.outcomeUnknown).toBe(false);
    expect(sent.map((s) => s.op)).toEqual(['readPharmacyRequest']);
    sent.length = 0;
    expect((await api.run({ kind: 'closeRequest', requestId: U('1'), version: 3 }, U('98'))).ok).toBe(true);
    expect(sent.map((s) => s.op)).toEqual(['readPharmacyRequest', 'closeRequestPharmacy']);
    sent.length = 0;
    // A product command re-reads the PRODUCT version through the revision it was reviewed on.
    const product = await api.run({ kind: 'configureProduct', code: 'SYN_A', baseUnitId: U('c1'), active: false, version: 3, revisionId: U('e2') }, U('97'));
    expect(product.ok ? '' : product.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(sent.map((s) => s.op)).toEqual(['readPharmacyRevision']);
    sent.length = 0;
    const location = await api.run({ kind: 'configureLocation', departmentId: U('d1'), locationId: U('f1'), roomId: null, code: 'SYN_MAIN', label: 'Main', locationKind: 'ORDINARY', active: false, version: 1 }, U('96'));
    expect(location.ok ? '' : location.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(sent.map((s) => s.op)).toEqual(['readPharmacyLocations']);
    sent.length = 0;
    expect((await api.run({ kind: 'recordDisposal', batchId: U('b1'), locationId: U('f1'), unitId: U('c1'), quantity: '1', reference: 'SYN-REF' }, U('95'))).ok).toBe(true);
    expect(sent.map((s) => s.op)).toEqual(['recordDisposalPharmacy']);
    expect(REVALIDATED_PHARMACY_ACTIONS).toEqual(CONSEQUENTIAL_PHARMACY_ACTIONS.filter((k) => !['transferStock', 'recordDisposal', 'recordReturn'].includes(k)));
    for (const k of ['verifyPreparation', 'issueItem', 'confirmHandover', 'prepareItem', 'restrictBatch', 'clearRestriction', 'approveCount', 'closeRequest'] as const) expect(REVALIDATED_PHARMACY_ACTIONS).toContain(k);
    expect(CONSEQUENTIAL_PHARMACY_ACTIONS).not.toContain('reserveStock');
    expect(resultFieldOf('recordReturn')).toBe('returnId');
    expect(resultFieldOf('issueItem')).toBe('handoverId');
    const a: PharmacyAction = { kind: 'closeRequest', requestId: U('1'), version: 3 };
    expect(samePharmacyAction(a, { kind: 'closeRequest', requestId: U('1'), version: 3 })).toBe(true);
    expect(samePharmacyAction(a, { kind: 'closeRequest', requestId: U('1'), version: 4 })).toBe(false);
  });

  it('pages: the limit sent never exceeds the published 99; filters are sent only as set; a page above 99 rows is refused', async () => {
    const empty = page([], false, 20);
    const api = createPharmacyApi(fake(() => empty));
    await api.requestsPage({ departmentId: null, encounterId: null })({ cursor: null, limit: 100 });
    await api.requestsPage({ departmentId: U('5'), encounterId: U('3') })({ cursor: null, limit: 20 });
    await api.availabilityPage(U('f1'), U('e1'))({ cursor: null, limit: 20 });
    await api.ledgerPage(U('f1'), U('b1'))({ cursor: null, limit: 20 });
    expect(sent.map((s) => [s.op, s.query])).toEqual([
      ['readPharmacyRequests', { limit: String(PHARMACY_PAGE_MAX) }],
      ['readPharmacyRequests', { limit: '20', departmentId: U('5'), encounterId: U('3') }],
      ['readPharmacyAvailability', { limit: '20', productId: U('e1') }],
      ['readPharmacyLedger', { limit: '20', batchId: U('b1') }],
    ]);
    const validate = pharmacyPageValidator(toStockRow);
    expect(validate(page(Array.from({ length: 99 }, () => STOCK), false, 99))).toBe(true);
    expect(validate(page(Array.from({ length: 100 }, () => STOCK), false, 99))).toBe(false);
    expect(validate(page([STOCK], false, 100))).toBe(false);
  });

  it('a lot scan stopped at its page limit is stated as such, never as "not found"; a complete scan without it is "not found"; long allocation lists are flagged truncated', async () => {
    const endless = createPharmacyApi(fake(() => page([STOCK], true)));
    expect(await endless.lotLookup(U('f1'), U('b9'))).toMatchObject({ ok: true, data: { row: null, scanLimitReached: true } });
    expect(sent).toHaveLength(SCAN_PAGES);
    expect(SCAN_PAGES).toBe(10);
    sent.length = 0;
    // A restriction on a lot beyond the scan is never sent: the re-read reports an unknown, not a match or a 404.
    const blocked = await endless.run({ kind: 'restrictBatch', batchId: U('b9'), locationId: U('f1'), reason: 'QUALITY', evidenceReference: 'SYN-EV', safetyGeneration: 0 }, U('94'));
    expect(blocked.ok ? 'ok' : [blocked.status, blocked.error.code, blocked.error.category]).toEqual([null, null, 'unknown']);
    expect(sent.every((s) => s.op === 'readPharmacyAvailability')).toBe(true);
    sent.length = 0;
    const complete = createPharmacyApi(fake(() => page([STOCK], false)));
    expect(await complete.lotLookup(U('f1'), U('b9'))).toMatchObject({ ok: true, data: { row: null, scanLimitReached: false } });
    const miss = await complete.run({ kind: 'restrictBatch', batchId: U('b9'), locationId: U('f1'), reason: 'QUALITY', evidenceReference: 'SYN-EV', safetyGeneration: 0 }, U('93'));
    expect(miss.ok ? '' : [miss.status, miss.error.code]).toEqual([404, 'RESOURCE_NOT_FOUND']);
    expect(await complete.lotLookup(U('f1'), U('b1'))).toMatchObject({ ok: true, data: { row: expect.objectContaining({ batchId: U('b1') }), scanLimitReached: false } });
    sent.length = 0;
    const allocations = createPharmacyApi(fake(() => page([ALLOCATION], true)));
    expect(await allocations.allAllocations(U('11'))).toMatchObject({ ok: true, data: { truncated: true } });
    expect(sent).toHaveLength(10);
    const short = createPharmacyApi(fake(() => page([ALLOCATION], false)));
    expect(await short.allAllocations(U('11'))).toMatchObject({ ok: true, data: { allocations: [expect.objectContaining({ reservationId: U('21') })], truncated: false } });
  });
});

// ---------------------------------------------------------------- i18n

describe('every label exists in both languages with the same placeholders and no clinical wording', () => {
  const sq = hsSq as Record<string, string>;
  const en = hsEn as Record<string, string>;
  const phKeys = Object.keys(hsSq).filter((k) => k.startsWith('ph.') || k.startsWith('workspace.pharmacy.'));
  const sources = () => [
    ...fs.readdirSync(__dirname).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => path.join(__dirname, f)),
    ...fs.readdirSync(path.join(__dirname, 'screens')).map((f) => path.join(__dirname, 'screens', f)),
  ];

  it('every published value set, perspective and confirmation is labelled in sq and en', () => {
    const keys = [
      ...KNOWN_REQUEST_STATUSES.map((x) => `ph.requestStatus.${x}`),
      ...KNOWN_TASK_STATUSES.map((x) => `ph.task.${x}`),
      ...KNOWN_ALLOCATION_STATUSES.map((x) => `ph.allocation.${x}`),
      ...KNOWN_RESERVATION_STATUSES.map((x) => `ph.reservation.${x}`),
      ...KNOWN_CUSTODY_STATUSES.map((x) => `ph.custody.${x}`),
      ...KNOWN_RECEIPT_STATUSES.map((x) => `ph.receipt.${x}`),
      ...MOVEMENT_KINDS.map((x) => `ph.movement.${x}`),
      ...COUNT_DISPOSITIONS.map((x) => `ph.countDisposition.${x}`),
      ...CLASSIFICATIONS.map((x) => `ph.classification.${x}`),
      ...PRIORITIES.map((x) => `ph.priority.${x}`),
      ...CONVERSION_KINDS.map((x) => `ph.conversionKind.${x}`),
      ...LOCATION_KINDS.map((x) => `ph.locationKind.${x}`),
      ...COUNT_REASONS.map((x) => `ph.countReason.${x}`),
      ...RESTRICTION_REASONS.map((x) => `ph.restrictionReason.${x}`),
      ...ITEM_REASONS.map((x) => `ph.itemReason.${x}`),
      ...REVIEW_DECISIONS.map((x) => `ph.decision.${x}`),
      ...DEPENDENCY_RULES.map((x) => `ph.dependency.${x}`),
      ...VERIFY_REASONS.map((x) => `ph.verifyReason.${x}`),
      ...DISCREPANCIES.map((x) => `ph.discrepancy.${x}`),
      ...RETURN_CONDITIONS.map((x) => `ph.returnCondition.${x}`),
      ...PHARMACY_PERSPECTIVES.map((x) => `ph.perspective.${x}`),
      'ph.custody.none',
      'ph.count.open',
      'workspace.pharmacy.title',
      'workspace.pharmacy.description',
    ];
    for (const k of keys) expect({ k, sq: !!sq[k]?.trim(), en: !!en[k]?.trim() }).toEqual({ k, sq: true, en: true });
    expect(Object.keys(hsEn).sort()).toEqual(Object.keys(hsSq).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of phKeys) expect({ k, v: vars(en[k]) }).toEqual({ k, v: vars(sq[k]) });
    for (const k of phKeys) expect({ k, sq: sq[k].trim() !== '', en: en[k].trim() !== '' }).toEqual({ k, sq: true, en: true });
  });

  it('every literal pharmacy key and every confirmation used by the feature exists in both languages', () => {
    const used = new Set<string>();
    const confirms = new Set<string>();
    for (const f of sources()) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(/'((?:ph|workspace\.pharmacy)\.[A-Za-z0-9_.]+)'/g)) if (!m[1].endsWith('.') && !/^ph\.[a-zA-Z]+$/.test(m[1])) used.add(m[1]);
      for (const m of text.matchAll(/confirmOf\('([A-Za-z]+)'\)/g)) confirms.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(300);
    expect(confirms.size).toBeGreaterThan(15);
    for (const k of used) expect({ k, sq: !!sq[k], en: !!en[k] }).toEqual({ k, sq: true, en: true });
    for (const c of confirms) for (const k of [`ph.cmd.${c}.title`, `ph.cmd.${c}.body`]) expect({ k, sq: !!sq[k], en: !!en[k] }).toEqual({ k, sq: true, en: true });
  });

  it('no text prescribes, doses, substitutes, advises treatment or administration — except the ONE boundary statement that says so', () => {
    const enForbidden = /prescri|\bdos(e|es|ing|age)\b|substitut|administ|treatment|therap|recommend|advice/i;
    const sqForbidden = /recet|\bdoz|zëvendës|administr|trajtim|terapi|rekomand|këshill/i;
    const BOUNDARY = 'ph.boundary.administration';
    expect(enForbidden.test(en[BOUNDARY])).toBe(true);
    expect(sqForbidden.test(sq[BOUNDARY])).toBe(true);
    // The boundary statement is a negation: it says what is NOT part of the contract.
    expect(en[BOUNDARY]).toMatch(/contains no prescription, substitution, dose or administration/);
    expect(en[BOUNDARY]).toMatch(/administration to the patient is not part of this contract/);
    expect(sq[BOUNDARY]).toMatch(/Nuk përmban recetë, zëvendësim, dozë apo administrim/);
    for (const k of phKeys.filter((x) => x !== BOUNDARY)) expect({ k, en: enForbidden.test(en[k]), sq: sqForbidden.test(sq[k]) }).toEqual({ k, en: false, sq: false });
  });
});

// ---------------------------------------------------------------- the 45 operations

describe('the 45 operations: workspace, mapping document', () => {
  it('the pharmacy operations are exactly the workspace operations and the published /pharmacy/ paths', () => {
    expect(PHARMACY_OPERATION_IDS).toHaveLength(45);
    expect(new Set(PHARMACY_OPERATION_IDS).size).toBe(45);
    expect(Object.keys(PHARMACY_OPERATIONS)).toHaveLength(45);
    expect([...PHARMACY_OPERATION_IDS].sort()).toEqual([...workspaceById('pharmacy').operations].sort());
    for (const id of PHARMACY_OPERATION_IDS) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/pharmacy/')).toBe(true);
    const published = (Object.keys(OPERATIONS) as OperationId[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/pharmacy/'));
    expect([...published].sort()).toEqual([...PHARMACY_OPERATION_IDS].sort());
  });

  it('SCREEN_OPERATION_MAPPING § E lists every Pharmacy operation exactly once (45 rows)', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs/p16-08/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const section = doc.split(/^## /m).find((s) => s.startsWith('E Pharmacy'))!;
    expect(section).toBeDefined();
    const rows = section
      .split(/\r?\n/)
      .map((l) => /^\| `?([a-z][A-Za-z]+)`? \|/.exec(l)?.[1])
      .filter((id): id is string => !!id && id !== 'operationId');
    expect(rows).toHaveLength(45);
    expect(new Set(rows).size).toBe(45);
    expect([...rows].sort()).toEqual([...PHARMACY_OPERATION_IDS].sort());
    for (const id of rows) expect(OPERATIONS[id as OperationId]).toBeDefined();
  });
});
