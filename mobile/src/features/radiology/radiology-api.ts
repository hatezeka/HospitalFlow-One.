/**
 * Radiology calls (P16.08-D) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and — except the creation of an order — the ORDER version exactly as last
 * read (catalog commands: the examination TYPE version). Nothing is retried
 * here.
 *
 * Consequential acts RE-READ first (`REVALIDATED_RADIOLOGY_ACTIONS`):
 * immediately before sending, the order is read again; if its version
 * differs from the one the user reviewed, the command is NOT sent and the
 * result is a local version conflict (refresh, never an automatic
 * resubmission). The server still enforces every expected version (a 409
 * EXPECTED_VERSION_CONFLICT is shown the same way). An unknown outcome is
 * never guessed: the runner offers "send the same again" (same key, so the
 * server replays the stored result) or a refresh that re-reads.
 *
 * Time input: `startsAt` is the hospital wall time resolved to an explicit
 * offset (`ops/hospital-time`) and sent as typed; the backend checks the
 * offset against the hospital zone. Nothing here converts it.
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
  toCandidate,
  toCatalogEntry,
  toHistoryEntry,
  toItems,
  toOrder,
  toPreparation,
  toReportRelease,
  toReportVersion,
  toRevision,
  toSchedule,
  toStudy,
  toTransportLinks,
  type Candidate,
  type CatalogEntry,
  type CommandResultField,
  type CorrectionReason,
  type EquipmentCapability,
  type EquipmentCategory,
  type HistoryEntry,
  type ItemReason,
  type Leg,
  type Modality,
  type Order,
  type OrderItem,
  type Preparation,
  type Priority,
  type ReportRelease,
  type ReportVersion,
  type Revision,
  type Schedule,
  type Study,
  type TransportLink,
  type VerifyRejectionReason,
} from './radiology-contracts';

export type PageRequest = { readonly cursor: string | null; readonly limit: number };

export type OrderDraft = {
  readonly patientId: string;
  readonly encounterId: string;
  readonly sourceDepartmentId: string;
  readonly departmentId: string;
  readonly typeIds: readonly string[];
  readonly priority: Priority;
};
export type RequirementDraft = { readonly code: string; readonly label: string; readonly required: boolean; readonly validityMinutes: number | null };
export type RevisionDraft = {
  readonly label: string;
  readonly modality: Modality;
  readonly durationSeconds: number;
  readonly equipmentCategory: EquipmentCategory;
  readonly equipmentCapability: EquipmentCapability;
  readonly specializationId: string;
  readonly requiresStudy: boolean;
  readonly requirements: readonly RequirementDraft[];
};
export type StudyDraft = { readonly sourceSystem: string; readonly accession: string; readonly externalId: string | null; readonly studyUid: string | null };

type OnOrder = { readonly orderId: string; readonly version: number };
type Slot = { readonly assetId: string; readonly roomId: string; readonly startsAt: string };
/** One logical radiology mutation (its payload is what the Idempotency-Key is bound to). */
export type RadiologyAction =
  | { readonly kind: 'configureType'; readonly departmentId: string; readonly version: number; readonly code: string; readonly active: boolean }
  | { readonly kind: 'publishRevision'; readonly typeId: string; readonly version: number; readonly draft: RevisionDraft }
  | { readonly kind: 'createOrder'; readonly draft: OrderDraft }
  | (OnOrder & { readonly kind: 'reviewItem'; readonly itemId: string; readonly accept: true })
  | (OnOrder & { readonly kind: 'reviewItem'; readonly itemId: string; readonly accept: false; readonly reason: ItemReason })
  | (OnOrder & { readonly kind: 'cancelItem'; readonly itemId: string; readonly reason: ItemReason })
  | (OnOrder & { readonly kind: 'closeOrder' })
  | (OnOrder & { readonly kind: 'assignOperator'; readonly itemId: string; readonly staffId: string; readonly replaceActive: boolean })
  | (OnOrder & { readonly kind: 'respondAssignment'; readonly itemId: string; readonly assignmentId: string; readonly accept: boolean })
  | (OnOrder & { readonly kind: 'assignReporter'; readonly itemId: string; readonly staffId: string })
  | (OnOrder & Slot & { readonly kind: 'scheduleExam'; readonly itemId: string })
  | (OnOrder & Slot & { readonly kind: 'rescheduleExam'; readonly itemId: string; readonly previousScheduleId: string })
  | (OnOrder & { readonly kind: 'cancelSchedule'; readonly scheduleId: string; readonly missed: boolean })
  | (OnOrder & { readonly kind: 'recordPreparation'; readonly scheduleId: string; readonly requirementId: string; readonly ready: boolean })
  | (OnOrder & { readonly kind: 'recordClearance'; readonly scheduleId: string; readonly approved: boolean })
  | (OnOrder & { readonly kind: 'confirmArrival'; readonly scheduleId: string; readonly patientId: string; readonly encounterId: string; readonly roomId: string })
  | (OnOrder & { readonly kind: 'linkTransport'; readonly scheduleId: string; readonly transportRequestId: string; readonly leg: Leg })
  | (OnOrder & { readonly kind: 'startExam'; readonly scheduleId: string })
  | (OnOrder & { readonly kind: 'endExam'; readonly executionId: string; readonly interrupted: boolean })
  | (OnOrder & { readonly kind: 'registerStudy'; readonly executionId: string; readonly patientId: string; readonly encounterId: string; readonly study: StudyDraft })
  | (OnOrder & { readonly kind: 'recordReport'; readonly itemId: string; readonly narrative: string; readonly studyId: string | null })
  | (OnOrder & { readonly kind: 'submitReport'; readonly versionId: string })
  | (OnOrder & { readonly kind: 'verifyReport'; readonly versionId: string; readonly approve: true })
  | (OnOrder & { readonly kind: 'verifyReport'; readonly versionId: string; readonly approve: false; readonly reason: VerifyRejectionReason })
  | (OnOrder & { readonly kind: 'releaseReport'; readonly versionId: string; readonly important: boolean })
  | (OnOrder & { readonly kind: 'correctReport'; readonly itemId: string; readonly priorReleaseId: string; readonly reason: CorrectionReason; readonly narrative: string; readonly studyId: string | null })
  | (OnOrder & { readonly kind: 'acknowledgeReport'; readonly releaseId: string });
export type RadiologyActionKind = RadiologyAction['kind'];
export type RadiologyActionResult = { readonly id: string };

/**
 * Acts whose effect is hard to undo or clinically consequential: they re-read
 * the order version first and need an explicit confirmation in the UI.
 * Catalog commands carry the TYPE version, which has no single read; they
 * are not revalidated (the server's expected-version check stays).
 */
export const CONSEQUENTIAL_RADIOLOGY_ACTIONS: readonly RadiologyActionKind[] = [
  'cancelItem',
  'closeOrder',
  'rescheduleExam',
  'cancelSchedule',
  'recordClearance',
  'startExam',
  'endExam',
  'verifyReport',
  'releaseReport',
  'correctReport',
  'acknowledgeReport',
];
export const REVALIDATED_RADIOLOGY_ACTIONS = CONSEQUENTIAL_RADIOLOGY_ACTIONS;

const RESULT_FIELD: Readonly<Record<RadiologyActionKind, CommandResultField>> = {
  configureType: 'typeId',
  publishRevision: 'revisionId',
  createOrder: 'orderId',
  reviewItem: 'itemId',
  cancelItem: 'itemId',
  closeOrder: 'orderId',
  assignOperator: 'assignmentId',
  respondAssignment: 'assignmentId',
  assignReporter: 'itemId',
  scheduleExam: 'scheduleId',
  rescheduleExam: 'scheduleId',
  cancelSchedule: 'scheduleId',
  recordPreparation: 'evidenceId',
  recordClearance: 'clearanceId',
  confirmArrival: 'arrivalId',
  linkTransport: 'transportLinkId',
  startExam: 'executionId',
  endExam: 'executionId',
  registerStudy: 'studyId',
  recordReport: 'versionId',
  submitReport: 'versionId',
  verifyReport: 'versionId',
  releaseReport: 'releaseId',
  correctReport: 'versionId',
  acknowledgeReport: 'acknowledgementId',
};
export const resultFieldOf = (kind: RadiologyActionKind): CommandResultField => RESULT_FIELD[kind];

/** The local version conflict of a failed re-read comparison (same presentation as the server's 409). */
export const staleRadiologyFailure = staleHandoverFailure;

/** Most pages (100 rows each) read while locating a schedule or collecting the report versions of an item. */
export const SCAN_PAGES = 10;
const notInItem = (): ApiFailure => ({ ok: false, kind: 'http', status: 404, error: toPresentableError({ error: { code: 'RESOURCE_NOT_FOUND' } }), outcomeUnknown: false, requestId: null });
/** A scan stopped at SCAN_PAGES: no recognised code (category `unknown`), never presented as "not found". */
const scanLimitFailure = (): ApiFailure => ({ ok: false, kind: 'http', status: null, error: toPresentableError(null), outcomeUnknown: false, requestId: null });
/** Outcome of locating one schedule among its item's schedules (see `scheduleLookup`). */
export type ScheduleLookup = { readonly schedule: Schedule | null; readonly scanLimitReached: boolean };

const revisionBody = (d: RevisionDraft) => ({
  label: d.label,
  modality: d.modality,
  durationSeconds: d.durationSeconds,
  equipmentCategory: d.equipmentCategory,
  equipmentCapability: d.equipmentCapability,
  specializationId: d.specializationId,
  requiresStudy: d.requiresStudy,
  requirements: d.requirements.map((q) => ({ code: q.code, label: q.label, required: q.required, ...(q.validityMinutes !== null ? { validityMinutes: q.validityMinutes } : {}) })),
});
const studyRef = (studyId: string | null) => (studyId !== null ? { studyId } : {});

export function createRadiologyApi(call: HospitalCall) {
  const order = async (orderId: string): Promise<ApiResult<Order>> => mapResource(await call('readRadiologyOrder', { pathParams: { orderId }, validate: resourceValidator(toOrder) }), toOrder);
  const items = async (orderId: string): Promise<ApiResult<readonly OrderItem[]>> => {
    const r = mapResource(await call('readRadiologyItems', { pathParams: { orderId }, validate: resourceValidator(toItems) }), toItems);
    return r.ok ? { ...r, data: r.data.items } : r;
  };
  const revision = async (revisionId: string): Promise<ApiResult<Revision>> => mapResource(await call('readRadiologyRevision', { pathParams: { revisionId }, validate: resourceValidator(toRevision) }), toRevision);
  const preparation = async (scheduleId: string): Promise<ApiResult<Preparation>> => mapResource(await call('readRadiologyPreparation', { pathParams: { scheduleId }, validate: resourceValidator(toPreparation) }), toPreparation);
  const transportLinks = async (scheduleId: string): Promise<ApiResult<readonly TransportLink[]>> => {
    const r = mapResource(await call('readRadiologyTransportLinks', { pathParams: { scheduleId }, validate: resourceValidator(toTransportLinks) }), toTransportLinks);
    return r.ok ? { ...r, data: r.data.links } : r;
  };

  const sub =
    <T,>(project: (v: unknown) => T | null, load: (parentId: string, request: PageRequest) => Promise<ApiResult<never>>) =>
    (parentId: string) =>
    (request: PageRequest): Promise<CursorPage<T>> =>
      pageOf(load(parentId, request), project);

  const schedulesPage = sub<Schedule>(toSchedule, (itemId, q) => call('readRadiologySchedules', { pathParams: { itemId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toSchedule) }) as never);

  /**
   * One schedule of an item. The contract has no single-schedule read: the
   * item's schedule pages are scanned (bounded, SCAN_PAGES × 100). The
   * outcome keeps the two misses apart and never truncates silently:
   *  - `schedule: null, scanLimitReached: false` — every page was read and the
   *    schedule is not one of the item's (or not visible);
   *  - `schedule: null, scanLimitReached: true` — the item has more schedule
   *    pages than are read here; the schedule may exist beyond them.
   */
  async function scheduleLookup(itemId: string, scheduleId: string): Promise<ApiResult<ScheduleLookup>> {
    let cursor: string | null = null;
    try {
      for (let n = 0; n < SCAN_PAGES; n += 1) {
        const page: CursorPage<Schedule> = await schedulesPage(itemId)({ cursor, limit: 100 });
        const hit = page.items.find((s) => s.scheduleId === scheduleId);
        if (hit) return { ok: true, status: 200, data: { schedule: hit, scanLimitReached: false }, requestId: null };
        if (!page.hasMore || !page.nextCursor) return { ok: true, status: 200, data: { schedule: null, scanLimitReached: false }, requestId: null };
        cursor = page.nextCursor;
      }
    } catch (e) {
      if (e instanceof ApiPageError) return e.failure;
      throw e;
    }
    return { ok: true, status: 200, data: { schedule: null, scanLimitReached: true }, requestId: null };
  }

  /**
   * The schedule, or a failure: a complete scan without it is the local
   * RESOURCE_NOT_FOUND; a scan stopped at the limit is an uncategorised
   * failure (`scanLimitFailure`), never "not found". Screens use
   * `scheduleLookup` to present the two cases differently.
   */
  async function schedule(itemId: string, scheduleId: string): Promise<ApiResult<Schedule>> {
    const r = await scheduleLookup(itemId, scheduleId);
    if (!r.ok) return r;
    if (r.data.schedule) return { ...r, data: r.data.schedule };
    return r.data.scanLimitReached ? scanLimitFailure() : notInItem();
  }

  const versionsPage = sub<ReportVersion>(toReportVersion, (itemId, q) => call('readRadiologyVersions', { pathParams: { itemId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toReportVersion) }) as never);

  /**
   * Every report version of an item visible to the caller (cursor pages of
   * 100, bounded): the offer of a new record / correction depends on ALL
   * versions (one open version at a time); a longer history fails closed
   * (`truncated`) and is presented as a warning.
   */
  async function allVersions(itemId: string): Promise<ApiResult<{ readonly versions: readonly ReportVersion[]; readonly truncated: boolean }>> {
    const out: ReportVersion[] = [];
    let cursor: string | null = null;
    try {
      for (let n = 0; n < SCAN_PAGES; n += 1) {
        const page: CursorPage<ReportVersion> = await versionsPage(itemId)({ cursor, limit: 100 });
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
  async function revalidate(a: RadiologyAction): Promise<ApiFailure | null> {
    if (!('orderId' in a)) return null;
    const r = await order(a.orderId);
    if (!r.ok) return r;
    return r.data.version === a.version ? null : staleRadiologyFailure();
  }

  /** Sends ONE logical action with its key. No revalidation, no retry (used by `run`, and directly by contract tests). */
  async function send(a: RadiologyAction, idempotencyKey: string): Promise<ApiResult<RadiologyActionResult>> {
    const project = resultId(RESULT_FIELD[a.kind]);
    const k = { idempotencyKey, validate: resourceValidator(project) };
    const done = (r: ApiResult<{ readonly data: unknown }>): ApiResult<RadiologyActionResult> => (r.ok ? { ...r, data: { id: project(r.data.data)! } } : r);
    switch (a.kind) {
      case 'configureType':
        return done(await call('configureExaminationRadiology', { ...k, pathParams: { departmentId: a.departmentId }, body: { version: a.version, code: a.code, active: a.active } }));
      case 'publishRevision':
        return done(await call('publishExaminationRadiology', { ...k, pathParams: { typeId: a.typeId }, body: { version: a.version, ...revisionBody(a.draft) } }));
      case 'createOrder': {
        const d = a.draft;
        return done(
          await call('createOrderRadiology', { ...k, body: { patientId: d.patientId, encounterId: d.encounterId, sourceDepartmentId: d.sourceDepartmentId, departmentId: d.departmentId, typeIds: [...d.typeIds], priority: d.priority } }),
        );
      }
      case 'reviewItem':
        return done(
          await call('reviewItemRadiology', { ...k, pathParams: { itemId: a.itemId }, body: a.accept ? { version: a.version, accept: true } : { version: a.version, accept: false, reason: a.reason } }),
        );
      case 'cancelItem':
        return done(await call('cancelItemRadiology', { ...k, pathParams: { itemId: a.itemId }, body: { version: a.version, reason: a.reason } }));
      case 'closeOrder':
        return done(await call('closeOrderRadiology', { ...k, pathParams: { orderId: a.orderId }, body: { version: a.version } }));
      case 'assignOperator':
        return done(await call('assignOperatorRadiology', { ...k, pathParams: { itemId: a.itemId }, body: { version: a.version, staffId: a.staffId, replaceActive: a.replaceActive } }));
      case 'respondAssignment':
        return done(await call('respondAssignmentRadiology', { ...k, pathParams: { itemId: a.itemId, assignmentId: a.assignmentId }, body: { version: a.version, accept: a.accept } }));
      case 'assignReporter':
        return done(await call('assignReporterRadiology', { ...k, pathParams: { itemId: a.itemId }, body: { version: a.version, staffId: a.staffId } }));
      case 'scheduleExam':
        return done(await call('scheduleExamRadiology', { ...k, pathParams: { itemId: a.itemId }, body: { version: a.version, assetId: a.assetId, roomId: a.roomId, startsAt: a.startsAt } }));
      case 'rescheduleExam':
        return done(
          await call('rescheduleExamRadiology', {
            ...k,
            pathParams: { itemId: a.itemId },
            body: { version: a.version, assetId: a.assetId, roomId: a.roomId, startsAt: a.startsAt, previousScheduleId: a.previousScheduleId },
          }),
        );
      case 'cancelSchedule':
        return done(await call('cancelScheduleRadiology', { ...k, pathParams: { scheduleId: a.scheduleId }, body: { version: a.version, missed: a.missed } }));
      case 'recordPreparation':
        return done(await call('recordPreparationRadiology', { ...k, pathParams: { scheduleId: a.scheduleId }, body: { version: a.version, requirementId: a.requirementId, ready: a.ready } }));
      case 'recordClearance':
        return done(await call('recordClearanceRadiology', { ...k, pathParams: { scheduleId: a.scheduleId }, body: { version: a.version, approved: a.approved } }));
      case 'confirmArrival':
        return done(
          await call('confirmArrivalRadiology', { ...k, pathParams: { scheduleId: a.scheduleId }, body: { version: a.version, patientId: a.patientId, encounterId: a.encounterId, roomId: a.roomId } }),
        );
      case 'linkTransport':
        return done(await call('linkTransportRadiology', { ...k, pathParams: { scheduleId: a.scheduleId }, body: { version: a.version, transportRequestId: a.transportRequestId, leg: a.leg } }));
      case 'startExam':
        return done(await call('startExamRadiology', { ...k, pathParams: { scheduleId: a.scheduleId }, body: { version: a.version } }));
      case 'endExam':
        return done(await call('endExamRadiology', { ...k, pathParams: { executionId: a.executionId }, body: { version: a.version, interrupted: a.interrupted } }));
      case 'registerStudy': {
        const s = a.study;
        return done(
          await call('registerStudyRadiology', {
            ...k,
            pathParams: { executionId: a.executionId },
            body: {
              version: a.version,
              patientId: a.patientId,
              encounterId: a.encounterId,
              sourceSystem: s.sourceSystem,
              accession: s.accession,
              ...(s.externalId !== null ? { externalId: s.externalId } : {}),
              ...(s.studyUid !== null ? { studyUid: s.studyUid } : {}),
            },
          }),
        );
      }
      case 'recordReport':
        return done(await call('recordReportRadiology', { ...k, pathParams: { itemId: a.itemId }, body: { version: a.version, ...studyRef(a.studyId), narrative: a.narrative } }));
      case 'submitReport':
        return done(await call('submitReportRadiology', { ...k, pathParams: { versionId: a.versionId }, body: { version: a.version } }));
      case 'verifyReport':
        return done(
          await call('verifyReportRadiology', { ...k, pathParams: { versionId: a.versionId }, body: a.approve ? { version: a.version, approve: true } : { version: a.version, approve: false, reason: a.reason } }),
        );
      case 'releaseReport':
        return done(await call('releaseReportRadiology', { ...k, pathParams: { versionId: a.versionId }, body: { version: a.version, important: a.important } }));
      case 'correctReport':
        return done(
          await call('correctReportRadiology', {
            ...k,
            pathParams: { itemId: a.itemId },
            body: { version: a.version, ...studyRef(a.studyId), narrative: a.narrative, priorReleaseId: a.priorReleaseId, reason: a.reason },
          }),
        );
      case 'acknowledgeReport':
        return done(await call('acknowledgeReportRadiology', { ...k, pathParams: { releaseId: a.releaseId }, body: { version: a.version } }));
    }
  }

  return {
    // ---- catalog
    catalogPage: sub<CatalogEntry>(toCatalogEntry, (departmentId, q) => call('readRadiologyCatalog', { pathParams: { departmentId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toCatalogEntry) }) as never),
    revision,

    // ---- orders
    ordersPage:
      (filters: { readonly departmentId: string | null; readonly encounterId: string | null }) =>
      (request: PageRequest): Promise<CursorPage<Order>> =>
        pageOf(
          call('readRadiologyOrders', {
            query: { ...pageQuery(request.cursor, request.limit), ...(filters.departmentId ? { departmentId: filters.departmentId } : {}), ...(filters.encounterId ? { encounterId: filters.encounterId } : {}) },
            validate: pageValidator(toOrder),
          }),
          toOrder,
        ),
    order,
    items,
    historyPage: sub<HistoryEntry>(toHistoryEntry, (orderId, q) => call('readRadiologyHistory', { pathParams: { orderId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toHistoryEntry) }) as never),

    // ---- schedules
    candidatesPage:
      (itemId: string, roomId: string, startsAt: string) =>
      (request: PageRequest): Promise<CursorPage<Candidate>> =>
        pageOf(call('readRadiologyCandidates', { pathParams: { itemId }, query: { ...pageQuery(request.cursor, request.limit), roomId, startsAt }, validate: pageValidator(toCandidate) }), toCandidate),
    schedulesPage,
    schedule,
    scheduleLookup,
    preparation,
    transportLinks,
    studiesPage: sub<Study>(toStudy, (executionId, q) => call('readRadiologyStudies', { pathParams: { executionId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toStudy) }) as never),

    // ---- reports
    versionsPage,
    allVersions,
    releasesPage:
      (includeHistory: boolean) =>
      (orderId: string) =>
      (request: PageRequest): Promise<CursorPage<ReportRelease>> =>
        pageOf(
          call('readRadiologyReleases', { pathParams: { orderId }, query: { ...pageQuery(request.cursor, request.limit), ...(includeHistory ? { includeHistory: 'true' } : {}) }, validate: pageValidator(toReportRelease) }),
          toReportRelease,
        ),

    send,
    /** Runs ONE logical action with its Idempotency-Key. Consequential acts re-read first. Never retries. */
    run: async (a: RadiologyAction, idempotencyKey: string): Promise<ApiResult<RadiologyActionResult>> => {
      if (REVALIDATED_RADIOLOGY_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type RadiologyApi = ReturnType<typeof createRadiologyApi>;

export function useRadiologyApi(): RadiologyApi {
  const call = useHospitalApi();
  return useMemo(() => createRadiologyApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameRadiologyAction = (a: RadiologyAction, b: RadiologyAction): boolean => samePayload(a, b);
