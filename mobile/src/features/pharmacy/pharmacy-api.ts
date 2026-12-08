/**
 * Pharmacy calls (P16.08-E) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the version the contract publishes for it, exactly as last read: the
 * REQUEST version for request commands, the balance version for counts, the
 * lot's safety generation for restrictions, the product version for catalog
 * commands, the location version for location updates. Nothing is retried.
 *
 * Consequential acts RE-READ first (`REVALIDATED_PHARMACY_ACTIONS`):
 * immediately before sending, the governing version is read again; if it
 * differs from the one the user reviewed, the command is NOT sent and the
 * result is a local version conflict (refresh, never an automatic
 * resubmission). The server still enforces every expected version.
 *
 * Server FEFO: a reservation names a LOCATION only (and whether a partial
 * reservation is acceptable); the lots are chosen by the server. Nothing here
 * selects, orders or sums lots.
 *
 * Exact quantities travel as canonical decimal TEXT
 * (`hospital-services/decimal.ts`); nothing here converts them to numbers.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { staleHandoverFailure } from '../ambulance/mission-api';
import { ApiPageError, mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator, type Page } from '../patient/patient-contracts';
import {
  resultId,
  toAllocation,
  toCatalogEntry,
  toConversions,
  toCount,
  toHandover,
  toHandoverLine,
  toHistoryEntry,
  toItems,
  toLedgerEntry,
  toLocations,
  toPreparation,
  toReconciliation,
  toRequest,
  toRestriction,
  toRevision,
  toStockRow,
  toUnits,
  type Allocation,
  type CatalogEntry,
  type CommandResultField,
  type Conversion,
  type ConversionKind,
  type Count,
  type CountReason,
  type DependencyRule,
  type Discrepancy,
  type Handover,
  type HandoverLine,
  type HistoryEntry,
  type ItemReason,
  type LedgerEntry,
  type Location,
  type LocationKind,
  type PharmacyRequest,
  type Preparation,
  type Priority,
  type Reconciliation,
  type RequestItem,
  type Restriction,
  type RestrictionReason,
  type ReturnCondition,
  type ReviewDecision,
  type Revision,
  type StockRow,
  type Unit,
  type VerifyReason,
} from './pharmacy-contracts';

export type PageRequest = { readonly cursor: string | null; readonly limit: number };

/** Published page bound of every Pharmacy list (`limit` 1..99; at most 99 rows). */
export const PHARMACY_PAGE_MAX = 99;

export type RequestLine = { readonly productId: string; readonly unitId: string; readonly quantity: string };
export type RequestDraft = {
  readonly patientId: string;
  readonly encounterId: string;
  readonly sourceDepartmentId: string;
  readonly departmentId: string;
  readonly priority: Priority;
  readonly items: readonly RequestLine[];
};
export type ConversionDraft = { readonly unitId: string; readonly kind: ConversionKind; readonly factor: string };
export type RevisionDraft = {
  readonly displayName: string;
  readonly formCode: string;
  readonly strengthLabel: string;
  readonly ingredientReference: string | null;
  readonly sourceCode: string;
  readonly sourceReference: string | null;
  readonly specializationId: string;
  readonly conversions: readonly ConversionDraft[];
};

type OnRequest = { readonly requestId: string; readonly version: number };
type OnItem = OnRequest & { readonly itemId: string };
type OnLot = { readonly batchId: string; readonly locationId: string };
/** One logical pharmacy mutation (its payload is what the Idempotency-Key is bound to). */
export type PharmacyAction =
  // catalog
  | { readonly kind: 'configureUnit'; readonly code: string; readonly label: string; readonly decimalPlaces: number }
  | { readonly kind: 'configureProduct'; readonly code: string; readonly baseUnitId: string; readonly active: boolean; readonly version: number; readonly revisionId: string | null }
  | { readonly kind: 'publishProduct'; readonly productId: string; readonly version: number; readonly revisionId: string | null; readonly draft: RevisionDraft }
  // stock
  | {
      readonly kind: 'configureLocation';
      readonly departmentId: string;
      readonly locationId: string | null;
      readonly roomId: string | null;
      readonly code: string;
      readonly label: string;
      readonly locationKind: LocationKind;
      readonly active: boolean;
      readonly version: number;
    }
  | { readonly kind: 'registerBatch'; readonly departmentId: string; readonly revisionId: string; readonly lotCode: string; readonly expiresOn: string | null; readonly provenanceReference: string | null }
  | { readonly kind: 'receiveStock'; readonly batchId: string; readonly locationId: string; readonly unitId: string; readonly quantity: string; readonly reference: string | null }
  | { readonly kind: 'transferStock'; readonly batchId: string; readonly sourceLocationId: string; readonly destinationLocationId: string; readonly unitId: string; readonly quantity: string; readonly reference: string | null }
  | (OnLot & { readonly kind: 'recordDisposal'; readonly unitId: string; readonly quantity: string; readonly reference: string })
  | (OnLot & { readonly kind: 'recordCount'; readonly quantity: string; readonly reason: CountReason; readonly replacesId: string | null; readonly balanceVersion: number })
  | (OnLot & { readonly kind: 'approveCount'; readonly countId: string; readonly balanceVersion: number })
  | (OnLot & { readonly kind: 'restrictBatch'; readonly reason: RestrictionReason; readonly evidenceReference: string; readonly safetyGeneration: number })
  | (OnLot & { readonly kind: 'clearRestriction'; readonly restrictionId: string; readonly clearanceReference: string; readonly safetyGeneration: number })
  // requests
  | { readonly kind: 'createRequest'; readonly draft: RequestDraft }
  | (OnItem & { readonly kind: 'reviewItem'; readonly decision: 'APPROVED' })
  | (OnItem & { readonly kind: 'reviewItem'; readonly decision: Exclude<ReviewDecision, 'APPROVED'>; readonly reason: ItemReason })
  | (OnItem & { readonly kind: 'correctItem'; readonly unitId: string; readonly quantity: string })
  | (OnItem & { readonly kind: 'cancelItem'; readonly reason: ItemReason })
  | (OnItem & { readonly kind: 'addDependency'; readonly predecessorId: string; readonly rule: DependencyRule })
  | (OnItem & { readonly kind: 'assignItem'; readonly staffId: string; readonly replaceActive: boolean })
  | (OnItem & { readonly kind: 'respondAssignment'; readonly assignmentId: string; readonly accept: boolean })
  | (OnItem & { readonly kind: 'reserveStock'; readonly locationId: string; readonly allowPartial: boolean })
  | (OnItem & { readonly kind: 'releaseStock' })
  | (OnItem & { readonly kind: 'prepareItem'; readonly reservationIds: readonly string[]; readonly quantity: string })
  | (OnRequest & { readonly kind: 'verifyPreparation'; readonly preparationId: string; readonly approve: true })
  | (OnRequest & { readonly kind: 'verifyPreparation'; readonly preparationId: string; readonly approve: false; readonly reason: VerifyReason })
  | (OnRequest & { readonly kind: 'issueItem'; readonly preparationId: string; readonly receiverStaffId: string })
  | (OnRequest & { readonly kind: 'confirmHandover'; readonly handoverId: string; readonly accepted: true; readonly quantity: string })
  | (OnRequest & { readonly kind: 'confirmHandover'; readonly handoverId: string; readonly accepted: false; readonly quantity: string; readonly discrepancy: Discrepancy })
  | {
      readonly kind: 'recordReturn';
      readonly requestId: string;
      readonly lineId: string;
      readonly productId: string;
      readonly batchId: string;
      readonly quarantineLocationId: string;
      readonly unitId: string;
      readonly quantity: string;
      readonly condition: ReturnCondition;
      readonly reference: string;
    }
  | (OnRequest & { readonly kind: 'closeRequest' });
export type PharmacyActionKind = PharmacyAction['kind'];
export type PharmacyActionResult = { readonly id: string };

/**
 * Acts whose effect is hard to undo or safety-relevant: they need an explicit
 * confirmation in the UI.
 */
export const CONSEQUENTIAL_PHARMACY_ACTIONS: readonly PharmacyActionKind[] = [
  'configureProduct',
  'publishProduct',
  'configureLocation',
  'transferStock',
  'recordDisposal',
  'recordCount',
  'approveCount',
  'restrictBatch',
  'clearRestriction',
  'reviewItem',
  'correctItem',
  'cancelItem',
  'releaseStock',
  'prepareItem',
  'verifyPreparation',
  'issueItem',
  'confirmHandover',
  'recordReturn',
  'closeRequest',
];
/**
 * Consequential acts that carry a version re-read it first. Transfer,
 * disposal and return publish no version: they are confirmed, and the
 * server's quantity checks decide.
 */
export const REVALIDATED_PHARMACY_ACTIONS: readonly PharmacyActionKind[] = CONSEQUENTIAL_PHARMACY_ACTIONS.filter((k) => !['transferStock', 'recordDisposal', 'recordReturn'].includes(k));

const RESULT_FIELD: Readonly<Record<PharmacyActionKind, CommandResultField>> = {
  configureUnit: 'unitId',
  configureProduct: 'productId',
  publishProduct: 'revisionId',
  configureLocation: 'locationId',
  registerBatch: 'batchId',
  receiveStock: 'transactionId',
  transferStock: 'transactionId',
  recordDisposal: 'transactionId',
  recordCount: 'countId',
  approveCount: 'countId',
  restrictBatch: 'restrictionId',
  clearRestriction: 'restrictionId',
  createRequest: 'requestId',
  reviewItem: 'reviewId',
  correctItem: 'itemId',
  cancelItem: 'itemId',
  addDependency: 'dependencyId',
  assignItem: 'assignmentId',
  respondAssignment: 'assignmentId',
  reserveStock: 'itemId',
  releaseStock: 'itemId',
  prepareItem: 'preparationId',
  verifyPreparation: 'preparationId',
  issueItem: 'handoverId',
  confirmHandover: 'handoverId',
  recordReturn: 'returnId',
  closeRequest: 'requestId',
};
export const resultFieldOf = (kind: PharmacyActionKind): CommandResultField => RESULT_FIELD[kind];

/** The local version conflict of a failed re-read comparison (same presentation as the server's 409). */
export const stalePharmacyFailure = staleHandoverFailure;

/** Pages of at most 99 rows with a published limit of at most 99 (the Pharmacy bound; the shared validator allows 100). */
export function pharmacyPageValidator<T>(project: (v: unknown) => T | null) {
  const base = pageValidator(project);
  return (body: unknown): body is Page<T> => {
    if (!base(body)) return false;
    const b = body as unknown as { readonly data: readonly unknown[]; readonly meta: { readonly pagination: { readonly limit: number } } };
    return b.data.length <= PHARMACY_PAGE_MAX && b.meta.pagination.limit <= PHARMACY_PAGE_MAX;
  };
}
/** The limit sent for a page: never above the published 99. */
const boundedQuery = (q: PageRequest) => pageQuery(q.cursor, Math.min(q.limit, PHARMACY_PAGE_MAX));

/** Most pages (99 rows each) read while locating one lot at a location or collecting the allocations of an item. */
export const SCAN_PAGES = 10;
const notFoundFailure = (): ApiFailure => ({ ok: false, kind: 'http', status: 404, error: toPresentableError({ error: { code: 'RESOURCE_NOT_FOUND' } }), outcomeUnknown: false, requestId: null });
/** A scan stopped at SCAN_PAGES: no recognised code (category `unknown`), never presented as "not found". */
export const scanLimitFailure = (): ApiFailure => ({ ok: false, kind: 'http', status: null, error: toPresentableError(null), outcomeUnknown: false, requestId: null });
/** Outcome of locating one lot at one location (see `lotLookup`). */
export type LotLookup = { readonly row: StockRow | null; readonly scanLimitReached: boolean };
/** Every allocation of an item, or the fact that the scan stopped at its limit (`truncated`, fail closed). */
export type AllocationScan = { readonly allocations: readonly Allocation[]; readonly truncated: boolean };

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, requestId: null });

export function createPharmacyApi(call: HospitalCall) {
  const request = async (requestId: string): Promise<ApiResult<PharmacyRequest>> => mapResource(await call('readPharmacyRequest', { pathParams: { requestId }, validate: resourceValidator(toRequest) }), toRequest);
  const items = async (requestId: string): Promise<ApiResult<readonly RequestItem[]>> => {
    const r = mapResource(await call('readPharmacyItems', { pathParams: { requestId }, validate: resourceValidator(toItems) }), toItems);
    return r.ok ? { ...r, data: r.data.items } : r;
  };
  const units = async (): Promise<ApiResult<readonly Unit[]>> => {
    const r = mapResource(await call('readPharmacyUnits', { validate: resourceValidator(toUnits) }), toUnits);
    return r.ok ? { ...r, data: r.data.items } : r;
  };
  const revision = async (revisionId: string): Promise<ApiResult<Revision>> => mapResource(await call('readPharmacyRevision', { pathParams: { revisionId }, validate: resourceValidator(toRevision) }), toRevision);
  const conversions = async (revisionId: string): Promise<ApiResult<readonly Conversion[]>> => {
    const r = mapResource(await call('readPharmacyConversions', { pathParams: { revisionId }, validate: resourceValidator(toConversions) }), toConversions);
    return r.ok ? { ...r, data: r.data.items } : r;
  };
  const locations = async (departmentId: string): Promise<ApiResult<readonly Location[]>> => {
    const r = mapResource(await call('readPharmacyLocations', { pathParams: { departmentId }, validate: resourceValidator(toLocations) }), toLocations);
    return r.ok ? { ...r, data: r.data.items } : r;
  };
  const handover = async (handoverId: string): Promise<ApiResult<Handover>> => mapResource(await call('readPharmacyHandover', { pathParams: { handoverId }, validate: resourceValidator(toHandover) }), toHandover);

  const sub =
    <T,>(project: (v: unknown) => T | null, load: (parentId: string, request: PageRequest) => Promise<ApiResult<never>>) =>
    (parentId: string) =>
    (request: PageRequest): Promise<CursorPage<T>> =>
      pageOf(load(parentId, request), project);
  /** A location page with the published optional `batchId` filter. */
  const byLocation =
    <T,>(op: 'readPharmacyLedger' | 'readPharmacyReconciliation' | 'readPharmacyCounts', project: (v: unknown) => T | null) =>
    (locationId: string, batchId: string | null = null) =>
    (q: PageRequest): Promise<CursorPage<T>> =>
      pageOf(call(op, { pathParams: { locationId }, query: { ...boundedQuery(q), ...(batchId ? { batchId } : {}) }, validate: pharmacyPageValidator(project) }) as never, project);

  const availabilityPage =
    (locationId: string, productId: string | null = null) =>
    (q: PageRequest): Promise<CursorPage<StockRow>> =>
      pageOf(call('readPharmacyAvailability', { pathParams: { locationId }, query: { ...boundedQuery(q), ...(productId ? { productId } : {}) }, validate: pharmacyPageValidator(toStockRow) }), toStockRow);

  /**
   * One lot at one location. The contract has no single-lot read: the
   * location's availability pages are scanned (bounded, SCAN_PAGES × 99). The
   * outcome keeps the two misses apart and never truncates silently:
   *  - `row: null, scanLimitReached: false` — every page was read and the lot
   *    has no balance at the location (or is not visible);
   *  - `row: null, scanLimitReached: true` — the location has more pages than
   *    are read here; the lot may exist beyond them.
   */
  async function lotLookup(locationId: string, batchId: string): Promise<ApiResult<LotLookup>> {
    let cursor: string | null = null;
    try {
      for (let n = 0; n < SCAN_PAGES; n += 1) {
        const page: CursorPage<StockRow> = await availabilityPage(locationId)({ cursor, limit: PHARMACY_PAGE_MAX });
        const hit = page.items.find((s) => s.batchId === batchId);
        if (hit) return ok({ row: hit, scanLimitReached: false });
        if (!page.hasMore || !page.nextCursor) return ok({ row: null, scanLimitReached: false });
        cursor = page.nextCursor;
      }
    } catch (e) {
      if (e instanceof ApiPageError) return e.failure;
      throw e;
    }
    return ok({ row: null, scanLimitReached: true });
  }

  const allocationsPage = sub<Allocation>(toAllocation, (itemId, q) => call('readPharmacyAllocations', { pathParams: { itemId }, query: boundedQuery(q), validate: pharmacyPageValidator(toAllocation) }) as never);

  /**
   * Every allocation of an item (bounded pages of 99): a preparation names
   * the EXACT live reservations, so the offer needs all of them; a longer
   * list fails closed (`truncated`, no preparation offered).
   */
  async function allAllocations(itemId: string): Promise<ApiResult<AllocationScan>> {
    const out: Allocation[] = [];
    let cursor: string | null = null;
    try {
      for (let n = 0; n < SCAN_PAGES; n += 1) {
        const page: CursorPage<Allocation> = await allocationsPage(itemId)({ cursor, limit: PHARMACY_PAGE_MAX });
        out.push(...page.items);
        if (!page.hasMore || !page.nextCursor) return ok({ allocations: out, truncated: false });
        cursor = page.nextCursor;
      }
    } catch (e) {
      if (e instanceof ApiPageError) return e.failure;
      throw e;
    }
    return ok({ allocations: out, truncated: true });
  }

  /** The lot row a stock act was reviewed on, re-read; a scan limit is never a match. */
  async function currentLot(a: OnLot): Promise<ApiFailure | StockRow> {
    const r = await lotLookup(a.locationId, a.batchId);
    if (!r.ok) return r;
    if (r.data.row) return r.data.row;
    return r.data.scanLimitReached ? scanLimitFailure() : notFoundFailure();
  }

  /** Re-read before a consequential act: null = the reviewed version is still the authoritative one. */
  async function revalidate(a: PharmacyAction): Promise<ApiFailure | null> {
    switch (a.kind) {
      case 'restrictBatch':
      case 'clearRestriction': {
        const lot = await currentLot(a);
        if ('ok' in lot) return lot;
        return lot.safetyGeneration === a.safetyGeneration ? null : stalePharmacyFailure();
      }
      case 'recordCount':
      case 'approveCount': {
        const lot = await currentLot(a);
        if ('ok' in lot) return lot;
        return lot.balanceVersion === a.balanceVersion ? null : stalePharmacyFailure();
      }
      case 'configureProduct':
      case 'publishProduct': {
        if (a.revisionId === null) return null;
        const r = await revision(a.revisionId);
        if (!r.ok) return r;
        return r.data.productVersion === a.version ? null : stalePharmacyFailure();
      }
      case 'configureLocation': {
        if (a.locationId === null) return null;
        const r = await locations(a.departmentId);
        if (!r.ok) return r;
        const l = r.data.find((x) => x.locationId === a.locationId);
        if (!l) return notFoundFailure();
        return l.version === a.version ? null : stalePharmacyFailure();
      }
      default: {
        if (!('version' in a) || !('requestId' in a)) return null;
        const r = await request(a.requestId);
        if (!r.ok) return r;
        return r.data.version === a.version ? null : stalePharmacyFailure();
      }
    }
  }

  /** Sends ONE logical action with its key. No revalidation, no retry (used by `run`, and directly by contract tests). */
  async function send(a: PharmacyAction, idempotencyKey: string): Promise<ApiResult<PharmacyActionResult>> {
    const project = resultId(RESULT_FIELD[a.kind]);
    const k = { idempotencyKey, validate: resourceValidator(project) };
    const done = (r: ApiResult<{ readonly data: unknown }>): ApiResult<PharmacyActionResult> => (r.ok ? { ...r, data: { id: project(r.data.data)! } } : r);
    const optional = <K extends string>(key: K, v: string | null) => (v !== null ? ({ [key]: v } as Record<K, string>) : {});
    switch (a.kind) {
      case 'configureUnit':
        return done(await call('configureUnitPharmacy', { ...k, body: { code: a.code, label: a.label, decimalPlaces: a.decimalPlaces } }));
      case 'configureProduct':
        return done(await call('configureProductPharmacy', { ...k, body: { code: a.code, baseUnitId: a.baseUnitId, active: a.active, version: a.version } }));
      case 'publishProduct': {
        const d = a.draft;
        return done(
          await call('publishProductPharmacy', {
            ...k,
            pathParams: { productId: a.productId },
            body: {
              displayName: d.displayName,
              formCode: d.formCode,
              strengthLabel: d.strengthLabel,
              ...optional('ingredientReference', d.ingredientReference),
              sourceCode: d.sourceCode,
              ...optional('sourceReference', d.sourceReference),
              specializationId: d.specializationId,
              conversions: d.conversions.map((c) => ({ unitId: c.unitId, kind: c.kind, factor: c.factor })),
              version: a.version,
            },
          }),
        );
      }
      case 'configureLocation':
        return done(
          await call('configureLocationPharmacy', {
            ...k,
            pathParams: { departmentId: a.departmentId },
            body: { ...optional('roomId', a.roomId), code: a.code, label: a.label, kind: a.locationKind, active: a.active, version: a.version },
          }),
        );
      case 'registerBatch':
        return done(
          await call('registerBatchPharmacy', {
            ...k,
            pathParams: { departmentId: a.departmentId },
            body: { revisionId: a.revisionId, lotCode: a.lotCode, ...optional('expiresOn', a.expiresOn), ...optional('provenanceReference', a.provenanceReference) },
          }),
        );
      case 'receiveStock':
        return done(await call('receiveStockPharmacy', { ...k, pathParams: { batchId: a.batchId }, body: { locationId: a.locationId, unitId: a.unitId, quantity: a.quantity, ...optional('reference', a.reference) } }));
      case 'transferStock':
        return done(
          await call('transferStockPharmacy', {
            ...k,
            pathParams: { batchId: a.batchId },
            body: { sourceLocationId: a.sourceLocationId, destinationLocationId: a.destinationLocationId, unitId: a.unitId, quantity: a.quantity, ...optional('reference', a.reference) },
          }),
        );
      case 'recordDisposal':
        return done(await call('recordDisposalPharmacy', { ...k, pathParams: { batchId: a.batchId }, body: { locationId: a.locationId, unitId: a.unitId, quantity: a.quantity, reference: a.reference } }));
      case 'recordCount':
        return done(
          await call('recordCountPharmacy', {
            ...k,
            pathParams: { batchId: a.batchId },
            body: { locationId: a.locationId, quantity: a.quantity, reason: a.reason, ...optional('replacesId', a.replacesId), balanceVersion: a.balanceVersion },
          }),
        );
      case 'approveCount':
        return done(await call('approveCountPharmacy', { ...k, pathParams: { countId: a.countId }, body: { balanceVersion: a.balanceVersion } }));
      case 'restrictBatch':
        return done(await call('restrictBatchPharmacy', { ...k, pathParams: { batchId: a.batchId }, body: { reason: a.reason, evidenceReference: a.evidenceReference, safetyGeneration: a.safetyGeneration } }));
      case 'clearRestriction':
        return done(await call('clearRestrictionPharmacy', { ...k, pathParams: { restrictionId: a.restrictionId }, body: { clearanceReference: a.clearanceReference, safetyGeneration: a.safetyGeneration } }));
      case 'createRequest': {
        const d = a.draft;
        return done(
          await call('createRequestPharmacy', {
            ...k,
            body: {
              patientId: d.patientId,
              encounterId: d.encounterId,
              sourceDepartmentId: d.sourceDepartmentId,
              departmentId: d.departmentId,
              items: d.items.map((x) => ({ productId: x.productId, unitId: x.unitId, quantity: x.quantity })),
              priority: d.priority,
            },
          }),
        );
      }
      case 'reviewItem':
        return done(
          await call('reviewItemPharmacy', {
            ...k,
            pathParams: { itemId: a.itemId },
            body: a.decision === 'APPROVED' ? { decision: 'APPROVED', version: a.version } : { decision: a.decision, reason: a.reason, version: a.version },
          }),
        );
      case 'correctItem':
        return done(await call('correctItemPharmacy', { ...k, pathParams: { itemId: a.itemId }, body: { unitId: a.unitId, quantity: a.quantity, version: a.version } }));
      case 'cancelItem':
        return done(await call('cancelItemPharmacy', { ...k, pathParams: { itemId: a.itemId }, body: { reason: a.reason, version: a.version } }));
      case 'addDependency':
        return done(await call('addDependencyPharmacy', { ...k, pathParams: { itemId: a.itemId }, body: { predecessorId: a.predecessorId, rule: a.rule, version: a.version } }));
      case 'assignItem':
        return done(await call('assignItemPharmacy', { ...k, pathParams: { itemId: a.itemId }, body: { staffId: a.staffId, replaceActive: a.replaceActive, version: a.version } }));
      case 'respondAssignment':
        return done(await call('respondAssignmentPharmacy', { ...k, pathParams: { itemId: a.itemId, assignmentId: a.assignmentId }, body: { accepted: a.accept, version: a.version } }));
      case 'reserveStock':
        return done(await call('reserveStockPharmacy', { ...k, pathParams: { itemId: a.itemId }, body: { locationId: a.locationId, allowPartial: a.allowPartial, version: a.version } }));
      case 'releaseStock':
        return done(await call('releaseStockPharmacy', { ...k, pathParams: { itemId: a.itemId }, body: { version: a.version } }));
      case 'prepareItem':
        return done(await call('prepareItemPharmacy', { ...k, pathParams: { itemId: a.itemId }, body: { reservationIds: [...a.reservationIds], quantity: a.quantity, version: a.version } }));
      case 'verifyPreparation':
        return done(
          await call('verifyPreparationPharmacy', {
            ...k,
            pathParams: { preparationId: a.preparationId },
            body: a.approve ? { approved: true, version: a.version } : { approved: false, reason: a.reason, version: a.version },
          }),
        );
      case 'issueItem':
        return done(await call('issueItemPharmacy', { ...k, pathParams: { preparationId: a.preparationId }, body: { receiverStaffId: a.receiverStaffId, version: a.version } }));
      case 'confirmHandover':
        return done(
          await call('confirmHandoverPharmacy', {
            ...k,
            pathParams: { handoverId: a.handoverId },
            body: a.accepted ? { accepted: true, quantity: a.quantity, version: a.version } : { accepted: false, quantity: a.quantity, discrepancy: a.discrepancy, version: a.version },
          }),
        );
      case 'recordReturn':
        return done(
          await call('recordReturnPharmacy', {
            ...k,
            pathParams: { lineId: a.lineId },
            body: { productId: a.productId, batchId: a.batchId, quarantineLocationId: a.quarantineLocationId, unitId: a.unitId, quantity: a.quantity, condition: a.condition, reference: a.reference },
          }),
        );
      case 'closeRequest':
        return done(await call('closeRequestPharmacy', { ...k, pathParams: { requestId: a.requestId }, body: { version: a.version } }));
    }
  }

  return {
    // ---- catalog
    units,
    catalogPage: (q: PageRequest): Promise<CursorPage<CatalogEntry>> => pageOf(call('readPharmacyCatalog', { query: boundedQuery(q), validate: pharmacyPageValidator(toCatalogEntry) }), toCatalogEntry),
    revision,
    conversions,

    // ---- stock
    locations,
    availabilityPage,
    lotLookup,
    ledgerPage: byLocation<LedgerEntry>('readPharmacyLedger', toLedgerEntry),
    reconciliationPage: byLocation<Reconciliation>('readPharmacyReconciliation', toReconciliation),
    countsPage: byLocation<Count>('readPharmacyCounts', toCount),
    restrictionsPage: sub<Restriction>(toRestriction, (batchId, q) => call('readPharmacyRestrictions', { pathParams: { batchId }, query: boundedQuery(q), validate: pharmacyPageValidator(toRestriction) }) as never),

    // ---- requests
    requestsPage:
      (filters: { readonly departmentId: string | null; readonly encounterId: string | null }) =>
      (q: PageRequest): Promise<CursorPage<PharmacyRequest>> =>
        pageOf(
          call('readPharmacyRequests', {
            query: { ...boundedQuery(q), ...(filters.departmentId ? { departmentId: filters.departmentId } : {}), ...(filters.encounterId ? { encounterId: filters.encounterId } : {}) },
            validate: pharmacyPageValidator(toRequest),
          }),
          toRequest,
        ),
    request,
    items,
    historyPage: sub<HistoryEntry>(toHistoryEntry, (requestId, q) => call('readPharmacyHistory', { pathParams: { requestId }, query: boundedQuery(q), validate: pharmacyPageValidator(toHistoryEntry) }) as never),
    allocationsPage,
    allAllocations,
    preparationsPage: sub<Preparation>(toPreparation, (itemId, q) => call('readPharmacyPreparations', { pathParams: { itemId }, query: boundedQuery(q), validate: pharmacyPageValidator(toPreparation) }) as never),
    handover,
    handoverLinesPage: sub<HandoverLine>(toHandoverLine, (handoverId, q) => call('readPharmacyHandoverLines', { pathParams: { handoverId }, query: boundedQuery(q), validate: pharmacyPageValidator(toHandoverLine) }) as never),

    send,
    revalidate,
    /** Runs ONE logical action with its Idempotency-Key. Versioned consequential acts re-read first. Never retries. */
    run: async (a: PharmacyAction, idempotencyKey: string): Promise<ApiResult<PharmacyActionResult>> => {
      if (REVALIDATED_PHARMACY_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type PharmacyApi = ReturnType<typeof createPharmacyApi>;

export function usePharmacyApi(): PharmacyApi {
  const call = useHospitalApi();
  return useMemo(() => createPharmacyApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const samePharmacyAction = (a: PharmacyAction, b: PharmacyAction): boolean => samePayload(a, b);
