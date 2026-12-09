/**
 * Nutrition calls (P16.08-F) through the canonical typed client.
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the version the contract publishes for it, exactly as last read: the
 * REQUEST version for request commands, the patient CONTEXT version for diet,
 * restriction and sensitivity decisions (MOCK assumption 2, INT-71), the
 * meal / offer / period / ingredient version for catalog commands. Nothing
 * is retried.
 *
 * Consequential acts RE-READ first (`REVALIDATED_NUTRITION_ACTIONS`): the
 * governing version is read again immediately before sending; if it differs
 * from the one the user reviewed, nothing is sent and the result is a local
 * version conflict (refresh, never an automatic resubmission).
 *
 * Stale evidence: issue and delivery also require the server's statement that
 * the current preparation's verification still matches the patient context
 * (`verificationCurrent`); when the re-read says it does not, nothing is sent
 * ([NS] § Vlerësimi: issue and delivery need the current generation). The
 * server still enforces every rule.
 *
 * Capacity, availability and eligibility are read, never computed.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { staleHandoverFailure } from '../ambulance/mission-api';
import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { samePayload } from '../emergency/em-shared';
import { pageValidator, resourceValidator, type Page } from '../patient/patient-contracts';
import {
  resultId,
  toCapacity,
  toCatalog,
  toContext,
  toCustody,
  toDiets,
  toEligibility,
  toHistoryEntry,
  toMealRevision,
  toPreparation,
  toRequest,
  toRequestRow,
  toRestrictions,
  toSensitivities,
  toService,
  type ActorSource,
  type Capacity,
  type CatalogEntry,
  type CommandResultField,
  type Custody,
  type Declaration,
  type DietaryRestriction,
  type DietAuthorization,
  type Eligibility,
  type EligibilityResult,
  type ExceptionOutcome,
  type ExceptionReason,
  type HistoryEntry,
  type MealRevision,
  type NutritionContext,
  type NutritionRequest,
  type PreferenceChoice,
  type Preparation,
  type RequestRow,
  type RestrictionKind,
  type Sensitivity,
  type SensitivityDecision,
  type SensitivityKind,
  type ServicePeriod,
} from './nutrition-contracts';

export type PageRequest = { readonly cursor: string | null; readonly limit: number };

/** Published page bound of the Nutrition request, history and preparation lists (`limit` 1..99; at most 99 rows). */
export const NUTRITION_PAGE_MAX = 99;

/** Pages of at most 99 rows with a published limit of at most 99 (the shared validator allows 100). */
export function nutritionPageValidator<T>(project: (v: unknown) => T | null) {
  const base = pageValidator(project);
  return (body: unknown): body is Page<T> => {
    if (!base(body)) return false;
    const b = body as unknown as { readonly data: readonly unknown[]; readonly meta: { readonly pagination: { readonly limit: number } } };
    return b.data.length <= NUTRITION_PAGE_MAX && b.meta.pagination.limit <= NUTRITION_PAGE_MAX;
  };
}
const boundedQuery = (q: PageRequest) => pageQuery(q.cursor, Math.min(q.limit, NUTRITION_PAGE_MAX));

export type PatientRef = { readonly patientId: string; readonly encounterId: string };
export type DeclarationDraft = { readonly allergenId: string; readonly declaration: Declaration; readonly sourceReference: string };
type OnRequest = { readonly requestId: string; readonly version: number };
type OnContext = PatientRef & { readonly contextVersion: number };

/** One logical Nutrition command (its published body, the identifiers of its path and the version it carries). */
export type NutritionAction =
  // ---- catalog and configuration (hospital or department administrators)
  | { readonly kind: 'configurePolicy'; readonly specializationId: string }
  | { readonly kind: 'configureAllergen'; readonly code: string; readonly label: string; readonly sourceReference: string }
  | { readonly kind: 'configureIngredient'; readonly code: string }
  | {
      readonly kind: 'publishIngredient';
      readonly ingredientId: string;
      readonly label: string;
      readonly declarationsComplete: boolean;
      readonly sourceReference: string;
      readonly declarations: readonly DeclarationDraft[];
      readonly version: number;
    }
  | { readonly kind: 'configureDiet'; readonly code: string; readonly label: string; readonly sourceReference: string }
  | { readonly kind: 'configureMeal'; readonly code: string; readonly active: boolean; readonly version: number }
  | {
      readonly kind: 'publishMeal';
      readonly mealId: string;
      readonly label: string;
      readonly categoryCode: string;
      readonly textureCode: string;
      readonly compositionComplete: boolean;
      readonly declarationsComplete: boolean;
      readonly sourceReference: string;
      readonly ingredientRevisionIds: readonly string[];
      readonly dietIds: readonly string[];
      readonly declarations: readonly DeclarationDraft[];
      readonly version: number;
    }
  | { readonly kind: 'configurePeriod'; readonly departmentId: string; readonly serviceDate: string; readonly periodCode: string; readonly startsAt: string; readonly endsAt: string; readonly active: boolean; readonly version: number }
  | { readonly kind: 'configureOffer'; readonly serviceId: string; readonly mealRevisionId: string; readonly capacity: number; readonly active: boolean; readonly version: number }
  // ---- patient dietary context (Care clinical authority; the patient reports and prefers)
  | (PatientRef & { readonly kind: 'authorizeDiet'; readonly dietId: string; readonly validUntil: string | null; readonly sourceReference: string; readonly version: number })
  | (OnContext & {
      readonly kind: 'recordRestriction';
      readonly restrictionKind: RestrictionKind;
      readonly ingredientId: string | null;
      readonly allergenId: string | null;
      readonly policyCode: string | null;
      readonly validFrom: string | null;
      readonly validUntil: string | null;
      readonly replacesId: string | null;
      readonly sourceReference: string;
    })
  | (OnContext & { readonly kind: 'revokeRestriction'; readonly restrictionId: string; readonly sourceReference: string })
  | (PatientRef & { readonly kind: 'reportSensitivity'; readonly allergenId: string | null; readonly sensitivityKind: SensitivityKind; readonly source: ActorSource; readonly sourceReference: string | null })
  | (PatientRef & { readonly kind: 'decideSensitivity'; readonly sensitivityId: string; readonly decision: SensitivityDecision; readonly sourceReference: string; readonly version: number })
  | (PatientRef & { readonly kind: 'recordPreference'; readonly mealId: string; readonly choice: PreferenceChoice })
  // ---- requests and work
  | (PatientRef & { readonly kind: 'createRequest'; readonly offerId: string; readonly portions: number; readonly preferenceId: string | null; readonly source: ActorSource })
  | (OnRequest & { readonly kind: 'reviewRequest'; readonly approved: true })
  | (OnRequest & { readonly kind: 'reviewRequest'; readonly approved: false; readonly reason: Eligibility })
  | (OnRequest & { readonly kind: 'modifyRequest'; readonly offerId: string; readonly portions: number; readonly preferenceId: string | null; readonly source: ActorSource })
  | (OnRequest & { readonly kind: 'assignTask'; readonly staffId: string; readonly replaceActive: boolean })
  | (OnRequest & { readonly kind: 'respondAssignment'; readonly assignmentId: string; readonly accepted: boolean })
  | (OnRequest & { readonly kind: 'reservePortions' })
  | (OnRequest & { readonly kind: 'releasePortions' })
  | (OnRequest & { readonly kind: 'prepareMeal'; readonly mealRevisionId: string; readonly portions: number })
  | (OnRequest & { readonly kind: 'verifyPreparation'; readonly preparationId: string; readonly approved: true })
  | (OnRequest & { readonly kind: 'verifyPreparation'; readonly preparationId: string; readonly approved: false; readonly reason: ExceptionReason })
  | (OnRequest & { readonly kind: 'issueMeal'; readonly preparationId: string; readonly portions: number; readonly roomId: string })
  | (OnRequest & { readonly kind: 'recordDelivery'; readonly issueId: string; readonly roomId: string })
  | (OnRequest & { readonly kind: 'confirmDelivery'; readonly deliveryId: string; readonly accepted: boolean; readonly reportedPortions: number; readonly source: ActorSource })
  | (OnRequest & { readonly kind: 'reportException'; readonly reason: ExceptionReason; readonly asPatient: boolean })
  | (OnRequest & { readonly kind: 'resolveException'; readonly exceptionId: string; readonly outcome: ExceptionOutcome; readonly reference: string })
  | (OnRequest & { readonly kind: 'cancelRequest'; readonly source: ActorSource })
  | (OnRequest & { readonly kind: 'completeRequest' });
export type NutritionActionKind = NutritionAction['kind'];
export type NutritionActionResult = { readonly id: string };

/** Acts re-read immediately before sending (the governing version, and for issue / delivery the verification currency). */
export const REVALIDATED_NUTRITION_ACTIONS: readonly NutritionActionKind[] = [
  'authorizeDiet',
  'recordRestriction',
  'revokeRestriction',
  'decideSensitivity',
  'reviewRequest',
  'modifyRequest',
  'reservePortions',
  'releasePortions',
  'prepareMeal',
  'verifyPreparation',
  'issueMeal',
  'recordDelivery',
  'confirmDelivery',
  'resolveException',
  'cancelRequest',
  'completeRequest',
];
/** Acts confirmed in a dialog before they are sent (consequential or irreversible). */
export const CONSEQUENTIAL_NUTRITION_ACTIONS: readonly NutritionActionKind[] = [
  'authorizeDiet',
  'recordRestriction',
  'revokeRestriction',
  'decideSensitivity',
  'reviewRequest',
  'releasePortions',
  'prepareMeal',
  'verifyPreparation',
  'issueMeal',
  'recordDelivery',
  'confirmDelivery',
  'reportException',
  'resolveException',
  'cancelRequest',
  'completeRequest',
];

const RESULT_FIELD: Readonly<Record<NutritionActionKind, CommandResultField>> = {
  configurePolicy: 'hospitalId',
  configureAllergen: 'allergenId',
  configureIngredient: 'ingredientId',
  publishIngredient: 'ingredientRevisionId',
  configureDiet: 'dietId',
  configureMeal: 'mealId',
  publishMeal: 'mealRevisionId',
  configurePeriod: 'serviceId',
  configureOffer: 'offerId',
  authorizeDiet: 'authorizationId',
  recordRestriction: 'restrictionId',
  revokeRestriction: 'restrictionId',
  reportSensitivity: 'sensitivityId',
  decideSensitivity: 'evidenceId',
  recordPreference: 'preferenceId',
  createRequest: 'requestId',
  reviewRequest: 'selectionId',
  modifyRequest: 'selectionId',
  assignTask: 'assignmentId',
  respondAssignment: 'assignmentId',
  reservePortions: 'reservationId',
  releasePortions: 'reservationId',
  prepareMeal: 'preparationId',
  verifyPreparation: 'preparationId',
  issueMeal: 'issueId',
  recordDelivery: 'deliveryId',
  confirmDelivery: 'deliveryId',
  reportException: 'exceptionId',
  resolveException: 'exceptionId',
  cancelRequest: 'requestId',
  completeRequest: 'requestId',
};
export const resultFieldOf = (kind: NutritionActionKind): CommandResultField => RESULT_FIELD[kind];

/** The local version conflict of a failed re-read comparison (same presentation as the server's 409). */
export const staleNutritionFailure = staleHandoverFailure;

/** Only the two path identifiers of a patient reference (an action carries more fields than the path). */
const ids = (p: PatientRef) => ({ patientId: p.patientId, encounterId: p.encounterId });
const itemsResult = <T,>(r: ApiResult<{ readonly items: readonly T[] }>): ApiResult<readonly T[]> => (r.ok ? { ...r, data: r.data.items } : r);

export function createNutritionApi(call: HospitalCall) {
  const request = async (requestId: string): Promise<ApiResult<NutritionRequest>> => mapResource(await call('readNutritionRequest', { pathParams: { requestId }, validate: resourceValidator(toRequest) }), toRequest);
  const context = async (p: PatientRef): Promise<ApiResult<NutritionContext>> => mapResource(await call('readNutritionContext', { pathParams: ids(p), validate: resourceValidator(toContext) }), toContext);
  const catalog = async (departmentId: string, serviceDate: string): Promise<ApiResult<readonly CatalogEntry[]>> =>
    itemsResult(mapResource(await call('readNutritionCatalog', { pathParams: { departmentId, serviceDate }, validate: resourceValidator(toCatalog) }), toCatalog));
  const meal = async (mealRevisionId: string): Promise<ApiResult<MealRevision>> => mapResource(await call('readNutritionMeal', { pathParams: { mealRevisionId }, validate: resourceValidator(toMealRevision) }), toMealRevision);
  const service = async (serviceId: string): Promise<ApiResult<ServicePeriod>> => mapResource(await call('readNutritionService', { pathParams: { serviceId }, validate: resourceValidator(toService) }), toService);
  const capacity = async (offerId: string): Promise<ApiResult<Capacity>> => mapResource(await call('readNutritionCapacity', { pathParams: { offerId }, validate: resourceValidator(toCapacity) }), toCapacity);
  const diets = async (p: PatientRef): Promise<ApiResult<readonly DietAuthorization[]>> => itemsResult(mapResource(await call('readNutritionDiets', { pathParams: ids(p), validate: resourceValidator(toDiets) }), toDiets));
  const sensitivities = async (p: PatientRef): Promise<ApiResult<readonly Sensitivity[]>> =>
    itemsResult(mapResource(await call('readNutritionSensitivities', { pathParams: ids(p), validate: resourceValidator(toSensitivities) }), toSensitivities));
  const restrictions = async (p: PatientRef): Promise<ApiResult<readonly DietaryRestriction[]>> =>
    itemsResult(mapResource(await call('readNutritionRestrictions', { pathParams: ids(p), validate: resourceValidator(toRestrictions) }), toRestrictions));
  const eligibility = async (p: PatientRef, offerId: string): Promise<ApiResult<EligibilityResult>> =>
    mapResource(await call('readNutritionEligibility', { pathParams: { ...ids(p), offerId }, validate: resourceValidator(toEligibility) }), toEligibility);
  const custody = async (requestId: string): Promise<ApiResult<Custody>> => mapResource(await call('readNutritionCustody', { pathParams: { requestId }, validate: resourceValidator(toCustody) }), toCustody);

  const sub =
    <T,>(project: (v: unknown) => T | null, load: (parentId: string, request: PageRequest) => Promise<ApiResult<never>>) =>
    (parentId: string) =>
    (request: PageRequest): Promise<CursorPage<T>> =>
      pageOf(load(parentId, request), project);

  /** Re-read before a consequential act: null = the reviewed version is still the authoritative one. */
  async function revalidate(a: NutritionAction): Promise<ApiFailure | null> {
    switch (a.kind) {
      case 'recordRestriction':
      case 'revokeRestriction': {
        const c = await context(a);
        if (!c.ok) return c;
        return c.data.contextVersion === a.contextVersion ? null : staleNutritionFailure();
      }
      case 'authorizeDiet':
      case 'decideSensitivity': {
        const c = await context(a);
        if (!c.ok) return c;
        return c.data.contextVersion === a.version ? null : staleNutritionFailure();
      }
      case 'issueMeal':
      case 'recordDelivery': {
        const r = await request(a.requestId);
        if (!r.ok) return r;
        // Stale evidence: a verification that no longer matches the patient context never authorizes an issue or a delivery.
        return r.data.version === a.version && r.data.verificationCurrent ? null : staleNutritionFailure();
      }
      default: {
        if (!('version' in a) || !('requestId' in a)) return null;
        const r = await request(a.requestId);
        if (!r.ok) return r;
        return r.data.version === a.version ? null : staleNutritionFailure();
      }
    }
  }

  /** Sends ONE logical action with its key. No revalidation, no retry (used by `run`, and directly by contract tests). */
  async function send(a: NutritionAction, idempotencyKey: string): Promise<ApiResult<NutritionActionResult>> {
    const project = resultId(RESULT_FIELD[a.kind]);
    const k = { idempotencyKey, validate: resourceValidator(project) };
    const done = (r: ApiResult<{ readonly data: unknown }>): ApiResult<NutritionActionResult> => (r.ok ? { ...r, data: { id: project(r.data.data)! } } : r);
    /** Optional nullable fields are omitted when absent (never sent as null). */
    const optional = <K extends string, V>(key: K, v: V | null) => (v !== null ? ({ [key]: v } as Record<K, V>) : {});
    const decl = (ds: readonly DeclarationDraft[]) => ds.map((d) => ({ allergenId: d.allergenId, declaration: d.declaration, sourceReference: d.sourceReference }));
    switch (a.kind) {
      case 'configurePolicy':
        return done(await call('configurePolicyNutrition', { ...k, body: { specializationId: a.specializationId } }));
      case 'configureAllergen':
        return done(await call('configureAllergenNutrition', { ...k, body: { code: a.code, label: a.label, sourceReference: a.sourceReference } }));
      case 'configureIngredient':
        return done(await call('configureIngredientNutrition', { ...k, body: { code: a.code } }));
      case 'publishIngredient':
        return done(
          await call('publishIngredientNutrition', {
            ...k,
            pathParams: { ingredientId: a.ingredientId },
            body: { label: a.label, declarationsComplete: a.declarationsComplete, sourceReference: a.sourceReference, declarations: decl(a.declarations), version: a.version },
          }),
        );
      case 'configureDiet':
        return done(await call('configureDietNutrition', { ...k, body: { code: a.code, label: a.label, sourceReference: a.sourceReference } }));
      case 'configureMeal':
        return done(await call('configureMealNutrition', { ...k, body: { code: a.code, active: a.active, version: a.version } }));
      case 'publishMeal':
        return done(
          await call('publishMealNutrition', {
            ...k,
            pathParams: { mealId: a.mealId },
            body: {
              label: a.label,
              categoryCode: a.categoryCode,
              textureCode: a.textureCode,
              compositionComplete: a.compositionComplete,
              declarationsComplete: a.declarationsComplete,
              sourceReference: a.sourceReference,
              ingredientRevisionIds: [...a.ingredientRevisionIds],
              dietIds: [...a.dietIds],
              declarations: decl(a.declarations),
              version: a.version,
            },
          }),
        );
      case 'configurePeriod':
        return done(
          await call('configurePeriodNutrition', {
            ...k,
            pathParams: { departmentId: a.departmentId },
            body: { serviceDate: a.serviceDate, periodCode: a.periodCode, startsAt: a.startsAt, endsAt: a.endsAt, active: a.active, version: a.version },
          }),
        );
      case 'configureOffer':
        return done(await call('configureOfferNutrition', { ...k, pathParams: { serviceId: a.serviceId }, body: { mealRevisionId: a.mealRevisionId, capacity: a.capacity, active: a.active, version: a.version } }));
      case 'authorizeDiet':
        return done(
          await call('authorizeDietNutrition', {
            ...k,
            pathParams: ids(a),
            body: { dietId: a.dietId, ...optional('validUntil', a.validUntil), sourceReference: a.sourceReference, version: a.version },
          }),
        );
      case 'recordRestriction':
        return done(
          await call('recordRestrictionNutrition', {
            ...k,
            pathParams: ids(a),
            body: {
              kind: a.restrictionKind,
              ...optional('ingredientId', a.ingredientId),
              ...optional('allergenId', a.allergenId),
              ...optional('policyCode', a.policyCode),
              ...optional('validFrom', a.validFrom),
              ...optional('validUntil', a.validUntil),
              ...optional('replacesId', a.replacesId),
              sourceReference: a.sourceReference,
              contextVersion: a.contextVersion,
            },
          }),
        );
      case 'revokeRestriction':
        return done(
          await call('revokeRestrictionNutrition', { ...k, pathParams: { ...ids(a), restrictionId: a.restrictionId }, body: { sourceReference: a.sourceReference, contextVersion: a.contextVersion } }),
        );
      case 'reportSensitivity':
        return done(
          await call('reportSensitivityNutrition', {
            ...k,
            pathParams: ids(a),
            body: { ...optional('allergenId', a.allergenId), kind: a.sensitivityKind, source: a.source, ...optional('sourceReference', a.sourceReference) },
          }),
        );
      case 'decideSensitivity':
        return done(
          await call('decideSensitivityNutrition', {
            ...k,
            pathParams: { ...ids(a), sensitivityId: a.sensitivityId },
            body: { decision: a.decision, sourceReference: a.sourceReference, version: a.version },
          }),
        );
      case 'recordPreference':
        return done(await call('recordPreferenceNutrition', { ...k, pathParams: ids(a), body: { mealId: a.mealId, choice: a.choice } }));
      case 'createRequest':
        return done(
          await call('createRequestNutrition', {
            ...k,
            body: { patientId: a.patientId, encounterId: a.encounterId, offerId: a.offerId, portions: a.portions, ...optional('preferenceId', a.preferenceId), source: a.source },
          }),
        );
      case 'reviewRequest':
        return done(
          await call('reviewRequestNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { approved: a.approved, ...(a.approved ? {} : { reason: a.reason }), version: a.version } }),
        );
      case 'modifyRequest':
        return done(
          await call('modifyRequestNutrition', {
            ...k,
            pathParams: { requestId: a.requestId },
            body: { offerId: a.offerId, portions: a.portions, ...optional('preferenceId', a.preferenceId), source: a.source, version: a.version },
          }),
        );
      case 'assignTask':
        return done(await call('assignTaskNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { staffId: a.staffId, replaceActive: a.replaceActive, version: a.version } }));
      case 'respondAssignment':
        return done(await call('respondAssignmentNutrition', { ...k, pathParams: { requestId: a.requestId, assignmentId: a.assignmentId }, body: { accepted: a.accepted, version: a.version } }));
      case 'reservePortions':
        return done(await call('reservePortionsNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { version: a.version } }));
      case 'releasePortions':
        return done(await call('releasePortionsNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { version: a.version } }));
      case 'prepareMeal':
        return done(await call('prepareMealNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { mealRevisionId: a.mealRevisionId, portions: a.portions, version: a.version } }));
      case 'verifyPreparation':
        return done(
          await call('verifyPreparationNutrition', {
            ...k,
            pathParams: { requestId: a.requestId, preparationId: a.preparationId },
            body: { approved: a.approved, ...(a.approved ? {} : { reason: a.reason }), version: a.version },
          }),
        );
      case 'issueMeal':
        return done(await call('issueMealNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { preparationId: a.preparationId, portions: a.portions, roomId: a.roomId, version: a.version } }));
      case 'recordDelivery':
        return done(await call('recordDeliveryNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { issueId: a.issueId, roomId: a.roomId, version: a.version } }));
      case 'confirmDelivery':
        return done(
          await call('confirmDeliveryNutrition', {
            ...k,
            pathParams: { requestId: a.requestId, deliveryId: a.deliveryId },
            body: { accepted: a.accepted, reportedPortions: a.reportedPortions, source: a.source, version: a.version },
          }),
        );
      case 'reportException':
        return done(await call('reportExceptionNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { reason: a.reason, asPatient: a.asPatient, version: a.version } }));
      case 'resolveException':
        return done(
          await call('resolveExceptionNutrition', { ...k, pathParams: { requestId: a.requestId, exceptionId: a.exceptionId }, body: { outcome: a.outcome, reference: a.reference, version: a.version } }),
        );
      case 'cancelRequest':
        return done(await call('cancelRequestNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { source: a.source, version: a.version } }));
      case 'completeRequest':
        return done(await call('completeRequestNutrition', { ...k, pathParams: { requestId: a.requestId }, body: { version: a.version } }));
    }
  }

  return {
    // ---- catalog and configuration
    catalog,
    meal,
    service,
    capacity,
    // ---- patient dietary context
    context,
    diets,
    sensitivities,
    restrictions,
    eligibility,
    // ---- requests
    requestsPage:
      (filters: { readonly departmentId: string | null; readonly encounterId: string | null }) =>
      (q: PageRequest): Promise<CursorPage<RequestRow>> =>
        pageOf(
          call('readNutritionRequests', {
            query: { ...boundedQuery(q), ...(filters.departmentId ? { departmentId: filters.departmentId } : {}), ...(filters.encounterId ? { encounterId: filters.encounterId } : {}) },
            validate: nutritionPageValidator(toRequestRow),
          }),
          toRequestRow,
        ),
    request,
    custody,
    historyPage: sub<HistoryEntry>(toHistoryEntry, (requestId, q) => call('readNutritionHistory', { pathParams: { requestId }, query: boundedQuery(q), validate: nutritionPageValidator(toHistoryEntry) }) as never),
    preparationsPage: sub<Preparation>(toPreparation, (requestId, q) => call('readNutritionPreparations', { pathParams: { requestId }, query: boundedQuery(q), validate: nutritionPageValidator(toPreparation) }) as never),

    send,
    revalidate,
    /** Runs ONE logical action with its Idempotency-Key. Versioned consequential acts re-read first. Never retries. */
    run: async (a: NutritionAction, idempotencyKey: string): Promise<ApiResult<NutritionActionResult>> => {
      if (REVALIDATED_NUTRITION_ACTIONS.includes(a.kind)) {
        const stale = await revalidate(a);
        if (stale) return stale;
      }
      return send(a, idempotencyKey);
    },
  };
}

export type NutritionApi = ReturnType<typeof createNutritionApi>;

export function useNutritionApi(): NutritionApi {
  const call = useHospitalApi();
  return useMemo(() => createNutritionApi(call), [call]);
}

/** Same logical mutation ⇔ the same payload (canonical comparison). Only then is the Idempotency-Key reused. */
export const sameNutritionAction = (a: NutritionAction, b: NutritionAction): boolean => samePayload(a, b);
