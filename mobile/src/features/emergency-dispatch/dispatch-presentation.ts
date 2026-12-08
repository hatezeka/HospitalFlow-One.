/**
 * Emergency Dispatch presentation (P16.07-C): labels, the commands a
 * server-returned state may OFFER, closure obligations and the incident
 * location input. Nothing here changes a state on the client.
 *
 *  - Operational priority is a dispatcher setting. The classification is a
 *    HUMAN attestation recorded only by the designated emergency doctor:
 *    this module never derives, suggests or pre-selects a clinical value
 *    (no triage, no severity, no treatment suggestion).
 *  - The available-ambulance snapshot is shown as returned; readiness is
 *    never inferred from it (the server re-checks eligibility on assignment).
 *  - Transport completion is not case closure: closure is a separate act by
 *    a separate authority, offered only when the backend-returned linked
 *    missions show no open obligation (and the server still decides).
 *  - Cancellation and reassignment are offered while a mission is open; the
 *    native lifecycle decides and a refusal is shown as returned.
 * See docs/p16-07/EMERGENCY_DISPATCH_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { isClosedMission } from '../ambulance/mission-presentation';
import type { AmbulanceTransport } from '../ambulance/mission-contracts';
import { isVersion } from '../care/contract-guards';
import { canOp, type Perms } from '../ops/ops-access';
import type { IncidentLocationInput } from './dispatch-api';
import {
  ACTIVE_GRANT_STATUSES,
  INCIDENT_ACCURACY_MAX,
  isIncidentDescription,
  OPEN_CASE_STATUSES,
  type CasePriority,
  type CaseStatus,
  type DispatchCase,
  type DispatchMessage,
  type DispatchMissionRow,
  type GrantStatus,
  type LocationDetailSource,
  type MessageContext,
  type SharingRead,
} from './dispatch-contracts';

type T = Translator['t'];

const CASE_TONE: Readonly<Record<CaseStatus, PresentedStatus['tone']>> = { REPORTED: 'warning', COORDINATING: 'info', CLOSED: 'success', CANCELLED: 'neutral' };
/** Case status exactly as returned (text, never colour alone). */
export const caseStatus = (t: T, s: CaseStatus): PresentedStatus => ({ label: t(`em.dispatch.case.status.${s}` as TranslationKey), tone: CASE_TONE[s] });
/** Operational priority: a dispatcher setting, labelled as such; neutral tones only (it is not a severity). */
export const priorityStatus = (t: T, p: CasePriority): PresentedStatus => ({ label: t('em.dispatch.priority.badge', { priority: t(`em.dispatch.priority.${p}` as TranslationKey) }), tone: 'neutral' });
const GRANT_TONE: Readonly<Record<GrantStatus, PresentedStatus['tone']>> = { OFFERED: 'warning', ACKNOWLEDGED: 'info', REVOKED: 'neutral', SUPERSEDED: 'neutral', TRANSFERRED: 'success' };
export const grantStatus = (t: T, s: GrantStatus): PresentedStatus => ({ label: t(`em.dispatch.grant.status.${s}` as TranslationKey), tone: GRANT_TONE[s] });

export const isOpenCase = (c: DispatchCase): boolean => OPEN_CASE_STATUSES.includes(c.status) && c.closedAt === null;
export const isActiveGrant = (s: GrantStatus): boolean => ACTIVE_GRANT_STATUSES.includes(s);

/** Event types this app has a text for; any other published string is shown as returned. */
export const KNOWN_DISPATCH_EVENTS = [
  'emergency.case.registered',
  'emergency.case.coordinated',
  'emergency.classification.recorded',
  'emergency.location.recorded',
  'emergency.mission.assigned',
  'emergency.mission.linked',
  'emergency.mission.reassigned',
  'emergency.mission.cancelled',
  'emergency.support.requested',
  'emergency.support.resolved',
  'emergency.sharing.offered',
  'emergency.sharing.revoked',
  'emergency.sharing.superseded',
  'emergency.message.sent',
  'emergency.message.acknowledged',
  'emergency.case.closed',
] as const;
export function dispatchEventLabel(t: T, eventType: string): string {
  return (KNOWN_DISPATCH_EVENTS as readonly string[]).includes(eventType) ? t(`em.dispatch.event.${eventType}` as TranslationKey) : t('em.dispatch.event.other', { type: eventType });
}

// ---------------------------------------------------------------- case commands

export type CaseCommand = 'coordinate' | 'classify' | 'recordLocation' | 'assign' | 'link' | 'close';

/**
 * Case commands for the returned state: each needs its operation, an open
 * case and a sendable version. The attestation additionally needs a
 * designated classifier (the server checks that the caller IS that person).
 */
export function caseCommands(p: Perms, c: DispatchCase): CaseCommand[] {
  if (!isOpenCase(c) || !isVersion(c.version)) return [];
  const out: CaseCommand[] = [];
  if (canOp(p, 'coordinateEmergencyDispatchCase')) out.push('coordinate');
  if (canOp(p, 'recordEmergencyDispatchClassification') && c.classifierStaffId !== null) out.push('classify');
  if (canOp(p, 'recordEmergencyDispatchLocation')) out.push('recordLocation');
  if (canOp(p, 'assignEmergencyDispatchMission') && canOp(p, 'listEmergencyDispatchAmbulances')) out.push('assign');
  if (canOp(p, 'linkEmergencyDispatchMission') && canOp(p, 'listAmbulanceMissions')) out.push('link');
  if (canOp(p, 'closeEmergencyDispatchCase')) out.push('close');
  return out;
}

/** Why the attestation is or is not offered (designation is server state; never guessed). */
export function classificationState(p: Perms, c: DispatchCase): 'notPermitted' | 'closed' | 'noDesignation' | 'designated' {
  if (!canOp(p, 'recordEmergencyDispatchClassification')) return 'notPermitted';
  if (!isOpenCase(c)) return 'closed';
  return c.classifierStaffId === null ? 'noDesignation' : 'designated';
}

// ---------------------------------------------------------------- mission commands

export type DispatchMissionCommand = 'reassign' | 'cancel' | 'support';

/**
 * Mission commands while the mission is open (the native lifecycle decides; a refusal is shown).
 * P16.08 (DSP:69 "mbron … mbështetjen e pazgjidhur", DSP:107): cancellation is not offered while
 * the server read shows an open support request; that request is shown as the blocking obligation.
 */
export function dispatchMissionCommands(p: Perms, c: DispatchCase, m: AmbulanceTransport): DispatchMissionCommand[] {
  if (!isOpenCase(c) || !isVersion(c.version) || isClosedMission(m.status) || m.closedAt !== null) return [];
  const out: DispatchMissionCommand[] = [];
  if (canOp(p, 'reassignEmergencyDispatchMission') && canOp(p, 'listEmergencyDispatchAmbulances')) out.push('reassign');
  if (canOp(p, 'cancelEmergencyDispatchMission') && !dispatchCancelBlocked(m)) out.push('cancel');
  if (canOp(p, 'coordinateEmergencyDispatchSupport')) out.push('support');
  return out;
}

/** P16.08 (DSP:69): unresolved support on the open mission blocks the native cancellation. */
export const dispatchCancelBlocked = (m: AmbulanceTransport): boolean => m.closedAt === null && m.openSupportRequests > 0;

/** P16.08: the cancellation the caller could otherwise ask for is withheld because of open support (shown as the blocker). */
export const dispatchCancelBlockedNotice = (p: Perms, c: DispatchCase, m: AmbulanceTransport): boolean =>
  isOpenCase(c) && isVersion(c.version) && !isClosedMission(m.status) && canOp(p, 'cancelEmergencyDispatchMission') && dispatchCancelBlocked(m);

export type SharingCommand = 'offer' | 'revoke';

/**
 * Sharing commands for the CURRENT destination: offer a grant when there is
 * a destination and no grant that has not ended; revoke exactly the current
 * grant while it has not ended.
 */
export function sharingCommands(p: Perms, c: DispatchCase, m: AmbulanceTransport, s: SharingRead): SharingCommand[] {
  if (!isOpenCase(c) || !isVersion(c.version)) return [];
  const out: SharingCommand[] = [];
  const active = s.grant !== null && isActiveGrant(s.grant.status) && s.grant.endedAt === null;
  if (canOp(p, 'offerEmergencyDispatchSharing') && !isClosedMission(m.status) && s.destination !== null && m.destination?.destinationSelectionId === s.destination.destinationId && !active) out.push('offer');
  if (canOp(p, 'revokeEmergencyDispatchSharing') && active && isVersion(s.grant!.version)) out.push('revoke');
  return out;
}

/** A message may be acknowledged by its audience while it is unacknowledged. */
export const canAcknowledge = (p: Perms, context: MessageContext, m: DispatchMessage): boolean =>
  canOp(p, 'acknowledgeEmergencyDispatchMessage') && m.audience === context && m.acknowledgedAt === null;

// ---------------------------------------------------------------- closure obligations

export type CaseObligation = 'missionOpen' | 'supportOpen' | 'allocationHeld';
export type MissionObligations = { readonly missionId: string; readonly items: readonly CaseObligation[] };

/** Obligations of the linked missions exactly as the backend rows return them. */
export function caseObligations(rows: readonly DispatchMissionRow[]): MissionObligations[] {
  return rows
    .map((m) => ({
      missionId: m.missionId,
      items: [isClosedMission(m.status) ? null : ('missionOpen' as const), m.openSupport > 0 ? ('supportOpen' as const) : null, m.activeAllocation ? ('allocationHeld' as const) : null].filter(
        (x): x is CaseObligation => x !== null,
      ),
    }))
    .filter((x) => x.items.length > 0);
}

/**
 * Closure is offered only when the COMPLETE list of linked missions was read
 * (not truncated) and it shows no open obligation. The server still decides
 * and refuses with a conflict otherwise; transport completion never closes
 * the case by itself.
 */
export function closureOffered(p: Perms, c: DispatchCase, linked: { readonly complete: boolean; readonly rows: readonly DispatchMissionRow[] }): boolean {
  return caseCommands(p, c).includes('close') && linked.complete && caseObligations(linked.rows).length === 0;
}

// ---------------------------------------------------------------- incident location input

export type IncidentLocationDraft = {
  readonly source: 'UNKNOWN' | LocationDetailSource | null;
  readonly latitude: string;
  readonly longitude: string;
  readonly accuracy: string;
  readonly description: string;
};

const COORD = /^-?\d{1,3}(?:\.\d{1,7})?$/;

/**
 * The three published body variants, or null: `UNKNOWN` alone; a report or a
 * dispatch verification with a coordinate pair (optional integer accuracy
 * 1..100 000 m and optional description); or one with a description only.
 * No source is pre-selected.
 */
export function parseIncidentLocation(d: IncidentLocationDraft): IncidentLocationInput | null {
  if (d.source === null) return null;
  const description = d.description.trim();
  const hasCoords = d.latitude.trim() !== '' || d.longitude.trim() !== '';
  if (d.source === 'UNKNOWN') return !hasCoords && d.accuracy.trim() === '' && description === '' ? { source: 'UNKNOWN' } : null;
  if (description !== '' && !isIncidentDescription(description)) return null;
  if (!hasCoords) {
    if (d.accuracy.trim() !== '' || description === '') return null;
    return { source: d.source, description };
  }
  if (!COORD.test(d.latitude.trim()) || !COORD.test(d.longitude.trim())) return null;
  const latitude = Number(d.latitude.trim());
  const longitude = Number(d.longitude.trim());
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  let accuracyMeters: number | null = null;
  if (d.accuracy.trim() !== '') {
    if (!/^\d{1,6}$/.test(d.accuracy.trim())) return null;
    accuracyMeters = Number(d.accuracy.trim());
    if (accuracyMeters < 1 || accuracyMeters > INCIDENT_ACCURACY_MAX) return null;
  }
  return { source: d.source, latitude, longitude, accuracyMeters, description: description === '' ? null : description };
}
