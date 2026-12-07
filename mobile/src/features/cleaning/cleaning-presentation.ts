/**
 * Cleaning presentation (P16.06 MOB-OPS-12..16): labels and the commands a
 * task state may OFFER. The lifecycle belongs to Shared Workflow and
 * Hygiene (P10); nothing here changes a state on the client.
 *
 *   PENDING → ASSIGNED (offer) → ACCEPTED → IN_PROGRESS (attempt opened)
 *   IN_PROGRESS → PENDING_VERIFICATION (submitted; every mandatory step recorded)
 *   PENDING_VERIFICATION → VERIFIED (independent inspection approved: every
 *       mandatory step PASS) | IN_PROGRESS (rejected: a NEW corrective attempt
 *       on the same checklist revision; the failed evidence is kept)
 *   VERIFIED → COMPLETED (supervisor closes)   any open state → CANCELLED
 *
 * Submission ≠ inspection ≠ verified completion, and completed cleaning does
 * NOT make a bed available or touch Emergency reservations: those stay with
 * their own authoritative routines.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canChangeCleaningPriority, canOp, type CleaningTaskPerspective, type Perms } from '../ops/ops-access';
import {
  isChecklistCode,
  isPublishableText,
  type CleaningAssignment,
  type CleaningAttempt,
  type CleaningCategory,
  type CleaningPriority,
  type CleaningRequestStatus,
  type CleaningTask,
  type CleaningTaskStatus,
  type TaskChecklist,
} from './cleaning-contracts';

type T = Translator['t'];

const TASK_TONE: Readonly<Record<CleaningTaskStatus, PresentedStatus['tone']>> = {
  PENDING: 'warning',
  ASSIGNED: 'info',
  ACCEPTED: 'info',
  IN_PROGRESS: 'info',
  PENDING_VERIFICATION: 'warning',
  VERIFIED: 'success',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};
export const taskStatus = (t: T, s: CleaningTaskStatus): PresentedStatus => ({ label: t(`ops.cleaning.taskStatus.${s}` as TranslationKey), tone: TASK_TONE[s] });

const REQUEST_TONE: Readonly<Record<CleaningRequestStatus, PresentedStatus['tone']>> = { OPEN: 'info', COMPLETED: 'success', CANCELLED: 'neutral' };
export const requestStatus = (t: T, s: CleaningRequestStatus): PresentedStatus => ({ label: t(`ops.cleaning.requestStatus.${s}` as TranslationKey), tone: REQUEST_TONE[s] });

const PRIORITY_TONE: Readonly<Record<CleaningPriority, PresentedStatus['tone']>> = { LOW: 'neutral', NORMAL: 'neutral', HIGH: 'warning', URGENT: 'error' };
export const priorityStatus = (t: T, p: CleaningPriority): PresentedStatus => ({ label: t(`ops.cleaning.priority.${p}` as TranslationKey), tone: PRIORITY_TONE[p] });
export const categoryLabel = (t: T, c: CleaningCategory): string => t(`ops.cleaning.category.${c}` as TranslationKey);

export const OPEN_TASK_STATUSES: readonly CleaningTaskStatus[] = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED'];
export const isOpenTask = (task: CleaningTask) => OPEN_TASK_STATUSES.includes(task.taskStatus) && task.requestStatus === 'OPEN';

/** Every mandatory step has a recorded outcome (submission precondition). */
export function mandatoryRecorded(checklist: TaskChecklist | null): boolean {
  return !!checklist && checklist.items.filter((i) => i.mandatory).every((i) => i.outcome !== null);
}
/** Every mandatory step PASSED (approval precondition). */
export function mandatoryPassed(checklist: TaskChecklist | null): boolean {
  return !!checklist && checklist.items.filter((i) => i.mandatory).every((i) => i.outcome === 'PASS');
}

export type TaskCommand = 'accept' | 'decline' | 'start' | 'record' | 'submit' | 'assign' | 'priority' | 'approve' | 'reject' | 'close' | 'cancel';

export type TaskCommandContext = {
  readonly perspective: CleaningTaskPerspective;
  readonly task: CleaningTask;
  /** The task's current assignment, when known. */
  readonly assignment: CleaningAssignment | null;
  /** The attempt awaiting inspection, when known. */
  readonly attempt: CleaningAttempt | null;
  readonly checklist: TaskChecklist | null;
  /** Staff ids of the caller's own cleaning-worker records (empty for a supervisor without one). */
  readonly ownStaffIds: readonly string[];
};

/**
 * Commands to OFFER, each gated by its own operation's x-authorization AND
 * the task state. Notably:
 *  - a worker responds only to an OFFERED assignment that is their own;
 *  - submission is offered only when every mandatory step is recorded;
 *  - approval is offered only when every mandatory step passed, and never to
 *    the person whose work is inspected (no self-approval; the server
 *    enforces the same rule);
 *  - priority needs all three priority permissions (SD-P16.06-01).
 */
export function offeredTaskCommands(p: Perms, c: TaskCommandContext): TaskCommand[] {
  const { task, perspective } = c;
  if (!isOpenTask(task)) return [];
  const out: TaskCommand[] = [];
  const own = c.assignment !== null && c.ownStaffIds.includes(c.assignment.staffId);
  if (perspective === 'worker') {
    if (task.taskStatus === 'ASSIGNED' && c.assignment?.status === 'OFFERED' && own && canOp(p, 'respondToCleaningAssignment')) out.push('accept', 'decline');
    if (task.taskStatus === 'ACCEPTED' && own && canOp(p, 'startCleaningTask')) out.push('start');
    if (task.taskStatus === 'IN_PROGRESS' && task.attemptId && canOp(p, 'recordCleaningChecklistItem')) out.push('record');
    if (task.taskStatus === 'IN_PROGRESS' && mandatoryRecorded(c.checklist) && canOp(p, 'submitCleaningForInspection')) out.push('submit');
    return out;
  }
  if (['PENDING', 'ASSIGNED', 'ACCEPTED'].includes(task.taskStatus) && canOp(p, 'assignCleaningWorker')) out.push('assign');
  if (canChangeCleaningPriority(p)) out.push('priority');
  if (task.taskStatus === 'PENDING_VERIFICATION' && canOp(p, 'decideCleaningInspection')) {
    const inspected = c.attempt ? c.attempt.assignmentId : task.assignmentId;
    const selfInspection = c.assignment !== null && c.assignment.assignmentId === inspected && own;
    if (!selfInspection) {
      if (mandatoryPassed(c.checklist)) out.push('approve');
      out.push('reject');
    }
  }
  if (task.taskStatus === 'VERIFIED' && canOp(p, 'finishCleaningRequest')) out.push('close');
  if (task.taskStatus !== 'VERIFIED' && canOp(p, 'finishCleaningRequest')) out.push('cancel');
  return out;
}

/** The assignment that currently holds the task (`task.assignmentId`), if listed. */
export function currentAssignment(task: CleaningTask, assignments: readonly CleaningAssignment[]): CleaningAssignment | null {
  return task.assignmentId ? (assignments.find((a) => a.assignmentId === task.assignmentId) ?? null) : null;
}

/** The attempt awaiting inspection, else the latest attempt. */
export function inspectedAttempt(attempts: readonly CleaningAttempt[]): CleaningAttempt | null {
  const pending = attempts.find((a) => a.inspectionStatus === 'PENDING');
  if (pending) return pending;
  return attempts.reduce<CleaningAttempt | null>((latest, a) => (!latest || a.attemptNumber > latest.attemptNumber ? a : latest), null);
}

export type DraftItem = { readonly code: string; readonly label: string; readonly mandatory: boolean };

/**
 * Validation of a checklist revision draft, mirroring the published rules:
 * 1–64 steps, codes `^[A-Z0-9][A-Z0-9_-]*$` (≤ 32) unique within the
 * revision, labels 1–160 without leading/trailing blanks or control
 * characters, and at least one mandatory step. The server re-validates.
 */
export function validateRevisionDraft(items: readonly DraftItem[]): TranslationKey | null {
  if (items.length < 1 || items.length > 64) return 'ops.cleaning.publish.count';
  if (!items.every((i) => isChecklistCode(i.code) && isPublishableText(i.label, 160))) return 'ops.cleaning.publish.invalidItem';
  if (new Set(items.map((i) => i.code)).size !== items.length) return 'ops.cleaning.publish.duplicate';
  if (!items.some((i) => i.mandatory)) return 'ops.cleaning.publish.noMandatory';
  return null;
}
