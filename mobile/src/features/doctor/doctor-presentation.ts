/**
 * Doctor-facing presentation of contract values (P16.05, MOB-CARE-09..13/18).
 *
 *  - Only published enum values get a label; anything else is "unknown"
 *    (neutral tone, never success, and no action is offered).
 *  - The stage of a review and the actions OFFERED are derived only from the
 *    authoritative review detail and the published permissions, following the
 *    P08 lifecycle (docs/architecture/doctor-management-api.md @ bae1b57):
 *      accept an OFFERED assignment → start → submit ONE final response, or
 *      request a structured clarification → (nurse answers) → amend the
 *      effective version → (nurse acknowledges that exact version) → complete.
 *    Completion is never offered before the effective FINAL version is
 *    acknowledged; amendment is not offered once a mandatory follow-up exists.
 *    There is no doctor "reject" operation in the contract, so none is offered.
 *  - This is presentation only: the backend decides every transition and may
 *    still refuse an action (shown as a conflict or failure, never success).
 */
import type { EffectivePermissions } from '@/access/permissions';
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey } from '@/localization/translator';
import { canPresentOperation } from '@/navigation/operation-access';
import { isOneOf, WORKFLOW_TASK_STATUSES } from '@/services/api/lifecycle-values';

import { CLARIFICATION_ANSWERS, RESPONSE_OUTCOMES, REVIEW_STATUSES } from '../nursing/nursing-contracts';
import { DOCTOR_ASSIGNMENT_STATUSES, DOCTOR_OPERATIONS, FINAL_OUTCOMES, type DoctorOperationKey, type DoctorReviewDetail, type FinalOutcome } from './doctor-contracts';

type T = (key: TranslationKey, values?: Record<string, string | number>) => string;

export const canDoctor = (permissions: EffectivePermissions | null, key: DoctorOperationKey) => canPresentOperation(permissions, DOCTOR_OPERATIONS[key]);

export const doctorAssignmentStatus = (t: T, s: string): PresentedStatus =>
  isOneOf(DOCTOR_ASSIGNMENT_STATUSES, s)
    ? { label: t(`doctor.assignment.${s}` as TranslationKey), tone: s === 'OFFERED' ? 'warning' : s === 'ACCEPTED' ? 'info' : 'neutral' }
    : { label: t('common.unknownValue'), tone: 'neutral' };

export const finalOutcomeLabel = (t: T, o: FinalOutcome) => t(`doctor.outcome.${o}` as TranslationKey);

const DONE = new Set(['COMPLETED', 'VERIFIED']);

export type DoctorStage =
  | 'resolved'
  | 'offered'
  | 'accepted'
  | 'respond'
  | 'awaitingClarification'
  | 'clarificationAnswered'
  | 'awaitingAcknowledgement'
  | 'readyToComplete'
  | 'completed'
  | 'unknown';

/** Where the review stands for the doctor, read ONLY from the authoritative detail. */
export function doctorStage(review: DoctorReviewDetail): DoctorStage {
  if (!isOneOf(REVIEW_STATUSES, review.reviewStatus) || !isOneOf(DOCTOR_ASSIGNMENT_STATUSES, review.assignmentStatus) || !isOneOf(WORKFLOW_TASK_STATUSES, review.taskStatus)) {
    return 'unknown';
  }
  if (review.reviewStatus === 'RESOLVED') return 'resolved';
  if (DONE.has(review.taskStatus) || review.taskStatus === 'PENDING_VERIFICATION') return 'completed';
  if (review.assignmentStatus === 'OFFERED') return review.taskStatus === 'ASSIGNED' ? 'offered' : 'unknown';
  if (review.assignmentStatus !== 'ACCEPTED') return 'unknown';
  if (review.taskStatus === 'ACCEPTED') return 'accepted';
  if (review.taskStatus !== 'IN_PROGRESS') return 'unknown';
  const r = review.response;
  if (!r) return 'respond';
  if (!isOneOf(RESPONSE_OUTCOMES, r.outcome)) return 'unknown';
  if (r.outcome === 'ADDITIONAL_INFORMATION_REQUIRED') return r.clarification ? 'clarificationAnswered' : 'awaitingClarification';
  return r.acknowledgedAt ? 'readyToComplete' : 'awaitingAcknowledgement';
}

/** An action kind offered in a stage. `submit` / `amend` need an outcome chosen by the doctor. */
export type DoctorOffer = { readonly kind: 'accept' | 'start' | 'complete' | 'submit' | 'amend' | 'clarify'; readonly confirm: boolean; readonly primary: boolean };

export function doctorOffers(review: DoctorReviewDetail, permissions: EffectivePermissions | null): DoctorOffer[] {
  const stage = doctorStage(review);
  const out: DoctorOffer[] = [];
  const can = (k: DoctorOperationKey) => canDoctor(permissions, k);
  // A clarification that replaces an effective version is an amendment and also needs the amend code (P08).
  const canClarify = can('clarify') && (review.response ? can('amend') : can('submit'));
  switch (stage) {
    case 'offered':
      if (can('accept')) out.push({ kind: 'accept', confirm: false, primary: true });
      break;
    case 'accepted':
      if (can('start')) out.push({ kind: 'start', confirm: false, primary: true });
      break;
    case 'respond':
      if (can('submit')) out.push({ kind: 'submit', confirm: true, primary: true });
      if (canClarify) out.push({ kind: 'clarify', confirm: true, primary: false });
      break;
    case 'clarificationAnswered':
    case 'awaitingAcknowledgement':
      if (can('amend')) out.push({ kind: 'amend', confirm: true, primary: true });
      if (canClarify) out.push({ kind: 'clarify', confirm: true, primary: false });
      break;
    case 'readyToComplete':
      if (can('complete')) out.push({ kind: 'complete', confirm: true, primary: true });
      if (can('amend') && review.followUp === null) out.push({ kind: 'amend', confirm: true, primary: false });
      break;
    default:
      break;
  }
  return out;
}

export const isFinalOutcome = (v: unknown): v is FinalOutcome => isOneOf(FINAL_OUTCOMES, v);

/** The nurse's structured clarification answer, worded for the doctor. */
export const doctorClarificationAnswer = (t: T, a: string) =>
  isOneOf(CLARIFICATION_ANSWERS, a) ? t(`doctor.clarification.${a}` as TranslationKey) : t('common.unknownValue');
