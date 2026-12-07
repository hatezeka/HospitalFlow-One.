/**
 * Emergency Team presentation (P16.07-D): labels and the commands a
 * server-returned state may OFFER. Nothing here changes or derives a
 * lifecycle fact on the client.
 *
 * Boundaries (each tested in em-team-*.test.ts):
 *  - arrival ≠ acceptance: the arrival observation is a human, attributable
 *    record; a GPS position never confirms an arrival and an observation never
 *    transfers responsibility;
 *  - review ≠ acceptance: a REVIEWED review only makes the CURRENT handover
 *    version acceptable; acceptance is a separate act needing BOTH acceptance
 *    codes;
 *  - acceptance ≠ Care registration by the UI: the backend creates the
 *    receiving encounter atomically with the transfer; the app only shows the
 *    returned receipt;
 *  - reservation ≠ availability: a room reservation never creates Care
 *    occupancy and an availability declaration reserves nothing;
 *  - readiness is backend-evaluated: `ready` is shown as returned and the
 *    confirmation asks the server to evaluate it;
 *  - no autonomous clinical decision: no default, suggestion or pre-selection
 *    for any review action, reason, arrival observation, preparation result or
 *    specialist response.
 * See docs/p16-07/EMERGENCY_TEAM_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { isVersion } from '../care/contract-guards';
import { canOp, type Perms } from '../ops/ops-access';
import { canRelease } from './team-access';
import {
  CANCELLABLE_SPECIALIST_STATUSES,
  type HandoverEvidence,
  type IncomingCase,
  type IncomingStatus,
  type PreparationResult,
  type ReceivingAlert,
  type ReceivingMessage,
  type ReleaseResource,
  type ReviewAction,
  type SpecialistStatus,
} from './team-contracts';

type T = Translator['t'];

const INCOMING_TONE: Readonly<Record<IncomingStatus, PresentedStatus['tone']>> = { OFFERED: 'warning', ACKNOWLEDGED: 'info' };
export const incomingStatus = (t: T, s: IncomingStatus): PresentedStatus => ({ label: t(`em.team.status.${s}` as TranslationKey), tone: INCOMING_TONE[s] });
/** Backend readiness verdict, as text (never colour alone, never computed here). */
export const readinessStatus = (t: T, ready: boolean): PresentedStatus => ({ label: t(ready ? 'em.team.ready.yes' : 'em.team.ready.no'), tone: ready ? 'success' : 'neutral' });
const SPECIALIST_TONE: Readonly<Record<SpecialistStatus, PresentedStatus['tone']>> = { REQUESTED: 'warning', ASSIGNED: 'info', ACCEPTED: 'success', RESOLVED: 'neutral', CANCELLED: 'neutral' };
export const specialistStatus = (t: T, s: SpecialistStatus): PresentedStatus => ({ label: t(`em.team.specialist.status.${s}` as TranslationKey), tone: SPECIALIST_TONE[s] });
const REVIEW_TONE: Readonly<Record<ReviewAction, PresentedStatus['tone']>> = { REVIEWED: 'success', CLARIFICATION_REQUIRED: 'warning', DEFERRED: 'neutral' };
export const reviewStatus = (t: T, a: ReviewAction): PresentedStatus => ({ label: t(`em.team.review.action.${a}` as TranslationKey), tone: REVIEW_TONE[a] });
const RESULT_TONE: Readonly<Record<PreparationResult, PresentedStatus['tone']>> = { PASS: 'success', FAILED: 'error', UNAVAILABLE: 'warning' };
export const preparationResult = (t: T, r: PreparationResult | null): PresentedStatus =>
  r ? { label: t(`em.team.prep.result.${r}` as TranslationKey), tone: RESULT_TONE[r] } : { label: t('em.team.prep.pending'), tone: 'neutral' };

/** The minimized timeline publishes event types as strings; shown as returned (no interpretation). */
export const teamEventLabel = (t: T, eventType: string): string => t('em.team.event', { type: eventType });

// ---------------------------------------------------------------- incoming case commands

/** The case is a current offer the receiver may act on (acknowledged unless stated otherwise). */
const sendable = (c: IncomingCase): boolean => isVersion(c.version);

export type OfferCommand = 'acknowledge' | 'decline';
/** Acknowledge an OFFERED case; decline a current one. The server decides (e.g. held resources). */
export function offerCommands(p: Perms, c: IncomingCase): OfferCommand[] {
  if (!sendable(c) || !canOp(p, 'respondToEmergencyReceivingOffer')) return [];
  return c.status === 'OFFERED' ? ['acknowledge', 'decline'] : ['decline'];
}

/** Commands that act on an ACKNOWLEDGED case. */
const acknowledged = (c: IncomingCase): boolean => sendable(c) && c.status === 'ACKNOWLEDGED';

/** Alerts: the receipt (RECEIVE) is not the human acknowledgement; the acknowledgement follows the receipt. */
export function alertCommands(p: Perms, c: IncomingCase, a: ReceivingAlert): ('receive' | 'acknowledge')[] {
  if (!acknowledged(c) || !canOp(p, 'processEmergencyReceivingAlert')) return [];
  if (!a.receivedAt) return ['receive'];
  return a.acknowledgedAt ? [] : ['acknowledge'];
}

/** The human arrival observation is offered on an acknowledged case; it never depends on a position. */
export const arrivalOffered = (p: Perms, c: IncomingCase): boolean => acknowledged(c) && canOp(p, 'observeEmergencyReceivingArrival');

/** Readiness confirmation asks the BACKEND to evaluate the current team, room, preparations and specialists. */
export const readinessOffered = (p: Perms, c: IncomingCase): boolean => acknowledged(c) && !c.ready && canOp(p, 'confirmEmergencyReceivingReadiness');

/** Releasable resources from the returned case (what it holds) and the published extra code for rooms. */
export function releaseOptions(p: Perms, c: IncomingCase): ReleaseResource[] {
  if (!sendable(c)) return [];
  const out: ReleaseResource[] = [];
  if (c.teamAssignmentId && canRelease(p, 'TEAM')) out.push('TEAM');
  if (c.roomReservationId && canRelease(p, 'ROOM')) out.push('ROOM');
  if (c.teamAssignmentId && c.roomReservationId && canRelease(p, 'BOTH')) out.push('BOTH');
  return out;
}

export const teamAssignOffered = (p: Perms, c: IncomingCase): boolean => acknowledged(c) && canOp(p, 'assignEmergencyReceivingTeam');
export const ackAssignmentOffered = (p: Perms, c: IncomingCase): boolean => acknowledged(c) && !!c.teamAssignmentId && canOp(p, 'acknowledgeEmergencyReceivingAssignment');
export const roomReserveOffered = (p: Perms, c: IncomingCase): boolean => acknowledged(c) && canOp(p, 'reserveEmergencyReceivingRoom');

/** Specialist request commands for the returned request status (cancellation: pending or active requests only). */
export function specialistCommands(p: Perms, status: SpecialistStatus): ('assign' | 'cancel' | 'accept' | 'resolve')[] {
  const out: ('assign' | 'cancel' | 'accept' | 'resolve')[] = [];
  if ((status === 'REQUESTED' || status === 'ASSIGNED') && canOp(p, 'assignEmergencyReceivingSpecialist')) out.push('assign');
  if (CANCELLABLE_SPECIALIST_STATUSES.includes(status) && canOp(p, 'cancelEmergencyReceivingSpecialist')) out.push('cancel');
  // The server checks that the caller IS the assigned specialist ("the current PERSONAL specialist assignment").
  if (status === 'ASSIGNED' && canOp(p, 'respondToEmergencyReceivingSpecialist')) out.push('accept');
  if (status === 'ACCEPTED' && canOp(p, 'respondToEmergencyReceivingSpecialist')) out.push('resolve');
  return out;
}

/** Structured message acknowledgement: only messages addressed to the receiving side, once. */
export const canAcknowledgeMessage = (p: Perms, m: ReceivingMessage): boolean => m.audience === 'RECEIVING' && m.acknowledgedAt === null && canOp(p, 'acknowledgeEmergencyReceivingMessage');

// ---------------------------------------------------------------- handover review and acceptance

/** The linked mission phases after which responsibility was transferred (as returned). */
const TRANSFERRED_PHASES = ['TRANSFERRED', 'COMPLETED'] as const;
export const transferredPhase = (c: IncomingCase): boolean => !!c.mission && (TRANSFERRED_PHASES as readonly string[]).includes(c.mission.phase);

/** Review is offered for the EFFECTIVE (current) handover version while no clarification is pending. */
export const reviewOffered = (p: Perms, c: IncomingCase, e: HandoverEvidence): boolean =>
  acknowledged(c) && canOp(p, 'reviewEmergencyReceivingHandover') && !e.clarificationRequired && !transferredPhase(c) && e.version === c.version;

export type AcceptanceBlocker = 'permission' | 'transferred' | 'clarificationPending' | 'notReviewed' | 'reviewedOtherVersion' | 'staleCase';

/**
 * Why the acceptance is NOT offered for this returned state (empty = offered).
 * Acceptance needs BOTH codes (`canOp` evaluates the published ALL), the
 * CURRENT handover version with an effective REVIEWED review of exactly that
 * version and no pending clarification. The app re-reads and verifies again
 * immediately before sending; the server decides everything else (e.g. the
 * arrival and mission phase), and its refusal is shown as returned.
 */
export function acceptanceBlockers(p: Perms, c: IncomingCase, e: HandoverEvidence): AcceptanceBlocker[] {
  const out: AcceptanceBlocker[] = [];
  if (!canOp(p, 'acceptEmergencyReceivingHandover')) out.push('permission');
  if (transferredPhase(c)) out.push('transferred');
  if (e.version !== c.version || c.status !== 'ACKNOWLEDGED') out.push('staleCase');
  if (e.clarificationRequired) out.push('clarificationPending');
  if (!e.effectiveReview || e.effectiveReview.action !== 'REVIEWED') out.push('notReviewed');
  else if (e.effectiveReview.handoverVersion !== e.handoverVersion) out.push('reviewedOtherVersion');
  return out;
}
