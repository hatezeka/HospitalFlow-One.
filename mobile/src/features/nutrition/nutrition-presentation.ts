/**
 * Pure presentation rules of the Nutrition workspace (P16.08-F). They derive
 * what to SHOW and which commands to OFFER from operation codes and returned
 * state only; the server decides every rule.
 *
 * Boundaries:
 *  - eligibility is the server's code; `REVIEW_REQUIRED` and
 *    `MISSING_INFORMATION` have different text keys and neither is ever
 *    shown as "no known conflict"; an unknown code is shown as returned;
 *  - an empty allergy list is "nothing recorded", NEVER "no known allergies"
 *    (no contract field states the absence of allergies; [NAPI] "Mungesa e
 *    një rreshti alergjie nuk shndërrohet në deklaratë të mungesës");
 *  - a preparation whose verification is not current (context changed) is
 *    never offered for issue or delivery;
 *  - receipt is custody evidence; there is no consumption text or state;
 *  - nothing suggests, substitutes or recommends a diet or a meal.
 *
 * The returned text keys (`nu.*`) belong to the Nutrition localization, which
 * is added with the screens.
 */
import { canOp, type Perms } from '../ops/ops-access';
import { ELIGIBILITY, KNOWN_PORTION_STATUSES, type Custody, type NutritionRequest, type Preparation, type Sensitivity } from './nutrition-contracts';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';
export type Shown = { readonly key: string; readonly tone: Tone; readonly raw?: string };

const ELIGIBILITY_TONE: Readonly<Record<(typeof ELIGIBILITY)[number], Tone>> = {
  NO_KNOWN_CONFLICT: 'success',
  CONFLICT: 'error',
  MISSING_INFORMATION: 'warning',
  AUTHORIZATION_EXPIRED: 'warning',
  REVIEW_REQUIRED: 'warning',
  UNAVAILABLE: 'neutral',
};
/** The server's eligibility as a text key; an unrecognised value is shown as returned with a neutral tone. */
export function eligibilityShown(e: string): Shown {
  return (ELIGIBILITY as readonly string[]).includes(e) ? { key: `nu.eligibility.${e}`, tone: ELIGIBILITY_TONE[e as (typeof ELIGIBILITY)[number]] } : { key: 'nu.status.unrecognised', tone: 'neutral', raw: e };
}
/** Only the server's NO_KNOWN_CONFLICT lets a review approval be offered; it describes the declared data for this exact offer only. */
export const eligibilityAllowsApproval = (e: string): boolean => e === 'NO_KNOWN_CONFLICT';

export function portionShown(s: string | null): Shown {
  if (s === null) return { key: 'nu.portion.none', tone: 'neutral' };
  return (KNOWN_PORTION_STATUSES as readonly string[]).includes(s) ? { key: `nu.portion.${s}`, tone: s === 'HELD' ? 'info' : 'neutral' } : { key: 'nu.status.unrecognised', tone: 'neutral', raw: s };
}

/**
 * The allergy / intolerance section state. An empty list is `nothingRecorded` — never "no known allergies".
 * An evidence row without an identified allergen is `unidentified` (it needs review).
 */
export type AllergySection = { readonly state: 'nothingRecorded' } | { readonly state: 'recorded'; readonly unidentified: number; readonly disputed: number };
export function allergySection(list: readonly Sensitivity[]): AllergySection {
  if (list.length === 0) return { state: 'nothingRecorded' };
  return { state: 'recorded', unidentified: list.filter((x) => x.allergenId === null && x.currentStatus !== 'RESOLVED').length, disputed: list.filter((x) => x.currentStatus === 'DISPUTED').length };
}
/** Provenance of one evidence row exactly as returned (source, status, revision, prior, instant): nothing is summarised away. */
export const provenanceOf = (x: Sensitivity) => ({ source: x.source, evidenceStatus: x.evidenceStatus, currentStatus: x.currentStatus, revision: x.revision, priorId: x.priorId, recordedAt: x.recordedAt });

// ---------------------------------------------------------------- offers (codes + returned state)

const open = (r: NutritionRequest) => r.requestStatus === 'OPEN';
export const reviewOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'reviewRequestNutrition') && open(r) && r.reviewApproved === null;
/** Approval is offered only on the server's current NO_KNOWN_CONFLICT; a refusal is always available to the reviewer (with a reason). */
export const approveOffered = (p: Perms, r: NutritionRequest): boolean => reviewOffered(p, r) && eligibilityAllowsApproval(r.eligibility);
export const assignOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'assignTaskNutrition') && open(r) && r.reviewApproved === true && r.issueId === null;
/** The offered worker answers the offer of THIS session (no read returns the assignment identifier, INT-72). */
export const respondOffered = (p: Perms, r: NutritionRequest, offered: string | null): boolean => canOp(p, 'respondAssignmentNutrition') && open(r) && offered !== null && r.taskStatus === 'ASSIGNED';
export const reserveOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'reservePortionsNutrition') && open(r) && r.reviewApproved === true && r.portionStatus !== 'HELD' && r.preparationId === null;
export const releaseOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'releasePortionsNutrition') && open(r) && r.portionStatus === 'HELD' && r.preparationId === null;
/** A new preparation: portions held, no current approved / pending preparation — unless the server says its verification is no longer current. */
export const prepareOffered = (p: Perms, r: NutritionRequest): boolean =>
  canOp(p, 'prepareMealNutrition') && open(r) && r.portionStatus === 'HELD' && r.issueId === null && (r.preparationId === null || r.preparationApproved === false || (r.preparationApproved === true && !r.verificationCurrent));
/** Independent verification: never for a preparation recorded in this session (the server refuses the preparer with 403). */
export const verifyOffered = (p: Perms, r: NutritionRequest, x: Preparation, own: ReadonlySet<string>): boolean =>
  canOp(p, 'verifyPreparationNutrition') && open(r) && x.preparationId === r.preparationId && x.approved === null && !own.has(x.preparationId);
/** Issue: the exact approved preparation whose verification the server still states as current (stale evidence never issues). */
export const issueOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'issueMealNutrition') && open(r) && r.preparationApproved === true && r.verificationCurrent && r.issueId === null;
export const deliverOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'recordDeliveryNutrition') && open(r) && r.issueId !== null && r.deliveryId === null && r.verificationCurrent;
/** Receipt is custody evidence, not consumption. */
export const receiptOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'confirmDeliveryNutrition') && open(r) && r.deliveryId !== null && r.receiptAccepted === null;
export const completeOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'completeRequestNutrition') && open(r) && r.receiptAccepted === true && r.openExceptionId === null;
/** Routine cancellation only before preparation; afterwards an exception (CANCELLATION_REQUESTED) is the published path. */
export const cancelOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'cancelRequestNutrition') && open(r) && r.preparationId === null;
export const modifyOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'modifyRequestNutrition') && open(r) && r.preparationId === null;
export const reportExceptionOffered = (p: Perms, r: NutritionRequest): boolean => canOp(p, 'reportExceptionNutrition') && open(r) && r.openExceptionId === null;
/** A decision by ANOTHER actor than the reporter of this session (the server refuses the reporter with 403). */
export const resolveOffered = (p: Perms, r: NutritionRequest, reportedHere: ReadonlySet<string>): boolean =>
  canOp(p, 'resolveExceptionNutrition') && open(r) && r.openExceptionId !== null && !reportedHere.has(r.openExceptionId);

/** Issue, delivery and receipt are three separate facts; the receipt states custody only. */
export function custodySteps(c: Custody): readonly { readonly step: 'issued' | 'delivered' | 'received'; readonly done: boolean }[] {
  return [
    { step: 'issued', done: true },
    { step: 'delivered', done: c.deliveryId !== null },
    { step: 'received', done: c.accepted !== null },
  ];
}
