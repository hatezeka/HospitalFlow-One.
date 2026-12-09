/**
 * Labelled MOCK: the Pharmacy module (P16.08-E) of the shared services
 * backend — the 45 operations under `/api/v1/hospitals/pharmacy` of the
 * pinned P15 contract.
 *
 * Lifecycle preconditions come from the narrative documents of the verified
 * P15 extraction, cited per rule as [PC] = pharmacy-coordination.md and
 * [PAPI] = pharmacy-management-api.md. Every rule the narrative does not
 * state is marked `MOCK assumption` here and listed (numbered) in
 * docs/p16-08/PHARMACY_LIFECYCLE.md § 6.
 *
 * EXACT QUANTITIES. Every quantity, factor and ledger amount is held as a
 * BigInt scaled by 10^6 (`numeric(24,6)` in [PC] § Fjalori i të dhënave) and
 * returned as decimal TEXT with six fractional digits. No binary floating
 * point touches a quantity here. FEFO, availability and every stock sum are
 * computed HERE (the server side of the boundary), never in the client.
 *
 * FEFO ([PC] § Vendndodhja, loti dhe disponueshmëria): eligible lots of the
 * item's revision at the requested ordinary location, ordered by
 * `expires_on, batch.id`; expiry is reached at the start of the local date in
 * the hospital time zone; a lot without expiry is quarantine-only; a
 * shortfall with `allowPartial=false` reserves nothing.
 *
 * It is NOT PostgreSQL: no real concurrency, authorization, RLS or
 * pharmaceutical validation is proven. Synthetic identifiers (`5e750000-`)
 * and synthetic catalog entries only ("SYN-PRODUCT-A"): no real medicinal
 * product, brand, ATC code, manufacturer, lot number, person, patient or
 * place. Nothing here prescribes, doses, substitutes or administers.
 */
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { fixedId, type Ctx, type Handler, type Reply, type ServicesCore, type StaffRow } from './core';
import { IT } from './transport';

const P = (n: string) => fixedId('pharmacy', n);

export const PH_PREFIX = '/api/v1/hospitals/pharmacy';

/** The synthetic world of the Pharmacy scenarios (identifiers only). Hospitals are shared with the other areas. */
export const PH = {
  h1: IT.h1,
  h2: IT.h2,
  pharmDept: P('d01'),
  pharmDept2: P('d02'),
  wardA: P('d11'),
  pharmDeptH2: P('d91'),
  wardH2: P('d92'),
  // staff
  doctorA: P('a0d01'),
  doctorOff: P('a0d02'),
  nurseA: P('a0e01'),
  pharmA: P('b0f01'),
  pharmB: P('b0f02'),
  pharmOther: P('b0f21'),
  admin: P('ad001'),
  doctorH2: P('a0d91'),
  pharmH2: P('b0f91'),
  // Care (synthetic patients and encounters)
  patient1: P('fa001'),
  encounter1: P('fe001'),
  patient2: P('fa002'),
  encounter2: P('fe002'),
  patientH2: P('fa091'),
  encounterH2: P('fe091'),
  // catalog
  unitBase: P('c0001'),
  unitPack: P('c0002'),
  unitWhole: P('c0003'),
  unitH2: P('c0091'),
  productA: P('e0a01'),
  productB: P('e0a02'),
  productInactive: P('e0a03'),
  productH2: P('e0a91'),
  revA: P('e1a01'),
  revB: P('e1a02'),
  revInactive: P('e1a03'),
  revH2: P('e1a91'),
  convPackA: P('e2a01'),
  specA: P('5a001'),
  specH2: P('5a091'),
  // stock locations
  locMain: P('f0001'),
  locSecond: P('f0002'),
  locQuarantine: P('f0003'),
  locDept2: P('f0021'),
  locH2: P('f0091'),
  room1: P('f1001'),
  // lots (batches)
  batchEarly: P('b1001'),
  batchRecalled: P('b1002'),
  batchLate: P('b1003'),
  batchExpired: P('b1004'),
  batchNoExpiry: P('b1005'),
  batchB: P('b1006'),
  batchH2: P('b1091'),
  recallSeeded: P('b2001'),
} as const;

const ph = (x: string) => `pharmacy.${x}`;
/** The narrative role matrix ([PC] § Matrica e lejeve), as permission codes. */
export const PH_CODES = {
  doctor: ['catalog.read', 'request.read', 'handover.receive', 'history.read', 'request.create', 'request.cancel'].map(ph),
  nurse: ['catalog.read', 'request.read', 'handover.receive', 'history.read'].map(ph),
  pharmacist: [
    'catalog.read',
    'batch.register',
    'inventory.read',
    'inventory.receive',
    'inventory.transfer',
    'inventory.dispose',
    'inventory.reconcile',
    'inventory.adjust',
    'batch.restrict',
    'batch.restriction.clear',
    'request.read',
    'request.review',
    'request.assign',
    'request.accept',
    'request.complete',
    'stock.reserve',
    'stock.release',
    'preparation.record',
    'preparation.verify',
    'handover.issue',
    'return.record',
    'history.read',
  ].map(ph),
  hospitalAdmin: ['catalog.read', 'catalog.manage', 'stock.location.manage'].map(ph),
  departmentAdmin: ['catalog.read', 'stock.location.manage'].map(ph),
} as const;

const at = (codes: readonly string[]) => ({ [PH.h1]: codes });
/** Synthetic actors (codes + staff identity). */
export const PH_ACTORS = {
  doctorA: { name: 'ph-doctor-a', codes: at(PH_CODES.doctor), staffId: PH.doctorA },
  /** A doctor of the same hospital outside the Care team of the synthetic encounters. */
  doctorOff: { name: 'ph-doctor-off', codes: at(PH_CODES.doctor), staffId: PH.doctorOff },
  nurseA: { name: 'ph-nurse-a', codes: at(PH_CODES.nurse), staffId: PH.nurseA },
  pharmA: { name: 'ph-pharm-a', codes: at(PH_CODES.pharmacist), staffId: PH.pharmA },
  pharmB: { name: 'ph-pharm-b', codes: at(PH_CODES.pharmacist), staffId: PH.pharmB },
  /** A pharmacist of ANOTHER pharmacy department of h1. */
  pharmOther: { name: 'ph-pharm-other', codes: at(PH_CODES.pharmacist), staffId: PH.pharmOther },
  admin: { name: 'ph-admin', codes: at(PH_CODES.hospitalAdmin), staffId: PH.admin },
  departmentAdmin: { name: 'ph-department-admin', codes: at(PH_CODES.departmentAdmin), staffId: PH.admin },
  doctorH2: { name: 'ph-doctor-h2', codes: { [PH.h2]: PH_CODES.doctor }, staffId: PH.doctorH2 },
  pharmH2: { name: 'ph-pharm-h2', codes: { [PH.h2]: PH_CODES.pharmacist }, staffId: PH.pharmH2 },
  /** A member of h1 without any pharmacy code. */
  none: { name: 'ph-none', codes: at([]), staffId: PH.doctorA },
} as const;

// ---------------------------------------------------------------- exact quantities (BigInt × 10^6)

const SCALE = 1_000_000n;
const QTY = /^(-?)([0-9]+)(?:\.([0-9]{1,6}))?$/;
/** A published request decimal (or a stored text) as a scaled BigInt. */
export function parseQuantity(s: string): bigint {
  const m = QTY.exec(s);
  if (!m) throw new Error(`MOCK: not a quantity: ${s}`);
  const v = BigInt(m[2]) * SCALE + BigInt((m[3] ?? '').padEnd(6, '0'));
  return m[1] === '-' ? -v : v;
}
/** The response form: six fractional digits, `-` for a debit (MOCK assumption 1). */
export function formatQuantity(v: bigint): string {
  const negative = v < 0n;
  const a = negative ? -v : v;
  return `${negative ? '-' : ''}${a / SCALE}.${String(a % SCALE).padStart(6, '0')}`;
}
/** Significant fractional digits of a request decimal (trailing zeros carry no precision). */
const fractionDigits = (s: string) => (s.split('.')[1] ?? '').replace(/0+$/, '').length;
const sum = (xs: readonly bigint[]) => xs.reduce((a, b) => a + b, 0n);

// ---------------------------------------------------------------- pharmacy state

type UnitRow = { unitId: string; hospitalId: string; code: string; label: string; decimalPlaces: number };
type ConversionRow = { conversionId: string; unitId: string; kind: 'PACKAGE' | 'DISPENSING'; factor: bigint };
type ProductRow = { productId: string; hospitalId: string; code: string; baseUnitId: string; active: boolean; version: number; currentRevisionId: string | null; revisions: string[] };
type RevisionRow = {
  revisionId: string;
  productId: string;
  revision: number;
  displayName: string;
  formCode: string;
  strengthLabel: string;
  specializationId: string;
  conversions: ConversionRow[];
};
type LocationRow = { locationId: string; hospitalId: string; departmentId: string; roomId: string | null; code: string; label: string; kind: 'ORDINARY' | 'QUARANTINE'; active: boolean; version: number };
type BatchRow = { batchId: string; hospitalId: string; departmentId: string; productId: string; revisionId: string; lotCode: string; expiresOn: string | null; safetyGeneration: number };
type BalanceRow = { locationId: string; batchId: string; physical: bigint; balanceVersion: number };
type LedgerRow = {
  entryId: string;
  transactionId: string;
  kind: 'RECEIPT' | 'TRANSFER' | 'ISSUE' | 'RETURN' | 'ADJUSTMENT' | 'DISPOSAL';
  locationId: string;
  batchId: string;
  baseUnitId: string;
  inputUnitId: string;
  conversionId: string | null;
  inputQuantity: bigint;
  signedQuantity: bigint;
  recordedAt: string;
};
type CountRow = {
  countId: string;
  locationId: string;
  batchId: string;
  recordedQuantity: bigint;
  countedQuantity: bigint;
  reservedAtCount: bigint;
  disposition: 'CONFIRMED' | 'ADJUSTED' | 'SUPERSEDED' | null;
  priorId: string | null;
  transactionId: string | null;
  recordedByStaffId: string;
};
type RestrictionRow = { restrictionId: string; batchId: string; reason: 'QUARANTINE' | 'RECALL' | 'EXPIRATION' | 'IDENTITY' | 'QUALITY'; recordedAt: string; clearedAt: string | null; recordedByStaffId: string };
type HistoryRow = { eventType: string; resourceId: string; recordedAt: string };
type RequestRow = {
  requestId: string;
  hospitalId: string;
  patientId: string;
  encounterId: string;
  departmentId: string;
  sourceDepartmentId: string;
  orderedByStaffId: string;
  orderedAt: string;
  version: number;
  status: 'OPEN' | 'COMPLETED' | 'CANCELLED';
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  itemIds: string[];
  history: HistoryRow[];
};
type TaskStatus = 'PENDING' | 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'COMPLETED' | 'CANCELLED';
type Assignment = { assignmentId: string; staffId: string; status: 'OFFERED' | 'ACCEPTED' | 'DECLINED' | 'REPLACED' };
type ItemRow = {
  itemId: string;
  requestId: string;
  itemPosition: number;
  productId: string;
  revisionId: string;
  orderedUnitId: string;
  orderedQuantity: bigint;
  baseQuantity: bigint;
  reviewDecision: 'APPROVED' | 'CLARIFICATION' | 'REJECTED' | null;
  taskStatus: TaskStatus;
  assignments: Assignment[];
  dependencies: { dependencyId: string; predecessorId: string; rule: string }[];
  reservations: string[];
  preparations: string[];
  handoverId: string | null;
  replacesId: string | null;
  dispositionReason: string | null;
};
type ReservationRow = { reservationId: string; itemId: string; batchId: string; locationId: string; quantity: bigint; generation: number; endReason: 'RELEASED' | 'ISSUED' | null };
type PreparationRow = {
  preparationId: string;
  itemId: string;
  revision: number;
  quantity: bigint;
  reservationIds: string[];
  preparedByStaffId: string;
  preparedAt: string;
  approved: boolean | null;
  rejectionReason: string | null;
  verifiedByStaffId: string | null;
  verifiedAt: string | null;
};
type HandoverRow = {
  handoverId: string;
  hospitalId: string;
  requestId: string;
  itemId: string;
  preparationId: string;
  issuedQuantity: bigint;
  issuedByStaffId: string;
  receiverStaffId: string;
  issuedAt: string;
  accepted: boolean | null;
  receivedQuantity: bigint | null;
  receivedAt: string | null;
  receivedByStaffId: string | null;
  lineIds: string[];
};
type LineRow = {
  lineId: string;
  handoverId: string;
  batchId: string;
  productId: string;
  baseUnitId: string;
  lotCode: string;
  issuedQuantity: bigint;
  returnedQuantity: bigint;
  issuedAt: string;
  receiptStatus: 'PENDING' | 'ACCEPTED' | 'DISCREPANCY';
  discrepancy: string | null;
};

const SEEDED_AT = '2027-05-01T08:00:00.000Z';

export function installPharmacy(core: ServicesCore) {
  const { shared } = core;
  const { id, tick, now, resource, error, invalid, notFound, conflict, stale, page, actorStaff } = core.kit;
  const forbidden = () => error(403, 'PERMISSION_DENIED');

  // ---------------------------------------------------------------- seed (fixed identifiers and instants only)
  shared.zones[PH.h1] ??= 'Europe/Berlin';
  shared.zones[PH.h2] ??= 'Asia/Tokyo';
  const pharmacyDepartments = new Map<string, string>([
    [PH.pharmDept, PH.h1],
    [PH.pharmDept2, PH.h1],
    [PH.pharmDeptH2, PH.h2],
  ]);
  const careDepartments = new Map<string, string>([
    [PH.wardA, PH.h1],
    [PH.wardH2, PH.h2],
  ]);
  const staffRow = (hospitalId: string, staffId: string, staffCode: string, departmentId: string): StaffRow => ({ hospitalId, staffId, staffCode, departmentId, active: true, transportWorker: false });
  /** Pharmacy staff of their department (identifier flag only; never a role grant on the client). */
  const pharmacists = new Set<string>([PH.pharmA, PH.pharmB, PH.pharmOther, PH.pharmH2]);
  /** MOCK assumption 2: the catalog and location administrator acts hospital-wide. */
  const administrators = new Set<string>([PH.admin]);
  for (const s of [
    staffRow(PH.h1, PH.doctorA, 'PDR-A1', PH.wardA),
    staffRow(PH.h1, PH.doctorOff, 'PDR-A2', PH.wardA),
    staffRow(PH.h1, PH.nurseA, 'PNR-A1', PH.wardA),
    staffRow(PH.h1, PH.pharmA, 'PPH-A1', PH.pharmDept),
    staffRow(PH.h1, PH.pharmB, 'PPH-A2', PH.pharmDept),
    staffRow(PH.h1, PH.pharmOther, 'PPH-B1', PH.pharmDept2),
    staffRow(PH.h1, PH.admin, 'PAD-A1', PH.pharmDept),
    staffRow(PH.h2, PH.doctorH2, 'PDR-H2', PH.wardH2),
    staffRow(PH.h2, PH.pharmH2, 'PPH-H2', PH.pharmDeptH2),
  ])
    shared.staff.set(s.staffId, s);
  for (const [encounterId, patientId, hospitalId, reference, team] of [
    [PH.encounter1, PH.patient1, PH.h1, 'SYN-PH-001', [PH.doctorA, PH.nurseA]],
    [PH.encounter2, PH.patient2, PH.h1, 'SYN-PH-002', [PH.doctorA]],
    [PH.encounterH2, PH.patientH2, PH.h2, 'SYN-PH-H2', [PH.doctorH2]],
  ] as const) {
    shared.encounters.set(encounterId, { hospitalId, encounterId, patientId, active: true, patientReference: reference });
    shared.careTeams.set(encounterId, new Set(team));
  }
  shared.rooms.set(PH.room1, { hospitalId: PH.h1, roomId: PH.room1, departmentId: PH.pharmDept, active: true });

  const units = new Map<string, UnitRow>();
  for (const u of [
    { unitId: PH.unitBase, hospitalId: PH.h1, code: 'SYN_BASE', label: 'Synthetic base unit', decimalPlaces: 6 },
    { unitId: PH.unitPack, hospitalId: PH.h1, code: 'SYN_PACK', label: 'Synthetic package', decimalPlaces: 0 },
    { unitId: PH.unitWhole, hospitalId: PH.h1, code: 'SYN_WHOLE', label: 'Synthetic whole unit', decimalPlaces: 0 },
    { unitId: PH.unitH2, hospitalId: PH.h2, code: 'SYN_BASE', label: 'Synthetic base unit', decimalPlaces: 6 },
  ])
    units.set(u.unitId, u);
  /** MOCK assumption 3: the specializations a revision may name (synthetic identifiers per hospital). */
  const specializations = new Map<string, string>([
    [PH.specA, PH.h1],
    [PH.specH2, PH.h2],
  ]);

  const products = new Map<string, ProductRow>();
  const revisions = new Map<string, RevisionRow>();
  const seedProduct = (hospitalId: string, productId: string, code: string, baseUnitId: string, active: boolean, revisionId: string, displayName: string, conversions: ConversionRow[], specializationId: string) => {
    products.set(productId, { productId, hospitalId, code, baseUnitId, active, version: 2, currentRevisionId: revisionId, revisions: [revisionId] });
    revisions.set(revisionId, { revisionId, productId, revision: 1, displayName, formCode: 'SYN_FORM_1', strengthLabel: 'SYN-STRENGTH-1', specializationId, conversions });
  };
  seedProduct(PH.h1, PH.productA, 'SYN_PRODUCT_A', PH.unitBase, true, PH.revA, 'SYN-PRODUCT-A', [{ conversionId: PH.convPackA, unitId: PH.unitPack, kind: 'PACKAGE', factor: 10n * SCALE }], PH.specA);
  seedProduct(PH.h1, PH.productB, 'SYN_PRODUCT_B', PH.unitWhole, true, PH.revB, 'SYN-PRODUCT-B', [], PH.specA);
  seedProduct(PH.h1, PH.productInactive, 'SYN_PRODUCT_X', PH.unitBase, false, PH.revInactive, 'SYN-PRODUCT-X', [], PH.specA);
  seedProduct(PH.h2, PH.productH2, 'SYN_PRODUCT_H', PH.unitH2, true, PH.revH2, 'SYN-PRODUCT-H', [], PH.specH2);

  const locations = new Map<string, LocationRow>();
  for (const l of [
    { locationId: PH.locMain, hospitalId: PH.h1, departmentId: PH.pharmDept, roomId: PH.room1, code: 'SYN_MAIN', label: 'Synthetic main store', kind: 'ORDINARY' as const },
    { locationId: PH.locSecond, hospitalId: PH.h1, departmentId: PH.pharmDept, roomId: null, code: 'SYN_SECOND', label: 'Synthetic second store', kind: 'ORDINARY' as const },
    { locationId: PH.locQuarantine, hospitalId: PH.h1, departmentId: PH.pharmDept, roomId: null, code: 'SYN_QUARANTINE', label: 'Synthetic quarantine', kind: 'QUARANTINE' as const },
    { locationId: PH.locDept2, hospitalId: PH.h1, departmentId: PH.pharmDept2, roomId: null, code: 'SYN_OTHER', label: 'Synthetic other store', kind: 'ORDINARY' as const },
    { locationId: PH.locH2, hospitalId: PH.h2, departmentId: PH.pharmDeptH2, roomId: null, code: 'SYN_MAIN', label: 'Synthetic main store', kind: 'ORDINARY' as const },
  ])
    locations.set(l.locationId, { ...l, active: true, version: 1 });

  const batches = new Map<string, BatchRow>();
  const balances = new Map<string, BalanceRow>();
  const ledger: LedgerRow[] = [];
  const restrictions = new Map<string, RestrictionRow>();
  const counts = new Map<string, CountRow>();
  const bkey = (locationId: string, batchId: string) => `${locationId}|${batchId}`;
  let seedSeq = 0;
  const seedBatch = (batchId: string, hospitalId: string, departmentId: string, productId: string, revisionId: string, lotCode: string, expiresOn: string | null, locationId: string, quantity: bigint, baseUnitId: string) => {
    batches.set(batchId, { batchId, hospitalId, departmentId, productId, revisionId, lotCode, expiresOn, safetyGeneration: 0 });
    balances.set(bkey(locationId, batchId), { locationId, batchId, physical: quantity * SCALE, balanceVersion: 1 });
    seedSeq += 1;
    const n = String(seedSeq).padStart(3, '0');
    ledger.push({ entryId: P(`7e${n}`), transactionId: P(`7d${n}`), kind: 'RECEIPT', locationId, batchId, baseUnitId, inputUnitId: baseUnitId, conversionId: null, inputQuantity: quantity * SCALE, signedQuantity: quantity * SCALE, recordedAt: SEEDED_AT });
  };
  seedBatch(PH.batchEarly, PH.h1, PH.pharmDept, PH.productA, PH.revA, 'SYN-LOT-EARLY', '2027-06-01', PH.locMain, 4n, PH.unitBase);
  seedBatch(PH.batchRecalled, PH.h1, PH.pharmDept, PH.productA, PH.revA, 'SYN-LOT-RECALLED', '2027-07-01', PH.locMain, 7n, PH.unitBase);
  seedBatch(PH.batchLate, PH.h1, PH.pharmDept, PH.productA, PH.revA, 'SYN-LOT-LATE', '2027-09-01', PH.locMain, 10n, PH.unitBase);
  seedBatch(PH.batchExpired, PH.h1, PH.pharmDept, PH.productA, PH.revA, 'SYN-LOT-EXPIRED', '2027-05-01', PH.locMain, 3n, PH.unitBase);
  seedBatch(PH.batchNoExpiry, PH.h1, PH.pharmDept, PH.productA, PH.revA, 'SYN-LOT-NOEXP', null, PH.locQuarantine, 2n, PH.unitBase);
  seedBatch(PH.batchB, PH.h1, PH.pharmDept, PH.productB, PH.revB, 'SYN-LOT-B', '2027-12-01', PH.locMain, 5n, PH.unitWhole);
  seedBatch(PH.batchH2, PH.h2, PH.pharmDeptH2, PH.productH2, PH.revH2, 'SYN-LOT-H2', '2027-12-01', PH.locH2, 5n, PH.unitH2);
  // A seeded active RECALL (the generation moved once when it was recorded).
  restrictions.set(PH.recallSeeded, { restrictionId: PH.recallSeeded, batchId: PH.batchRecalled, reason: 'RECALL', recordedAt: SEEDED_AT, clearedAt: null, recordedByStaffId: PH.pharmB });
  batches.get(PH.batchRecalled)!.safetyGeneration = 1;

  const requests = new Map<string, RequestRow>();
  const items = new Map<string, ItemRow>();
  const reservations = new Map<string, ReservationRow>();
  const preparations = new Map<string, PreparationRow>();
  const handovers = new Map<string, HandoverRow>();
  const lines = new Map<string, LineRow>();

  // ---------------------------------------------------------------- context
  const staffOf = (ctx: Ctx) => actorStaff(ctx.hospitalId);
  /** Care context: the acting staff is in the current Care team of the request's encounter ([PC] § Autorizimi dhe mbrojtja). */
  const isCare = (s: StaffRow | null, r: RequestRow): s is StaffRow => !!s && (shared.careTeams.get(r.encounterId)?.has(s.staffId) ?? false);
  /** Pharmacy context: pharmacy staff of the department ([PC] § Autorizimi dhe mbrojtja). */
  const isPharm = (s: StaffRow | null, departmentId: string): s is StaffRow => !!s && pharmacists.has(s.staffId) && s.departmentId === departmentId;
  const isAdmin = (s: StaffRow | null): s is StaffRow => !!s && administrators.has(s.staffId);
  /** MOCK assumption 4: a request is visible in its Care or its Pharmacy context only; otherwise it is the published 404. */
  const sees = (ctx: Ctx, r: RequestRow) => isCare(staffOf(ctx), r) || isPharm(staffOf(ctx), r.departmentId);
  const requestIn = (ctx: Ctx, requestId: string | undefined) => {
    const r = requestId ? requests.get(requestId) : undefined;
    return r && r.hospitalId === ctx.hospitalId ? r : null;
  };
  const itemIn = (ctx: Ctx, itemId: string) => {
    const i = items.get(itemId);
    return i && requestIn(ctx, i.requestId) ? i : null;
  };
  const requestOf = (i: ItemRow) => requests.get(i.requestId)!;
  const locationIn = (ctx: Ctx, locationId: unknown) => {
    const l = typeof locationId === 'string' ? locations.get(locationId) : undefined;
    return l && l.hospitalId === ctx.hospitalId ? l : null;
  };
  const batchIn = (ctx: Ctx, batchId: unknown) => {
    const b = typeof batchId === 'string' ? batches.get(batchId) : undefined;
    return b && b.hospitalId === ctx.hospitalId ? b : null;
  };
  const productIn = (ctx: Ctx, productId: unknown) => {
    const p = typeof productId === 'string' ? products.get(productId) : undefined;
    return p && p.hospitalId === ctx.hospitalId ? p : null;
  };
  const revisionIn = (ctx: Ctx, revisionId: unknown) => {
    const r = typeof revisionId === 'string' ? revisions.get(revisionId) : undefined;
    return r && productIn(ctx, r.productId) ? r : null;
  };
  const unitIn = (ctx: Ctx, unitId: unknown) => {
    const u = typeof unitId === 'string' ? units.get(unitId) : undefined;
    return u && u.hospitalId === ctx.hospitalId ? u : null;
  };

  // ---------------------------------------------------------------- derived stock facts (server side only)
  /** The hospital-local date of "now" ([PC]: expiry is reached at the start of the local date in the hospital zone). */
  const localToday = (hospitalId: string) => new Intl.DateTimeFormat('en-CA', { timeZone: shared.zones[hospitalId] ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now()));
  const activeRestrictions = (batchId: string) => [...restrictions.values()].filter((x) => x.batchId === batchId && x.clearedAt === null);
  const openCount = (locationId: string, batchId: string) => [...counts.values()].find((c) => c.locationId === locationId && c.batchId === batchId && c.disposition === null) ?? null;
  const isActiveReservation = (x: ReservationRow) => x.endReason === null;
  const reservationStatus = (x: ReservationRow) => (x.endReason !== null ? 'ENDED' : x.generation !== batches.get(x.batchId)!.safetyGeneration ? 'REVIEW_REQUIRED' : 'ACTIVE');
  const reservedAt = (locationId: string, batchId: string) => sum([...reservations.values()].filter((x) => isActiveReservation(x) && x.locationId === locationId && x.batchId === batchId).map((x) => x.quantity));
  /**
   * Classification in the narrative precedence ([PC] § Vendndodhja, loti dhe
   * disponueshmëria): recall, quarantine (location or restriction), unknown
   * expiry, expiry, any other restriction, an open count, an unavailable
   * location; only ELIGIBLE stock is eligible.
   */
  function classify(l: LocationRow, b: BatchRow): string {
    const active = activeRestrictions(b.batchId);
    if (active.some((x) => x.reason === 'RECALL')) return 'RECALLED';
    if (l.kind === 'QUARANTINE' || active.some((x) => x.reason === 'QUARANTINE')) return 'QUARANTINED';
    if (b.expiresOn === null) return 'UNKNOWN_EXPIRY';
    if (b.expiresOn <= localToday(b.hospitalId)) return 'EXPIRED';
    if (active.length > 0) return 'RESTRICTED';
    if (openCount(l.locationId, b.batchId)) return 'COUNT_PENDING';
    if (!l.active) return 'LOCATION_UNAVAILABLE';
    return 'ELIGIBLE';
  }
  function stockOf(bal: BalanceRow) {
    const l = locations.get(bal.locationId)!;
    const b = batches.get(bal.batchId)!;
    const classification = classify(l, b);
    const reserved = reservedAt(l.locationId, b.batchId);
    const eligible = classification === 'ELIGIBLE' ? bal.physical : 0n;
    const available = eligible > reserved ? eligible - reserved : 0n;
    return { l, b, classification, reserved, eligible, available };
  }
  const balanceOf = (locationId: string, batchId: string): BalanceRow => {
    const k = bkey(locationId, batchId);
    let bal = balances.get(k);
    if (!bal) {
      bal = { locationId, batchId, physical: 0n, balanceVersion: 0 };
      balances.set(k, bal);
    }
    return bal;
  };
  /** The base-unit factor of an input unit for a revision: the base unit (1) or a published conversion. */
  function conversionOf(rev: RevisionRow, unitId: unknown): { factor: bigint; conversionId: string | null } | null {
    const product = products.get(rev.productId)!;
    if (unitId === product.baseUnitId) return { factor: SCALE, conversionId: null };
    const c = rev.conversions.find((x) => x.unitId === unitId);
    return c ? { factor: c.factor, conversionId: c.conversionId } : null;
  }
  type Converted = { reply: Reply } | { input: bigint; base: bigint; conversionId: string | null; unitId: string };
  /**
   * An input quantity in `unitId` converted EXACTLY to the base unit. MOCK
   * assumption 5: more fractional digits than the unit allows, or a zero
   * quantity, is a 400; a unit that is neither the base unit nor a published
   * conversion, or a base amount that is not exact at six places, is a 409.
   */
  function convert(ctx: Ctx, rev: RevisionRow, unitId: unknown, quantity: unknown): Converted {
    const unit = unitIn(ctx, unitId);
    const conv = conversionOf(rev, unitId);
    if (!unit || !conv) return { reply: conflict() };
    const q = String(quantity);
    if (fractionDigits(q) > unit.decimalPlaces) return { reply: invalid() };
    const input = parseQuantity(q);
    if (input === 0n) return { reply: invalid() };
    const scaled = input * conv.factor;
    if (scaled % SCALE !== 0n) return { reply: conflict() };
    return { input, base: scaled / SCALE, conversionId: conv.conversionId, unitId: unit.unitId };
  }
  const post = (transactionId: string, kind: LedgerRow['kind'], locationId: string, b: BatchRow, inputUnitId: string, conversionId: string | null, input: bigint, signed: bigint) => {
    const bal = balanceOf(locationId, b.batchId);
    bal.physical += signed;
    bal.balanceVersion += 1;
    ledger.push({ entryId: id('pharmacy', '7e'), transactionId, kind, locationId, batchId: b.batchId, baseUnitId: products.get(b.productId)!.baseUnitId, inputUnitId, conversionId, inputQuantity: input, signedQuantity: signed, recordedAt: tick() });
  };
  /** Free physical stock that no reservation holds (transfers and disposals never take reserved stock). */
  const unreserved = (locationId: string, batchId: string) => {
    const bal = balances.get(bkey(locationId, batchId));
    return bal ? bal.physical - reservedAt(locationId, batchId) : 0n;
  };

  // ---------------------------------------------------------------- request facts
  const activeReservations = (i: ItemRow) => i.reservations.map((x) => reservations.get(x)!).filter(isActiveReservation);
  const latestPreparation = (i: ItemRow) => (i.preparations.length ? preparations.get(i.preparations[i.preparations.length - 1])! : null);
  const usable = (x: ReservationRow) => reservationStatus(x) === 'ACTIVE';
  /** An open preparation: pending verification, or approved, not issued, on reservations that are still usable. */
  const openPreparation = (i: ItemRow) => {
    const prep = latestPreparation(i);
    if (!prep || i.handoverId !== null) return null;
    if (prep.approved === null) return prep;
    return prep.approved && prep.reservationIds.every((x) => usable(reservations.get(x)!)) ? prep : null;
  };
  /** MOCK assumption 6: the allocation status projection of an item. */
  function allocationStatus(i: ItemRow): string {
    if (i.handoverId !== null) return 'ISSUED';
    const active = activeReservations(i);
    if (active.some((x) => !usable(x))) return 'ATTENTION_REQUIRED';
    const reserved = sum(active.map((x) => x.quantity));
    if (active.length > 0) return reserved === i.baseQuantity ? 'RESERVED' : 'PARTIAL';
    return i.reservations.length > 0 ? 'RELEASED' : 'UNALLOCATED';
  }
  /** MOCK assumption 7: the custody projection (null before issue). */
  const custodyStatus = (i: ItemRow) => {
    if (i.handoverId === null) return null;
    const h = handovers.get(i.handoverId)!;
    return h.accepted === null ? 'PENDING_RECEIPT' : h.accepted ? 'RECEIVED' : 'DISCREPANCY';
  };
  const cancelled = (i: ItemRow) => i.taskStatus === 'CANCELLED';

  // ---------------------------------------------------------------- projections (exactly the published shapes)
  const unitRow = (u: UnitRow) => ({ unitId: u.unitId, code: u.code, label: u.label, decimalPlaces: u.decimalPlaces });
  const catalogRow = (p: ProductRow) => {
    const r = revisions.get(p.currentRevisionId!)!;
    return { productId: p.productId, code: p.code, revisionId: r.revisionId, revision: r.revision, displayName: r.displayName, formCode: r.formCode, strengthLabel: r.strengthLabel, baseUnitId: p.baseUnitId };
  };
  const revisionRow = (r: RevisionRow) => {
    const p = products.get(r.productId)!;
    return {
      revisionId: r.revisionId,
      productId: p.productId,
      baseUnitId: p.baseUnitId,
      revision: r.revision,
      displayName: r.displayName,
      formCode: r.formCode,
      strengthLabel: r.strengthLabel,
      active: p.active && p.currentRevisionId === r.revisionId,
      productVersion: p.version,
    };
  };
  const conversionRow = (c: ConversionRow) => ({ conversionId: c.conversionId, inputUnitId: c.unitId, kind: c.kind, factor: formatQuantity(c.factor) });
  const locationRow = (l: LocationRow) => ({ locationId: l.locationId, code: l.code, label: l.label, kind: l.kind, active: l.active, version: l.version });
  const availabilityRow = (bal: BalanceRow) => {
    const s = stockOf(bal);
    return {
      batchId: s.b.batchId,
      lotCode: s.b.lotCode,
      productId: s.b.productId,
      revisionId: s.b.revisionId,
      baseUnitId: products.get(s.b.productId)!.baseUnitId,
      expiresOn: s.b.expiresOn,
      classification: s.classification,
      physicalQuantity: formatQuantity(bal.physical),
      eligibleQuantity: formatQuantity(s.eligible),
      reservedQuantity: formatQuantity(s.reserved),
      availableQuantity: formatQuantity(s.available),
      balanceVersion: bal.balanceVersion,
      safetyGeneration: s.b.safetyGeneration,
    };
  };
  const ledgerRow = (e: LedgerRow) => ({
    entryId: e.entryId,
    transactionId: e.transactionId,
    kind: e.kind,
    batchId: e.batchId,
    baseUnitId: e.baseUnitId,
    inputUnitId: e.inputUnitId,
    conversionId: e.conversionId,
    inputQuantity: formatQuantity(e.inputQuantity),
    signedQuantity: formatQuantity(e.signedQuantity),
    recordedAt: e.recordedAt,
  });
  const countRow = (c: CountRow) => ({
    countId: c.countId,
    batchId: c.batchId,
    recordedQuantity: formatQuantity(c.recordedQuantity),
    countedQuantity: formatQuantity(c.countedQuantity),
    reservedAtCount: formatQuantity(c.reservedAtCount),
    disposition: c.disposition,
    priorId: c.priorId,
    transactionId: c.transactionId,
  });
  const restrictionRow = (x: RestrictionRow) => ({ restrictionId: x.restrictionId, reason: x.reason, recordedAt: x.recordedAt, clearedAt: x.clearedAt });
  const requestRow = (r: RequestRow) => ({
    requestId: r.requestId,
    patientId: r.patientId,
    encounterId: r.encounterId,
    departmentId: r.departmentId,
    sourceDepartmentId: r.sourceDepartmentId,
    orderedByStaffId: r.orderedByStaffId,
    orderedAt: r.orderedAt,
    version: r.version,
    status: r.status,
    priority: r.priority,
  });
  const itemRow = (i: ItemRow) => {
    const prep = latestPreparation(i);
    return {
      itemId: i.itemId,
      itemPosition: i.itemPosition,
      productId: i.productId,
      revisionId: i.revisionId,
      displayName: revisions.get(i.revisionId)!.displayName,
      orderedUnitId: i.orderedUnitId,
      orderedQuantity: formatQuantity(i.orderedQuantity),
      baseUnitId: products.get(i.productId)!.baseUnitId,
      baseQuantity: formatQuantity(i.baseQuantity),
      reservedQuantity: formatQuantity(sum(activeReservations(i).map((x) => x.quantity))),
      reviewDecision: i.reviewDecision,
      taskStatus: i.taskStatus,
      allocationStatus: allocationStatus(i),
      preparationId: prep?.preparationId ?? null,
      verified: prep?.approved ?? null,
      handoverId: i.handoverId,
      custodyStatus: custodyStatus(i),
      replacesId: i.replacesId,
      dispositionReason: i.dispositionReason,
    };
  };
  const allocationRow = (x: ReservationRow) => {
    const b = batches.get(x.batchId)!;
    return {
      reservationId: x.reservationId,
      batchId: x.batchId,
      locationId: x.locationId,
      lotCode: b.lotCode,
      quantity: formatQuantity(x.quantity),
      baseUnitId: products.get(b.productId)!.baseUnitId,
      status: reservationStatus(x),
      endReason: x.endReason,
    };
  };
  const preparationRow = (x: PreparationRow) => ({
    preparationId: x.preparationId,
    revision: x.revision,
    quantity: formatQuantity(x.quantity),
    preparedByStaffId: x.preparedByStaffId,
    preparedAt: x.preparedAt,
    approved: x.approved,
    rejectionReason: x.rejectionReason,
    verifiedByStaffId: x.verifiedByStaffId,
    verifiedAt: x.verifiedAt,
  });
  const handoverRow = (h: HandoverRow) => ({
    handoverId: h.handoverId,
    preparationId: h.preparationId,
    issuedQuantity: formatQuantity(h.issuedQuantity),
    issuedByStaffId: h.issuedByStaffId,
    receiverStaffId: h.receiverStaffId,
    issuedAt: h.issuedAt,
    accepted: h.accepted,
    receivedQuantity: h.receivedQuantity === null ? null : formatQuantity(h.receivedQuantity),
    receivedAt: h.receivedAt,
    receivedByStaffId: h.receivedByStaffId,
  });
  const lineRow = (x: LineRow) => ({
    lineId: x.lineId,
    batchId: x.batchId,
    productId: x.productId,
    baseUnitId: x.baseUnitId,
    lotCode: x.lotCode,
    issuedQuantity: formatQuantity(x.issuedQuantity),
    returnedQuantity: formatQuantity(x.returnedQuantity),
    issuedAt: x.issuedAt,
    receiptStatus: x.receiptStatus,
    discrepancy: x.discrepancy,
  });

  // ---------------------------------------------------------------- command guards
  /**
   * Request commands: 404 (not in this hospital, or — MOCK assumption 4 — not visible to the actor's Care or Pharmacy context), then
   * the REQUEST version, then the acting context (403), then the state (409). The visibility check precedes the version so an actor who
   * cannot read the request learns nothing about it (not even its version) from a command; the earlier order answered 403 to a
   * pharmacist of another department, which contradicted assumption 4 (found by the first run of pharmacy-scenarios § I).
   */
  type Guard = { reply: Reply } | { r: RequestRow; s: StaffRow };
  function command(ctx: Ctx, r: RequestRow | null, context: (s: StaffRow | null, r: RequestRow) => boolean): Guard {
    if (!r || !sees(ctx, r)) return { reply: notFound() };
    if (ctx.b.version !== r.version) return { reply: stale() };
    const s = staffOf(ctx);
    if (!s || !context(s, r)) return { reply: forbidden() };
    if (r.status !== 'OPEN') return { reply: conflict() };
    return { r, s };
  }
  const pharmacy = (s: StaffRow | null, r: RequestRow) => isPharm(s, r.departmentId);
  type ItemGuard = { reply: Reply } | { r: RequestRow; s: StaffRow; i: ItemRow };
  function itemCommand(ctx: Ctx, context: (s: StaffRow | null, r: RequestRow) => boolean): ItemGuard {
    const i = itemIn(ctx, ctx.p.itemId);
    const g = command(ctx, i ? requestOf(i) : null, context);
    return 'reply' in g ? g : { ...g, i: i! };
  }
  const result = (field: string, value: string): Reply => resource({ [field]: value });
  /** MOCK assumption 8: every applied request command (the unversioned return included) raises the request version by one and appends one history event. */
  const applied = (r: RequestRow, eventType: string, resourceId: string, field: string, value: string): Reply => {
    r.version += 1;
    r.history.push({ eventType, resourceId, recordedAt: tick() });
    return result(field, value);
  };
  /** Stock commands: 404 (not in this hospital), then the pharmacy context of the department (403). */
  const stockActor = (ctx: Ctx, departmentId: string): StaffRow | null => {
    const s = staffOf(ctx);
    return isPharm(s, departmentId) ? s : null;
  };
  const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x));
  const endReservation = (x: ReservationRow, reason: 'RELEASED' | 'ISSUED') => {
    if (x.endReason === null) x.endReason = reason;
  };
  function newItem(r: RequestRow, productId: string, rev: RevisionRow, unitId: string, input: bigint, base: bigint, replacesId: string | null): ItemRow {
    const position = r.itemIds.length + 1;
    const i: ItemRow = {
      itemId: id('pharmacy', '01'),
      requestId: r.requestId,
      itemPosition: position,
      productId,
      revisionId: rev.revisionId,
      orderedUnitId: unitId,
      orderedQuantity: input,
      baseQuantity: base,
      reviewDecision: null,
      taskStatus: 'PENDING',
      assignments: [],
      dependencies: [],
      reservations: [],
      preparations: [],
      handoverId: null,
      replacesId,
      dispositionReason: null,
    };
    items.set(i.itemId, i);
    r.itemIds.push(i.itemId);
    return i;
  }
  /** The orderable current revision of a product of this hospital (an inactive product or one without a revision is not orderable). */
  const orderable = (ctx: Ctx, productId: unknown) => {
    const p = productIn(ctx, productId);
    return p && p.active && p.currentRevisionId ? revisions.get(p.currentRevisionId)! : null;
  };

  const handlers: Partial<Record<OperationId, Handler>> = {
    // ---------------- catalog ([PC] § Katalogu dhe identiteti)
    /** MOCK assumption 9: units, catalog rows and locations are ordered by code. */
    readPharmacyUnits: (ctx) => resource({ items: [...units.values()].filter((u) => u.hospitalId === ctx.hospitalId).sort((a, b) => a.code.localeCompare(b.code)).map(unitRow) }),
    configureUnitPharmacy: (ctx) => {
      if (!isAdmin(staffOf(ctx))) return forbidden();
      if ([...units.values()].some((u) => u.hospitalId === ctx.hospitalId && u.code === ctx.b.code)) return conflict();
      const u: UnitRow = { unitId: id('pharmacy', 'c0'), hospitalId: ctx.hospitalId, code: String(ctx.b.code), label: String(ctx.b.label), decimalPlaces: Number(ctx.b.decimalPlaces) };
      units.set(u.unitId, u);
      return result('unitId', u.unitId);
    },
    readPharmacyCatalog: (ctx) => page([...products.values()].filter((p) => p.hospitalId === ctx.hospitalId && p.active && p.currentRevisionId).sort((a, b) => a.code.localeCompare(b.code)).map(catalogRow), ctx.req, ctx.op),
    /**
     * Create or update a product by code. MOCK assumption 10: a new code
     * needs version 0 and starts at version 1; an existing code needs its
     * current version; the base unit of an existing product never changes.
     */
    configureProductPharmacy: (ctx) => {
      if (!isAdmin(staffOf(ctx))) return forbidden();
      if (!unitIn(ctx, ctx.b.baseUnitId)) return conflict();
      const existing = [...products.values()].find((p) => p.hospitalId === ctx.hospitalId && p.code === ctx.b.code);
      if (existing) {
        if (ctx.b.version !== existing.version) return stale();
        if (existing.baseUnitId !== ctx.b.baseUnitId) return conflict();
        existing.active = ctx.b.active === true;
        existing.version += 1;
        return result('productId', existing.productId);
      }
      if (ctx.b.version !== 0) return stale();
      const p: ProductRow = { productId: id('pharmacy', 'e0'), hospitalId: ctx.hospitalId, code: String(ctx.b.code), baseUnitId: String(ctx.b.baseUnitId), active: ctx.b.active === true, version: 1, currentRevisionId: null, revisions: [] };
      products.set(p.productId, p);
      return result('productId', p.productId);
    },
    /**
     * A new immutable revision ([PC] § Katalogu: revisions are versioned and
     * never rewritten). MOCK assumption 11: the specialization must be known,
     * every conversion unit must exist and differ from the base unit, one
     * conversion per unit, and a factor of zero is a 400.
     */
    publishProductPharmacy: (ctx) => {
      const p = productIn(ctx, ctx.p.productId);
      if (!p) return notFound();
      if (ctx.b.version !== p.version) return stale();
      if (!isAdmin(staffOf(ctx))) return forbidden();
      if (specializations.get(String(ctx.b.specializationId)) !== ctx.hospitalId) return conflict();
      const list = ctx.b.conversions as { unitId: string; kind: 'PACKAGE' | 'DISPENSING'; factor: string }[];
      if (list.some((c) => parseQuantity(c.factor) === 0n)) return invalid();
      if (list.some((c) => !unitIn(ctx, c.unitId) || c.unitId === p.baseUnitId) || new Set(list.map((c) => c.unitId)).size !== list.length) return conflict();
      const r: RevisionRow = {
        revisionId: id('pharmacy', 'e1'),
        productId: p.productId,
        revision: p.revisions.length + 1,
        displayName: String(ctx.b.displayName),
        formCode: String(ctx.b.formCode),
        strengthLabel: String(ctx.b.strengthLabel),
        specializationId: String(ctx.b.specializationId),
        conversions: list.map((c) => ({ conversionId: id('pharmacy', 'e2'), unitId: c.unitId, kind: c.kind, factor: parseQuantity(c.factor) })),
      };
      revisions.set(r.revisionId, r);
      p.revisions.push(r.revisionId);
      p.currentRevisionId = r.revisionId;
      p.version += 1;
      return result('revisionId', r.revisionId);
    },
    readPharmacyRevision: (ctx) => {
      const r = revisionIn(ctx, ctx.p.revisionId);
      return r ? resource(revisionRow(r)) : notFound();
    },
    readPharmacyConversions: (ctx) => {
      const r = revisionIn(ctx, ctx.p.revisionId);
      return r ? resource({ items: r.conversions.map(conversionRow) }) : notFound();
    },

    // ---------------- locations and lots
    /** Locations of a pharmacy department: its pharmacists or the administrator (MOCK assumption 2). */
    readPharmacyLocations: (ctx) => {
      if (pharmacyDepartments.get(ctx.p.departmentId) !== ctx.hospitalId) return notFound();
      const s = staffOf(ctx);
      if (!isPharm(s, ctx.p.departmentId) && !isAdmin(s)) return notFound();
      return resource({ items: [...locations.values()].filter((l) => l.departmentId === ctx.p.departmentId).sort((a, b) => a.code.localeCompare(b.code)).map(locationRow) });
    },
    /**
     * Create or update a location by code (MOCK assumption 10 for versions).
     * MOCK assumption 12: the kind of a location holding stock never changes;
     * a named room must be a room of this hospital.
     */
    configureLocationPharmacy: (ctx) => {
      if (pharmacyDepartments.get(ctx.p.departmentId) !== ctx.hospitalId) return notFound();
      if (!isAdmin(staffOf(ctx))) return forbidden();
      const roomId = (ctx.b.roomId as string | null | undefined) ?? null;
      if (roomId !== null && shared.rooms.get(roomId)?.hospitalId !== ctx.hospitalId) return conflict();
      const existing = [...locations.values()].find((l) => l.departmentId === ctx.p.departmentId && l.code === ctx.b.code);
      if (existing) {
        if (ctx.b.version !== existing.version) return stale();
        const holds = [...balances.values()].some((x) => x.locationId === existing.locationId && x.physical > 0n);
        if (holds && existing.kind !== ctx.b.kind) return conflict();
        Object.assign(existing, { roomId, label: String(ctx.b.label), kind: ctx.b.kind, active: ctx.b.active === true, version: existing.version + 1 });
        return result('locationId', existing.locationId);
      }
      if (ctx.b.version !== 0) return stale();
      const l: LocationRow = { locationId: id('pharmacy', 'f0'), hospitalId: ctx.hospitalId, departmentId: ctx.p.departmentId, roomId, code: String(ctx.b.code), label: String(ctx.b.label), kind: ctx.b.kind as LocationRow['kind'], active: ctx.b.active === true, version: 1 };
      locations.set(l.locationId, l);
      return result('locationId', l.locationId);
    },
    /** MOCK assumption 13: a lot code is unique per product of the hospital. */
    registerBatchPharmacy: (ctx) => {
      if (pharmacyDepartments.get(ctx.p.departmentId) !== ctx.hospitalId) return notFound();
      if (!stockActor(ctx, ctx.p.departmentId)) return forbidden();
      const rev = revisionIn(ctx, ctx.b.revisionId);
      if (!rev) return conflict();
      if ([...batches.values()].some((b) => b.hospitalId === ctx.hospitalId && b.productId === rev.productId && b.lotCode === ctx.b.lotCode)) return conflict();
      const b: BatchRow = { batchId: id('pharmacy', 'b1'), hospitalId: ctx.hospitalId, departmentId: ctx.p.departmentId, productId: rev.productId, revisionId: rev.revisionId, lotCode: String(ctx.b.lotCode), expiresOn: (ctx.b.expiresOn as string | null | undefined) ?? null, safetyGeneration: 0 };
      batches.set(b.batchId, b);
      return result('batchId', b.batchId);
    },
    /** Inventory reads: the pharmacists of the location's department (MOCK assumption 4: otherwise 404). MOCK assumption 14: availability in FEFO order. */
    readPharmacyAvailability: (ctx) => {
      const l = locationIn(ctx, ctx.p.locationId);
      if (!l || !isPharm(staffOf(ctx), l.departmentId)) return notFound();
      const product = ctx.q.get('productId');
      const rows = [...balances.values()]
        .filter((x) => x.locationId === l.locationId && (product === null || batches.get(x.batchId)!.productId === product))
        .sort((a, b) => fefoOrder(batches.get(a.batchId)!, batches.get(b.batchId)!));
      return page(rows.map(availabilityRow), ctx.req, ctx.op);
    },
    /** Receipt: a RECEIPT credit at the location ([PC] § Regjistri dhe ruajtja e stokut). A lot without expiry is quarantine-only. */
    receiveStockPharmacy: (ctx) => {
      const b = batchIn(ctx, ctx.p.batchId);
      const l = locationIn(ctx, ctx.b.locationId);
      if (!b || !l) return notFound();
      if (!stockActor(ctx, l.departmentId)) return forbidden();
      if (l.departmentId !== b.departmentId || !l.active || (b.expiresOn === null && l.kind !== 'QUARANTINE')) return conflict();
      const c = convert(ctx, revisions.get(b.revisionId)!, ctx.b.unitId, ctx.b.quantity);
      if ('reply' in c) return c.reply;
      const tx = id('pharmacy', '7d');
      post(tx, 'RECEIPT', l.locationId, b, c.unitId, c.conversionId, c.input, c.base);
      return result('transactionId', tx);
    },
    /**
     * Transfer: one transaction, a debit and a credit. MOCK assumption 15:
     * only unreserved physical stock moves; stock never leaves a quarantine
     * location for an ordinary one; a lot without expiry only moves to
     * quarantine.
     */
    transferStockPharmacy: (ctx) => {
      const b = batchIn(ctx, ctx.p.batchId);
      const from = locationIn(ctx, ctx.b.sourceLocationId);
      const to = locationIn(ctx, ctx.b.destinationLocationId);
      if (!b || !from || !to) return notFound();
      // The published transfer authorizes both stock departments before evaluating business state.
      if (!stockActor(ctx, from.departmentId) || !stockActor(ctx, to.departmentId)) return forbidden();
      if (from.locationId === to.locationId || !from.active || !to.active || from.kind !== 'ORDINARY') return conflict();
      if (b.expiresOn === null && to.kind !== 'QUARANTINE') return conflict();
      const c = convert(ctx, revisions.get(b.revisionId)!, ctx.b.unitId, ctx.b.quantity);
      if ('reply' in c) return c.reply;
      if (c.base > unreserved(from.locationId, b.batchId)) return conflict();
      const tx = id('pharmacy', '7d');
      post(tx, 'TRANSFER', from.locationId, b, c.unitId, c.conversionId, c.input, -c.base);
      post(tx, 'TRANSFER', to.locationId, b, c.unitId, c.conversionId, c.input, c.base);
      return result('transactionId', tx);
    },
    /** Disposal: a DISPOSAL debit of unreserved stock (MOCK assumption 15). */
    recordDisposalPharmacy: (ctx) => {
      const b = batchIn(ctx, ctx.p.batchId);
      const l = locationIn(ctx, ctx.b.locationId);
      if (!b || !l) return notFound();
      if (!stockActor(ctx, l.departmentId)) return forbidden();
      const c = convert(ctx, revisions.get(b.revisionId)!, ctx.b.unitId, ctx.b.quantity);
      if ('reply' in c) return c.reply;
      if (c.base > unreserved(l.locationId, b.batchId)) return conflict();
      const tx = id('pharmacy', '7d');
      post(tx, 'DISPOSAL', l.locationId, b, c.unitId, c.conversionId, c.input, -c.base);
      return result('transactionId', tx);
    },
    /** The immutable ledger ([PC] § Regjistri: append-only, compensating entries). MOCK assumption 9: chronological. */
    readPharmacyLedger: (ctx) => {
      const l = locationIn(ctx, ctx.p.locationId);
      if (!l || !isPharm(staffOf(ctx), l.departmentId)) return notFound();
      const batch = ctx.q.get('batchId');
      return page(ledger.filter((e) => e.locationId === l.locationId && (batch === null || e.batchId === batch)).map(ledgerRow), ctx.req, ctx.op);
    },
    /** Reconciliation ([PC] § Kufizime aktive dhe rakordimi): the recorded balance against the ledger sum, the reserved total against the allocations. */
    readPharmacyReconciliation: (ctx) => {
      const l = locationIn(ctx, ctx.p.locationId);
      if (!l || !isPharm(staffOf(ctx), l.departmentId)) return notFound();
      const batch = ctx.q.get('batchId');
      const rows = [...balances.values()]
        .filter((x) => x.locationId === l.locationId && (batch === null || x.batchId === batch))
        .sort((a, b) => a.batchId.localeCompare(b.batchId))
        .map((bal) => {
          const fromLedger = sum(ledger.filter((e) => e.locationId === bal.locationId && e.batchId === bal.batchId).map((e) => e.signedQuantity));
          const reserved = reservedAt(bal.locationId, bal.batchId);
          return {
            batchId: bal.batchId,
            recordedQuantity: formatQuantity(bal.physical),
            ledgerQuantity: formatQuantity(fromLedger),
            recordedReservedQuantity: formatQuantity(reserved),
            allocationQuantity: formatQuantity(reserved),
            consistent: fromLedger === bal.physical,
          };
        });
      return page(rows, ctx.req, ctx.op);
    },
    readPharmacyCounts: (ctx) => {
      const l = locationIn(ctx, ctx.p.locationId);
      if (!l || !isPharm(staffOf(ctx), l.departmentId)) return notFound();
      const batch = ctx.q.get('batchId');
      return page([...counts.values()].filter((c) => c.locationId === l.locationId && (batch === null || c.batchId === batch)).map(countRow), ctx.req, ctx.op);
    },
    /**
     * A count records the counted quantity against the recorded balance
     * ([PC] § Kufizime aktive dhe rakordimi). MOCK assumption 16: one open
     * count per lot and location; naming it as `replacesId` supersedes it.
     */
    recordCountPharmacy: (ctx) => {
      const b = batchIn(ctx, ctx.p.batchId);
      const l = locationIn(ctx, ctx.b.locationId);
      const bal = b && l ? balances.get(bkey(l.locationId, b.batchId)) : undefined;
      if (!b || !l || !bal) return notFound();
      if (ctx.b.balanceVersion !== bal.balanceVersion) return stale();
      const s = stockActor(ctx, l.departmentId);
      if (!s) return forbidden();
      const open = openCount(l.locationId, b.batchId);
      const replacesId = (ctx.b.replacesId as string | null | undefined) ?? null;
      if ((open?.countId ?? null) !== replacesId) return conflict();
      if (fractionDigits(String(ctx.b.quantity)) > units.get(products.get(b.productId)!.baseUnitId)!.decimalPlaces) return invalid();
      if (open) open.disposition = 'SUPERSEDED';
      const c: CountRow = {
        countId: id('pharmacy', '8c'),
        locationId: l.locationId,
        batchId: b.batchId,
        recordedQuantity: bal.physical,
        countedQuantity: parseQuantity(String(ctx.b.quantity)),
        reservedAtCount: reservedAt(l.locationId, b.batchId),
        disposition: null,
        priorId: replacesId,
        transactionId: null,
        recordedByStaffId: s.staffId,
      };
      counts.set(c.countId, c);
      return result('countId', c.countId);
    },
    /**
     * Approval by ANOTHER actor ([PC]: counts and adjustments need another
     * approver; refused for the recorder with 403). A difference posts an
     * ADJUSTMENT (compensating) entry. MOCK assumption 17: an adjustment below
     * the reserved quantity is a 409; approval raises the balance version.
     */
    approveCountPharmacy: (ctx) => {
      const c = counts.get(ctx.p.countId);
      const l = c ? locationIn(ctx, c.locationId) : null;
      if (!c || !l) return notFound();
      const bal = balances.get(bkey(c.locationId, c.batchId))!;
      if (ctx.b.balanceVersion !== bal.balanceVersion) return stale();
      const s = stockActor(ctx, l.departmentId);
      if (!s || s.staffId === c.recordedByStaffId) return forbidden();
      if (c.disposition !== null) return conflict();
      const difference = c.countedQuantity - bal.physical;
      if (difference === 0n) {
        c.disposition = 'CONFIRMED';
        bal.balanceVersion += 1;
        return result('countId', c.countId);
      }
      if (c.countedQuantity < reservedAt(c.locationId, c.batchId)) return conflict();
      const b = batches.get(c.batchId)!;
      const tx = id('pharmacy', '7d');
      const base = products.get(b.productId)!.baseUnitId;
      post(tx, 'ADJUSTMENT', c.locationId, b, base, null, difference < 0n ? -difference : difference, difference);
      c.disposition = 'ADJUSTED';
      c.transactionId = tx;
      return result('countId', c.countId);
    },
    readPharmacyRestrictions: (ctx) => {
      const b = batchIn(ctx, ctx.p.batchId);
      if (!b || !isPharm(staffOf(ctx), b.departmentId)) return notFound();
      return page([...restrictions.values()].filter((x) => x.batchId === b.batchId).map(restrictionRow), ctx.req, ctx.op);
    },
    /**
     * A restriction (quarantine, recall, …) takes the lot out of eligible
     * stock at once and moves its safety generation, so every live
     * reservation on it needs review ([PC] § Kufizime aktive).
     */
    restrictBatchPharmacy: (ctx) => {
      const b = batchIn(ctx, ctx.p.batchId);
      if (!b) return notFound();
      if (ctx.b.safetyGeneration !== b.safetyGeneration) return stale();
      const s = stockActor(ctx, b.departmentId);
      if (!s) return forbidden();
      const x: RestrictionRow = { restrictionId: id('pharmacy', 'b2'), batchId: b.batchId, reason: ctx.b.reason as RestrictionRow['reason'], recordedAt: tick(), clearedAt: null, recordedByStaffId: s.staffId };
      restrictions.set(x.restrictionId, x);
      b.safetyGeneration += 1;
      return result('restrictionId', x.restrictionId);
    },
    /** Clearance by ANOTHER actor with the current generation ([PC]); refused for the recorder with 403. */
    clearRestrictionPharmacy: (ctx) => {
      const x = restrictions.get(ctx.p.restrictionId);
      const b = x ? batchIn(ctx, x.batchId) : null;
      if (!x || !b) return notFound();
      if (ctx.b.safetyGeneration !== b.safetyGeneration) return stale();
      const s = stockActor(ctx, b.departmentId);
      if (!s || s.staffId === x.recordedByStaffId) return forbidden();
      if (x.clearedAt !== null) return conflict();
      x.clearedAt = tick();
      b.safetyGeneration += 1;
      return result('restrictionId', x.restrictionId);
    },

    // ---------------- requests ([PC] § Gjendjet dhe kalimet)
    /** MOCK assumption 9: newest first; only requests of the caller's Care or Pharmacy context. */
    readPharmacyRequests: (ctx) => {
      const dept = ctx.q.get('departmentId');
      const enc = ctx.q.get('encounterId');
      const rows = [...requests.values()]
        .filter((r) => r.hospitalId === ctx.hospitalId && sees(ctx, r) && (dept === null || r.departmentId === dept) && (enc === null || r.encounterId === enc))
        .sort((a, b) => (a.orderedAt === b.orderedAt ? b.requestId.localeCompare(a.requestId) : b.orderedAt.localeCompare(a.orderedAt)));
      return page(rows.map(requestRow), ctx.req, ctx.op);
    },
    readPharmacyRequest: (ctx) => {
      const r = requestIn(ctx, ctx.p.requestId);
      return r && sees(ctx, r) ? resource(requestRow(r)) : notFound();
    },
    /**
     * Creation in the Care context of the encounter ([PAPI] PH-API-05:
     * patient, encounter and requesting professional integrity). MOCK
     * assumption 18: a patient / encounter mismatch, an unknown department
     * or a product that is not orderable is a 409; requests start at
     * version 0.
     */
    createRequestPharmacy: (ctx) => {
      const s = staffOf(ctx);
      const enc = shared.encounters.get(String(ctx.b.encounterId));
      if (!enc || enc.hospitalId !== ctx.hospitalId || !enc.active || enc.patientId !== ctx.b.patientId) return conflict();
      if (!s || !(shared.careTeams.get(enc.encounterId)?.has(s.staffId) ?? false)) return forbidden();
      if (pharmacyDepartments.get(String(ctx.b.departmentId)) !== ctx.hospitalId || careDepartments.get(String(ctx.b.sourceDepartmentId)) !== ctx.hospitalId) return conflict();
      const lines_ = ctx.b.items as { productId: string; unitId: string; quantity: string }[];
      const converted: { productId: string; rev: RevisionRow; unitId: string; input: bigint; base: bigint }[] = [];
      for (const x of lines_) {
        const rev = orderable(ctx, x.productId);
        if (!rev) return conflict();
        const c = convert(ctx, rev, x.unitId, x.quantity);
        if ('reply' in c) return c.reply;
        converted.push({ productId: x.productId, rev, unitId: c.unitId, input: c.input, base: c.base });
      }
      const at_ = tick();
      const r: RequestRow = {
        requestId: id('pharmacy', '0b'),
        hospitalId: ctx.hospitalId,
        patientId: enc.patientId,
        encounterId: enc.encounterId,
        departmentId: String(ctx.b.departmentId),
        sourceDepartmentId: String(ctx.b.sourceDepartmentId),
        orderedByStaffId: s.staffId,
        orderedAt: at_,
        version: 0,
        status: 'OPEN',
        priority: ctx.b.priority as RequestRow['priority'],
        itemIds: [],
        history: [{ eventType: 'pharmacy.request.created', resourceId: '', recordedAt: at_ }],
      };
      r.history[0].resourceId = r.requestId;
      requests.set(r.requestId, r);
      for (const x of converted) newItem(r, x.productId, x.rev, x.unitId, x.input, x.base, null);
      return result('requestId', r.requestId);
    },
    readPharmacyItems: (ctx) => {
      const r = requestIn(ctx, ctx.p.requestId);
      return r && sees(ctx, r) ? resource({ items: r.itemIds.map((x) => itemRow(items.get(x)!)) }) : notFound();
    },
    readPharmacyHistory: (ctx) => {
      const r = requestIn(ctx, ctx.p.requestId);
      return r && sees(ctx, r) ? page(r.history, ctx.req, ctx.op) : notFound();
    },
    /**
     * Pharmacy review of one item. MOCK assumption 19: only an unreviewed
     * item is reviewed; APPROVED carries no reason, CLARIFICATION and
     * REJECTED need one (400); REJECTED ends the item.
     */
    reviewItemPharmacy: (ctx) => {
      const g = itemCommand(ctx, pharmacy);
      if ('reply' in g) return g.reply;
      const reason = (ctx.b.reason as string | null | undefined) ?? null;
      if ((ctx.b.decision === 'APPROVED') !== (reason === null)) return invalid();
      if (cancelled(g.i) || g.i.reviewDecision !== null) return conflict();
      g.i.reviewDecision = ctx.b.decision as ItemRow['reviewDecision'];
      if (ctx.b.decision === 'REJECTED') {
        g.i.taskStatus = 'CANCELLED';
        g.i.dispositionReason = reason;
      }
      return applied(g.r, 'pharmacy.item.reviewed', g.i.itemId, 'reviewId', id('pharmacy', '0e'));
    },
    /**
     * Correction by the orderer: a replacement item ([PC]: corrections create
     * new rows, never rewrite). MOCK assumption 20: allowed before any
     * reservation or preparation, on an unreviewed item or one under
     * CLARIFICATION; the original ends with QUANTITY_CORRECTION.
     */
    correctItemPharmacy: (ctx) => {
      const g = itemCommand(ctx, isCare);
      if ('reply' in g) return g.reply;
      const i = g.i;
      if (cancelled(i) || i.reservations.length > 0 || i.preparations.length > 0 || (i.reviewDecision !== null && i.reviewDecision !== 'CLARIFICATION')) return conflict();
      const rev = revisions.get(i.revisionId)!;
      const c = convert(ctx, rev, ctx.b.unitId, ctx.b.quantity);
      if ('reply' in c) return c.reply;
      const next = newItem(g.r, i.productId, rev, c.unitId, c.input, c.base, i.itemId);
      i.taskStatus = 'CANCELLED';
      i.dispositionReason = 'QUANTITY_CORRECTION';
      return applied(g.r, 'pharmacy.item.corrected', next.itemId, 'itemId', next.itemId);
    },
    /** Cancellation by the orderer before issue; live reservations end as RELEASED (MOCK assumption 21). */
    cancelItemPharmacy: (ctx) => {
      const g = itemCommand(ctx, isCare);
      if ('reply' in g) return g.reply;
      if (cancelled(g.i) || g.i.handoverId !== null) return conflict();
      for (const x of activeReservations(g.i)) endReservation(x, 'RELEASED');
      g.i.taskStatus = 'CANCELLED';
      g.i.dispositionReason = String(ctx.b.reason);
      return applied(g.r, 'pharmacy.item.cancelled', g.i.itemId, 'itemId', g.i.itemId);
    },
    /** MOCK assumption 22: a predecessor is another item of the same request, once. */
    addDependencyPharmacy: (ctx) => {
      const g = itemCommand(ctx, pharmacy);
      if ('reply' in g) return g.reply;
      const pred = String(ctx.b.predecessorId);
      if (cancelled(g.i) || pred === g.i.itemId || !g.r.itemIds.includes(pred) || g.i.dependencies.some((d) => d.predecessorId === pred)) return conflict();
      const d = { dependencyId: id('pharmacy', '0f'), predecessorId: pred, rule: String(ctx.b.rule) };
      g.i.dependencies.push(d);
      return applied(g.r, 'pharmacy.dependency.added', d.dependencyId, 'dependencyId', d.dependencyId);
    },
    /** MOCK assumption 23: an approved item is assigned to an active pharmacist of the request's department; a live offer is only replaced with `replaceActive`. */
    assignItemPharmacy: (ctx) => {
      const g = itemCommand(ctx, pharmacy);
      if ('reply' in g) return g.reply;
      const i = g.i;
      const target = shared.staff.get(String(ctx.b.staffId));
      if (cancelled(i) || i.reviewDecision !== 'APPROVED' || !['PENDING', 'ASSIGNED', 'ACCEPTED'].includes(i.taskStatus)) return conflict();
      if (!target || !target.active || !isPharm(target, g.r.departmentId)) return conflict();
      const live = i.assignments.find((a) => a.status === 'OFFERED' || a.status === 'ACCEPTED');
      if (live && ctx.b.replaceActive !== true) return conflict();
      if (live) live.status = 'REPLACED';
      const a: Assignment = { assignmentId: id('pharmacy', '0a'), staffId: target.staffId, status: 'OFFERED' };
      i.assignments.push(a);
      i.taskStatus = 'ASSIGNED';
      return applied(g.r, 'pharmacy.assignment.offered', a.assignmentId, 'assignmentId', a.assignmentId);
    },
    /** Only the offered pharmacist responds (403 otherwise). */
    respondAssignmentPharmacy: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      const a = i?.assignments.find((x) => x.assignmentId === ctx.p.assignmentId);
      const g = command(ctx, i && a ? requestOf(i) : null, (s, r) => pharmacy(s, r) && s!.staffId === a!.staffId);
      if ('reply' in g) return g.reply;
      if (a!.status !== 'OFFERED' || cancelled(i!)) return conflict();
      a!.status = ctx.b.accepted === true ? 'ACCEPTED' : 'DECLINED';
      i!.taskStatus = ctx.b.accepted === true ? 'ACCEPTED' : 'PENDING';
      return applied(g.r, ctx.b.accepted === true ? 'pharmacy.assignment.accepted' : 'pharmacy.assignment.declined', a!.assignmentId, 'assignmentId', a!.assignmentId);
    },
    /**
     * SERVER FEFO ([PC] § Vendndodhja, loti dhe disponueshmëria; [PAPI]
     * PH-API-07/08): the client names a location only; the lots are chosen
     * here in `expires_on, batch.id` order among ELIGIBLE stock of the item's
     * revision. `allowPartial=false` with a shortfall reserves nothing (409).
     * MOCK assumption 24: reservation needs an approved, accepted item at an
     * active ordinary location of the request's department.
     */
    reserveStockPharmacy: (ctx) => {
      const g = itemCommand(ctx, pharmacy);
      if ('reply' in g) return g.reply;
      const i = g.i;
      const l = locationIn(ctx, ctx.b.locationId);
      if (!l) return notFound();
      if (cancelled(i) || i.reviewDecision !== 'APPROVED' || !['ACCEPTED', 'IN_PROGRESS'].includes(i.taskStatus) || i.handoverId !== null || openPreparation(i)) return conflict();
      if (l.departmentId !== g.r.departmentId || l.kind !== 'ORDINARY' || !l.active) return conflict();
      let needed = i.baseQuantity - sum(activeReservations(i).map((x) => x.quantity));
      if (needed <= 0n) return conflict();
      const candidates = [...balances.values()]
        .filter((bal) => bal.locationId === l.locationId && batches.get(bal.batchId)!.revisionId === i.revisionId)
        .map(stockOf)
        .filter((s) => s.classification === 'ELIGIBLE' && s.available > 0n)
        .sort((a, b) => fefoOrder(a.b, b.b));
      const total = sum(candidates.map((s) => s.available));
      if (total === 0n || (total < needed && ctx.b.allowPartial !== true)) return conflict();
      for (const s of candidates) {
        if (needed === 0n) break;
        const take = s.available < needed ? s.available : needed;
        const x: ReservationRow = { reservationId: id('pharmacy', '9a'), itemId: i.itemId, batchId: s.b.batchId, locationId: l.locationId, quantity: take, generation: s.b.safetyGeneration, endReason: null };
        reservations.set(x.reservationId, x);
        i.reservations.push(x.reservationId);
        needed -= take;
      }
      i.taskStatus = 'IN_PROGRESS';
      return applied(g.r, 'pharmacy.stock.reserved', i.itemId, 'itemId', i.itemId);
    },
    /** Release of every live reservation of the item. MOCK assumption 25: refused while a preparation awaits verification or after issue. */
    releaseStockPharmacy: (ctx) => {
      const g = itemCommand(ctx, pharmacy);
      if ('reply' in g) return g.reply;
      const live = activeReservations(g.i);
      if (live.length === 0 || g.i.handoverId !== null || latestPreparation(g.i)?.approved === null) return conflict();
      for (const x of live) endReservation(x, 'RELEASED');
      return applied(g.r, 'pharmacy.stock.released', g.i.itemId, 'itemId', g.i.itemId);
    },
    readPharmacyAllocations: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      return i && sees(ctx, requestOf(i)) ? page(i.reservations.map((x) => allocationRow(reservations.get(x)!)), ctx.req, ctx.op) : notFound();
    },
    /**
     * Preparation names the EXACT live reservations and the FULL quantity
     * ([PC] § Gjendjet dhe kalimet). MOCK assumption 26: the named set equals
     * the item's live reservations, all usable, their sum equals the base
     * quantity and no other preparation is open.
     */
    prepareItemPharmacy: (ctx) => {
      const g = itemCommand(ctx, pharmacy);
      if ('reply' in g) return g.reply;
      const i = g.i;
      const named = ctx.b.reservationIds as string[];
      if (new Set(named).size !== named.length) return invalid();
      const live = activeReservations(i);
      const quantity = parseQuantity(String(ctx.b.quantity));
      if (cancelled(i) || i.handoverId !== null || openPreparation(i) || !sameSet(named, live.map((x) => x.reservationId)) || !live.every(usable)) return conflict();
      const reserved = sum(live.map((x) => x.quantity));
      if (reserved !== i.baseQuantity || quantity !== i.baseQuantity) return conflict();
      const x: PreparationRow = {
        preparationId: id('pharmacy', '9b'),
        itemId: i.itemId,
        revision: i.preparations.length + 1,
        quantity,
        reservationIds: [...named],
        preparedByStaffId: g.s.staffId,
        preparedAt: tick(),
        approved: null,
        rejectionReason: null,
        verifiedByStaffId: null,
        verifiedAt: null,
      };
      preparations.set(x.preparationId, x);
      i.preparations.push(x.preparationId);
      i.taskStatus = 'PENDING_VERIFICATION';
      return applied(g.r, 'pharmacy.preparation.recorded', x.preparationId, 'preparationId', x.preparationId);
    },
    readPharmacyPreparations: (ctx) => {
      const i = itemIn(ctx, ctx.p.itemId);
      return i && sees(ctx, requestOf(i)) ? page(i.preparations.map((x) => preparationRow(preparations.get(x)!)), ctx.req, ctx.op) : notFound();
    },
    /**
     * INDEPENDENT verification ([PC]: the verifier is a different person;
     * [PAPI] PH-API-11): the preparer is refused with 403. A rejection needs
     * a reason (MOCK assumption 27: 400 otherwise) and leaves the
     * reservations for a new preparation.
     */
    verifyPreparationPharmacy: (ctx) => {
      const x = preparations.get(ctx.p.preparationId);
      const i = x ? itemIn(ctx, x.itemId) : null;
      const g = command(ctx, i ? requestOf(i) : null, (s, r) => pharmacy(s, r) && s!.staffId !== x!.preparedByStaffId);
      if ('reply' in g) return g.reply;
      const reason = (ctx.b.reason as string | null | undefined) ?? null;
      if ((ctx.b.approved === true) !== (reason === null)) return invalid();
      if (x!.approved !== null || !x!.reservationIds.every((r) => usable(reservations.get(r)!))) return conflict();
      x!.approved = ctx.b.approved === true;
      x!.rejectionReason = reason;
      x!.verifiedByStaffId = g.s.staffId;
      x!.verifiedAt = tick();
      i!.taskStatus = x!.approved ? 'VERIFIED' : 'IN_PROGRESS';
      return applied(g.r, x!.approved ? 'pharmacy.preparation.verified' : 'pharmacy.preparation.rejected', x!.preparationId, 'preparationId', x!.preparationId);
    },
    /**
     * Issue of the EXACT verified preparation to a NAMED receiver ([PC]; [PAPI]
     * PH-API-12): the ledger is debited (ISSUE) per reserved lot, the
     * reservations end as ISSUED and a handover awaits the receiver. Issue is
     * not receipt, and neither is administration. MOCK assumption 28: the
     * receiver is a member of the encounter's current Care team (409
     * otherwise); the pharmacy task is COMPLETED at issue.
     */
    issueItemPharmacy: (ctx) => {
      const x = preparations.get(ctx.p.preparationId);
      const i = x ? itemIn(ctx, x.itemId) : null;
      const g = command(ctx, i ? requestOf(i) : null, pharmacy);
      if ('reply' in g) return g.reply;
      const receiver = String(ctx.b.receiverStaffId);
      if (x!.approved !== true || i!.handoverId !== null || cancelled(i!) || latestPreparation(i!) !== x || !x!.reservationIds.every((r) => usable(reservations.get(r)!))) return conflict();
      if (!(shared.careTeams.get(g.r.encounterId)?.has(receiver) ?? false)) return conflict();
      const tx = id('pharmacy', '7d');
      const issuedAt = tick();
      const h: HandoverRow = {
        handoverId: id('pharmacy', '9c'),
        hospitalId: ctx.hospitalId,
        requestId: g.r.requestId,
        itemId: i!.itemId,
        preparationId: x!.preparationId,
        issuedQuantity: x!.quantity,
        issuedByStaffId: g.s.staffId,
        receiverStaffId: receiver,
        issuedAt,
        accepted: null,
        receivedQuantity: null,
        receivedAt: null,
        receivedByStaffId: null,
        lineIds: [],
      };
      for (const rid of x!.reservationIds) {
        const res = reservations.get(rid)!;
        const b = batches.get(res.batchId)!;
        const base = products.get(b.productId)!.baseUnitId;
        post(tx, 'ISSUE', res.locationId, b, base, null, res.quantity, -res.quantity);
        endReservation(res, 'ISSUED');
        const line: LineRow = { lineId: id('pharmacy', '9d'), handoverId: h.handoverId, batchId: b.batchId, productId: b.productId, baseUnitId: base, lotCode: b.lotCode, issuedQuantity: res.quantity, returnedQuantity: 0n, issuedAt, receiptStatus: 'PENDING', discrepancy: null };
        lines.set(line.lineId, line);
        h.lineIds.push(line.lineId);
      }
      handovers.set(h.handoverId, h);
      i!.handoverId = h.handoverId;
      i!.taskStatus = 'COMPLETED';
      return applied(g.r, 'pharmacy.handover.issued', h.handoverId, 'handoverId', h.handoverId);
    },
    readPharmacyHandover: (ctx) => {
      const h = handovers.get(ctx.p.handoverId);
      const r = h ? requestIn(ctx, h.requestId) : null;
      return h && r && sees(ctx, r) ? resource(handoverRow(h)) : notFound();
    },
    readPharmacyHandoverLines: (ctx) => {
      const h = handovers.get(ctx.p.handoverId);
      const r = h ? requestIn(ctx, h.requestId) : null;
      return h && r && sees(ctx, r) ? page(h.lineIds.map((x) => lineRow(lines.get(x)!)), ctx.req, ctx.op) : notFound();
    },
    /**
     * Receipt by the NAMED receiver only ([PC]: acceptance or a discrepancy is
     * the evidence of the custody transfer; [PAPI] PH-API-13). It records
     * custody, NOT administration ([PC]: administration needs its own
     * clinical contract). MOCK assumption 29: the body version is the
     * REQUEST version; acceptance states the issued quantity and no
     * discrepancy, a refusal names one (400 otherwise); the received
     * quantity never exceeds the issued one.
     */
    confirmHandoverPharmacy: (ctx) => {
      const h = handovers.get(ctx.p.handoverId);
      const r = h ? requestIn(ctx, h.requestId) : null;
      const g = command(ctx, r && sees(ctx, r) ? r : null, (s) => !!s && s.staffId === h!.receiverStaffId);
      if ('reply' in g) return g.reply;
      const quantity = parseQuantity(String(ctx.b.quantity));
      const discrepancy = (ctx.b.discrepancy as string | null | undefined) ?? null;
      const accepted = ctx.b.accepted === true;
      if (accepted ? discrepancy !== null || quantity !== h!.issuedQuantity : discrepancy === null || quantity > h!.issuedQuantity) return invalid();
      if (h!.accepted !== null) return conflict();
      h!.accepted = accepted;
      h!.receivedQuantity = quantity;
      h!.receivedAt = tick();
      h!.receivedByStaffId = g.s.staffId;
      for (const x of h!.lineIds) {
        const line = lines.get(x)!;
        line.receiptStatus = accepted ? 'ACCEPTED' : 'DISCREPANCY';
        line.discrepancy = discrepancy;
      }
      return applied(g.r, accepted ? 'pharmacy.handover.received' : 'pharmacy.handover.discrepancy', h!.handoverId, 'handoverId', h!.handoverId);
    },
    /**
     * A return goes to QUARANTINE against one issue line, within the quantity
     * not yet returned ([PC] § Kthimi; [PAPI] PH-API-14): a RETURN credit at
     * the quarantine location; it never re-enters ordinary stock by itself.
     * MOCK assumption 30: the product and lot must be those of the line and
     * the quarantine location an active QUARANTINE location of the
     * request's department.
     */
    recordReturnPharmacy: (ctx) => {
      const line = lines.get(ctx.p.lineId);
      const h = line ? handovers.get(line.handoverId)! : null;
      const r = h ? requestIn(ctx, h.requestId) : null;
      if (!line || !r || !sees(ctx, r)) return notFound();
      const s = staffOf(ctx);
      if (!isPharm(s, r.departmentId)) return forbidden();
      const q = locationIn(ctx, ctx.b.quarantineLocationId);
      if (ctx.b.productId !== line.productId || ctx.b.batchId !== line.batchId || !q || q.kind !== 'QUARANTINE' || !q.active || q.departmentId !== r.departmentId) return conflict();
      const b = batches.get(line.batchId)!;
      const c = convert(ctx, revisions.get(b.revisionId)!, ctx.b.unitId, ctx.b.quantity);
      if ('reply' in c) return c.reply;
      if (line.returnedQuantity + c.base > line.issuedQuantity) return conflict();
      post(id('pharmacy', '7d'), 'RETURN', q.locationId, b, c.unitId, c.conversionId, c.input, c.base);
      line.returnedQuantity += c.base;
      const returnId = id('pharmacy', '9e');
      return applied(r, 'pharmacy.return.recorded', returnId, 'returnId', returnId);
    },
    /**
     * Final closure ([PAPI] PH-API-17). MOCK assumption 31: every item is
     * cancelled, or issued and its receipt recorded (accepted or with a
     * discrepancy).
     */
    closeRequestPharmacy: (ctx) => {
      const g = command(ctx, requestIn(ctx, ctx.p.requestId), pharmacy);
      if ('reply' in g) return g.reply;
      const list = g.r.itemIds.map((x) => items.get(x)!);
      if (!list.every((i) => cancelled(i) || (i.handoverId !== null && handovers.get(i.handoverId)!.accepted !== null))) return conflict();
      g.r.status = 'COMPLETED';
      return applied(g.r, 'pharmacy.request.completed', g.r.requestId, 'requestId', g.r.requestId);
    },
  };

  /** FEFO order: `expires_on` (a lot without expiry last), then `batch.id`. */
  function fefoOrder(a: BatchRow, b: BatchRow): number {
    if (a.expiresOn !== b.expiresOn) {
      if (a.expiresOn === null) return 1;
      if (b.expiresOn === null) return -1;
      return a.expiresOn < b.expiresOn ? -1 : 1;
    }
    return a.batchId < b.batchId ? -1 : a.batchId > b.batchId ? 1 : 0;
  }

  core.register(PH_PREFIX, handlers);

  return {
    request: (requestId: string) => requests.get(requestId)!,
    item: (itemId: string) => items.get(itemId)!,
    preparation: (preparationId: string) => preparations.get(preparationId)!,
    handover: (handoverId: string) => handovers.get(handoverId)!,
    /** Every ledger entry (test assertions: append-only, never rewritten). */
    ledger: () => ledger.map((e) => ({ ...e })),
    balance: (locationId: string, batchId: string) => balances.get(bkey(locationId, batchId)) ?? null,
    batch: (batchId: string) => batches.get(batchId)!,
    /** The lines of a handover (test assertions). */
    lines: (handoverId: string) => handovers.get(handoverId)!.lineIds.map((x) => lines.get(x)!),
    /** `n` extra synthetic requests of encounter 1 (pagination scenarios); fixed identifiers and instants. */
    bulkRequests(n: number) {
      const rev = revisions.get(PH.revA)!;
      for (let k = 0; k < n; k += 1) {
        const orderedAt = new Date(Date.parse(SEEDED_AT) + k * 1000).toISOString();
        const requestId = P(`0b${String(1000 + k)}`);
        const r: RequestRow = {
          requestId,
          hospitalId: PH.h1,
          patientId: PH.patient1,
          encounterId: PH.encounter1,
          departmentId: PH.pharmDept,
          sourceDepartmentId: PH.wardA,
          orderedByStaffId: PH.doctorA,
          orderedAt,
          version: 0,
          status: 'OPEN',
          priority: 'NORMAL',
          itemIds: [],
          history: [{ eventType: 'pharmacy.request.created', resourceId: requestId, recordedAt: orderedAt }],
        };
        requests.set(requestId, r);
        const i: ItemRow = {
          itemId: P(`1b${String(1000 + k)}`),
          requestId,
          itemPosition: 1,
          productId: PH.productA,
          revisionId: rev.revisionId,
          orderedUnitId: PH.unitBase,
          orderedQuantity: SCALE,
          baseQuantity: SCALE,
          reviewDecision: null,
          taskStatus: 'PENDING',
          assignments: [],
          dependencies: [],
          reservations: [],
          preparations: [],
          handoverId: null,
          replacesId: null,
          dispositionReason: null,
        };
        items.set(i.itemId, i);
        r.itemIds.push(i.itemId);
      }
    },
    /** `n` extra synthetic lots of product A received at the SECOND location (availability scans); fixed identifiers. */
    bulkLots(n: number) {
      for (let k = 0; k < n; k += 1) {
        const batchId = P(`b3${String(1000 + k)}`);
        seedBatch(batchId, PH.h1, PH.pharmDept, PH.productA, PH.revA, `SYN-LOT-BULK-${1000 + k}`, '2028-01-01', PH.locSecond, 1n, PH.unitBase);
      }
    },
  };
}

export type PharmacyModule = ReturnType<typeof installPharmacy>;
