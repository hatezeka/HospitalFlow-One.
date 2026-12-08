/**
 * Mission, transport and sender-handover presentation (P16.07-B): labels,
 * responsibilities and the commands a server-returned state may OFFER.
 * Nothing here changes a state on the client:
 *
 *  - GPS proximity never confirms arrival: arrival only through the explicit
 *    arrive operations, offered as a human act;
 *  - vehicle arrival is not handover, and handover submission is not
 *    responsibility transfer: responsibility moves only when the server
 *    returns `custody: TRANSFERRED` / `transferredAt`, after the receiving
 *    acceptance (an Emergency Team act);
 *  - pickup is the crew's custody, not clinical responsibility transfer;
 *  - transport completion is offered ONLY after the server-confirmed
 *    transfer with no open obligations ("after committed responsibility
 *    transfer and closed obligations");
 *  - mission completion is not vehicle recovery: renewed availability comes
 *    only from the P16.07-A recovery confirmation.
 * The status → command mapping is read from the operation summaries; the
 * server decides every transition. See docs/p16-07/AMBULANCE_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canOp, type Perms } from '../ops/ops-access';
import type { CrewRole } from './ambulance-access';
import {
  MAX_OPEN_SUPPORT_REQUESTS,
  TERMINAL_MISSION_STATUSES,
  type AmbulanceMission,
  type AmbulanceTransport,
  type CustodyState,
  type MissionStatus,
  type PrehospitalEvidence,
  type SenderHandover,
} from './mission-contracts';

type T = Translator['t'];

const STATUS_TONE: Readonly<Record<MissionStatus, PresentedStatus['tone']>> = {
  ASSIGNED: 'warning',
  ACCEPTED: 'info',
  EN_ROUTE_TO_SCENE: 'info',
  AT_SCENE: 'info',
  PATIENT_ENCOUNTER: 'info',
  PICKED_UP: 'info',
  TRANSPORTING: 'info',
  AT_HOSPITAL: 'info',
  HANDOVER_PENDING: 'warning',
  DECLINED: 'neutral',
  CANCELLED: 'neutral',
  NO_TRANSPORT: 'neutral',
  COMPLETED: 'success',
};
/** Mission status exactly as returned (text, never colour alone). */
export const missionStatus = (t: T, s: MissionStatus): PresentedStatus => ({ label: t(`em.mission.status.${s}` as TranslationKey), tone: STATUS_TONE[s] });
const CUSTODY_TONE: Readonly<Record<CustodyState, PresentedStatus['tone']>> = { NONE: 'neutral', ASSOCIATED: 'info', IN_AMBULANCE_CUSTODY: 'warning', TRANSFERRED: 'success' };
export const custodyStatus = (t: T, c: CustodyState): PresentedStatus => ({ label: t(`em.custody.${c}` as TranslationKey), tone: CUSTODY_TONE[c] });
export const isClosedMission = (s: MissionStatus): boolean => TERMINAL_MISSION_STATUSES.includes(s);

/** Statuses in which the vehicle is out on the mission (after departure, before closure). */
const DEPARTED: readonly MissionStatus[] = ['EN_ROUTE_TO_SCENE', 'AT_SCENE', 'PATIENT_ENCOUNTER', 'PICKED_UP', 'TRANSPORTING', 'AT_HOSPITAL', 'HANDOVER_PENDING'];
/** Statuses with an associated patient (encounter registered, not closed). */
const WITH_PATIENT: readonly MissionStatus[] = ['PATIENT_ENCOUNTER', 'PICKED_UP', 'TRANSPORTING', 'AT_HOSPITAL', 'HANDOVER_PENDING'];
export const isDeparted = (s: MissionStatus): boolean => DEPARTED.includes(s);
export const hasPatientStage = (s: MissionStatus): boolean => WITH_PATIENT.includes(s);

// ---------------------------------------------------------------- responsibilities

/**
 * Who holds what, ONLY from server facts. Each line is a separate fact; none
 * is derived from another (arrival ≠ handover ≠ transfer ≠ completion ≠
 * recovery).
 */
export type Responsibilities = {
  /** The vehicle and shift are held by this mission (allocation not ended). */
  readonly vehicleHeld: boolean;
  /** Patient custody as returned. */
  readonly custody: CustodyState;
  /** Clinical responsibility passed to the receiving team (server `transferredAt`). */
  readonly transferred: boolean;
  /** Human-confirmed destination arrival (server `destination.arrived`). */
  readonly arrived: boolean;
  /** Open support requests (server count). */
  readonly openSupportRequests: number;
};

export function responsibilities(tr: AmbulanceTransport): Responsibilities {
  return {
    vehicleHeld: !!tr.allocation && tr.allocation.endedAt === null,
    custody: tr.custody,
    transferred: tr.custody === 'TRANSFERRED' && tr.transferredAt !== null,
    arrived: !!tr.destination && tr.destination.arrived,
    openSupportRequests: tr.openSupportRequests,
  };
}

/** Responsibilities still open, listed (never hidden), e.g. before and after a cancellation. */
export type UnresolvedItem = 'openSupport' | 'patientInCustody' | 'patientAssociated' | 'vehicleHeld' | 'notTransferred';

export function unresolvedItems(tr: AmbulanceTransport): UnresolvedItem[] {
  const r = responsibilities(tr);
  const out: UnresolvedItem[] = [];
  if (r.openSupportRequests > 0) out.push('openSupport');
  if (r.custody === 'IN_AMBULANCE_CUSTODY') out.push('patientInCustody');
  if (r.custody === 'ASSOCIATED') out.push('patientAssociated');
  if (r.vehicleHeld) out.push('vehicleHeld');
  if ((r.custody === 'IN_AMBULANCE_CUSTODY' || r.custody === 'ASSOCIATED') && !r.transferred) out.push('notTransferred');
  return out;
}

/**
 * Completion is offered only after the SERVER-confirmed responsibility
 * transfer with no open support request, while the handover is pending.
 * Arrival, submission or a long wait never offer it.
 */
export const completionAllowed = (tr: AmbulanceTransport): boolean =>
  tr.status === 'HANDOVER_PENDING' && tr.custody === 'TRANSFERRED' && tr.transferredAt !== null && tr.openSupportRequests === 0 && tr.closedAt === null;

// ---------------------------------------------------------------- commands

export type MissionCommand =
  | 'accept'
  | 'decline'
  | 'reassign'
  | 'cancel'
  | 'depart'
  | 'arriveScene'
  | 'noTransport'
  | 'startTransport'
  | 'arriveDestination'
  | 'complete';

/** The caller is the clinician LEAD of the assigned crew (server membership rows only). */
export const isCrewLead = (role: CrewRole | null): boolean => role?.duty === 'CLINICIAN' && role.lead;

/**
 * Mission-level commands for the server-returned state.
 *  - accept / decline: ASSIGNED, crew LEAD of the assigned crew (server membership rows);
 *  - reassign: ASSIGNED ("before acceptance"); cancel: ASSIGNED / ACCEPTED (before departure)
 *    and, P16.08 (DSP:69 / FCM:50: the native lifecycle protects unresolved support), not while
 *    the transport read shows an open support request; dispatch owner (`ambulance.mission.assign`);
 *  - depart: ACCEPTED; arrive at scene: EN_ROUTE_TO_SCENE; start transport: PICKED_UP
 *    ("after the recorded pickup"); arrive at destination: TRANSPORTING with a selected,
 *    not yet arrived destination; any current crew member with the execute code;
 *  - no transport: AT_SCENE without a patient in custody (the no-patient outcome); crew LEAD
 *    only (P16.08, ATH:42 "Udhëheqësi në vendngjarje");
 *  - complete: only `completionAllowed` (server-confirmed transfer, no open obligation); crew
 *    LEAD only (P16.08, ATH:41 "Udhëheqësi, transferimi i kryer").
 */
export function missionCommands(p: Perms, m: AmbulanceMission, tr: AmbulanceTransport | null, role: CrewRole | null): MissionCommand[] {
  const out: MissionCommand[] = [];
  const crew = role !== null;
  const lead = isCrewLead(role);
  if (m.status === 'ASSIGNED' && lead) {
    if (canOp(p, 'acceptAmbulanceMission')) out.push('accept');
    if (canOp(p, 'declineAmbulanceMission')) out.push('decline');
  }
  if (m.status === 'ASSIGNED' && canOp(p, 'reassignAmbulanceMission')) out.push('reassign');
  if ((m.status === 'ASSIGNED' || m.status === 'ACCEPTED') && !cancelBlockedBySupport(tr) && canOp(p, 'cancelAmbulanceMission')) out.push('cancel');
  if (crew && m.status === 'ACCEPTED' && canOp(p, 'departOnAmbulanceMission')) out.push('depart');
  if (crew && m.status === 'EN_ROUTE_TO_SCENE' && canOp(p, 'arriveAtAmbulanceMissionScene')) out.push('arriveScene');
  if (lead && m.status === 'AT_SCENE' && tr && tr.custody === 'NONE' && canOp(p, 'endAmbulanceMissionWithoutTransport')) out.push('noTransport');
  if (crew && m.status === 'PICKED_UP' && canOp(p, 'startAmbulanceTransport')) out.push('startTransport');
  if (crew && m.status === 'TRANSPORTING' && tr?.destination && !tr.destination.arrived && canOp(p, 'arriveAtAmbulanceTransportDestination')) out.push('arriveDestination');
  if (lead && tr && completionAllowed(tr) && canOp(p, 'completeAmbulanceTransport')) out.push('complete');
  return out;
}

/**
 * P16.08 (DSP:69, FCM:50): the native cancellation protects unresolved support,
 * so an open support request the caller CAN see blocks the offer. Without a
 * transport read the offer stays and the server decides.
 */
export const cancelBlockedBySupport = (tr: AmbulanceTransport | null): boolean => !!tr && tr.closedAt === null && tr.openSupportRequests > 0;

/**
 * P16.08: lead-only commands a current crew member who is NOT the lead would
 * otherwise see in this state (shown as a localized notice, never offered).
 */
export function leadOnlyWithheld(p: Perms, m: AmbulanceMission, tr: AmbulanceTransport | null, role: CrewRole | null): MissionCommand[] {
  if (!role || isCrewLead(role)) return [];
  const lead: CrewRole = { duty: 'CLINICIAN', lead: true };
  const asLead = missionCommands(p, m, tr, lead);
  const own = missionCommands(p, m, tr, role);
  return asLead.filter((c) => !own.includes(c) && c !== 'accept' && c !== 'decline');
}

export type TransportCommand = 'selectDestination' | 'setEstimate' | 'prearrival' | 'requestSupport' | 'publishPosition' | 'recordScene';

/**
 * Transport and location commands of a current crew member, per server state.
 * P16.08: destination selection (ATH:30) and the pre-arrival / nearby
 * declaration (ATH:33) belong to the crew LEAD; the ETA, support, position and
 * scene stay with any current crew member.
 */
export function transportCommands(p: Perms, tr: AmbulanceTransport, role: CrewRole | null): TransportCommand[] {
  if (!role || tr.closedAt !== null) return [];
  const out: TransportCommand[] = [];
  const s = tr.status;
  const lead = isCrewLead(role);
  const beforeArrival = !tr.destination || !tr.destination.arrived;
  if (lead && (s === 'PATIENT_ENCOUNTER' || s === 'PICKED_UP' || s === 'TRANSPORTING') && beforeArrival && canOp(p, 'selectAmbulanceTransportDestination')) out.push('selectDestination');
  if (s === 'TRANSPORTING' && tr.destination && !tr.destination.arrived) {
    if (canOp(p, 'setAmbulanceTransportEstimate')) out.push('setEstimate');
    if (lead && canOp(p, 'submitAmbulanceTransportPrearrival')) out.push('prearrival');
  }
  if (s !== 'ASSIGNED' && tr.openSupportRequests < MAX_OPEN_SUPPORT_REQUESTS && canOp(p, 'requestAmbulanceMissionSupport')) out.push('requestSupport');
  if (isDeparted(s) && canOp(p, 'publishAmbulanceMissionPosition')) out.push('publishPosition');
  if ((s === 'EN_ROUTE_TO_SCENE' || s === 'AT_SCENE') && canOp(p, 'recordAmbulanceMissionScene')) out.push('recordScene');
  return out;
}

/** P16.08: lead-only transport commands (destination, pre-arrival) a non-lead crew member would otherwise see. */
export function transportLeadOnlyWithheld(p: Perms, tr: AmbulanceTransport, role: CrewRole | null): TransportCommand[] {
  if (!role || isCrewLead(role)) return [];
  const own = transportCommands(p, tr, role);
  return transportCommands(p, tr, { duty: 'CLINICIAN', lead: true }).filter((c) => !own.includes(c));
}

export type ClinicalCommand ='registerEncounter' | 'pickUp' | 'recordAssessment' | 'recordIntervention';

/**
 * Prehospital commands of a current CLINICIAN of the assigned crew (a driver
 * is never offered them; the server refuses them too). P16.08 (ATH:28
 * "Udhëheqësi i ekuipazhit"): the pickup is the crew LEAD's act.
 */
export function clinicalCommands(p: Perms, status: MissionStatus, hasEncounter: boolean, role: CrewRole | null): ClinicalCommand[] {
  if (role?.duty !== 'CLINICIAN') return [];
  const out: ClinicalCommand[] = [];
  if (status === 'AT_SCENE' && !hasEncounter && canOp(p, 'registerAmbulancePrehospitalEncounter')) out.push('registerEncounter');
  if (status === 'PATIENT_ENCOUNTER' && hasEncounter && role.lead && canOp(p, 'pickUpAmbulancePatient')) out.push('pickUp');
  if (hasEncounter && hasPatientStage(status)) {
    if (canOp(p, 'recordAmbulancePrehospitalAssessment')) out.push('recordAssessment');
    if (canOp(p, 'recordAmbulancePrehospitalIntervention')) out.push('recordIntervention');
  }
  return out;
}

// ---------------------------------------------------------------- sender handover

/** Sender-side handover stage, from the server read only. */
export type HandoverStage = 'none' | 'prepared' | 'submitted' | 'clarificationRequired' | 'transferred';

export function handoverStage(h: SenderHandover | null): HandoverStage {
  if (!h) return 'none';
  if (h.transferredAt) return 'transferred';
  if (!h.submittedAt) return 'prepared';
  return h.clarificationRequired ? 'clarificationRequired' : 'submitted';
}

export type HandoverCommand = 'prepare' | 'submit' | 'clarify';

/**
 * Sender commands (the clinician crew LEAD with `ambulance.handover.submit`;
 * P16.08, ATH:38–40 "Udhëheqësi"):
 *  - prepare: after the human-confirmed arrival, while nothing is submitted;
 *  - submit: the prepared record for THE CURRENT destination (exact handoverId and version);
 *  - clarify: only while the server says a clarification is required.
 */
export function handoverCommands(p: Perms, tr: AmbulanceTransport, h: SenderHandover | null, role: CrewRole | null): HandoverCommand[] {
  if (!isCrewLead(role) || tr.closedAt !== null) return [];
  const out: HandoverCommand[] = [];
  const arrived = !!tr.destination && tr.destination.arrived;
  const stage = handoverStage(h);
  if (arrived && (stage === 'none' || stage === 'prepared') && canOp(p, 'prepareAmbulanceTransportHandover')) out.push('prepare');
  if (arrived && stage === 'prepared' && h!.destinationSelectionId === tr.destination!.destinationSelectionId && canOp(p, 'submitAmbulanceTransportHandover')) out.push('submit');
  if (stage === 'clarificationRequired' && h!.receivingRevision && canOp(p, 'clarifyAmbulanceTransportHandover')) out.push('clarify');
  return out;
}

// ---------------------------------------------------------------- prehospital evidence

/**
 * Evidence correction targets: only effective rows can be superseded; a
 * correction is a NEW attributed row (`supersedesId`), never an overwrite.
 */
export const correctable = (rows: readonly PrehospitalEvidence[]): PrehospitalEvidence[] => rows.filter((r) => r.effective && !r.retracted);
