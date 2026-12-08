/**
 * Presentation authorization and perspectives of the Nutrition workspace
 * (P16.08-F).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`; every nutrition
 *    operation publishes ONE `ALL` code, except `createRequestNutrition`
 *    (ANY of `nutrition.request.create.self` / `.assisted`) and
 *    `configureOfferNutrition` (ALL of `nutrition.menu.manage` and
 *    `nutrition.capacity.manage`));
 *  - server-returned context where the audience depends on it (the linked
 *    patient, the Care team of the encounter, the nutrition department, the
 *    offered worker, the preparer of a preparation, the reporter of an
 *    exception): the UI states the rule and the backend decides.
 *
 * Every perspective is a NAME derived from codes; no role label (PATIENT,
 * DOCTOR, NURSE, NUTRITION_STAFF, …) is ever read. This decides VISIBILITY
 * only and fails closed; the backend authorizes every request
 * (docs/p16-08/NUTRITION_LIFECYCLE.md § 5).
 */
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { canOp, type Perms } from '../ops/ops-access';

export const NUTRITION_PERSPECTIVES = [
  'catalogReader',
  'policyManager',
  'allergenManager',
  'ingredientManager',
  'catalogManager',
  'menuManager',
  'offerManager',
  'capacityReader',
  'contextReader',
  'dietAuthorizer',
  'restrictionManager',
  'sensitivityReporter',
  'sensitivityVerifier',
  'preferenceManager',
  'requestReader',
  'requester',
  'reviewer',
  'modifier',
  'coordinator',
  'assignee',
  'reserver',
  'releaser',
  'preparer',
  'verifier',
  'issuer',
  'deliverer',
  'receiver',
  'exceptionReporter',
  'exceptionResolver',
  'canceller',
  'completer',
  'historyReader',
] as const;
export type NutritionPerspective = (typeof NUTRITION_PERSPECTIVES)[number];

const PERSPECTIVE_OPERATION: Readonly<Record<NutritionPerspective, OperationId>> = {
  catalogReader: 'readNutritionCatalog',
  policyManager: 'configurePolicyNutrition',
  allergenManager: 'configureAllergenNutrition',
  ingredientManager: 'configureIngredientNutrition',
  catalogManager: 'configureMealNutrition',
  menuManager: 'configurePeriodNutrition',
  offerManager: 'configureOfferNutrition',
  capacityReader: 'readNutritionCapacity',
  contextReader: 'readNutritionContext',
  dietAuthorizer: 'authorizeDietNutrition',
  restrictionManager: 'recordRestrictionNutrition',
  sensitivityReporter: 'reportSensitivityNutrition',
  sensitivityVerifier: 'decideSensitivityNutrition',
  preferenceManager: 'recordPreferenceNutrition',
  requestReader: 'readNutritionRequests',
  requester: 'createRequestNutrition',
  reviewer: 'reviewRequestNutrition',
  modifier: 'modifyRequestNutrition',
  coordinator: 'assignTaskNutrition',
  assignee: 'respondAssignmentNutrition',
  reserver: 'reservePortionsNutrition',
  releaser: 'releasePortionsNutrition',
  preparer: 'prepareMealNutrition',
  verifier: 'verifyPreparationNutrition',
  issuer: 'issueMealNutrition',
  deliverer: 'recordDeliveryNutrition',
  receiver: 'confirmDeliveryNutrition',
  exceptionReporter: 'reportExceptionNutrition',
  exceptionResolver: 'resolveExceptionNutrition',
  canceller: 'cancelRequestNutrition',
  completer: 'completeRequestNutrition',
  historyReader: 'readNutritionHistory',
};

export const canNutritionPerspective = (p: Perms, x: NutritionPerspective): boolean => canOp(p, PERSPECTIVE_OPERATION[x]);
export const nutritionPerspectives = (p: Perms): NutritionPerspective[] => NUTRITION_PERSPECTIVES.filter((x) => canNutritionPerspective(p, x));

/** Screens of the workspace, each governed by the operation(s) it needs first. */
export const nutritionScreens = (p: Perms) => ({
  /** The request list (paged, filterable). */
  requests: canOp(p, 'readNutritionRequests'),
  /** One request: selection, server eligibility, work and custody state, request-level commands. */
  request: canOp(p, 'readNutritionRequest'),
  /** Creation chooses an offer from the day's catalog and shows the server's eligibility for it before sending. */
  create: canOp(p, 'createRequestNutrition') && canOp(p, 'readNutritionCatalog') && canOp(p, 'readNutritionEligibility'),
  /** The patient's dietary context: diet authorizations, restrictions and allergy / intolerance evidence with provenance. */
  context: canOp(p, 'readNutritionContext') && canOp(p, 'readNutritionDiets') && canOp(p, 'readNutritionRestrictions') && canOp(p, 'readNutritionSensitivities'),
  /** Preparation, verification, issue, delivery and receipt of one request. */
  work: canOp(p, 'readNutritionRequest') && canOp(p, 'readNutritionPreparations') && canOp(p, 'readNutritionCustody'),
  /** Request history. */
  history: canOp(p, 'readNutritionHistory'),
  /** The day's catalog of a department. */
  catalog: canOp(p, 'readNutritionCatalog'),
  /** One meal revision with its exact ingredient revisions and declarations. */
  meal: canOp(p, 'readNutritionMeal'),
  /** Catalog management (policy, allergens, ingredients, diets, meals and their revisions). */
  catalogAdmin:
    canOp(p, 'configurePolicyNutrition') || canOp(p, 'configureAllergenNutrition') || canOp(p, 'configureIngredientNutrition') || canOp(p, 'configureDietNutrition') || canOp(p, 'configureMealNutrition'),
  /** Service periods and offers with their server-held capacity. */
  menu: canOp(p, 'readNutritionService') && canOp(p, 'readNutritionCapacity') && (canOp(p, 'configurePeriodNutrition') || canOp(p, 'configureOfferNutrition') || canOp(p, 'readNutritionCatalog')),
});
export type NutritionScreenKey = keyof ReturnType<typeof nutritionScreens>;

/** Entering the workspace home: at least one screen. */
export const canOpenNutritionHome = (p: Perms): boolean => Object.values(nutritionScreens(p)).some(Boolean);
