/**
 * Radiology presentation (P16.08-D): labels and the commands a
 * server-returned state may OFFER. Nothing here changes or derives a
 * radiology fact on the client; the backend decides every command.
 *
 * Boundaries (each tested in radiology-*.test.ts):
 *  - no autonomous interpretation and no imaging: a report narrative is
 *    shown exactly as returned; a study is metadata only (source system,
 *    accession, registration instant); there is no image, viewer, link,
 *    finding, impression, "abnormal" / "critical" label or recommendation;
 *  - reservation ≠ availability ≠ use: the canonical reservation phase is
 *    shown as returned; REVIEW_REQUIRED (restriction before the start) and
 *    INTERRUPTION_REQUIRED (restriction during use) are the server's
 *    projections; whether a modality may be used is Equipment's decision;
 *  - return transport, report release and acknowledgement are independent:
 *    each is offered from its own returned state, never from another's;
 *  - an acknowledgement belongs to the EXACT effective release: offered only
 *    on an effective release the reader has not acknowledged; a correction's
 *    new release starts unacknowledged (server value); acknowledgement is
 *    NOT a precondition of the order closure;
 *  - every status is a published enum; each value is a text label (never
 *    colour alone).
 * See docs/p16-08/RADIOLOGY_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canOp, type Perms } from '../ops/ops-access';
import type { Disposition, ExecutionStatus, ItemPhase, Leg, Order, OrderItem, OrderStatus, ReportRelease, ReportVersion, Schedule, TaskStatus, TransportLink, TransportPhase } from './radiology-contracts';

type T = Translator['t'];
type Tone = PresentedStatus['tone'];

/** Short reference of a synthetic identifier (last 8 characters, upper case). */
export const radRef = (id: string): string => id.slice(-8).toUpperCase();

const ORDER_TONE: Readonly<Record<OrderStatus, Tone>> = { OPEN: 'info', COMPLETED: 'success', CANCELLED: 'neutral' };
export const orderStatus = (t: T, s: OrderStatus): PresentedStatus => ({ label: t(`rad.orderStatus.${s}` as TranslationKey), tone: ORDER_TONE[s] });
const TASK_TONE: Readonly<Record<TaskStatus, Tone>> = {
  PENDING: 'neutral',
  ASSIGNED: 'info',
  ACCEPTED: 'info',
  IN_PROGRESS: 'warning',
  PENDING_VERIFICATION: 'warning',
  VERIFIED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};
export const taskStatus = (t: T, s: TaskStatus): PresentedStatus => ({ label: t(`rad.task.${s}` as TranslationKey), tone: TASK_TONE[s] });
export const dispositionText = (t: T, d: Disposition | null): string => (d === null ? t('rad.disposition.none') : t(`rad.disposition.${d}` as TranslationKey));
const EXECUTION_TONE: Readonly<Record<ExecutionStatus, Tone>> = { RUNNING: 'warning', COMPLETED: 'success', INTERRUPTED: 'error', INTERRUPTION_REQUIRED: 'error' };
export const executionStatus = (t: T, s: ExecutionStatus): PresentedStatus => ({ label: t(`rad.execution.${s}` as TranslationKey), tone: EXECUTION_TONE[s] });
const PHASE_TONE: Readonly<Record<ItemPhase, Tone>> = {
  PLANNED: 'info',
  CONFIRMED: 'info',
  IMMEDIATE_HELD: 'info',
  ACTIVE: 'warning',
  OVERRUN: 'error',
  MISSED_PENDING: 'warning',
  REVIEW_REQUIRED: 'error',
  RELEASED: 'neutral',
  CANCELLED: 'neutral',
  COMPLETED: 'success',
  MISSED: 'neutral',
};
export const phaseStatus = (t: T, s: ItemPhase): PresentedStatus => ({ label: t(`rad.phase.${s}` as TranslationKey), tone: PHASE_TONE[s] });
const TRANSPORT_TONE: Readonly<Record<TransportPhase, Tone>> = {
  REQUESTED: 'neutral',
  PICKUP_CONFIRMED: 'info',
  IN_TRANSIT: 'info',
  ARRIVED: 'info',
  HANDOVER_PENDING: 'warning',
  HANDED_OVER: 'success',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};
export const transportStatus = (t: T, s: TransportPhase): PresentedStatus => ({ label: t(`rad.transport.${s}` as TranslationKey), tone: TRANSPORT_TONE[s] });
export const legText = (t: T, l: Leg): string => t(`rad.leg.${l}` as TranslationKey);
/** A link whose plan revision is no longer the effective one blocks arrival and start on it (server rule, shown as returned). */
export const linkCurrent = (l: TransportLink): boolean => l.linkedRevision === l.effectiveRevision;

export type VersionState = 'draft' | 'submitted' | 'approved' | 'rejected' | 'released';
/** The version's state from its returned flags, in that order of precedence. */
export function versionState(v: ReportVersion): VersionState {
  if (v.releaseId !== null) return 'released';
  if (v.approved === true) return 'approved';
  if (v.approved === false) return 'rejected';
  return v.submitted ? 'submitted' : 'draft';
}
const VERSION_TONE: Readonly<Record<VersionState, Tone>> = { draft: 'neutral', submitted: 'warning', approved: 'info', rejected: 'error', released: 'success' };
export const versionStatus = (t: T, v: ReportVersion): PresentedStatus => ({ label: t(`rad.version.${versionState(v)}` as TranslationKey), tone: VERSION_TONE[versionState(v)] });
/** Effective vs superseded release, as returned. */
export const releaseStatus = (t: T, r: ReportRelease): PresentedStatus => (r.effective ? { label: t('rad.release.effective'), tone: 'success' } : { label: t('rad.release.superseded'), tone: 'neutral' });

// ---------------------------------------------------------------- offered commands (server state decides; the UI only offers)

const isOpen = (o: Order) => o.status === 'OPEN';
/** Released or disposed (as returned). */
export const isResolved = (i: OrderItem) => i.disposition !== null || i.effectiveReleaseId !== null;
/** Phases of a schedule that still holds its reservation without use (the item projection adds REVIEW_REQUIRED). */
const UNSTARTED: readonly ItemPhase[] = ['PLANNED', 'CONFIRMED', 'REVIEW_REQUIRED'];
/** The item has no unresolved schedule (none, or the latest one ended). */
const noOpenSchedule = (i: OrderItem) => i.reservationPhase === null || ['RELEASED', 'CANCELLED', 'COMPLETED', 'MISSED'].includes(i.reservationPhase);

export const closeOffered = (p: Perms, o: Order): boolean => isOpen(o) && canOp(p, 'closeOrderRadiology');

export type ItemCommand = 'review' | 'cancel' | 'assignOperator' | 'respond' | 'assignReporter';
export function itemCommands(p: Perms, o: Order, i: OrderItem): ItemCommand[] {
  const out: ItemCommand[] = [];
  if (!isOpen(o) || i.disposition !== null) return out;
  if (i.reviewedAt === null && canOp(p, 'reviewItemRadiology')) out.push('review');
  if (i.effectiveReleaseId === null && i.executionId === null && noOpenSchedule(i) && canOp(p, 'cancelItemRadiology')) out.push('cancel');
  if (i.reviewedAt !== null && i.executionId === null && noOpenSchedule(i) && canOp(p, 'assignOperatorRadiology')) out.push('assignOperator');
  if (i.taskStatus === 'ASSIGNED' && canOp(p, 'respondAssignmentRadiology')) out.push('respond');
  if (i.reviewedAt !== null && canOp(p, 'assignReporterRadiology')) out.push('assignReporter');
  return out;
}

/** A first schedule: reviewed, the operator offer accepted, no execution and no open schedule. */
export const scheduleOffered = (p: Perms, o: Order, i: OrderItem): boolean =>
  isOpen(o) && i.disposition === null && i.reviewedAt !== null && i.taskStatus === 'ACCEPTED' && i.executionId === null && noOpenSchedule(i) && canOp(p, 'scheduleExamRadiology');
/** A replacement of the latest, unstarted schedule (the previous schedule identifier is the returned `latestScheduleId`). */
export const rescheduleOffered = (p: Perms, o: Order, i: OrderItem): boolean =>
  isOpen(o) && i.disposition === null && i.executionId === null && i.latestScheduleId !== null && i.reservationPhase !== null && UNSTARTED.includes(i.reservationPhase) && canOp(p, 'rescheduleExamRadiology');

/** Facts of one schedule as returned, plus its item (whose projections REVIEW_REQUIRED / INTERRUPTION_REQUIRED speak for the latest schedule). */
export type ScheduleCommand = 'cancel' | 'missed' | 'preparation' | 'clearance' | 'arrival' | 'linkOutbound' | 'linkReturn' | 'start' | 'complete' | 'interrupt' | 'registerStudy';
export function scheduleCommands(p: Perms, o: Order, i: OrderItem, s: Schedule, links: readonly TransportLink[] | null, arrived: boolean): ScheduleCommand[] {
  if (!isOpen(o)) return [];
  const out: ScheduleCommand[] = [];
  const open = s.endReason === null;
  const unstarted = open && s.executionId === null;
  const latest = i.latestScheduleId === s.scheduleId;
  const itemPhase = latest ? i.reservationPhase : s.reservationPhase;
  if (unstarted && (s.reservationPhase === 'PLANNED' || s.reservationPhase === 'CONFIRMED') && canOp(p, 'cancelScheduleRadiology')) out.push('cancel');
  if (unstarted && s.reservationPhase === 'MISSED_PENDING' && canOp(p, 'cancelScheduleRadiology')) out.push('missed');
  if (unstarted && canOp(p, 'recordPreparationRadiology')) out.push('preparation');
  if (unstarted && canOp(p, 'recordClearanceRadiology')) out.push('clearance');
  if (unstarted && !arrived && canOp(p, 'confirmArrivalRadiology')) out.push('arrival');
  if (links !== null && canOp(p, 'linkTransportRadiology')) {
    const outbound = links.find((l) => l.leg === 'OUTBOUND');
    if (!outbound && unstarted) out.push('linkOutbound');
    if (outbound && !links.some((l) => l.leg === 'RETURN') && (open || s.executionState === 'COMPLETED')) out.push('linkReturn');
  }
  if (unstarted && arrived && s.reservationPhase === 'CONFIRMED' && itemPhase !== 'REVIEW_REQUIRED' && canOp(p, 'startExamRadiology')) out.push('start');
  // The execution of this schedule, with the item's projection of it (INTERRUPTION_REQUIRED is the server's).
  const status = s.executionId !== null && i.executionId === s.executionId ? i.executionStatus : null;
  if (status === 'RUNNING' && canOp(p, 'endExamRadiology')) out.push('complete');
  if (status === 'INTERRUPTION_REQUIRED' && canOp(p, 'endExamRadiology')) out.push('interrupt');
  if (s.executionState === 'COMPLETED' && s.executionId !== null && canOp(p, 'registerStudyRadiology')) out.push('registerStudy');
  return out;
}

/** A version neither released nor rejected blocks a new one (record / correct). */
export const hasOpenVersion = (versions: readonly ReportVersion[]): boolean => versions.some((v) => v.releaseId === null && v.approved !== false);
export const recordOffered = (p: Perms, o: Order, i: OrderItem, versions: readonly ReportVersion[]): boolean =>
  isOpen(o) && i.disposition === null && i.executionStatus === 'COMPLETED' && i.effectiveReleaseId === null && !hasOpenVersion(versions) && canOp(p, 'recordReportRadiology');
export const correctOffered = (p: Perms, o: Order, i: OrderItem, versions: readonly ReportVersion[]): boolean =>
  isOpen(o) && i.effectiveReleaseId !== null && !hasOpenVersion(versions) && canOp(p, 'correctReportRadiology');

export type VersionCommand = 'submit' | 'verify' | 'release';
export function versionCommands(p: Perms, o: Order, v: ReportVersion): VersionCommand[] {
  if (!isOpen(o)) return [];
  const out: VersionCommand[] = [];
  if (!v.submitted && canOp(p, 'submitReportRadiology')) out.push('submit');
  if (v.submitted && v.approved === null && canOp(p, 'verifyReportRadiology')) out.push('verify');
  if (v.approved === true && v.releaseId === null && canOp(p, 'releaseReportRadiology')) out.push('release');
  return out;
}

/** Acknowledgement: only the EXACT effective release, and only while the reader has not acknowledged it. */
export const acknowledgeOffered = (p: Perms, r: ReportRelease): boolean => r.effective && r.acknowledgedAt === null && canOp(p, 'acknowledgeReportRadiology');

// ---------------------------------------------------------------- form parsing (user input only; never an authoritative value)

/** A whole number typed as canonical decimal digits within [min, max], or null. */
export function wholeNumber(text: string, min: number, max: number): number | null {
  const s = text.trim();
  if (!/^[1-9][0-9]{0,5}$/.test(s)) return null;
  const n = Number.parseInt(s, 10);
  return n >= min && n <= max ? n : null;
}
