/**
 * Runtime validation and projection of the 45 P16.08-E Pharmacy operations
 * (`/api/v1/hospitals/pharmacy`) of the pinned P15 OpenAPI
 * (docs/p16-08/CONTRACT_SOURCE.md; digest: docs/p16-08/CONTRACT_DIGEST.md
 * § E Pharmacy).
 *
 * Every projection accepts exactly the published shape (all required
 * fields, uuid / instant / version formats, bounds) and drops unknown
 * fields; a single malformed field rejects the whole row (fail closed).
 * Nothing here derives a pharmacy fact: the request and task status, the
 * review decision, the allocation and custody status, the classification of
 * a lot, every quantity, the FEFO allocation, the verification and the
 * receipt are the server's values, shown as returned.
 *
 * Exact quantities: every quantity, factor and ledger amount is accepted only
 * as bounded decimal TEXT (`hospital-services/decimal.ts`,
 * `isQuantityDecimal`); a JSON number, an exponent or any other form rejects
 * the row. Only the ledger's `signedQuantity` may carry a `-`.
 *
 * Free strings: the contract publishes status, kind, classification and
 * reason fields as plain strings. They must be upper-case codes; a code the
 * client does not know is kept raw, shown as "unrecognised" and offers no
 * command (docs/p16-08/PHARMACY_LIFECYCLE.md § 1).
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';
import { isQuantityDecimal } from '../hospital-services/decimal';

// ---------------------------------------------------------------- published value sets (request enums)

export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const REVIEW_DECISIONS = ['APPROVED', 'CLARIFICATION', 'REJECTED'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];
export const ITEM_REASONS = ['ORDERING_REVIEW', 'CONTEXT_UNRESOLVED', 'PRODUCT_UNAVAILABLE', 'DUPLICATE_REQUEST', 'QUANTITY_CORRECTION'] as const;
export type ItemReason = (typeof ITEM_REASONS)[number];
export const DEPENDENCY_RULES = ['FINISH_TO_START', 'FINISH_TO_FINISH'] as const;
export type DependencyRule = (typeof DEPENDENCY_RULES)[number];
export const VERIFY_REASONS = ['IDENTITY_REVIEW', 'ALLOCATION_REVIEW', 'DOCUMENTATION_REVIEW'] as const;
export type VerifyReason = (typeof VERIFY_REASONS)[number];
export const DISCREPANCIES = ['QUANTITY', 'IDENTITY', 'CONDITION', 'DOCUMENTATION'] as const;
export type Discrepancy = (typeof DISCREPANCIES)[number];
export const RETURN_CONDITIONS = ['SEALED_REPORTED', 'DAMAGED_REPORTED', 'UNRESOLVED'] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number];
export const RESTRICTION_REASONS = ['QUARANTINE', 'RECALL', 'EXPIRATION', 'IDENTITY', 'QUALITY'] as const;
export type RestrictionReason = (typeof RESTRICTION_REASONS)[number];
export const COUNT_REASONS = ['COUNT_VARIANCE', 'DOCUMENTED_CORRECTION'] as const;
export type CountReason = (typeof COUNT_REASONS)[number];
export const LOCATION_KINDS = ['ORDINARY', 'QUARANTINE'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];
export const CONVERSION_KINDS = ['PACKAGE', 'DISPENSING'] as const;
export type ConversionKind = (typeof CONVERSION_KINDS)[number];

// ---------------------------------------------------------------- response free strings with known values

/** Workflow request / task values the Pharmacy narrative reuses (pharmacy-coordination.md § Gjendjet dhe kalimet). */
export const KNOWN_REQUEST_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;
export const KNOWN_TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;
/** Lot classification in its narrative precedence (pharmacy-coordination.md § Vendndodhja, loti dhe disponueshmëria). Only ELIGIBLE is usable. */
export const CLASSIFICATIONS = ['RECALLED', 'QUARANTINED', 'UNKNOWN_EXPIRY', 'EXPIRED', 'RESTRICTED', 'COUNT_PENDING', 'LOCATION_UNAVAILABLE', 'ELIGIBLE'] as const;
/** Ledger movement kinds (narrative `movement_kind`). */
export const MOVEMENT_KINDS = ['RECEIPT', 'TRANSFER', 'ISSUE', 'RETURN', 'ADJUSTMENT', 'DISPOSAL'] as const;
/** Count dispositions (narrative `count_disposition`); `null` = the count is open. */
export const COUNT_DISPOSITIONS = ['CONFIRMED', 'ADJUSTED', 'SUPERSEDED'] as const;
/** Reservation end (narrative `reservation_end`). */
export const RESERVATION_ENDS = ['RELEASED', 'ISSUED'] as const;
/** MOCK-assumed values of the published free strings below (open questions in PHARMACY_LIFECYCLE.md § 7); anything else is shown raw. */
export const KNOWN_ALLOCATION_STATUSES = ['UNALLOCATED', 'PARTIAL', 'RESERVED', 'ATTENTION_REQUIRED', 'RELEASED', 'ISSUED'] as const;
export const KNOWN_CUSTODY_STATUSES = ['PENDING_RECEIPT', 'RECEIVED', 'DISCREPANCY'] as const;
export const KNOWN_RECEIPT_STATUSES = ['PENDING', 'ACCEPTED', 'DISCREPANCY'] as const;
export const KNOWN_RESERVATION_STATUSES = ['ACTIVE', 'ENDED', 'REVIEW_REQUIRED'] as const;

/** Published bounds and patterns. */
export const LABEL_MAX = 120;
export const ITEMS_MAX = 32;
export const CONVERSIONS_MAX = 16;
export const EVENT_TYPE_MAX = 100;
export const DECIMAL_PLACES_MAX = 6;
export const CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,23}$/;
export const LOT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_.-]{0,47}$/;
export const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A returned status / kind / reason code (upper case). */
const STATUS = /^[A-Z][A-Z0-9_]{0,63}$/;

const isStatus = (v: unknown): v is string => typeof v === 'string' && STATUS.test(v);
const isNullableStatus = (v: unknown): v is string | null => v === null || isStatus(v);
/**
 * Returned text (codes, labels, lot codes): the response schema publishes plain
 * strings, so the client requires a non-empty string within a display bound
 * and does not re-impose the request patterns on what the server returns.
 */
export const TEXT_MAX = 300;
const isLabel = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= TEXT_MAX;
const isQty = (v: unknown): v is string => isQuantityDecimal(v);
const isNullableQty = (v: unknown): v is string | null => v === null || isQuantityDecimal(v);
const isPositive = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= max;
const isNullableBoolean = (v: unknown): v is boolean | null => v === null || typeof v === 'boolean';
/** A calendar date `YYYY-MM-DD` that exists (the hospital-local expiry date, never converted). */
export function isLocalDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = DATE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [m[1], m[2], m[3]].map((x) => Number.parseInt(x, 10));
  if (mo < 1 || mo > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d <= days;
}
const has = (v: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => k in v);
const listOf = <T,>(v: unknown, project: (x: unknown) => T | null, max: number): T[] | null => {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: T[] = [];
  for (const x of v) {
    const p = project(x);
    if (p === null) return null;
    out.push(p);
  }
  return out;
};
/** `{ items: [...] }` resources without a published bound. */
const UNBOUNDED = 10_000;

// ---------------------------------------------------------------- catalog

export type Unit = { readonly unitId: string; readonly code: string; readonly label: string; readonly decimalPlaces: number };
export function toUnit(v: unknown): Unit | null {
  if (!isObject(v)) return null;
  const { unitId, code, label, decimalPlaces } = v;
  if (!isBackendUuid(unitId) || !isLabel(code) || !isLabel(label)) return null;
  if (typeof decimalPlaces !== 'number' || !Number.isSafeInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > DECIMAL_PLACES_MAX) return null;
  return { unitId, code, label, decimalPlaces };
}
export function toUnits(v: unknown): { readonly items: readonly Unit[] } | null {
  if (!isObject(v)) return null;
  const items = listOf(v.items, toUnit, UNBOUNDED);
  return items ? { items } : null;
}

export type CatalogEntry = {
  readonly productId: string;
  readonly code: string;
  readonly revisionId: string;
  readonly revision: number;
  readonly displayName: string;
  readonly formCode: string;
  readonly strengthLabel: string;
  readonly baseUnitId: string;
};
export function toCatalogEntry(v: unknown): CatalogEntry | null {
  if (!isObject(v)) return null;
  const { productId, code, revisionId, revision, displayName, formCode, strengthLabel, baseUnitId } = v;
  if (!isBackendUuid(productId) || !isLabel(code) || !isBackendUuid(revisionId) || !isPositive(revision) || !isBackendUuid(baseUnitId)) return null;
  if (!isLabel(displayName) || !isLabel(formCode) || !isLabel(strengthLabel)) return null;
  return { productId, code, revisionId, revision, displayName, formCode, strengthLabel, baseUnitId };
}

export type Revision = {
  readonly revisionId: string;
  readonly productId: string;
  readonly baseUnitId: string;
  readonly revision: number;
  readonly displayName: string;
  readonly formCode: string;
  readonly strengthLabel: string;
  readonly active: boolean;
  /** The PRODUCT version every catalog command on this product carries. */
  readonly productVersion: number;
};
export function toRevision(v: unknown): Revision | null {
  if (!isObject(v)) return null;
  const { revisionId, productId, baseUnitId, revision, displayName, formCode, strengthLabel, active, productVersion } = v;
  if (!isBackendUuid(revisionId) || !isBackendUuid(productId) || !isBackendUuid(baseUnitId) || !isPositive(revision) || typeof active !== 'boolean' || !isVersion(productVersion)) return null;
  if (!isLabel(displayName) || !isLabel(formCode) || !isLabel(strengthLabel)) return null;
  return { revisionId, productId, baseUnitId, revision, displayName, formCode, strengthLabel, active, productVersion };
}

export type Conversion = { readonly conversionId: string; readonly inputUnitId: string; readonly kind: string; readonly factor: string };
function toConversion(v: unknown): Conversion | null {
  if (!isObject(v)) return null;
  const { conversionId, inputUnitId, kind, factor } = v;
  if (!isBackendUuid(conversionId) || !isBackendUuid(inputUnitId) || !isStatus(kind) || !isQty(factor)) return null;
  return { conversionId, inputUnitId, kind, factor };
}
export function toConversions(v: unknown): { readonly items: readonly Conversion[] } | null {
  if (!isObject(v)) return null;
  const items = listOf(v.items, toConversion, UNBOUNDED);
  return items ? { items } : null;
}

// ---------------------------------------------------------------- stock

export type Location = { readonly locationId: string; readonly code: string; readonly label: string; readonly kind: string; readonly active: boolean; readonly version: number };
function toLocation(v: unknown): Location | null {
  if (!isObject(v)) return null;
  const { locationId, code, label, kind, active, version } = v;
  if (!isBackendUuid(locationId) || !isLabel(code) || !isLabel(label) || !isStatus(kind) || typeof active !== 'boolean' || !isVersion(version)) return null;
  return { locationId, code, label, kind, active, version };
}
export function toLocations(v: unknown): { readonly items: readonly Location[] } | null {
  if (!isObject(v)) return null;
  const items = listOf(v.items, toLocation, UNBOUNDED);
  return items ? { items } : null;
}

/** One lot at one location, exactly as returned (physical, eligible, reserved and available quantities are the server's). */
export type StockRow = {
  readonly batchId: string;
  readonly lotCode: string;
  readonly productId: string;
  readonly revisionId: string;
  readonly baseUnitId: string;
  /** Hospital-local calendar date (never converted); `null` = unknown expiry. */
  readonly expiresOn: string | null;
  readonly classification: string;
  readonly physicalQuantity: string;
  readonly eligibleQuantity: string;
  readonly reservedQuantity: string;
  readonly availableQuantity: string;
  readonly balanceVersion: number;
  readonly safetyGeneration: number;
};
export function toStockRow(v: unknown): StockRow | null {
  if (!isObject(v) || !has(v, ['expiresOn'])) return null;
  const { batchId, lotCode, productId, revisionId, baseUnitId, expiresOn, classification, physicalQuantity, eligibleQuantity, reservedQuantity, availableQuantity, balanceVersion, safetyGeneration } = v;
  if (!isBackendUuid(batchId) || !isLabel(lotCode) || !isBackendUuid(productId) || !isBackendUuid(revisionId) || !isBackendUuid(baseUnitId)) return null;
  if (!(expiresOn === null || isLocalDate(expiresOn)) || !isStatus(classification)) return null;
  if (!isQty(physicalQuantity) || !isQty(eligibleQuantity) || !isQty(reservedQuantity) || !isQty(availableQuantity) || !isVersion(balanceVersion) || !isVersion(safetyGeneration)) return null;
  return { batchId, lotCode, productId, revisionId, baseUnitId, expiresOn, classification, physicalQuantity, eligibleQuantity, reservedQuantity, availableQuantity, balanceVersion, safetyGeneration };
}

/** One immutable ledger entry (read-only; corrections are new movements). */
export type LedgerEntry = {
  readonly entryId: string;
  readonly transactionId: string;
  readonly kind: string;
  readonly batchId: string;
  readonly baseUnitId: string;
  readonly inputUnitId: string;
  readonly conversionId: string | null;
  readonly inputQuantity: string;
  /** Signed in the base unit: credit positive, debit negative (as returned). */
  readonly signedQuantity: string;
  readonly recordedAt: Instant;
};
export function toLedgerEntry(v: unknown): LedgerEntry | null {
  if (!isObject(v) || !has(v, ['conversionId'])) return null;
  const { entryId, transactionId, kind, batchId, baseUnitId, inputUnitId, conversionId, inputQuantity, signedQuantity, recordedAt } = v;
  if (![entryId, transactionId, batchId, baseUnitId, inputUnitId].every(isBackendUuid) || !isNullableUuid(conversionId) || !isStatus(kind)) return null;
  if (!isQty(inputQuantity) || !isQuantityDecimal(signedQuantity, true) || !isInstant(recordedAt)) return null;
  return { entryId: entryId as string, transactionId: transactionId as string, kind, batchId: batchId as string, baseUnitId: baseUnitId as string, inputUnitId: inputUnitId as string, conversionId, inputQuantity, signedQuantity, recordedAt };
}

export type Reconciliation = {
  readonly batchId: string;
  readonly recordedQuantity: string;
  readonly ledgerQuantity: string;
  readonly recordedReservedQuantity: string;
  readonly allocationQuantity: string;
  readonly consistent: boolean;
};
export function toReconciliation(v: unknown): Reconciliation | null {
  if (!isObject(v)) return null;
  const { batchId, recordedQuantity, ledgerQuantity, recordedReservedQuantity, allocationQuantity, consistent } = v;
  if (!isBackendUuid(batchId) || !isQty(recordedQuantity) || !isQuantityDecimal(ledgerQuantity, true) || !isQty(recordedReservedQuantity) || !isQty(allocationQuantity) || typeof consistent !== 'boolean') return null;
  return { batchId, recordedQuantity, ledgerQuantity, recordedReservedQuantity, allocationQuantity, consistent };
}

export type Count = {
  readonly countId: string;
  readonly batchId: string;
  readonly recordedQuantity: string;
  readonly countedQuantity: string;
  readonly reservedAtCount: string;
  /** `null` = open (not yet decided). */
  readonly disposition: string | null;
  readonly priorId: string | null;
  readonly transactionId: string | null;
};
export function toCount(v: unknown): Count | null {
  if (!isObject(v) || !has(v, ['disposition', 'priorId', 'transactionId'])) return null;
  const { countId, batchId, recordedQuantity, countedQuantity, reservedAtCount, disposition, priorId, transactionId } = v;
  if (!isBackendUuid(countId) || !isBackendUuid(batchId) || !isQty(recordedQuantity) || !isQty(countedQuantity) || !isQty(reservedAtCount)) return null;
  if (!isNullableStatus(disposition) || !isNullableUuid(priorId) || !isNullableUuid(transactionId)) return null;
  return { countId, batchId, recordedQuantity, countedQuantity, reservedAtCount, disposition, priorId, transactionId };
}

export type Restriction = { readonly restrictionId: string; readonly reason: string; readonly recordedAt: Instant; readonly clearedAt: Instant | null };
export function toRestriction(v: unknown): Restriction | null {
  if (!isObject(v) || !has(v, ['clearedAt'])) return null;
  const { restrictionId, reason, recordedAt, clearedAt } = v;
  if (!isBackendUuid(restrictionId) || !isStatus(reason) || !isInstant(recordedAt) || !isNullableInstant(clearedAt)) return null;
  return { restrictionId, reason, recordedAt, clearedAt };
}

// ---------------------------------------------------------------- requests and items

export type PharmacyRequest = {
  readonly requestId: string;
  readonly patientId: string;
  readonly encounterId: string;
  readonly departmentId: string;
  readonly sourceDepartmentId: string;
  readonly orderedByStaffId: string;
  readonly orderedAt: Instant;
  readonly version: number;
  readonly status: string;
  readonly priority: string;
};
export function toRequest(v: unknown): PharmacyRequest | null {
  if (!isObject(v)) return null;
  const { requestId, patientId, encounterId, departmentId, sourceDepartmentId, orderedByStaffId, orderedAt, version, status, priority } = v;
  if (![requestId, patientId, encounterId, departmentId, sourceDepartmentId, orderedByStaffId].every(isBackendUuid) || !isInstant(orderedAt) || !isVersion(version) || !isStatus(status) || !isStatus(priority)) return null;
  return {
    requestId: requestId as string,
    patientId: patientId as string,
    encounterId: encounterId as string,
    departmentId: departmentId as string,
    sourceDepartmentId: sourceDepartmentId as string,
    orderedByStaffId: orderedByStaffId as string,
    orderedAt,
    version,
    status,
    priority,
  };
}

export type RequestItem = {
  readonly itemId: string;
  readonly itemPosition: number;
  readonly productId: string;
  readonly revisionId: string;
  readonly displayName: string;
  readonly orderedUnitId: string;
  readonly orderedQuantity: string;
  readonly baseUnitId: string;
  readonly baseQuantity: string;
  readonly reservedQuantity: string;
  readonly reviewDecision: string | null;
  readonly taskStatus: string;
  readonly allocationStatus: string;
  readonly preparationId: string | null;
  readonly verified: boolean | null;
  readonly handoverId: string | null;
  readonly custodyStatus: string | null;
  readonly replacesId: string | null;
  readonly dispositionReason: string | null;
};
const ITEM_NULLABLE = ['reviewDecision', 'preparationId', 'verified', 'handoverId', 'custodyStatus', 'replacesId', 'dispositionReason'] as const;
function toItem(v: unknown): RequestItem | null {
  if (!isObject(v) || !has(v, ITEM_NULLABLE)) return null;
  const { itemId, itemPosition, productId, revisionId, displayName, orderedUnitId, orderedQuantity, baseUnitId, baseQuantity, reservedQuantity } = v;
  const { reviewDecision, taskStatus, allocationStatus, preparationId, verified, handoverId, custodyStatus, replacesId, dispositionReason } = v;
  if (![itemId, productId, revisionId, orderedUnitId, baseUnitId].every(isBackendUuid) || !isPositive(itemPosition) || !isLabel(displayName)) return null;
  if (!isQty(orderedQuantity) || !isQty(baseQuantity) || !isQty(reservedQuantity)) return null;
  if (!isNullableStatus(reviewDecision) || !isStatus(taskStatus) || !isStatus(allocationStatus) || !isNullableUuid(preparationId) || !isNullableBoolean(verified)) return null;
  if (!isNullableUuid(handoverId) || !isNullableStatus(custodyStatus) || !isNullableUuid(replacesId) || !isNullableStatus(dispositionReason)) return null;
  return {
    itemId: itemId as string,
    itemPosition,
    productId: productId as string,
    revisionId: revisionId as string,
    displayName,
    orderedUnitId: orderedUnitId as string,
    orderedQuantity,
    baseUnitId: baseUnitId as string,
    baseQuantity,
    reservedQuantity,
    reviewDecision,
    taskStatus,
    allocationStatus,
    preparationId,
    verified,
    handoverId,
    custodyStatus,
    replacesId,
    dispositionReason,
  };
}
export function toItems(v: unknown): { readonly items: readonly RequestItem[] } | null {
  if (!isObject(v)) return null;
  const items = listOf(v.items, toItem, UNBOUNDED);
  return items ? { items } : null;
}

export type HistoryEntry = { readonly eventType: string; readonly resourceId: string; readonly recordedAt: Instant };
export function toHistoryEntry(v: unknown): HistoryEntry | null {
  if (!isObject(v)) return null;
  const { eventType, resourceId, recordedAt } = v;
  if (typeof eventType !== 'string' || eventType.length === 0 || eventType.length > EVENT_TYPE_MAX || !isBackendUuid(resourceId) || !isInstant(recordedAt)) return null;
  return { eventType, resourceId, recordedAt };
}

/** One reservation segment of an item, as the server allocated it (FEFO is the server's; never recomputed here). */
export type Allocation = {
  readonly reservationId: string;
  readonly batchId: string;
  readonly locationId: string;
  readonly lotCode: string;
  readonly quantity: string;
  readonly baseUnitId: string;
  readonly status: string;
  readonly endReason: string | null;
};
export function toAllocation(v: unknown): Allocation | null {
  if (!isObject(v) || !has(v, ['endReason'])) return null;
  const { reservationId, batchId, locationId, lotCode, quantity, baseUnitId, status, endReason } = v;
  if (![reservationId, batchId, locationId, baseUnitId].every(isBackendUuid) || !isLabel(lotCode) || !isQty(quantity) || !isStatus(status) || !isNullableStatus(endReason)) return null;
  return { reservationId: reservationId as string, batchId: batchId as string, locationId: locationId as string, lotCode, quantity, baseUnitId: baseUnitId as string, status, endReason };
}

export type Preparation = {
  readonly preparationId: string;
  readonly revision: number;
  readonly quantity: string;
  readonly preparedByStaffId: string;
  readonly preparedAt: Instant;
  readonly approved: boolean | null;
  readonly rejectionReason: string | null;
  readonly verifiedByStaffId: string | null;
  readonly verifiedAt: Instant | null;
};
export function toPreparation(v: unknown): Preparation | null {
  if (!isObject(v) || !has(v, ['approved', 'rejectionReason', 'verifiedByStaffId', 'verifiedAt'])) return null;
  const { preparationId, revision, quantity, preparedByStaffId, preparedAt, approved, rejectionReason, verifiedByStaffId, verifiedAt } = v;
  if (!isBackendUuid(preparationId) || !isPositive(revision) || !isQty(quantity) || !isBackendUuid(preparedByStaffId) || !isInstant(preparedAt)) return null;
  if (!isNullableBoolean(approved) || !isNullableStatus(rejectionReason) || !isNullableUuid(verifiedByStaffId) || !isNullableInstant(verifiedAt)) return null;
  return { preparationId, revision, quantity, preparedByStaffId, preparedAt, approved, rejectionReason, verifiedByStaffId, verifiedAt };
}

/** The issue (pharmacy side) and the receipt (receiver side) of one handover: two distinct acts, each as returned. */
export type Handover = {
  readonly handoverId: string;
  readonly preparationId: string;
  readonly issuedQuantity: string;
  readonly issuedByStaffId: string;
  readonly receiverStaffId: string;
  readonly issuedAt: Instant;
  readonly accepted: boolean | null;
  readonly receivedQuantity: string | null;
  readonly receivedAt: Instant | null;
  readonly receivedByStaffId: string | null;
};
export function toHandover(v: unknown): Handover | null {
  if (!isObject(v) || !has(v, ['accepted', 'receivedQuantity', 'receivedAt', 'receivedByStaffId'])) return null;
  const { handoverId, preparationId, issuedQuantity, issuedByStaffId, receiverStaffId, issuedAt, accepted, receivedQuantity, receivedAt, receivedByStaffId } = v;
  if (![handoverId, preparationId, issuedByStaffId, receiverStaffId].every(isBackendUuid) || !isQty(issuedQuantity) || !isInstant(issuedAt)) return null;
  if (!isNullableBoolean(accepted) || !isNullableQty(receivedQuantity) || !isNullableInstant(receivedAt) || !isNullableUuid(receivedByStaffId)) return null;
  return {
    handoverId: handoverId as string,
    preparationId: preparationId as string,
    issuedQuantity,
    issuedByStaffId: issuedByStaffId as string,
    receiverStaffId: receiverStaffId as string,
    issuedAt,
    accepted,
    receivedQuantity,
    receivedAt,
    receivedByStaffId,
  };
}

export type HandoverLine = {
  readonly lineId: string;
  readonly batchId: string;
  readonly productId: string;
  readonly baseUnitId: string;
  readonly lotCode: string;
  readonly issuedQuantity: string;
  readonly returnedQuantity: string;
  readonly issuedAt: Instant;
  readonly receiptStatus: string;
  readonly discrepancy: string | null;
};
export function toHandoverLine(v: unknown): HandoverLine | null {
  if (!isObject(v) || !has(v, ['discrepancy'])) return null;
  const { lineId, batchId, productId, baseUnitId, lotCode, issuedQuantity, returnedQuantity, issuedAt, receiptStatus, discrepancy } = v;
  if (![lineId, batchId, productId, baseUnitId].every(isBackendUuid) || !isLabel(lotCode) || !isQty(issuedQuantity) || !isQty(returnedQuantity)) return null;
  if (!isInstant(issuedAt) || !isStatus(receiptStatus) || !isNullableStatus(discrepancy)) return null;
  return { lineId: lineId as string, batchId: batchId as string, productId: productId as string, baseUnitId: baseUnitId as string, lotCode, issuedQuantity, returnedQuantity, issuedAt, receiptStatus, discrepancy };
}

// ---------------------------------------------------------------- command results and the operation table

export const COMMAND_RESULT_FIELDS = [
  'unitId',
  'productId',
  'revisionId',
  'locationId',
  'batchId',
  'transactionId',
  'restrictionId',
  'countId',
  'requestId',
  'reviewId',
  'itemId',
  'dependencyId',
  'assignmentId',
  'preparationId',
  'handoverId',
  'returnId',
] as const;
export type CommandResultField = (typeof COMMAND_RESULT_FIELDS)[number];
export const resultId = (field: CommandResultField) => idOf(field);

export const PHARMACY_OPERATIONS = {
  // catalog
  units: 'readPharmacyUnits',
  configureUnit: 'configureUnitPharmacy',
  catalog: 'readPharmacyCatalog',
  configureProduct: 'configureProductPharmacy',
  publishProduct: 'publishProductPharmacy',
  revision: 'readPharmacyRevision',
  conversions: 'readPharmacyConversions',
  // stock
  locations: 'readPharmacyLocations',
  configureLocation: 'configureLocationPharmacy',
  registerBatch: 'registerBatchPharmacy',
  availability: 'readPharmacyAvailability',
  receiveStock: 'receiveStockPharmacy',
  transferStock: 'transferStockPharmacy',
  recordDisposal: 'recordDisposalPharmacy',
  ledger: 'readPharmacyLedger',
  reconciliation: 'readPharmacyReconciliation',
  counts: 'readPharmacyCounts',
  recordCount: 'recordCountPharmacy',
  approveCount: 'approveCountPharmacy',
  restrictions: 'readPharmacyRestrictions',
  restrictBatch: 'restrictBatchPharmacy',
  clearRestriction: 'clearRestrictionPharmacy',
  // requests
  requests: 'readPharmacyRequests',
  request: 'readPharmacyRequest',
  createRequest: 'createRequestPharmacy',
  items: 'readPharmacyItems',
  history: 'readPharmacyHistory',
  closeRequest: 'closeRequestPharmacy',
  reviewItem: 'reviewItemPharmacy',
  correctItem: 'correctItemPharmacy',
  cancelItem: 'cancelItemPharmacy',
  addDependency: 'addDependencyPharmacy',
  assignItem: 'assignItemPharmacy',
  respondAssignment: 'respondAssignmentPharmacy',
  reserveStock: 'reserveStockPharmacy',
  releaseStock: 'releaseStockPharmacy',
  allocations: 'readPharmacyAllocations',
  prepareItem: 'prepareItemPharmacy',
  preparations: 'readPharmacyPreparations',
  verifyPreparation: 'verifyPreparationPharmacy',
  issueItem: 'issueItemPharmacy',
  handover: 'readPharmacyHandover',
  handoverLines: 'readPharmacyHandoverLines',
  confirmHandover: 'confirmHandoverPharmacy',
  recordReturn: 'recordReturnPharmacy',
} as const satisfies Record<string, OperationId>;
export type PharmacyOperationKey = keyof typeof PHARMACY_OPERATIONS;
export const PHARMACY_OPERATION_IDS: readonly OperationId[] = Object.values(PHARMACY_OPERATIONS);
