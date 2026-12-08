/**
 * Laboratory calls (P16.08-C) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and — except the creation — the ORDER version exactly as last read. Nothing
 * is retried here.
 *
 * Consequential acts RE-READ first (`REVALIDATED_LABORATORY_ACTIONS`):
 * immediately before sending, the order is read again; if its version
 * differs from the one the user reviewed, the command is NOT sent and the
 * result is a local version conflict (refresh, never an automatic
 * resubmission). The server still enforces every expected version (a 409
 * EXPECTED_VERSION_CONFLICT is shown the same way). An unknown outcome is
 * never guessed: the runner offers "send the same again" (same key, so the
 * server replays the stored result) or a refresh that re-reads.
 *
 * Numeric result values travel as exact decimal TEXT canonicalised by
 * `hospital-services/decimal.ts`; nothing here converts them to numbers.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { staleHandoverFailure } from '../ambulance/mission-api';
import { ApiPageError, mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  resultId,
  toCatalogEntry,
  toComponents,
  toCustodyEvent,
  toHistoryEntry,
  toItems,
  toOrder,
  toProcessingRun,
  toResultRelease,
  toResultVersion,
  toSpecimen,
  type CancelReason,
  type CatalogEntry,
  type CommandResultField,
  type CorrectionReason,
  type CustodyEvent,
  type DependencyRule,
  type HistoryEntry,
  type Order,
  type OrderItem,
  type ProcessingRun,
  type ResultComponent,
  type ResultRelease,
  type ResultVersion,
  type Specimen,
  type SpecimenRejectionReason,
  type VerifyRejectionReason,
} from './laboratory-contracts';

export type PageRequest = { readonly cursor: string | null; readonly limit: number };

/** Request values: `{ <component code>: { value, unit? } }` (exact text). */
export type ValuesDraft = Readonly<Record<string, { readonly value: string; readonly unit?: string }>>;
export type OrderDraft = { readonly patientId: string; readonly encounterId: string; readonly sourceDepartmentId: string; readonly departmentId: string; readonly testIds: readonly string[] };

type OnOrder = { readonly orderId: string; readonly version: number };
type CustodyStep = OnOrder & { readonly specimenId: string; readonly accession: string | null; readonly occurredAt: string | null };
/** One logical laboratory mutation (its payload is what the Idempotency-Key is bound to). */
export type LaboratoryAction =
  | { readonly kind: 'createOrder'; readonly draft: OrderDraft }
  | (OnOrder & { readonly kind: 'addItem'; readonly testId: string })
  | (OnOrder & { readonly kind: 'reviewOrder' })
  | (OnOrder & { readonly kind: 'completeOrder' })
  | (OnOrder & { readonly kind: 'addDependency'; readonly itemId: string; readonly predecessorId: string; readonly rule: DependencyRule })
  | (OnOrder & { readonly kind: 'cancelItem'; readonly itemId: string; readonly reason: CancelReason })
  | (OnOrder & { readonly kind: 'registerSpecimen'; readonly patientId: string; readonly encounterId: string; readonly typeRevisionId: string; readonly accession: string; readonly itemIds: readonly string[] })
  | (CustodyStep & { readonly kind: 'collect' | 'handover' | 'transfer' })
  | (CustodyStep & { readonly kind: 'receive'; readonly accession: string })
  | (CustodyStep & { readonly kind: 'evaluate'; readonly decision: 'ACCEPTED' })
  | (CustodyStep & { readonly kind: 'evaluate'; readonly decision: 'REJECTED'; readonly reason: SpecimenRejectionReason })
  | (OnOrder & { readonly kind: 'replaceSpecimen'; readonly specimenId: string; readonly accession: string })
  | (OnOrder & { readonly kind: 'assign'; readonly itemId: string; readonly staffId: string; readonly replaceActive: boolean })
  | (OnOrder & { readonly kind: 'respond'; readonly itemId: string; readonly assignmentId: string; readonly accept: boolean })
  | (OnOrder & { readonly kind: 'prepare'; readonly itemId: string; readonly specimenId: string; readonly assetId: string | null })
  | (OnOrder & { readonly kind: 'start' | 'cancelPreparation' | 'finish' | 'interrupt'; readonly processingId: string })
  | (OnOrder & { readonly kind: 'record'; readonly itemId: string; readonly values: ValuesDraft })
  | (OnOrder & { readonly kind: 'submit'; readonly versionId: string })
  | (OnOrder & { readonly kind: 'verify'; readonly versionId: string; readonly approve: true })
  | (OnOrder & { readonly kind: 'verify'; readonly versionId: string; readonly approve: false; readonly reason: VerifyRejectionReason })
  | (OnOrder & { readonly kind: 'release'; readonly versionId: string; readonly important: boolean; readonly acknowledgementRequired: boolean | null })
  | (OnOrder & { readonly kind: 'correct'; readonly itemId: string; readonly priorReleaseId: string; readonly reason: CorrectionReason; readonly values: ValuesDraft })
  | (OnOrder & { readonly kind: 'acknowledge'; readonly releaseId: string });
export type LaboratoryActionKind = LaboratoryAction['kind'];
export type LaboratoryActionResult = { readonly id: string };

/**
 * Acts whose effect is hard to undo or clinically consequential: they re-read
 * the order version first and need an explicit confirmation in the UI.
 */
export const CONSEQUENTIAL_LABORATORY_ACTIONS: readonly LaboratoryActionKind[] = [
  'cancelItem',
  'completeOrder',
  'evaluate',
  'replaceSpecimen',
  'cancelPreparation',
  'finish',
  'interrupt',
  'verify',
  'release',
  'correct',
  'acknowledge',
];
export const REVALIDATED_LABORATORY_ACTIONS = CONSEQUENTIAL_LABORATORY_ACTIONS;

const RESULT_FIELD: Readonly<Record<LaboratoryActionKind, CommandResultField>> = {
  createOrder: 'orderId',
  addItem: 'itemId',
  reviewOrder: 'orderId',
  completeOrder: 'orderId',
  addDependency: 'dependencyId',
  cancelItem: 'itemId',
  registerSpecimen: 'specimenId',
  collect: 'eventId',
  handover: 'eventId',
  transfer: 'eventId',
  receive: 'eventId',
  evaluate: 'eventId',
  replaceSpecimen: 'specimenId',
  assign: 'assignmentId',
  respond: 'assignmentId',
  prepare: 'processingId',
  start: 'processingId',
  cancelPreparation: 'processingId',
  finish: 'processingId',
  interrupt: 'processingId',
  record: 'versionId',
  submit: 'versionId',
  verify: 'versionId',
  release: 'releaseId',
  correct: 'versionId',
  acknowledge: 'acknowledgementId',
};
export const resultFieldOf = (kind: LaboratoryActionKind): CommandResultField => RESULT_FIELD[kind];

/** The local version conflict of a failed re-read comparison (same presentation as the server's 409). */
export const staleLaboratoryFailure = staleHandoverFailure;

/** The custody body: optional accession and optional instant (omitted when not given). */
const custodyBody = (a: CustodyStep) => ({ version: a.version, ...(a.accession !== null ? { accession: a.accession } : {}), ...(a.occurredAt !== null ? { occurredAt: a.occurredAt } : {}) });
/** Request values exactly as typed (already canonical); `unit` only when given. */
const valuesBody = (values: ValuesDraft) => Object.fromEntries(Object.entries(values).map(([code, v]) => [code, v.unit !== undefined ? { value: v.value, unit: v.unit } : { value: v.value }]));

/** Most pages (100 rows each) read while locating a specimen or collecting the versions of an item. */
const SCAN_PAGES = 10;
const notInOrder = (): ApiFailure => ({ ok: false, kind: 'http', status: 404, error: toPresentableError({ error: { code: 'RESOURCE_NOT_FOUND' } }), outcomeUnknown: false, requestId: null });
/** A scan stopped at SCAN_PAGES: no recognised code (category `unknown`), never presented as "not found". */
const scanLimitFailure = (): ApiFailure => ({ ok: false, kind: 'http', status: null, error: toPresentableError(null), outcomeUnknown: false, requestId: null });
/** Outcome of locating one specimen in its order (see `specimenLookup`). */
export type SpecimenLookup = { readonly specimen: Specimen | null; readonly scanLimitReached: boolean };

export function createLaboratoryApi(call: HospitalCall) {
  const order = async (orderId: string): Promise<ApiResult<Order>> => mapResource(await call('readLaboratoryOrder', { pathParams: { orderId }, validate: resourceValidator(toOrder) }), toOrder);
  const items = async (orderId: string): Promise<ApiResult<readonly OrderItem[]>> => {
    const r = mapResource(await call('readLaboratoryItems', { pathParams: { orderId }, validate: resourceValidator(toItems) }), toItems);
    return r.ok ? { ...r, data: r.data.items } : r;
  };
  const components = async (testRevisionId: string): Promise<ApiResult<readonly ResultComponent[]>> => {
    const r = mapResource(await call('readLaboratoryComponents', { pathParams: { testRevisionId }, validate: resourceValidator(toComponents) }), toComponents);
    return r.ok ? { ...r, data: r.data.components } : r;
  };

  const sub =
    <T,>(project: (v: unknown) => T | null, load: (parentId: string, request: PageRequest) => Promise<ApiResult<never>>) =>
    (parentId: string) =>
    (request: PageRequest): Promise<CursorPage<T>> =>
      pageOf(load(parentId, request), project);

  const specimensPage = sub<Specimen>(toSpecimen, (orderId, q) => call('readLaboratorySpecimens', { pathParams: { orderId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toSpecimen) }) as never);

  /**
   * One specimen of an order. The contract has no single-specimen read: the
   * order's specimen pages are scanned (bounded, SCAN_PAGES × 100). The
   * outcome keeps the two misses apart and never truncates silently:
   *  - `specimen: null, scanLimitReached: false` — every page was read and the
   *    specimen is not in the order (or not visible);
   *  - `specimen: null, scanLimitReached: true` — the order has more specimen
   *    pages than are read here; the specimen may exist beyond them.
   */
  async function specimenLookup(orderId: string, specimenId: string): Promise<ApiResult<SpecimenLookup>> {
    let cursor: string | null = null;
    try {
      for (let n = 0; n < SCAN_PAGES; n += 1) {
        const page: CursorPage<Specimen> = await specimensPage(orderId)({ cursor, limit: 100 });
        const hit = page.items.find((s) => s.specimenId === specimenId);
        if (hit) return { ok: true, status: 200, data: { specimen: hit, scanLimitReached: false }, requestId: null };
        if (!page.hasMore || !page.nextCursor) return { ok: true, status: 200, data: { specimen: null, scanLimitReached: false }, requestId: null };
        cursor = page.nextCursor;
      }
    } catch (e) {
      if (e instanceof ApiPageError) return e.failure;
      throw e;
    }
    return { ok: true, status: 200, data: { specimen: null, scanLimitReached: true }, requestId: null };
  }

  /**
   * The specimen, or a failure: a complete scan without it is the local
   * RESOURCE_NOT_FOUND; a scan stopped at the limit is an uncategorised
   * failure (`scanLimitFailure`), never "not found".
   * Screens use `specimenLookup` to present the two cases differently.
   */
  async function specimen(orderId: string, specimenId: string): Promise<ApiResult<Specimen>> {
    const r = await specimenLookup(orderId, specimenId);
    if (!r.ok) return r;
    if (r.data.specimen) return { ...r, data: r.data.specimen };
    return r.data.scanLimitReached ? scanLimitFailure() : notInOrder();
  }

  const versionsPage = sub<ResultVersion>(toResultVersion, (itemId, q) => call('readLaboratoryVersions', { pathParams: { itemId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toResultVersion) }) as never);

  /**
   * Every result version of an item (cursor pages of 100, bounded): the
   * offer of a new record / correction depends on ALL versions (one open
   * version at a time); a longer history fails closed (`truncated`).
   */
  async function allVersions(itemId: string): Promise<ApiResult<{ readonly versions: readonly ResultVersion[]; readonly truncated: boolean }>> {
    const out: ResultVersion[] = [];
    let cursor: string | null = null;
    try {
      for (let n = 0; n < SCAN_PAGES; n += 1) {
        const page: CursorPage<ResultVersion> = await versionsPage(itemId)({ cursor, limit: 100 });
        out.push(...page.items);
        if (!page.hasMore || !page.nextCursor) return { ok: true, status: 200, data: { versions: out, truncated: false }, requestId: null };
        cursor = page.nextCursor;
      }
    } catch (e) {
      if (e instanceof ApiPageError) return e.failure;
      throw e;
    }
    return { ok: true, status: 200, data: { versions: out, truncated: true }, requestId: null };
  }

  /** Re-read before a consequential act: null = the reviewed order version is still the authoritative one. */
  async function revalidate(a: LaboratoryAction): Promise<ApiFailure | null> {
    if (!('version' in a)) return null;
    const r = await order(a.orderId);
    if (!r.ok) return r;
    return r.data.version === a.version ? null : staleLaboratoryFailure();
  }

  /** Sends ONE logical action with its key. No revalidation, no retry (used by `run`, and directly by contract tests). */
  async function send(a: LaboratoryAction, idempotencyKey: string): Promise<ApiResult<LaboratoryActionResult>> {
    const project = resultId(RESULT_FIELD[a.kind]);
    const k = { idempotencyKey, validate: resourceValidator(project) };
    const done = (r: ApiResult<{ readonly data: unknown }>): ApiResult<LaboratoryActionResult> => (r.ok ? { ...r, data: { id: project(r.data.data)! } } : r);
    if (a.kind === 'createOrder') {
      const d = a.draft;
      return done(await call('createOrderLaboratory', { ...k, body: { patientId: d.patientId, encounterId: d.encounterId, sourceDepartmentId: d.sourceDepartmentId, departmentId: d.departmentId, testIds: [...d.testIds] } }));
    }
    const v = { version: a.version };
    switch (a.kind) {
      case 'addItem':
        return done(await call('addItemLaboratory', { ...k, pathParams: { orderId: a.orderId }, body: { ...v, testId: a.testId } }));
      case 'reviewOrder':
        return done(await call('reviewOrderLaboratory', { ...k, pathParams: { orderId: a.orderId }, body: v }));
      case 'completeOrder':
        return done(await call('completeOrderLaboratory', { ...k, pathParams: { orderId: a.orderId }, body: v }));
      case 'addDependency':
        return done(await call('addDependencyLaboratory', { ...k, pathParams: { itemId: a.itemId }, body: { ...v, predecessorId: a.predecessorId, rule: a.rule } }));
      case 'cancelItem':
        return done(await call('cancelItemLaboratory', { ...k, pathParams: { itemId: a.itemId }, body: { ...v, reason: a.reason } }));
      case 'registerSpecimen':
        return done(
          await call('registerSpecimenLaboratory', {
            ...k,
            pathParams: { orderId: a.orderId },
            body: { ...v, patientId: a.patientId, encounterId: a.encounterId, typeRevisionId: a.typeRevisionId, accession: a.accession, itemIds: [...a.itemIds] },
          }),
        );
      case 'collect':
        return done(await call('collectSpecimenLaboratory', { ...k, pathParams: { specimenId: a.specimenId }, body: custodyBody(a) }));
      case 'handover':
        return done(await call('handoverSpecimenLaboratory', { ...k, pathParams: { specimenId: a.specimenId }, body: custodyBody(a) }));
      case 'transfer':
        return done(await call('transferSpecimenLaboratory', { ...k, pathParams: { specimenId: a.specimenId }, body: custodyBody(a) }));
      case 'receive':
        return done(await call('receiveSpecimenLaboratory', { ...k, pathParams: { specimenId: a.specimenId }, body: { ...custodyBody(a), accession: a.accession } }));
      case 'evaluate':
        return done(
          await call('evaluateSpecimenLaboratory', {
            ...k,
            pathParams: { specimenId: a.specimenId },
            body: a.decision === 'REJECTED' ? { ...custodyBody(a), decision: 'REJECTED', reason: a.reason } : { ...custodyBody(a), decision: 'ACCEPTED' },
          }),
        );
      case 'replaceSpecimen':
        return done(await call('replaceSpecimenLaboratory', { ...k, pathParams: { specimenId: a.specimenId }, body: { ...v, accession: a.accession } }));
      case 'assign':
        return done(await call('assignProcessingLaboratory', { ...k, pathParams: { itemId: a.itemId }, body: { ...v, staffId: a.staffId, replaceActive: a.replaceActive } }));
      case 'respond':
        return done(await call('respondAssignmentLaboratory', { ...k, pathParams: { itemId: a.itemId, assignmentId: a.assignmentId }, body: { ...v, accept: a.accept } }));
      case 'prepare':
        return done(await call('prepareProcessingLaboratory', { ...k, pathParams: { itemId: a.itemId }, body: { ...v, specimenId: a.specimenId, ...(a.assetId !== null ? { assetId: a.assetId } : {}) } }));
      case 'start':
        return done(await call('startProcessingLaboratory', { ...k, pathParams: { processingId: a.processingId }, body: v }));
      case 'cancelPreparation':
        return done(await call('cancelPreparationLaboratory', { ...k, pathParams: { processingId: a.processingId }, body: v }));
      case 'finish':
        return done(await call('finishProcessingLaboratory', { ...k, pathParams: { processingId: a.processingId }, body: v }));
      case 'interrupt':
        return done(await call('recordInterruptionLaboratory', { ...k, pathParams: { processingId: a.processingId }, body: v }));
      case 'record':
        return done(await call('recordResultLaboratory', { ...k, pathParams: { itemId: a.itemId }, body: { ...v, values: valuesBody(a.values) } }));
      case 'submit':
        return done(await call('submitResultLaboratory', { ...k, pathParams: { versionId: a.versionId }, body: v }));
      case 'verify':
        return done(await call('verifyResultLaboratory', { ...k, pathParams: { versionId: a.versionId }, body: a.approve ? { ...v, approve: true } : { ...v, approve: false, reason: a.reason } }));
      case 'release':
        return done(
          await call('releaseResultLaboratory', {
            ...k,
            pathParams: { versionId: a.versionId },
            body: { ...v, important: a.important, ...(a.acknowledgementRequired !== null ? { acknowledgementRequired: a.acknowledgementRequired } : {}) },
          }),
        );
      case 'correct':
        return done(await call('correctResultLaboratory', { ...k, pathParams: { itemId: a.itemId }, body: { ...v, values: valuesBody(a.values), priorReleaseId: a.priorReleaseId, reason: a.reason } }));
      case 'acknowledge':
        return done(await call('acknowledgeResultLaboratory', { ...k, pathParams: { releaseId: a.releaseId }, body: v }));
    }
  }

  return {
    // ---- catalog
    catalogPage: sub<CatalogEntry>(toCatalogEntry, (departmentId, q) => call('readLaboratoryCatalog', { pathParams: { departmentId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toCatalogEntry) }) as never),
    components,

    // ---- orders
    ordersPage:
      (filters: { readonly departmentId: string | null; readonly encounterId: string | null }) =>
      (request: PageRequest): Promise<CursorPage<Order>> =>
        pageOf(
          call('readLaboratoryOrders', {
            query: { ...pageQuery(request.cursor, request.limit), ...(filters.departmentId ? { departmentId: filters.departmentId } : {}), ...(filters.encounterId ? { encounterId: filters.encounterId } : {}) },
            validate: pageValidator(toOrder),
          }),
          toOrder,
        ),
    order,
    items,
    historyPage: sub<HistoryEntry>(toHistoryEntry, (orderId, q) => call('readLaboratoryHistory', { pathParams: { orderId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toHistoryEntry) }) as never),

    // ---- specimens
    specimensPage,
    specimen,
    specimenLookup,
    custodyPage: sub<CustodyEvent>(toCustodyEvent, (specimenId, q) => call('readLaboratoryCustody', { pathParams: { specimenId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toCustodyEvent) }) as never),

    // ---- processing and results
    processingPage: sub<ProcessingRun>(toProcessingRun, (itemId, q) => call('readLaboratoryProcessing', { pathParams: { itemId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toProcessingRun) }) as never),
    versionsPage,
    allVersions,
    releasesPage:
      (includeHistory: boolean) =>
      (orderId: string) =>
      (request: PageRequest): Promise<CursorPage<ResultRelease>> =>
        pageOf(
          call('readLaboratoryReleases', { pathParams: { orderId }, query: { ...pageQuery(request.cursor, request.limit), ...(includeHistory ? { includeHistory: 'true' } : {}) }, validate: pageValidator(toResultRelease) }),
          toResultRelease,
        ),

    send,
    /** Runs ONE logical action with its Idempotency-Key. Consequential acts re-read first. Never retries. */
    run: async (a: LaboratoryAction, idempotencyKey: string): Promise<ApiResult<LaboratoryActionResult>> => {
      if (REVALIDATED_LABORATORY_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type LaboratoryApi = ReturnType<typeof createLaboratoryApi>;

export function useLaboratoryApi(): LaboratoryApi {
  const call = useHospitalApi();
  return useMemo(() => createLaboratoryApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameLaboratoryAction = (a: LaboratoryAction, b: LaboratoryAction): boolean => samePayload(a, b);
