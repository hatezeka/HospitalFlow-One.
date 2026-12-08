/**
 * Equipment and Maintenance calls (P16.08-B) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the version of the row it acts on (asset, maintenance request,
 * category or preventive schedule) exactly as last read. Nothing is retried
 * here.
 *
 * Consequential acts RE-READ first (`REVALIDATED_EQUIPMENT_ACTIONS`):
 * immediately before sending, the row whose version the body carries is read
 * again; if its version differs from the one the user reviewed, the command
 * is NOT sent and the result is a local version conflict (refresh, never an
 * automatic resubmission). The server still enforces every expected version
 * (a 409 EXPECTED_VERSION_CONFLICT is shown the same way). An unknown outcome
 * is never guessed: the runner offers "send the same again" (same key, so the
 * server replays the stored result) or a refresh that re-reads.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { staleHandoverFailure } from '../ambulance/mission-api';
import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  historyOf,
  maintenanceHistoryOf,
  resultId,
  toAsset,
  toAssetRow,
  toCategoryCatalog,
  toChecklistView,
  toMaintenanceRequest,
  toOccurrence,
  toRelocation,
  toReservation,
  toSchedule,
  toWorker,
  type Asset,
  type AssetHistoryKind,
  type AssetRow,
  type Category,
  type CategoryCode,
  type ChecklistItem,
  type ChecklistView,
  type CommandResultField,
  type CreateKind,
  type DefectSeverity,
  type EquipmentPurpose,
  type MaintenanceHistoryKind,
  type MaintenanceRequest,
  type MaintenanceWorker,
  type Occurrence,
  type Outcome,
  type PlanDecision,
  type PreventiveSchedule,
  type Priority,
  type RejectionReason,
  type Reservation,
  type RestrictionReason,
} from './equipment-contracts';

export type PageRequest = { readonly cursor: string | null; readonly limit: number };
/** The ASSET version a body carries, as last read. */
type OnAsset = { readonly assetId: string; readonly version: number };
/** The maintenance REQUEST version a body carries, as last read. */
type OnRequest = { readonly requestId: string; readonly version: number };

/** Body of registerEquipmentAsset (published fields only; optional identity facts omitted when empty). */
export type RegisterDraft = {
  readonly categoryId: string;
  readonly assetCode: string;
  readonly displayName: string;
  readonly manufacturer: string | null;
  readonly model: string | null;
  readonly serialNumber: string | null;
  readonly stewardDepartmentId: string | null;
};
/** relocateEquipmentAsset `location`: the given parts, or null to close the location. */
export type LocationDraft = { readonly buildingId?: string; readonly floorId?: string; readonly roomId?: string; readonly departmentId?: string; readonly wardId?: string } | null;

/** One logical P16.08-B mutation (contract operations only). */
export type EquipmentAction =
  | { readonly kind: 'register'; readonly draft: RegisterDraft }
  | { readonly kind: 'configureCategory'; readonly version: number; readonly code: CategoryCode; readonly name: string; readonly active: boolean }
  | { readonly kind: 'publishChecklist'; readonly categoryId: string; readonly version: number; readonly items: readonly ChecklistItem[] }
  | (OnAsset & { readonly kind: 'assignSteward'; readonly departmentId: string })
  | (OnAsset & { readonly kind: 'relocate'; readonly location: LocationDraft })
  | (OnAsset & { readonly kind: 'setActivation'; readonly active: boolean })
  | (OnAsset & { readonly kind: 'retire' })
  | (OnAsset & { readonly kind: 'reserve'; readonly purpose: EquipmentPurpose })
  | (OnAsset & { readonly kind: 'release'; readonly reservationId: string })
  | (OnAsset & { readonly kind: 'reportDefect'; readonly severity: DefectSeverity; readonly description: string })
  | (OnAsset & { readonly kind: 'restrict'; readonly reason: RestrictionReason })
  | (OnAsset & { readonly kind: 'recordInspection'; readonly reservationId: string; readonly revisionId: string; readonly results: Readonly<Record<string, Outcome>> })
  | (OnAsset & { readonly kind: 'restoreService'; readonly inspectionId: string })
  /** `version` = the schedule version (0 when the asset has none). */
  | (OnAsset & { readonly kind: 'configureSchedule'; readonly departmentId: string; readonly active: boolean; readonly startDate: string; readonly endDate: string; readonly intervalDays: number })
  /** `version` = the schedule version; `assetId` names the asset whose schedule is re-read. */
  | { readonly kind: 'generateOccurrence'; readonly assetId: string; readonly scheduleId: string; readonly version: number; readonly dueDate: string }
  /** `version` = the ASSET version. */
  | (OnAsset & { readonly kind: 'createMaintenance'; readonly departmentId: string; readonly maintenanceKind: CreateKind; readonly defectId: string | null })
  | (OnRequest & { readonly kind: 'assign'; readonly staffId: string; readonly replaceActive: boolean })
  | (OnRequest & { readonly kind: 'respond'; readonly assignmentId: string; readonly accept: boolean })
  | (OnRequest & { readonly kind: 'setPriority'; readonly priority: Priority })
  | (OnRequest & { readonly kind: 'start' })
  | (OnRequest & { readonly kind: 'recordWork'; readonly description: string })
  | (OnRequest & { readonly kind: 'submit'; readonly inspectionId: string })
  | (OnRequest & { readonly kind: 'verify'; readonly submissionId: string; readonly decision: 'APPROVE' | 'REJECT'; readonly reason: RejectionReason | null })
  | (OnRequest & { readonly kind: 'finish'; readonly cancel: boolean })
  | (OnRequest & { readonly kind: 'plan'; readonly startsAt: string; readonly endsAt: string })
  | (OnRequest & { readonly kind: 'decidePlan'; readonly reservationId: string; readonly decision: PlanDecision });

export type EquipmentActionKind = EquipmentAction['kind'];
export type EquipmentActionResult = { readonly id: string };

/**
 * Consequential acts: each asks for confirmation on screen AND re-reads the
 * versioned row immediately before sending (stale = not sent).
 */
export const CONSEQUENTIAL_EQUIPMENT_ACTIONS: readonly EquipmentActionKind[] = [
  'publishChecklist',
  'assignSteward',
  'relocate',
  'setActivation',
  'retire',
  'release',
  'restrict',
  'restoreService',
  'configureSchedule',
  'assign',
  'start',
  'submit',
  'verify',
  'finish',
  'decidePlan',
];
export const REVALIDATED_EQUIPMENT_ACTIONS = CONSEQUENTIAL_EQUIPMENT_ACTIONS;

/** The result field each command publishes. */
const RESULT_FIELD: Readonly<Record<EquipmentActionKind, CommandResultField>> = {
  register: 'assetId',
  configureCategory: 'categoryId',
  publishChecklist: 'revisionId',
  assignSteward: 'assetId',
  relocate: 'assetId',
  setActivation: 'assetId',
  retire: 'assetId',
  reserve: 'reservationId',
  release: 'reservationId',
  reportDefect: 'defectId',
  restrict: 'assetId',
  recordInspection: 'inspectionId',
  restoreService: 'releaseId',
  configureSchedule: 'scheduleId',
  generateOccurrence: 'requestId',
  createMaintenance: 'requestId',
  assign: 'assignmentId',
  respond: 'assignmentId',
  setPriority: 'requestId',
  start: 'reservationId',
  recordWork: 'workId',
  submit: 'submissionId',
  verify: 'submissionId',
  finish: 'requestId',
  plan: 'reservationId',
  decidePlan: 'reservationId',
};
export const resultFieldOf = (kind: EquipmentActionKind): CommandResultField => RESULT_FIELD[kind];

/** The local refusal of a stale consequential command (detected by re-reading BEFORE sending; nothing was sent). */
export const staleEquipmentFailure = staleHandoverFailure;

/** Body of registerEquipmentAsset: optional facts are sent only when present (published optional properties, no null). */
export function registerBody(d: RegisterDraft) {
  return {
    categoryId: d.categoryId,
    assetCode: d.assetCode,
    displayName: d.displayName,
    ...(d.manufacturer ? { manufacturer: d.manufacturer } : {}),
    ...(d.model ? { model: d.model } : {}),
    ...(d.serialNumber ? { serialNumber: d.serialNumber } : {}),
    ...(d.stewardDepartmentId ? { stewardDepartmentId: d.stewardDepartmentId } : {}),
  };
}

export function createEquipmentApi(call: HospitalCall) {
  const asset = async (assetId: string): Promise<ApiResult<Asset>> => mapResource(await call('getEquipmentAsset', { pathParams: { assetId }, validate: resourceValidator(toAsset) }), toAsset);
  const request = async (requestId: string): Promise<ApiResult<MaintenanceRequest>> =>
    mapResource(await call('getEquipmentMaintenanceRequest', { pathParams: { requestId }, validate: resourceValidator(toMaintenanceRequest) }), toMaintenanceRequest);
  const schedule = async (assetId: string): Promise<ApiResult<PreventiveSchedule>> =>
    mapResource(await call('getEquipmentPreventiveSchedule', { pathParams: { assetId }, validate: resourceValidator(toSchedule) }), toSchedule);
  const categories = async (): Promise<ApiResult<readonly Category[]>> => {
    const r = await call('listEquipmentCategories', { validate: resourceValidator(toCategoryCatalog) });
    return r.ok ? { ...r, data: toCategoryCatalog(r.data.data)!.categories } : r;
  };

  /** The version the action's row has NOW (null = nothing to compare). */
  async function currentVersion(a: EquipmentAction): Promise<ApiResult<number> | null> {
    const v = <T extends { readonly version: number }>(r: ApiResult<T>): ApiResult<number> => (r.ok ? { ...r, data: r.data.version } : r);
    switch (a.kind) {
      case 'publishChecklist': {
        const r = await categories();
        if (!r.ok) return r;
        const c = r.data.find((x) => x.categoryId === a.categoryId);
        return { ...r, data: c ? c.version : -1 };
      }
      case 'configureSchedule': {
        const r = await schedule(a.assetId);
        // No schedule yet: the published 404 means version 0 (the body names an absent schedule).
        if (!r.ok) return r.status === 404 ? { ok: true, status: 404, data: 0, requestId: r.requestId } : r;
        return v(r);
      }
      case 'assignSteward':
      case 'relocate':
      case 'setActivation':
      case 'retire':
      case 'release':
      case 'restrict':
      case 'restoreService':
        return v(await asset(a.assetId));
      case 'assign':
      case 'start':
      case 'submit':
      case 'verify':
      case 'finish':
      case 'decidePlan':
        return v(await request(a.requestId));
      default:
        return null;
    }
  }

  /** Re-read before a consequential act: null = the reviewed version is still the authoritative one. */
  async function revalidate(a: EquipmentAction): Promise<ApiFailure | null> {
    const r = await currentVersion(a);
    if (r === null || !('version' in a)) return null;
    if (!r.ok) return r;
    return r.data === a.version ? null : staleEquipmentFailure();
  }

  /** Sends ONE logical action with its key. No revalidation, no retry (used by `run`, and directly by contract tests). */
  async function send(a: EquipmentAction, idempotencyKey: string): Promise<ApiResult<EquipmentActionResult>> {
    const field = RESULT_FIELD[a.kind];
    const project = resultId(field);
    const validate = resourceValidator(project);
    const done = (r: ApiResult<{ readonly data: unknown }>): ApiResult<EquipmentActionResult> => (r.ok ? { ...r, data: { id: project(r.data.data)! } } : r);
    const k = { idempotencyKey, validate };
    switch (a.kind) {
      case 'register':
        return done(await call('registerEquipmentAsset', { ...k, body: registerBody(a.draft) }));
      case 'configureCategory':
        return done(await call('configureEquipmentCategory', { ...k, body: { version: a.version, code: a.code, name: a.name, active: a.active } }));
      case 'publishChecklist':
        return done(await call('publishEquipmentChecklist', { ...k, pathParams: { categoryId: a.categoryId }, body: { version: a.version, items: a.items.map((x) => ({ code: x.code, label: x.label, mandatory: x.mandatory })) } }));
      case 'generateOccurrence':
        return done(await call('generateEquipmentPreventiveOccurrence', { ...k, pathParams: { scheduleId: a.scheduleId }, body: { version: a.version, dueDate: a.dueDate } }));
      case 'createMaintenance':
        return done(
          await call('createEquipmentMaintenanceRequest', {
            ...k,
            body: a.maintenanceKind === 'CORRECTIVE' ? { version: a.version, assetId: a.assetId, departmentId: a.departmentId, kind: 'CORRECTIVE', defectId: a.defectId! } : { version: a.version, assetId: a.assetId, departmentId: a.departmentId, kind: 'INSPECTION' },
          }),
        );
      default:
        break;
    }
    if ('assetId' in a && !('requestId' in a)) {
      const at = { assetId: a.assetId };
      const v = { version: a.version };
      switch (a.kind) {
        case 'assignSteward':
          return done(await call('assignEquipmentSteward', { ...k, pathParams: at, body: { ...v, departmentId: a.departmentId } }));
        case 'relocate': {
          // The published result is `{ assetId, locationId }`; the action's id is the asset.
          const r = await call('relocateEquipmentAsset', { idempotencyKey, pathParams: at, body: { ...v, location: a.location }, validate: resourceValidator(toRelocation) });
          return r.ok ? { ...r, data: { id: toRelocation(r.data.data)!.assetId } } : r;
        }
        case 'setActivation':
          return done(await call('setEquipmentActivation', { ...k, pathParams: at, body: { ...v, active: a.active } }));
        case 'retire':
          return done(await call('retireEquipmentAsset', { ...k, pathParams: at, body: v }));
        case 'reserve':
          return done(await call('reserveEquipmentAsset', { ...k, pathParams: at, body: { ...v, purpose: a.purpose } }));
        case 'release':
          return done(await call('releaseEquipmentReservation', { ...k, pathParams: { ...at, reservationId: a.reservationId }, body: v }));
        case 'reportDefect':
          return done(await call('reportEquipmentDefect', { ...k, pathParams: at, body: { ...v, severity: a.severity, description: a.description } }));
        case 'restrict':
          return done(await call('restrictEquipmentAsset', { ...k, pathParams: at, body: { ...v, reason: a.reason } }));
        case 'recordInspection':
          return done(await call('recordEquipmentInspection', { ...k, pathParams: at, body: { ...v, reservationId: a.reservationId, revisionId: a.revisionId, results: { ...a.results } } }));
        case 'restoreService':
          return done(await call('restoreEquipmentService', { ...k, pathParams: at, body: { ...v, inspectionId: a.inspectionId } }));
        case 'configureSchedule':
          return done(await call('configureEquipmentPreventiveSchedule', { ...k, pathParams: at, body: { ...v, departmentId: a.departmentId, active: a.active, startDate: a.startDate, endDate: a.endDate, intervalDays: a.intervalDays } }));
      }
    }
    const r = a as Extract<EquipmentAction, OnRequest>;
    const at = { requestId: r.requestId };
    const v = { version: r.version };
    switch (r.kind) {
      case 'assign':
        return done(await call('assignEquipmentMaintenanceWorker', { ...k, pathParams: at, body: { ...v, staffId: r.staffId, replaceActive: r.replaceActive } }));
      case 'respond':
        return done(await call('respondToEquipmentMaintenanceAssignment', { ...k, pathParams: { ...at, assignmentId: r.assignmentId }, body: { ...v, accept: r.accept } }));
      case 'setPriority':
        return done(await call('setEquipmentMaintenancePriority', { ...k, pathParams: at, body: { ...v, priority: r.priority } }));
      case 'start':
        return done(await call('startEquipmentMaintenance', { ...k, pathParams: at, body: v }));
      case 'recordWork':
        return done(await call('recordEquipmentMaintenanceWork', { ...k, pathParams: at, body: { ...v, description: r.description } }));
      case 'submit':
        return done(await call('submitEquipmentMaintenance', { ...k, pathParams: at, body: { ...v, inspectionId: r.inspectionId } }));
      case 'verify':
        return done(
          await call('verifyEquipmentMaintenance', { ...k, pathParams: { ...at, submissionId: r.submissionId }, body: r.decision === 'APPROVE' ? { ...v, decision: 'APPROVE' } : { ...v, decision: 'REJECT', reason: r.reason! } }),
        );
      case 'finish':
        return done(await call('finishEquipmentMaintenance', { ...k, pathParams: at, body: { ...v, cancel: r.cancel } }));
      case 'plan':
        return done(await call('planEquipmentMaintenance', { ...k, pathParams: at, body: { ...v, startsAt: r.startsAt, endsAt: r.endsAt } }));
      case 'decidePlan':
        return done(await call('decideEquipmentMaintenancePlan', { ...k, pathParams: { ...at, reservationId: r.reservationId }, body: { ...v, decision: r.decision } }));
    }
  }

  const sub =
    <T,>(project: (v: unknown) => T | null, load: (parentId: string, request: PageRequest) => Promise<ApiResult<never>>) =>
    (parentId: string) =>
    (request: PageRequest): Promise<CursorPage<T>> =>
      pageOf(load(parentId, request), project);

  return {
    // ---- catalog
    categories,
    checklist: async (categoryId: string): Promise<ApiResult<ChecklistView>> =>
      mapResource(await call('getEquipmentChecklist', { pathParams: { categoryId }, validate: resourceValidator(toChecklistView) }), toChecklistView),

    // ---- registry
    assetsPage:
      (filters: { readonly category: CategoryCode | null; readonly departmentId: string | null; readonly onlyAvailable: boolean }) =>
      (request: PageRequest): Promise<CursorPage<AssetRow>> =>
        pageOf(
          call('listEquipmentAssets', {
            query: {
              ...pageQuery(request.cursor, request.limit),
              ...(filters.category ? { category: filters.category } : {}),
              ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
              ...(filters.onlyAvailable ? { onlyAvailable: 'true' } : {}),
            },
            validate: pageValidator(toAssetRow),
          }),
          toAssetRow,
        ),
    asset,
    reservationsPage: sub<Reservation>(toReservation, (assetId, q) => call('listEquipmentReservations', { pathParams: { assetId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toReservation) }) as never),
    historyPage: <K extends AssetHistoryKind>(kind: K) =>
      sub(historyOf(kind), (assetId, q) => call('listEquipmentAssetHistory', { pathParams: { assetId }, query: { ...pageQuery(q.cursor, q.limit), kind }, validate: pageValidator(historyOf(kind)) }) as never),

    // ---- maintenance
    maintenancePage:
      (filters: { readonly assetId: string | null; readonly departmentId: string | null }) =>
      (request: PageRequest): Promise<CursorPage<MaintenanceRequest>> =>
        pageOf(
          call('listEquipmentMaintenanceRequests', {
            query: { ...pageQuery(request.cursor, request.limit), ...(filters.assetId ? { assetId: filters.assetId } : {}), ...(filters.departmentId ? { departmentId: filters.departmentId } : {}) },
            validate: pageValidator(toMaintenanceRequest),
          }),
          toMaintenanceRequest,
        ),
    request,
    maintenanceHistoryPage: <K extends MaintenanceHistoryKind>(kind: K) =>
      sub(maintenanceHistoryOf(kind), (requestId, q) => call('listEquipmentMaintenanceHistory', { pathParams: { requestId }, query: { ...pageQuery(q.cursor, q.limit), kind }, validate: pageValidator(maintenanceHistoryOf(kind)) }) as never),
    workersPage: sub<MaintenanceWorker>(toWorker, (departmentId, q) => call('listEquipmentMaintenanceWorkers', { pathParams: { departmentId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toWorker) }) as never),

    // ---- preventive schedules
    schedule,
    scheduleRevisionsPage: sub<PreventiveSchedule>(toSchedule, (scheduleId, q) => call('listEquipmentPreventiveScheduleRevisions', { pathParams: { scheduleId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toSchedule) }) as never),
    occurrencesPage: sub<Occurrence>(toOccurrence, (scheduleId, q) => call('listEquipmentPreventiveOccurrences', { pathParams: { scheduleId }, query: pageQuery(q.cursor, q.limit), validate: pageValidator(toOccurrence) }) as never),

    send,
    /** Runs ONE logical action with its Idempotency-Key. Consequential acts re-read first. Never retries. */
    run: async (a: EquipmentAction, idempotencyKey: string): Promise<ApiResult<EquipmentActionResult>> => {
      if (REVALIDATED_EQUIPMENT_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type EquipmentApi = ReturnType<typeof createEquipmentApi>;

export function useEquipmentApi(): EquipmentApi {
  const call = useHospitalApi();
  return useMemo(() => createEquipmentApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameEquipmentAction = (a: EquipmentAction, b: EquipmentAction): boolean => samePayload(a, b);
