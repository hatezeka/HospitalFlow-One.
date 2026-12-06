/**
 * Nurse-facing presentation of contract values (P16.05, MOB-CARE-04..08/14/18).
 *
 *  - Only published enum values get a label; anything else is "unknown"
 *    (neutral tone, never success).
 *  - Identifiers are never dressed up as names (no patient, room, department
 *    or staff names exist in the contract).
 *  - Operational priority is a workflow field, shown on the urgency scale; it
 *    is not clinical triage and the client never derives urgency.
 *  - Which actions are OFFERED is derived from the authoritative state and the
 *    published permissions. This is presentation only: the backend decides
 *    every transition, and an action may still be refused.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { EffectivePermissions } from '@/access/permissions';
import type { TranslationKey } from '@/localization/translator';
import { canPresentOperation } from '@/navigation/operation-access';
import { ASSIGNMENT_STATUS_PRESENTATION, isOneOf, TASK_ASSIGNMENT_STATUSES, TASK_STATUS_PRESENTATION, WORKFLOW_TASK_STATUSES } from '@/services/api/lifecycle-values';

import type { NursingAction } from './nursing-api';
import {
  CLARIFICATION_ANSWERS,
  ESCALATION_REASONS,
  IDENTITY_STATUSES,
  NURSING_OPERATIONS,
  NURSING_ROLES,
  RESPONSE_OUTCOMES,
  REVIEW_STATUSES,
  type DoctorReview,
  type NursingOperationKey,
  type WorkflowTask,
} from './nursing-contracts';

type T = (key: TranslationKey, values?: Record<string, string | number>) => string;

const unknown = (t: T): PresentedStatus => ({ label: t('common.unknownValue'), tone: 'neutral' });

export function taskStatus(t: T, status: string): PresentedStatus {
  if (!isOneOf(WORKFLOW_TASK_STATUSES, status)) return unknown(t);
  const p = TASK_STATUS_PRESENTATION[status];
  return { label: t(p.labelKey), tone: p.tone };
}

export function assignmentStatus(t: T, status: string): PresentedStatus {
  if (!isOneOf(TASK_ASSIGNMENT_STATUSES, status)) return unknown(t);
  const p = ASSIGNMENT_STATUS_PRESENTATION[status];
  return { label: t(p.labelKey), tone: p.tone };
}

export function reviewStatus(t: T, status: string): PresentedStatus {
  if (!isOneOf(REVIEW_STATUSES, status)) return unknown(t);
  return status === 'RESOLVED' ? { label: t('nursing.review.status.RESOLVED'), tone: 'success' } : { label: t('nursing.review.status.OPEN'), tone: 'info' };
}

export function responseOutcome(t: T, outcome: string): PresentedStatus {
  if (!isOneOf(RESPONSE_OUTCOMES, outcome)) return unknown(t);
  const tone = outcome === 'REVIEW_COMPLETED' ? 'info' : 'warning';
  return { label: t(`nursing.outcome.${outcome}` as TranslationKey), tone };
}

export const escalationReason = (t: T, reason: string) => (isOneOf(ESCALATION_REASONS, reason) ? t(`nursing.reason.${reason}` as TranslationKey) : t('common.unknownValue'));
export const clarificationAnswer = (t: T, answer: string) =>
  isOneOf(CLARIFICATION_ANSWERS, answer) ? t(`nursing.clarify.${answer}` as TranslationKey) : t('common.unknownValue');
export const nursingRole = (t: T, role: string) => (isOneOf(NURSING_ROLES, role) ? t(`nursing.role.${role}` as TranslationKey) : t('common.unknownValue'));
export const identityStatus = (t: T, s: string) => (isOneOf(IDENTITY_STATUSES, s) ? t(`nursing.identity.${s}` as TranslationKey) : t('common.unknownValue'));

export const can = (permissions: EffectivePermissions | null, key: NursingOperationKey) => canPresentOperation(permissions, NURSING_OPERATIONS[key]);

// ---------------------------------------------------------------- task lifecycle (presentation)

export type OfferedAction = { readonly action: NursingAction; readonly labelKey: TranslationKey; readonly confirm: boolean; readonly primary: boolean };

/**
 * Lifecycle actions offered for a task in its authoritative state. Only the
 * transitions the contract publishes are offered, never an arbitrary status
 * change: accept/reject an OFFERED own assignment (task ASSIGNED), start an
 * ACCEPTED task, then submit for verification (when the task requires it) or
 * complete an IN_PROGRESS task.
 */
export function taskActions(task: WorkflowTask, permissions: EffectivePermissions | null): OfferedAction[] {
  const out: OfferedAction[] = [];
  const v = task.version;
  if (task.status === 'ASSIGNED' && task.ownAssignmentId) {
    if (can(permissions, 'accept')) out.push({ action: { kind: 'accept', assignmentId: task.ownAssignmentId, version: v }, labelKey: 'nursing.action.accept', confirm: false, primary: true });
    if (can(permissions, 'reject')) out.push({ action: { kind: 'reject', assignmentId: task.ownAssignmentId, version: v }, labelKey: 'nursing.action.reject', confirm: true, primary: false });
  }
  if (task.status === 'ACCEPTED' && can(permissions, 'start')) {
    out.push({ action: { kind: 'start', requestId: task.requestId, taskId: task.taskId, version: v }, labelKey: 'nursing.action.start', confirm: false, primary: true });
  }
  if (task.status === 'IN_PROGRESS') {
    if (task.requiresVerification && can(permissions, 'submit')) {
      out.push({ action: { kind: 'submit', taskId: task.taskId, version: v }, labelKey: 'nursing.action.submit', confirm: true, primary: true });
    }
    if (!task.requiresVerification && can(permissions, 'complete')) {
      out.push({ action: { kind: 'complete', taskId: task.taskId, version: v }, labelKey: 'nursing.action.complete', confirm: true, primary: true });
    }
  }
  return out;
}

/** A workflow escalation is offered only for a task the nurse is working on. */
export const isWorkable = (task: WorkflowTask) => task.status === 'ACCEPTED' || task.status === 'IN_PROGRESS';
/** A doctor review is requested by the nurse who accepted AND started the task (P07 coordination rules). */
export const canAskDoctor = (task: WorkflowTask) => task.status === 'IN_PROGRESS';

const DONE = new Set(['COMPLETED', 'VERIFIED']);

export type ReviewStage =
  | 'resolved'
  | 'awaitingResponse'
  | 'clarificationRequired'
  | 'awaitingAmendment'
  | 'acknowledgementRequired'
  | 'awaitingDoctorCompletion'
  | 'followUpPending'
  | 'readyToResolve'
  | 'unknown';

/**
 * Where the coordination stands, read ONLY from the authoritative review and
 * the published P07 coordination rules (docs/architecture/clinical-coordination.md
 * at 9744482):
 *  - "resolved" only when the server says RESOLVED;
 *  - no response yet → waiting for the doctor (nothing to acknowledge);
 *  - the effective version asks for information: the nurse answers the
 *    clarification; afterwards the DOCTOR must submit a successor version
 *    (it is never acknowledged);
 *  - a final effective version must be acknowledged explicitly by its exact
 *    id (reading it is never an acknowledgement; a newer version needs a new
 *    acknowledgement);
 *  - the doctor's review task must be complete, and a mandatory follow-up
 *    task must be complete, before the nurse may resolve.
 */
export function reviewStage(review: DoctorReview): ReviewStage {
  if (review.reviewStatus === 'RESOLVED') return 'resolved';
  if (review.reviewStatus !== 'OPEN') return 'unknown';
  const r = review.response;
  if (!r) return 'awaitingResponse';
  if (!isOneOf(RESPONSE_OUTCOMES, r.outcome)) return 'unknown';
  if (r.outcome === 'ADDITIONAL_INFORMATION_REQUIRED') return r.clarification ? 'awaitingAmendment' : 'clarificationRequired';
  if (!r.acknowledgedAt) return 'acknowledgementRequired';
  if (!DONE.has(review.doctorTaskStatus)) return 'awaitingDoctorCompletion';
  if (r.outcome === 'NURSING_FOLLOW_UP_REQUIRED' && (!review.followUp || !DONE.has(review.followUp.status))) return 'followUpPending';
  if (review.followUp && !DONE.has(review.followUp.status)) return 'followUpPending';
  return 'readyToResolve';
}
