/**
 * Equipment and Maintenance presentation (P16.08-B): labels and the commands
 * a server-returned state may OFFER. Nothing here changes or derives a
 * lifecycle fact on the client; the backend decides every command.
 *
 * Boundaries (each tested in equipment-*.test.ts):
 *  - registered ≠ serviceable: a registered asset is ACTIVE / UNKNOWN and is
 *    shown as NOT usable until an authorized release makes it SERVICEABLE;
 *  - work completion ≠ verified repair ≠ authorized restoration: finishing
 *    the work, the independent verification and the return to service are
 *    three distinct commands with three distinct texts; none implies another;
 *  - reservation ≠ availability ≠ use: `reserved`, `available` and the
 *    reservation phase (HELD vs ACTIVE = in use) are shown as returned, each
 *    with its own label;
 *  - restricted equipment is never shown as usable (fail closed: usable needs
 *    `eligible` AND ACTIVE AND enabled AND SERVICEABLE AND an active
 *    category, all as returned) and there is no override command;
 *  - no autonomous decision: no default for purpose, severity, reason,
 *    outcome, decision, technician or priority.
 * See docs/p16-08/EQUIPMENT_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canOp, type Perms } from '../ops/ops-access';
import { canReleasePurpose, reservationPurposes } from './equipment-access';
import type { AssetRow, AssignmentStatus, Condition, EquipmentPurpose, Lifecycle, MaintenanceRequest, ReservationPhase, Reservation, SubmissionStatus, TaskStatus } from './equipment-contracts';

type T = Translator['t'];
type Tone = PresentedStatus['tone'];

const CONDITION_TONE: Readonly<Record<Condition, Tone>> = {
  UNKNOWN: 'warning',
  DEFECT_REPORTED: 'error',
  OUT_OF_SERVICE: 'error',
  UNDER_MAINTENANCE: 'warning',
  PENDING_VERIFICATION: 'warning',
  VERIFIED: 'info',
  SERVICEABLE: 'success',
};
/** Technical condition as TEXT with a tone (never colour alone). */
export const conditionStatus = (t: T, c: Condition): PresentedStatus => ({ label: t(`eq.condition.${c}` as TranslationKey), tone: CONDITION_TONE[c] });
export const lifecycleText = (t: T, l: Lifecycle): string => t(`eq.lifecycle.${l}` as TranslationKey);

/** Usable for new use: every server fact must agree (fail closed). Restricted, unknown, inactive or retired equipment is never usable. */
export const isUsable = (a: AssetRow): boolean => a.eligible && a.lifecycle === 'ACTIVE' && a.operationalEnabled && a.technicalCondition === 'SERVICEABLE' && a.categoryActive;
export type Usability = 'available' | 'reserved' | 'notUsable';
/** Availability as returned: usable and free, usable but reserved, or not usable. */
export function usability(a: AssetRow): Usability {
  if (!isUsable(a)) return 'notUsable';
  return a.available && !a.reserved ? 'available' : 'reserved';
}
const USABILITY_TONE: Readonly<Record<Usability, Tone>> = { available: 'success', reserved: 'warning', notUsable: 'error' };
export const usabilityStatus = (t: T, a: AssetRow): PresentedStatus => ({ label: t(`eq.usability.${usability(a)}` as TranslationKey), tone: USABILITY_TONE[usability(a)] });

const PHASE_TONE: Readonly<Record<ReservationPhase, Tone>> = {
  PLANNED: 'info',
  CONFIRMED: 'info',
  IMMEDIATE_HELD: 'warning',
  ACTIVE: 'warning',
  OVERRUN: 'error',
  MISSED_PENDING: 'error',
  RELEASED: 'neutral',
  CANCELLED: 'neutral',
  COMPLETED: 'neutral',
  MISSED: 'neutral',
};
/** Reservation phase as text: HELD (reserved, not in use) and ACTIVE (in use) are distinct labels. */
export const phaseStatus = (t: T, p: ReservationPhase): PresentedStatus => ({ label: t(`eq.phase.${p}` as TranslationKey), tone: PHASE_TONE[p] });
export const OPEN_PHASES: readonly ReservationPhase[] = ['PLANNED', 'CONFIRMED', 'IMMEDIATE_HELD', 'ACTIVE', 'OVERRUN', 'MISSED_PENDING'];

const TASK_TONE: Readonly<Record<TaskStatus, Tone>> = {
  PENDING: 'warning',
  ASSIGNED: 'warning',
  ACCEPTED: 'info',
  IN_PROGRESS: 'info',
  PENDING_VERIFICATION: 'warning',
  VERIFIED: 'success',
  COMPLETED: 'neutral',
  CANCELLED: 'neutral',
};
export const taskStatus = (t: T, s: TaskStatus): PresentedStatus => ({ label: t(`eq.task.${s}` as TranslationKey), tone: TASK_TONE[s] });
const ASSIGNMENT_TONE: Readonly<Record<AssignmentStatus, Tone>> = { OFFERED: 'warning', ACCEPTED: 'success', REJECTED: 'neutral', REVOKED: 'neutral', FINISHED: 'neutral' };
export const assignmentStatus = (t: T, s: AssignmentStatus): PresentedStatus => ({ label: t(`eq.assignment.${s}` as TranslationKey), tone: ASSIGNMENT_TONE[s] });
const SUBMISSION_TONE: Readonly<Record<SubmissionStatus, Tone>> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'error', VOIDED: 'neutral' };
export const submissionStatus = (t: T, s: SubmissionStatus): PresentedStatus => ({ label: t(`eq.submission.${s}` as TranslationKey), tone: SUBMISSION_TONE[s] });

/** Short, non-identifying reference of a synthetic identifier (last 8 characters). */
export const eqRef = (id: string): string => id.slice(-8).toUpperCase();

// ---------------------------------------------------------------- asset commands

export type AssetCommand = 'reportDefect' | 'restrict' | 'activate' | 'deactivate' | 'retire' | 'assignSteward' | 'relocate' | 'createMaintenance';
/**
 * Commands the asset detail may OFFER for the returned state. Changes of
 * custody (steward, location, activation, retirement) need an asset without
 * an unfinished reservation ([EQ] assign_steward, relocate, set_activation,
 * retire); the server also refuses them while work is open.
 */
export function assetCommands(p: Perms, a: AssetRow): AssetCommand[] {
  const out: AssetCommand[] = [];
  if (a.lifecycle === 'RETIRED') return out;
  if (canOp(p, 'reportEquipmentDefect')) out.push('reportDefect');
  if (canOp(p, 'restrictEquipmentAsset')) out.push('restrict');
  if (!a.reserved && canOp(p, 'setEquipmentActivation')) out.push(a.lifecycle === 'ACTIVE' ? 'deactivate' : 'activate');
  if (!a.reserved && canOp(p, 'retireEquipmentAsset')) out.push('retire');
  if (!a.reserved && canOp(p, 'assignEquipmentSteward')) out.push('assignSteward');
  if (!a.reserved && canOp(p, 'relocateEquipmentAsset')) out.push('relocate');
  if (a.stewardDepartmentId !== null && canOp(p, 'createEquipmentMaintenanceRequest')) out.push('createMaintenance');
  return out;
}

/** Reservation purposes offered for a new hold: ACTIVE assets only; OPERATIONS also needs the asset usable and free (as returned). */
export function reservePurposes(p: Perms, a: AssetRow): EquipmentPurpose[] {
  if (a.lifecycle !== 'ACTIVE' || a.reserved) return [];
  return reservationPurposes(p).filter((x) => x === 'INSPECTION' || usability(a) === 'available');
}
/** Release only of the caller's own OPERATIONS / INSPECTION hold; other domains release their own reservations. */
export const releaseOffered = (p: Perms, r: Reservation): boolean =>
  r.heldByCaller && (r.phase === 'IMMEDIATE_HELD' || r.phase === 'ACTIVE') && (r.purpose === 'OPERATIONS' || r.purpose === 'INSPECTION') && canReleasePurpose(p, r.purpose);
/** Holds the caller may inspect under: its own INSPECTION hold or the MAINTENANCE hold of its accepted work (in use). */
export const inspectionHolds = (rows: readonly Reservation[]): Reservation[] =>
  rows.filter((r) => r.heldByCaller && ((r.purpose === 'INSPECTION' && r.phase === 'IMMEDIATE_HELD') || (r.purpose === 'MAINTENANCE' && (r.phase === 'ACTIVE' || r.phase === 'OVERRUN'))));
/**
 * Restoration is a separate authorized act, offered only while the asset is
 * not eligible as returned (not yet serviceable, or a SERVICEABLE asset whose
 * release no longer qualifies after a new checklist revision or safety event).
 */
export const restoreOffered = (p: Perms, a: AssetRow): boolean => a.lifecycle !== 'RETIRED' && !a.eligible && canOp(p, 'restoreEquipmentService');

// ---------------------------------------------------------------- maintenance commands

const BEFORE_START: readonly TaskStatus[] = ['PENDING', 'ASSIGNED', 'ACCEPTED'];
export const beforeStart = (m: MaintenanceRequest): boolean => m.requestStatus === 'OPEN' && BEFORE_START.includes(m.taskStatus);

export type MaintenanceCommand = 'accept' | 'decline' | 'start' | 'recordWork' | 'submit' | 'verify' | 'complete' | 'cancel' | 'setPriority';
/**
 * Commands the request detail may OFFER (each also needs its operation's
 * codes). `assignedToCaller` is the server's statement; the department,
 * inspector and submitter rules are stated on screen and decided by the server.
 */
export function maintenanceCommands(p: Perms, m: MaintenanceRequest): MaintenanceCommand[] {
  const out: MaintenanceCommand[] = [];
  if (m.requestStatus !== 'OPEN') return out;
  if (m.assignmentStatus === 'OFFERED' && m.assignedToCaller && m.assignmentId && canOp(p, 'respondToEquipmentMaintenanceAssignment')) out.push('accept', 'decline');
  if (m.taskStatus === 'ACCEPTED' && m.assignedToCaller && canOp(p, 'startEquipmentMaintenance')) out.push('start');
  if (m.taskStatus === 'IN_PROGRESS' && m.assignedToCaller && canOp(p, 'recordEquipmentMaintenanceWork')) out.push('recordWork');
  if (m.taskStatus === 'IN_PROGRESS' && m.assignedToCaller && m.inspectionId && canOp(p, 'submitEquipmentMaintenance')) out.push('submit');
  if (m.taskStatus === 'PENDING_VERIFICATION' && m.submissionId && !m.assignedToCaller && canOp(p, 'verifyEquipmentMaintenance')) out.push('verify');
  if (m.taskStatus === 'VERIFIED' && canOp(p, 'finishEquipmentMaintenance')) out.push('complete');
  if (beforeStart(m) && canOp(p, 'finishEquipmentMaintenance')) out.push('cancel');
  if (canOp(p, 'setEquipmentMaintenancePriority')) out.push('setPriority');
  return out;
}
export const assignOffered = (p: Perms, m: MaintenanceRequest): boolean => beforeStart(m) && canOp(p, 'assignEquipmentMaintenanceWorker');
export const replacesAssignment = (m: MaintenanceRequest): boolean => m.assignmentStatus === 'OFFERED' || m.assignmentStatus === 'ACCEPTED';
export const planOffered = (p: Perms, m: MaintenanceRequest): boolean => beforeStart(m) && canOp(p, 'planEquipmentMaintenance');
/** Decisions on an interval MAINTENANCE reservation, by its returned phase. */
export function planDecisions(p: Perms, m: MaintenanceRequest, r: Reservation): ('CONFIRM' | 'CANCEL' | 'MISSED')[] {
  if (m.requestStatus !== 'OPEN' || r.purpose !== 'MAINTENANCE' || r.startsAt === null || !canOp(p, 'decideEquipmentMaintenancePlan')) return [];
  if (r.phase === 'PLANNED') return ['CONFIRM', 'CANCEL'];
  if (r.phase === 'CONFIRMED') return ['CANCEL'];
  if (r.phase === 'MISSED_PENDING') return ['MISSED'];
  return [];
}
