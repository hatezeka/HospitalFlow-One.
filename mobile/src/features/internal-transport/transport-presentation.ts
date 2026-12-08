/**
 * Internal Transport presentation (P16.08-A): labels and the commands a
 * server-returned state may OFFER. Nothing here changes or derives a
 * lifecycle fact on the client; the backend decides every command.
 *
 * Boundaries (each tested in transport-*.test.ts):
 *  - temporary ≠ permanent: a TEMPORARY transport (examination / internal
 *    service) never changes the Care placement and keeps the original bed; its
 *    completion leaves the journey open for the return. Only a PERMANENT
 *    (CARE_RELOCATION) transport may apply the Care transfer;
 *  - the Care placement changes ONLY through the Care-authorized operation
 *    (`applyInternalTransportCareLocationTransfer`); the handover is
 *    operational acceptance, never a placement change;
 *  - the destination bed reservation is an exclusive RESERVATION of the
 *    effective plan: not bed availability, not occupancy. `bedOccupied` and
 *    `emergencyReserved` are shown as returned; the app never computes a
 *    free bed;
 *  - equipment comes from the canonical registry and reservation (Equipment
 *    and Maintenance), shown as returned (`operationallyAvailable`,
 *    `reserved`);
 *  - cancellation: only while REQUESTED (before pickup) and without an open
 *    escalation; after pickup the published path is an escalation;
 *  - completion obligations are the server's: an unapplied Care transfer of a
 *    PERMANENT transport and open escalations are SHOWN as reported
 *    (`appliedLocationId`, `openEscalations`); completion is never inferred;
 *  - no autonomous decision: no default for kind, purpose, mode, worker,
 *    receiver, decision or escalation reason.
 * See docs/p16-08/INTERNAL_TRANSPORT_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canOp, type Perms } from '../ops/ops-access';
import type { TransportActionKind } from './transport-api';
import type { AssignmentStatus, ReservationEndReason, TaskStatus, TransportPhase, TransportRequest } from './transport-contracts';

type T = Translator['t'];

const PHASE_TONE: Readonly<Record<TransportPhase, PresentedStatus['tone']>> = {
  REQUESTED: 'warning',
  PICKUP_CONFIRMED: 'info',
  IN_TRANSIT: 'info',
  ARRIVED: 'info',
  HANDOVER_PENDING: 'warning',
  HANDED_OVER: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};
/** Phase as TEXT with a tone (never colour alone). */
export const phaseStatus = (t: T, p: TransportPhase): PresentedStatus => ({ label: t(`it.phase.${p}` as TranslationKey), tone: PHASE_TONE[p] });
export const taskStatusText = (t: T, s: TaskStatus): string => t(`it.task.${s}` as TranslationKey);
const ASSIGNMENT_TONE: Readonly<Record<AssignmentStatus, PresentedStatus['tone']>> = { OFFERED: 'warning', ACCEPTED: 'success', REJECTED: 'neutral', REVOKED: 'neutral', FINISHED: 'neutral' };
export const assignmentStatus = (t: T, s: AssignmentStatus): PresentedStatus => ({ label: t(`it.assignment.status.${s}` as TranslationKey), tone: ASSIGNMENT_TONE[s] });
/** Reservation of the destination bed: active or ended with the published reason. */
export const reservationStatus = (t: T, endReason: ReservationEndReason | null, endedAt: string | null): PresentedStatus =>
  endedAt === null ? { label: t('it.reservation.active'), tone: 'info' } : { label: t(`it.reservation.ended.${endReason ?? 'UNKNOWN'}` as TranslationKey), tone: 'neutral' };
/** Event types are published as strings; shown as returned (no interpretation). */
export const eventLabel = (t: T, eventType: string): string => t('it.event', { type: eventType });

const OPEN_PHASES: readonly TransportPhase[] = ['REQUESTED', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER'];
/** Phases after the physical pickup and before closure. */
export const MOVING_PHASES: readonly TransportPhase[] = ['PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER'];
export const isOpen = (r: TransportRequest): boolean => OPEN_PHASES.includes(r.phase);

/**
 * Completion obligations exactly as the server reports them (never inferred):
 *  - `careTransfer`  a PERMANENT transport whose Care transfer is not applied (`appliedLocationId` null);
 *  - `escalations`   open escalations (`openEscalations` > 0).
 */
export type CompletionBlocker = 'careTransfer' | 'escalations';
export function completionBlockers(r: TransportRequest): CompletionBlocker[] {
  const out: CompletionBlocker[] = [];
  if (r.kind === 'PERMANENT' && r.appliedLocationId === null) out.push('careTransfer');
  if (r.openEscalations > 0) out.push('escalations');
  return out;
}

/** Cancellation as the backend states it: before pickup only, and not with an open escalation. */
export type CancelState = 'offered' | 'blockedByEscalation' | 'afterPickup' | 'closed';
export function cancelState(r: TransportRequest): CancelState {
  if (r.phase === 'REQUESTED') return r.openEscalations > 0 ? 'blockedByEscalation' : 'offered';
  return MOVING_PHASES.includes(r.phase) ? 'afterPickup' : 'closed';
}

/** Commands of the request detail. Assignment, equipment and destination commands live on their own screens. */
export type DetailCommand = Extract<TransportActionKind, 'respond' | 'pickup' | 'start' | 'arrival' | 'submitHandover' | 'confirmHandover' | 'careTransfer' | 'complete' | 'cancel' | 'escalate' | 'createReturn'>;

/**
 * The commands the detail may OFFER for the server-returned state (each also
 * needs its operation's codes). Context the client cannot see (the offered
 * worker, the nominated receiver, the source / destination department) is
 * stated on screen; the server decides.
 */
export function detailCommands(p: Perms, r: TransportRequest): DetailCommand[] {
  const out: DetailCommand[] = [];
  if (r.phase === 'REQUESTED' && r.assignmentStatus === 'OFFERED' && r.assignmentId && canOp(p, 'respondToInternalTransportAssignment')) out.push('respond');
  if (r.phase === 'REQUESTED' && r.assignmentStatus === 'ACCEPTED' && canOp(p, 'confirmInternalTransportPickup')) out.push('pickup');
  if (r.phase === 'PICKUP_CONFIRMED' && canOp(p, 'startInternalTransportMovement')) out.push('start');
  if (r.phase === 'IN_TRANSIT' && canOp(p, 'confirmInternalTransportArrival')) out.push('arrival');
  if (r.phase === 'ARRIVED' && canOp(p, 'submitInternalTransportHandover')) out.push('submitHandover');
  if (r.phase === 'HANDOVER_PENDING' && r.handoverSubmissionId && canOp(p, 'confirmInternalTransportHandover')) out.push('confirmHandover');
  if (r.phase === 'HANDED_OVER' && r.kind === 'PERMANENT' && r.appliedLocationId === null && canOp(p, 'applyInternalTransportCareLocationTransfer')) out.push('careTransfer');
  if (r.phase === 'HANDED_OVER' && canOp(p, 'completeInternalTransportRequest')) out.push('complete');
  if (cancelState(r) === 'offered' && canOp(p, 'cancelInternalTransportRequest')) out.push('cancel');
  if (isOpen(r) && canOp(p, 'escalateInternalTransportRequest')) out.push('escalate');
  if (r.phase === 'COMPLETED' && r.awaitingReturn && canOp(p, 'createInternalTransportReturn')) out.push('createReturn');
  return out;
}

/** Assignment commands: only while REQUESTED; `replace` follows the effective assignment as returned. */
export const assignmentOffered = (p: Perms, r: TransportRequest): boolean => r.phase === 'REQUESTED' && canOp(p, 'assignInternalTransportWorker');
export const replacesAssignment = (r: TransportRequest): boolean => r.assignmentStatus === 'OFFERED' || r.assignmentStatus === 'ACCEPTED';

/** Equipment is used by the mode (`equipmentKind` non-null); reserve / release only while REQUESTED. */
export const equipmentNeeded = (r: TransportRequest): boolean => r.equipmentKind !== null;
export const equipmentCommandsOffered = (p: Perms, r: TransportRequest): { readonly reserve: boolean; readonly release: boolean } => ({
  reserve: r.phase === 'REQUESTED' && equipmentNeeded(r) && canOp(p, 'reserveInternalTransportEquipment'),
  release: r.phase === 'REQUESTED' && equipmentNeeded(r) && canOp(p, 'releaseInternalTransportEquipment'),
});

/** The destination reservation exists only for a PERMANENT plan with a destination bed. */
export const destinationBedPlan = (r: TransportRequest): boolean => r.kind === 'PERMANENT' && r.destinationBedId !== null;
export const destinationCommandsOffered = (p: Perms, r: TransportRequest): { readonly evaluate: boolean; readonly reserve: boolean; readonly reschedule: boolean } => ({
  evaluate: isOpen(r) && canOp(p, 'evaluateInternalTransportDestination'),
  reserve: r.phase === 'REQUESTED' && destinationBedPlan(r) && canOp(p, 'reserveInternalTransportDestination'),
  reschedule: r.phase === 'REQUESTED' && canOp(p, 'rescheduleInternalTransport'),
});

/** The resolve command needs the escalation id, published only as the `resourceId` of the escalation event. */
export const resolveOffered = (p: Perms, r: TransportRequest): boolean => r.openEscalations > 0 && canOp(p, 'resolveInternalTransportEscalation');

/** Short, non-identifying reference of a synthetic identifier (last 8 characters). */
export const itRef = (id: string): string => id.slice(-8).toUpperCase();
