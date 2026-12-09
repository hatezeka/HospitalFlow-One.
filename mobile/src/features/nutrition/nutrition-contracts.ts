/**
 * Strict, fail-closed projections of the Nutrition responses (P16.08-F),
 * the published value sets and the 45 operations of the pinned P15 contract
 * (prefix `/api/v1/hospitals/nutrition`).
 *
 * Sources: the generated OpenAPI client and the narrative documents
 * `nutrition-services.md` [NS] and `nutrition-management-api.md` [NAPI]
 * (contracts/narrative/P15-9e1367c/). Every response field is required by the
 * schema (nullable where published), so a missing field, a value of the
 * wrong shape or an extra unknown wrapper makes the projection `null` and the
 * screen shows the published error instead of guessing.
 *
 * Boundaries kept here:
 *  - allergy / intolerance evidence carries its provenance (source, status,
 *    revision, prior evidence, recorded instant) exactly as returned;
 *  - eligibility is a returned code, never computed; `REVIEW_REQUIRED` and
 *    `MISSING_INFORMATION` are different values with different texts, and the
 *    absence of an allergy row is never turned into "no known allergies";
 *  - capacity and available portions are returned integers, never derived;
 *  - delivery, receipt and consumption are different facts: there is no
 *    consumption field anywhere (consumption needs another contract [NAPI]).
 *
 * Portions are whole integers in the contract; there is no decimal value in
 * Nutrition, so `decimal.ts` is not involved.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets (request enums)

export const SOURCES = ['PATIENT', 'CARE'] as const;
export type ActorSource = (typeof SOURCES)[number];
export const DECLARATIONS = ['PRESENT', 'ABSENT', 'POSSIBLE', 'CROSS_CONTACT', 'UNKNOWN'] as const;
export type Declaration = (typeof DECLARATIONS)[number];
export const RESTRICTION_KINDS = ['ORAL_HOLD', 'INGREDIENT', 'ALLERGEN', 'CATEGORY', 'TEXTURE'] as const;
export type RestrictionKind = (typeof RESTRICTION_KINDS)[number];
export const SENSITIVITY_KINDS = ['ALLERGY', 'INTOLERANCE'] as const;
export type SensitivityKind = (typeof SENSITIVITY_KINDS)[number];
export const SENSITIVITY_DECISIONS = ['REPORTED', 'VERIFIED', 'DISPUTED', 'RESOLVED'] as const;
export type SensitivityDecision = (typeof SENSITIVITY_DECISIONS)[number];
export const PREFERENCE_CHOICES = ['PREFER', 'AVOID'] as const;
export type PreferenceChoice = (typeof PREFERENCE_CHOICES)[number];
/** [NS] § Vlerësimi: the six eligibility outcomes. Distinct values, distinct texts; none is computed by the client. */
export const ELIGIBILITY = ['NO_KNOWN_CONFLICT', 'CONFLICT', 'MISSING_INFORMATION', 'AUTHORIZATION_EXPIRED', 'REVIEW_REQUIRED', 'UNAVAILABLE'] as const;
export type Eligibility = (typeof ELIGIBILITY)[number];
export const EXCEPTION_REASONS = ['PATIENT_UNAVAILABLE', 'PATIENT_DECLINED', 'DESTINATION', 'INCORRECT_MEAL', 'CONTEXT_CHANGED', 'INCOMPLETE_DECLARATION', 'RECEIPT_DISCREPANCY', 'DAMAGED', 'CANCELLATION_REQUESTED'] as const;
export type ExceptionReason = (typeof EXCEPTION_REASONS)[number];
export const EXCEPTION_OUTCOMES = ['CONTINUE', 'CLOSE_UNFULFILLED'] as const;
export type ExceptionOutcome = (typeof EXCEPTION_OUTCOMES)[number];

/** Response strings the narrative names; any other value is shown as returned, never mapped (INT-79). */
export const KNOWN_PORTION_STATUSES = ['HELD', 'RELEASED', 'ISSUED', 'RETAINED'] as const;
export const KNOWN_REQUEST_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;
export const KNOWN_TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;

/** Published request bounds and patterns. */
export const LABEL_MAX = 120;
export const CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,23}$/;
export const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
export const PORTIONS_MAX = 2147483647;
/** A published UTC / offset instant for request bodies (the generated pattern). */
export const INSTANT_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;

// ---------------------------------------------------------------- guards

/** Returned text: the schema publishes plain strings; the client requires a non-empty string within a display bound. */
export const TEXT_MAX = 300;
const STATUS = /^[A-Z][A-Z0-9_]{0,63}$/;
const isStatus = (v: unknown): v is string => typeof v === 'string' && STATUS.test(v);
const isNullableStatus = (v: unknown): v is string | null => v === null || isStatus(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= TEXT_MAX;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isPositive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
const isInteger = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isNullableBoolean = (v: unknown): v is boolean | null => v === null || typeof v === 'boolean';
const isNullableCount = (v: unknown): v is number | null => v === null || isCount(v);
const isDeclaration = (v: unknown): v is Declaration => (DECLARATIONS as readonly unknown[]).includes(v);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A calendar date `YYYY-MM-DD` that exists (the hospital-local service date, never converted). */
export function isLocalDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = DATE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [m[1], m[2], m[3]].map((x) => Number.parseInt(x, 10));
  if (mo < 1 || mo > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
}
const has = (v: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => k in v);
const listOf = <T,>(v: unknown, project: (x: unknown) => T | null, max = 100): T[] | null => {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: T[] = [];
  for (const x of v) {
    const p = project(x);
    if (p === null) return null;
    out.push(p);
  }
  return out;
};
/** `{ items: [...] }` resources (catalog, diets, sensitivities, restrictions). */
const itemsOf =
  <T,>(project: (x: unknown) => T | null) =>
  (v: unknown): { readonly items: readonly T[] } | null => {
    if (!isObject(v)) return null;
    const items = listOf(v.items, project);
    return items ? { items } : null;
  };

// ---------------------------------------------------------------- catalog

export type CatalogEntry = {
  readonly offerId: string;
  readonly serviceId: string;
  readonly mealRevisionId: string;
  readonly mealCode: string;
  readonly displayName: string;
  readonly periodCode: string;
  readonly opensAt: Instant;
  readonly closesAt: Instant;
  /** Declared capacity and available portions are the server's integers; nothing is subtracted on the client. */
  readonly declaredCapacity: number;
  readonly availablePortions: number;
  readonly offerVersion: number;
};
export function toCatalogEntry(v: unknown): CatalogEntry | null {
  if (!isObject(v)) return null;
  const { offerId, serviceId, mealRevisionId, mealCode, displayName, periodCode, opensAt, closesAt, declaredCapacity, availablePortions, offerVersion } = v;
  if (![offerId, serviceId, mealRevisionId].every(isBackendUuid) || !isText(mealCode) || !isText(displayName) || !isText(periodCode)) return null;
  if (!isInstant(opensAt) || !isInstant(closesAt) || !isCount(declaredCapacity) || !isInteger(availablePortions) || !isVersion(offerVersion)) return null;
  return { offerId: offerId as string, serviceId: serviceId as string, mealRevisionId: mealRevisionId as string, mealCode, displayName, periodCode, opensAt, closesAt, declaredCapacity, availablePortions, offerVersion };
}
export const toCatalog = itemsOf(toCatalogEntry);

export type AllergenDeclaration = { readonly allergenId: string; readonly declaration: Declaration };
const toAllergenDeclaration = (v: unknown): AllergenDeclaration | null =>
  isObject(v) && isBackendUuid(v.allergenId) && isDeclaration(v.declaration) ? { allergenId: v.allergenId, declaration: v.declaration } : null;
export type MealIngredient = { readonly id: string; readonly ingredientId: string; readonly label: string; readonly declarationsComplete: boolean; readonly allergens: readonly AllergenDeclaration[] };
const toMealIngredient = (v: unknown): MealIngredient | null => {
  if (!isObject(v)) return null;
  const allergens = listOf(v.allergens, toAllergenDeclaration);
  if (!isBackendUuid(v.id) || !isBackendUuid(v.ingredientId) || !isText(v.label) || typeof v.declarationsComplete !== 'boolean' || !allergens) return null;
  return { id: v.id, ingredientId: v.ingredientId, label: v.label, declarationsComplete: v.declarationsComplete, allergens };
};
/** One meal revision with its exact ingredient revisions and declarations, as returned ([NS] § Katalogu). */
export type MealRevision = {
  readonly mealRevisionId: string;
  readonly mealId: string;
  readonly revision: number;
  readonly displayName: string;
  readonly categoryCode: string;
  readonly textureCode: string;
  readonly compositionComplete: boolean;
  readonly declarationsComplete: boolean;
  readonly ingredients: readonly MealIngredient[];
  readonly allergens: readonly AllergenDeclaration[];
};
export function toMealRevision(v: unknown): MealRevision | null {
  if (!isObject(v)) return null;
  const { mealRevisionId, mealId, revision, displayName, categoryCode, textureCode, compositionComplete, declarationsComplete } = v;
  const ingredients = listOf(v.ingredients, toMealIngredient);
  const allergens = listOf(v.allergens, toAllergenDeclaration);
  if (!isBackendUuid(mealRevisionId) || !isBackendUuid(mealId) || !isPositive(revision) || !isText(displayName) || !isText(categoryCode) || !isText(textureCode)) return null;
  if (typeof compositionComplete !== 'boolean' || typeof declarationsComplete !== 'boolean' || !ingredients || !allergens) return null;
  return { mealRevisionId, mealId, revision, displayName, categoryCode, textureCode, compositionComplete, declarationsComplete, ingredients, allergens };
}

// ---------------------------------------------------------------- patient dietary context

/** The patient context version: advanced by every diet, restriction or sensitivity change ([NS] § Vlerësimi). */
export type NutritionContext = { readonly contextVersion: number };
export const toContext = (v: unknown): NutritionContext | null => (isObject(v) && isVersion(v.contextVersion) ? { contextVersion: v.contextVersion } : null);

export type DietAuthorization = {
  readonly authorizationId: string;
  readonly dietId: string;
  readonly revision: number;
  readonly validFrom: Instant;
  readonly validUntil: Instant | null;
  readonly supersededAt: Instant | null;
  readonly priorId: string | null;
};
export function toDietAuthorization(v: unknown): DietAuthorization | null {
  if (!isObject(v) || !has(v, ['validUntil', 'supersededAt', 'priorId'])) return null;
  const { authorizationId, dietId, revision, validFrom, validUntil, supersededAt, priorId } = v;
  if (!isBackendUuid(authorizationId) || !isBackendUuid(dietId) || !isPositive(revision) || !isInstant(validFrom) || !isNullableInstant(validUntil) || !isNullableInstant(supersededAt) || !isNullableUuid(priorId)) return null;
  return { authorizationId, dietId, revision, validFrom, validUntil, supersededAt, priorId };
}
export const toDiets = itemsOf(toDietAuthorization);

/** Allergy / intolerance evidence WITH its provenance, exactly as returned ([NS] § Autoriteti dietik dhe ndjeshmëritë). */
export type Sensitivity = {
  readonly sensitivityId: string;
  readonly evidenceId: string;
  /** `null`: the allergen is not identified — the issue needs review; it is never "no allergy". */
  readonly allergenId: string | null;
  readonly kind: string;
  readonly evidenceStatus: string;
  readonly currentStatus: string;
  readonly source: string;
  readonly revision: number;
  readonly priorId: string | null;
  readonly recordedAt: Instant;
};
export function toSensitivity(v: unknown): Sensitivity | null {
  if (!isObject(v) || !has(v, ['allergenId', 'priorId'])) return null;
  const { sensitivityId, evidenceId, allergenId, kind, evidenceStatus, currentStatus, source, revision, priorId, recordedAt } = v;
  if (!isBackendUuid(sensitivityId) || !isBackendUuid(evidenceId) || !isNullableUuid(allergenId) || ![kind, evidenceStatus, currentStatus, source].every(isStatus)) return null;
  if (!isPositive(revision) || !isNullableUuid(priorId) || !isInstant(recordedAt)) return null;
  return { sensitivityId, evidenceId, allergenId, kind: kind as string, evidenceStatus: evidenceStatus as string, currentStatus: currentStatus as string, source: source as string, revision, priorId, recordedAt };
}
export const toSensitivities = itemsOf(toSensitivity);

export type DietaryRestriction = {
  readonly restrictionId: string;
  readonly kind: string;
  readonly ingredientId: string | null;
  readonly allergenId: string | null;
  readonly policyCode: string | null;
  readonly validFrom: Instant;
  readonly validUntil: Instant | null;
  readonly revokedAt: Instant | null;
  readonly priorId: string | null;
};
export function toRestriction(v: unknown): DietaryRestriction | null {
  if (!isObject(v) || !has(v, ['ingredientId', 'allergenId', 'policyCode', 'validUntil', 'revokedAt', 'priorId'])) return null;
  const { restrictionId, kind, ingredientId, allergenId, policyCode, validFrom, validUntil, revokedAt, priorId } = v;
  if (!isBackendUuid(restrictionId) || !isStatus(kind) || !isNullableUuid(ingredientId) || !isNullableUuid(allergenId) || !isNullableStatus(policyCode)) return null;
  if (!isInstant(validFrom) || !isNullableInstant(validUntil) || !isNullableInstant(revokedAt) || !isNullableUuid(priorId)) return null;
  return { restrictionId, kind, ingredientId, allergenId, policyCode, validFrom, validUntil, revokedAt, priorId };
}
export const toRestrictions = itemsOf(toRestriction);

// ---------------------------------------------------------------- service periods and capacity

export type ServicePeriod = { readonly serviceId: string; readonly serviceDate: string; readonly timeZone: string; readonly periodCode: string; readonly startsAt: Instant; readonly endsAt: Instant; readonly version: number };
export function toService(v: unknown): ServicePeriod | null {
  if (!isObject(v)) return null;
  const { serviceId, serviceDate, timeZone, periodCode, startsAt, endsAt, version } = v;
  if (!isBackendUuid(serviceId) || !isLocalDate(serviceDate) || !isText(timeZone) || !isText(periodCode) || !isInstant(startsAt) || !isInstant(endsAt) || !isVersion(version)) return null;
  return { serviceId, serviceDate, timeZone, periodCode, startsAt, endsAt, version };
}

/** Capacity as the server declares it; `committed` and `consistent` are the server's projection ([NS] § Periudhat). */
export type Capacity = { readonly offerId: string; readonly capacity: number; readonly committed: number; readonly historicalCommitments: string; readonly consistent: boolean; readonly version: number };
export function toCapacity(v: unknown): Capacity | null {
  if (!isObject(v)) return null;
  const { offerId, capacity, committed, historicalCommitments, consistent, version } = v;
  if (!isBackendUuid(offerId) || !isCount(capacity) || !isCount(committed) || typeof historicalCommitments !== 'string' || historicalCommitments.length > TEXT_MAX || typeof consistent !== 'boolean' || !isVersion(version)) return null;
  return { offerId, capacity, committed, historicalCommitments, consistent, version };
}

export type EligibilityResult = { readonly eligibility: string };
export const toEligibility = (v: unknown): EligibilityResult | null => (isObject(v) && isStatus(v.eligibility) ? { eligibility: v.eligibility } : null);

// ---------------------------------------------------------------- requests

export type RequestRow = { readonly requestId: string; readonly serviceDate: string; readonly periodCode: string; readonly requesterSource: string; readonly version: number; readonly requestStatus: string };
export function toRequestRow(v: unknown): RequestRow | null {
  if (!isObject(v)) return null;
  const { requestId, serviceDate, periodCode, requesterSource, version, requestStatus } = v;
  if (!isBackendUuid(requestId) || !isLocalDate(serviceDate) || !isText(periodCode) || !isStatus(requesterSource) || !isVersion(version) || !isStatus(requestStatus)) return null;
  return { requestId, serviceDate, periodCode, requesterSource, version, requestStatus };
}

/**
 * One request with its selection, the server's eligibility and its work and custody state. There is no
 * consumption field: a receipt is custody evidence, never "the patient ate" ([NAPI] "Konsumi kërkon kontratë tjetër").
 */
export type NutritionRequest = {
  readonly requestId: string;
  readonly requestStatus: string;
  readonly taskStatus: string;
  readonly version: number;
  readonly selectionId: string;
  readonly selectionRevision: number;
  readonly mealRevisionId: string;
  readonly displayName: string;
  readonly portions: number;
  readonly eligibility: string;
  readonly reviewApproved: boolean | null;
  readonly reservationId: string | null;
  readonly portionStatus: string | null;
  readonly preparationId: string | null;
  readonly preparationApproved: boolean | null;
  /** The server's statement that the current preparation's verification still matches the patient context. */
  readonly verificationCurrent: boolean;
  readonly issueId: string | null;
  readonly deliveryId: string | null;
  readonly receiptAccepted: boolean | null;
  readonly roomId: string | null;
  readonly openExceptionId: string | null;
};
const REQUEST_NULLABLE = ['reviewApproved', 'reservationId', 'portionStatus', 'preparationId', 'preparationApproved', 'issueId', 'deliveryId', 'receiptAccepted', 'roomId', 'openExceptionId'];
export function toRequest(v: unknown): NutritionRequest | null {
  if (!isObject(v) || !has(v, REQUEST_NULLABLE)) return null;
  const { requestId, requestStatus, taskStatus, version, selectionId, selectionRevision, mealRevisionId, displayName, portions, eligibility } = v;
  const { reviewApproved, reservationId, portionStatus, preparationId, preparationApproved, verificationCurrent, issueId, deliveryId, receiptAccepted, roomId, openExceptionId } = v;
  if (!isBackendUuid(requestId) || !isStatus(requestStatus) || !isStatus(taskStatus) || !isVersion(version) || !isBackendUuid(selectionId) || !isPositive(selectionRevision)) return null;
  if (!isBackendUuid(mealRevisionId) || !isText(displayName) || !isPositive(portions) || !isStatus(eligibility) || !isNullableBoolean(reviewApproved)) return null;
  if (![reservationId, preparationId, issueId, deliveryId, roomId, openExceptionId].every(isNullableUuid) || !isNullableStatus(portionStatus)) return null;
  if (!isNullableBoolean(preparationApproved) || typeof verificationCurrent !== 'boolean' || !isNullableBoolean(receiptAccepted)) return null;
  return {
    requestId,
    requestStatus,
    taskStatus,
    version,
    selectionId,
    selectionRevision,
    mealRevisionId,
    displayName,
    portions,
    eligibility,
    reviewApproved,
    reservationId: reservationId as string | null,
    portionStatus,
    preparationId: preparationId as string | null,
    preparationApproved,
    verificationCurrent,
    issueId: issueId as string | null,
    deliveryId: deliveryId as string | null,
    receiptAccepted,
    roomId: roomId as string | null,
    openExceptionId: openExceptionId as string | null,
  };
}

/** Preparation evidence: bound to the exact selection, reservation AND patient-context version ([NS] § Vlerësimi). */
export type Preparation = {
  readonly preparationId: string;
  readonly selectionId: string;
  readonly reservationId: string;
  readonly revision: number;
  readonly portions: number;
  readonly contextVersion: number;
  readonly preparedByStaffId: string;
  readonly preparedAt: Instant;
  readonly approved: boolean | null;
  readonly rejectionReason: string | null;
  readonly verifiedByStaffId: string | null;
  readonly verifiedAt: Instant | null;
};
export function toPreparation(v: unknown): Preparation | null {
  if (!isObject(v) || !has(v, ['approved', 'rejectionReason', 'verifiedByStaffId', 'verifiedAt'])) return null;
  const { preparationId, selectionId, reservationId, revision, portions, contextVersion, preparedByStaffId, preparedAt, approved, rejectionReason, verifiedByStaffId, verifiedAt } = v;
  if (![preparationId, selectionId, reservationId, preparedByStaffId].every(isBackendUuid) || !isPositive(revision) || !isPositive(portions) || !isVersion(contextVersion) || !isInstant(preparedAt)) return null;
  if (!isNullableBoolean(approved) || !isNullableStatus(rejectionReason) || !isNullableUuid(verifiedByStaffId) || !isNullableInstant(verifiedAt)) return null;
  return {
    preparationId: preparationId as string,
    selectionId: selectionId as string,
    reservationId: reservationId as string,
    revision,
    portions,
    contextVersion,
    preparedByStaffId: preparedByStaffId as string,
    preparedAt,
    approved,
    rejectionReason,
    verifiedByStaffId,
    verifiedAt,
  };
}

/** Issue → delivery → receipt: three acts with their own actors and instants. Receipt is NOT consumption. */
export type Custody = {
  readonly issueId: string;
  readonly preparationId: string;
  readonly issuedByStaffId: string;
  readonly issuedAt: Instant;
  readonly deliveryId: string | null;
  readonly deliveredByStaffId: string | null;
  readonly deliveredAt: Instant | null;
  readonly accepted: boolean | null;
  readonly reportedPortions: number | null;
  readonly receivedAt: Instant | null;
  readonly receivedByStaffId: string | null;
  readonly receiptSource: string | null;
};
export function toCustody(v: unknown): Custody | null {
  if (!isObject(v) || !has(v, ['deliveryId', 'deliveredByStaffId', 'deliveredAt', 'accepted', 'reportedPortions', 'receivedAt', 'receivedByStaffId', 'receiptSource'])) return null;
  const { issueId, preparationId, issuedByStaffId, issuedAt, deliveryId, deliveredByStaffId, deliveredAt, accepted, reportedPortions, receivedAt, receivedByStaffId, receiptSource } = v;
  if (![issueId, preparationId, issuedByStaffId].every(isBackendUuid) || !isInstant(issuedAt) || !isNullableUuid(deliveryId) || !isNullableUuid(deliveredByStaffId) || !isNullableInstant(deliveredAt)) return null;
  if (!isNullableBoolean(accepted) || !isNullableCount(reportedPortions) || !isNullableInstant(receivedAt) || !isNullableUuid(receivedByStaffId) || !isNullableStatus(receiptSource)) return null;
  return { issueId: issueId as string, preparationId: preparationId as string, issuedByStaffId: issuedByStaffId as string, issuedAt, deliveryId, deliveredByStaffId, deliveredAt, accepted, reportedPortions, receivedAt, receivedByStaffId, receiptSource };
}

export type HistoryEntry = { readonly eventType: string; readonly resourceId: string; readonly recordedAt: Instant };
export const EVENT_TYPE_MAX = 100;
export function toHistoryEntry(v: unknown): HistoryEntry | null {
  if (!isObject(v)) return null;
  const { eventType, resourceId, recordedAt } = v;
  if (typeof eventType !== 'string' || eventType.length < 1 || eventType.length > EVENT_TYPE_MAX || !isBackendUuid(resourceId) || !isInstant(recordedAt)) return null;
  return { eventType, resourceId, recordedAt };
}

// ---------------------------------------------------------------- command results and operations

export type CommandResultField =
  | 'allergenId'
  | 'ingredientId'
  | 'ingredientRevisionId'
  | 'dietId'
  | 'mealId'
  | 'mealRevisionId'
  | 'serviceId'
  | 'offerId'
  | 'hospitalId'
  | 'authorizationId'
  | 'restrictionId'
  | 'sensitivityId'
  | 'evidenceId'
  | 'preferenceId'
  | 'requestId'
  | 'selectionId'
  | 'assignmentId'
  | 'reservationId'
  | 'preparationId'
  | 'issueId'
  | 'deliveryId'
  | 'exceptionId';
export const resultId = (field: CommandResultField) => idOf(field);

export const NUTRITION_OPERATIONS = {
  // catalog and configuration
  catalog: 'readNutritionCatalog',
  meal: 'readNutritionMeal',
  configurePolicy: 'configurePolicyNutrition',
  configureAllergen: 'configureAllergenNutrition',
  configureIngredient: 'configureIngredientNutrition',
  publishIngredient: 'publishIngredientNutrition',
  configureDiet: 'configureDietNutrition',
  configureMeal: 'configureMealNutrition',
  publishMeal: 'publishMealNutrition',
  configurePeriod: 'configurePeriodNutrition',
  configureOffer: 'configureOfferNutrition',
  service: 'readNutritionService',
  capacity: 'readNutritionCapacity',
  // patient dietary context
  context: 'readNutritionContext',
  diets: 'readNutritionDiets',
  sensitivities: 'readNutritionSensitivities',
  restrictions: 'readNutritionRestrictions',
  eligibility: 'readNutritionEligibility',
  authorizeDiet: 'authorizeDietNutrition',
  recordRestriction: 'recordRestrictionNutrition',
  revokeRestriction: 'revokeRestrictionNutrition',
  reportSensitivity: 'reportSensitivityNutrition',
  decideSensitivity: 'decideSensitivityNutrition',
  recordPreference: 'recordPreferenceNutrition',
  // requests and work
  requests: 'readNutritionRequests',
  request: 'readNutritionRequest',
  createRequest: 'createRequestNutrition',
  reviewRequest: 'reviewRequestNutrition',
  modifyRequest: 'modifyRequestNutrition',
  assignTask: 'assignTaskNutrition',
  respondAssignment: 'respondAssignmentNutrition',
  reservePortions: 'reservePortionsNutrition',
  releasePortions: 'releasePortionsNutrition',
  prepareMeal: 'prepareMealNutrition',
  preparations: 'readNutritionPreparations',
  verifyPreparation: 'verifyPreparationNutrition',
  issueMeal: 'issueMealNutrition',
  recordDelivery: 'recordDeliveryNutrition',
  confirmDelivery: 'confirmDeliveryNutrition',
  custody: 'readNutritionCustody',
  reportException: 'reportExceptionNutrition',
  resolveException: 'resolveExceptionNutrition',
  cancelRequest: 'cancelRequestNutrition',
  completeRequest: 'completeRequestNutrition',
  history: 'readNutritionHistory',
} as const satisfies Record<string, OperationId>;
export type NutritionOperationKey = keyof typeof NUTRITION_OPERATIONS;
export const NUTRITION_OPERATION_IDS: readonly OperationId[] = Object.values(NUTRITION_OPERATIONS);
