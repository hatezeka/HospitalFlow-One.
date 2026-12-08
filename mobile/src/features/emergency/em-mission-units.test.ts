/**
 * P16.07-B pure units: mission projections (fail closed), presentation and
 * command rules, responsibilities, location and ETA helpers, the trajectory
 * window, crew input parsing, resumable paths and the dynamic em.* keys.
 * Synthetic identifiers (`5e700000-`) and synthetic coordinates only.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { emSq } from '@/localization/resources/em.sq';
import { isResumablePath } from '@/navigation/route-targets';

import { missionCrewRole, missionScreens, type CrewRole } from '../ambulance/ambulance-access';
import { staleHandoverFailure } from '../ambulance/mission-api';
import {
  CANCEL_REASONS,
  CLARIFICATION_ANSWERS,
  CUSTODY_STATES,
  DECLINE_REASONS,
  EVIDENCE_KINDS,
  MISSION_EVENT_TYPES,
  MISSION_REASONS,
  MISSION_STATUSES,
  PREARRIVAL_KINDS,
  SCENE_SOURCES,
  SUPPORT_KINDS,
  TRANSPORT_EVENT_TYPES,
  toEvidence,
  toHandoverRead,
  toMission,
  toPositionRead,
  toSceneRead,
  toTransport,
  type AmbulanceMission,
  type AmbulanceTransport,
  type PrehospitalEvidence,
  type SenderHandover,
} from '../ambulance/mission-contracts';
import {
  cancelBlockedBySupport,
  clinicalCommands,
  completionAllowed,
  correctable,
  handoverCommands,
  handoverStage,
  leadOnlyWithheld,
  missionCommands,
  responsibilities,
  transportCommands,
  transportLeadOnlyWithheld,
  unresolvedItems,
} from '../ambulance/mission-presentation';
import { EM_CODES } from '@/test-utils/emergency-backend';
import {
  accuracyMetres,
  coordinateText,
  etaView,
  parseEtaDraft,
  parseMinutesAgo,
  parseObservation,
  parseSceneDraft,
  positionState,
  receiptDelaySeconds,
  trajectoryWindow,
} from './em-location';

const H = '5e700000-0000-4000-8000-0000000000a1';
const U = (n: number) => `5e700000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = '2027-03-27T22:00:00.000Z' as Instant;
const LATER = '2027-03-27T22:05:00.000Z' as Instant;
const perms = (...codes: readonly string[]) => parseEffectivePermissions(H, { permissions: [...codes] });
const CREW = perms(...EM_CODES.missionCrew);
const DRIVER_P = perms(...EM_CODES.missionDriver);
const DISPATCH = perms(...EM_CODES.missionDispatcher);
const LEAD: CrewRole = { duty: 'CLINICIAN', lead: true };
const CLINICIAN: CrewRole = { duty: 'CLINICIAN', lead: false };
const DRIVER: CrewRole = { duty: 'DRIVER' };

const mission = (over: Partial<AmbulanceMission> = {}): AmbulanceMission => ({
  missionId: U(1),
  reference: 'MSN-1',
  status: 'ASSIGNED',
  reason: null,
  version: 3,
  createdAt: AT,
  updatedAt: AT,
  closedAt: null,
  assignment: { assignmentId: U(2), vehicleId: U(3), shiftId: U(4), crewId: U(5), assignedAt: AT },
  ...over,
});
const transport = (over: Partial<AmbulanceTransport> = {}): AmbulanceTransport => ({
  missionId: U(1),
  status: 'ASSIGNED',
  version: 3,
  closedAt: null,
  custody: 'NONE',
  transferredAt: null,
  openSupportRequests: 0,
  allocation: { vehicleId: U(3), shiftId: U(4), assignedAt: AT, endedAt: null },
  destination: null,
  ...over,
});
const destination = (over: Partial<NonNullable<AmbulanceTransport['destination']>> = {}): NonNullable<AmbulanceTransport['destination']> => ({
  destinationSelectionId: U(6),
  receivingHospitalId: U(7),
  arrived: false,
  etaStatus: 'UNAVAILABLE',
  arrivalEstimate: null,
  estimateSource: null,
  estimatedAt: null,
  uncertaintySeconds: null,
  ...over,
});
const handover = (over: Partial<SenderHandover> = {}): SenderHandover => ({
  handoverId: U(8),
  destinationSelectionId: U(6),
  preparedAt: AT,
  submittedAt: null,
  transferredAt: null,
  clarificationRequired: false,
  receivingRevision: null,
  ...over,
});

describe('mission projections fail closed', () => {
  it('a mission keeps only published fields; unknown status, reason or reference is rejected', () => {
    const raw = { ...mission(), extra: true };
    expect(toMission(raw)).toEqual(mission());
    expect(toMission({ ...raw, status: 'DISPATCHED' })).toBeNull();
    expect(toMission({ ...raw, reason: 'WEATHER' })).toBeNull();
    expect(toMission({ ...raw, reference: 'msn 1' })).toBeNull();
    expect(toMission({ ...raw, assignment: { ...mission().assignment, crewId: 'x' } })).toBeNull();
    expect(toMission({ ...raw, assignment: null })).toEqual(mission({ assignment: null }));
  });

  it('transport: custody, open support count (max 4), allocation and destination are validated', () => {
    const t = transport({ destination: destination({ etaStatus: 'CURRENT', arrivalEstimate: LATER, estimateSource: 'CREW_ESTIMATE', estimatedAt: AT, uncertaintySeconds: 300 }) });
    expect(toTransport(t)).toEqual(t);
    expect(toTransport({ ...t, custody: 'HOSPITAL' })).toBeNull();
    expect(toTransport({ ...t, openSupportRequests: 5 })).toBeNull();
    expect(toTransport({ ...t, destination: { ...t.destination, estimateSource: 'GPS' } })).toBeNull();
    expect(toTransport({ ...t, destination: { ...t.destination, etaStatus: 'GUARANTEED' } })).toBeNull();
    expect(toTransport({ ...t, destination: { ...t.destination, uncertaintySeconds: 1.5 } })).toBeNull();
  });

  it('scene, position, evidence and handover reject out-of-range or unpublished values', () => {
    const scene = { locationId: U(9), latitude: 10, longitude: 20, accuracyMeters: 5, address: null, source: 'CREW_REPORT', recordedAt: AT };
    expect(toSceneRead({ missionId: U(1), scene })).toEqual({ missionId: U(1), scene });
    expect(toSceneRead({ missionId: U(1), scene: { ...scene, latitude: 91 } })).toBeNull();
    expect(toSceneRead({ missionId: U(1), scene: { ...scene, source: 'GEOFENCE' } })).toBeNull();
    const position = { observationId: U(10), latitude: 1, longitude: 2, accuracyMeters: 3, measuredAt: AT, receivedAt: LATER, source: 'CREW_DEVICE', stale: false };
    expect(toPositionRead({ missionId: U(1), position })).toEqual({ missionId: U(1), position });
    expect(toPositionRead({ missionId: U(1), position: { ...position, accuracyMeters: 0 } })).toBeNull();
    expect(toPositionRead({ missionId: U(1), position: { ...position, stale: 'no' } })).toBeNull();
    expect(toPositionRead({ missionId: U(1), position: null })).toEqual({ missionId: U(1), position: null });
    const ev = { evidenceId: U(11), encounterId: U(12), authorStaffId: U(13), kind: 'ASSESSMENT', occurredAt: AT, recordedAt: LATER, supersedesId: null, retracted: false, effective: true };
    expect(toEvidence(ev)).toEqual(ev);
    expect(toEvidence({ ...ev, kind: 'DIAGNOSIS' })).toBeNull();
    expect(toEvidence({ ...ev, note: 'free text' })).toEqual(ev);
    const h = handover({ submittedAt: LATER, receivingRevision: { handoverVersion: 1, incomingVersion: 0 } });
    expect(toHandoverRead({ missionId: U(1), handover: h })).toEqual({ missionId: U(1), handover: h });
    expect(toHandoverRead({ missionId: U(1), handover: { ...h, receivingRevision: { handoverVersion: 0, incomingVersion: 0 } } })).toBeNull();
  });
});

describe('mission screens and crew role (server context, never role names)', () => {
  it('screens follow the operation codes', () => {
    expect(missionScreens(DISPATCH)).toMatchObject({ missions: true, mission: true, createMission: true, transport: true, patient: false, handover: false });
    expect(missionScreens(CREW)).toMatchObject({ missions: true, mission: true, createMission: false, location: true, patient: true, handover: true });
    expect(missionScreens(DRIVER_P)).toMatchObject({ patient: false, handover: false, location: true });
    expect(Object.values(missionScreens(perms('ambulance.fleet.read'))).some(Boolean)).toBe(false);
  });

  it('the role exists only for a current member of the mission crew', () => {
    const own = { staffId: U(20), staffCode: 'CLN-01', eligibleDriver: false, eligibleClinician: true, operationalRoles: ['PARAMEDIC' as const], currentCrewId: U(5), currentShiftId: U(4) };
    const member = { crewId: U(5), membershipId: U(21), staffId: U(20), staffCode: 'CLN-01', duty: 'CLINICIAN' as const, lead: true, eligible: true, joinedAt: AT, endedAt: null };
    expect(missionCrewRole(own, [member], U(5))).toEqual(LEAD);
    expect(missionCrewRole(own, [member], U(99))).toBeNull();
    expect(missionCrewRole({ ...own, currentCrewId: null }, [member], U(5))).toBeNull();
    expect(missionCrewRole(null, [member], U(5))).toBeNull();
  });
});

describe('mission command rules per server state', () => {
  it('accept / decline only for the crew LEAD while ASSIGNED; reassign / cancel for the dispatch owner', () => {
    expect(missionCommands(CREW, mission(), transport(), LEAD)).toEqual(['accept', 'decline']);
    expect(missionCommands(CREW, mission(), transport(), CLINICIAN)).toEqual([]);
    expect(missionCommands(DRIVER_P, mission(), transport(), DRIVER)).toEqual([]);
    expect(missionCommands(CREW, mission(), transport(), null)).toEqual([]);
    expect(missionCommands(DISPATCH, mission(), null, null)).toEqual(['reassign', 'cancel']);
    expect(missionCommands(DISPATCH, mission({ status: 'ACCEPTED' }), null, null)).toEqual(['cancel']);
    expect(missionCommands(DISPATCH, mission({ status: 'EN_ROUTE_TO_SCENE' }), null, null)).toEqual([]);
  });

  // P16.08 (ATH:42 no-transport "Udhëheqësi në vendngjarje"; DSP:69 / FCM:50 cancellation protects unresolved support).
  it('P16.08: no-transport is the lead’s act; an open support request withholds the standalone cancellation', () => {
    const atScene = transport({ status: 'AT_SCENE' });
    expect(missionCommands(CREW, mission({ status: 'AT_SCENE' }), atScene, CLINICIAN)).toEqual([]);
    expect(leadOnlyWithheld(CREW, mission({ status: 'AT_SCENE' }), atScene, CLINICIAN)).toEqual(['noTransport']);
    // Start transport, arrival and departure stay with any crew member (not over-restricted).
    expect(missionCommands(CREW, mission({ status: 'PICKED_UP' }), transport({ status: 'PICKED_UP', custody: 'IN_AMBULANCE_CUSTODY' }), CLINICIAN)).toEqual(['startTransport']);
    expect(missionCommands(CREW, mission({ status: 'ACCEPTED' }), transport({ status: 'ACCEPTED' }), CLINICIAN)).toEqual(['depart']);
    const withSupport = transport({ status: 'ACCEPTED', openSupportRequests: 1 });
    expect(cancelBlockedBySupport(withSupport)).toBe(true);
    expect(cancelBlockedBySupport(null)).toBe(false);
    expect(missionCommands(DISPATCH, mission({ status: 'ACCEPTED' }), withSupport, null)).toEqual([]);
    expect(missionCommands(DISPATCH, mission({ status: 'ACCEPTED' }), transport({ status: 'ACCEPTED' }), null)).toEqual(['cancel']);
  });

  it('crew steps follow the lifecycle; nothing is offered on a closed mission', () => {
    expect(missionCommands(DRIVER_P, mission({ status: 'ACCEPTED' }), transport(), DRIVER)).toEqual(['depart']);
    expect(missionCommands(DRIVER_P, mission({ status: 'EN_ROUTE_TO_SCENE' }), transport(), DRIVER)).toEqual(['arriveScene']);
    // No-transport needs `ambulance.mission.complete` (a driver code set does not hold it).
    expect(missionCommands(DRIVER_P, mission({ status: 'AT_SCENE' }), transport({ status: 'AT_SCENE' }), DRIVER)).toEqual([]);
    expect(missionCommands(CREW, mission({ status: 'AT_SCENE' }), transport({ status: 'AT_SCENE' }), LEAD)).toEqual(['noTransport']);
    expect(missionCommands(CREW, mission({ status: 'AT_SCENE' }), transport({ status: 'AT_SCENE', custody: 'ASSOCIATED' }), LEAD)).toEqual([]);
    expect(missionCommands(DRIVER_P, mission({ status: 'PICKED_UP' }), transport({ status: 'PICKED_UP', custody: 'IN_AMBULANCE_CUSTODY' }), DRIVER)).toEqual(['startTransport']);
    const moving = transport({ status: 'TRANSPORTING', custody: 'IN_AMBULANCE_CUSTODY', destination: destination() });
    expect(missionCommands(DRIVER_P, mission({ status: 'TRANSPORTING' }), moving, DRIVER)).toEqual(['arriveDestination']);
    // Without a destination, arrival is not offered (a position never substitutes it).
    expect(missionCommands(DRIVER_P, mission({ status: 'TRANSPORTING' }), { ...moving, destination: null }, DRIVER)).toEqual([]);
    for (const status of ['DECLINED', 'CANCELLED', 'NO_TRANSPORT', 'COMPLETED'] as const) {
      expect(missionCommands(CREW, mission({ status, closedAt: LATER }), transport({ status, closedAt: LATER }), LEAD)).toEqual([]);
      expect(transportCommands(CREW, transport({ status, closedAt: LATER }), LEAD)).toEqual([]);
    }
  });

  it('completion only after the server-confirmed transfer, with no open support request', () => {
    const pending = transport({ status: 'HANDOVER_PENDING', custody: 'IN_AMBULANCE_CUSTODY', destination: destination({ arrived: true }) });
    expect(completionAllowed(pending)).toBe(false);
    const transferred = { ...pending, custody: 'TRANSFERRED' as const, transferredAt: LATER };
    expect(completionAllowed(transferred)).toBe(true);
    expect(completionAllowed({ ...transferred, openSupportRequests: 1 })).toBe(false);
    expect(completionAllowed({ ...transferred, transferredAt: null })).toBe(false);
    expect(completionAllowed({ ...transferred, status: 'AT_HOSPITAL' })).toBe(false);
    expect(missionCommands(DRIVER_P, mission({ status: 'HANDOVER_PENDING' }), transferred, DRIVER)).toEqual([]);
    // P16.08 reconciliation replacement of `missionCommands(CREW, …HANDOVER_PENDING…, transferred, CLINICIAN)).toEqual(['complete'])`:
    // ATH:41 (POST …/complete) "Udhëheqësi, transferimi i kryer dhe detyrimet e mbyllura" — the crew LEAD only.
    expect(missionCommands(CREW, mission({ status: 'HANDOVER_PENDING' }), transferred, LEAD)).toEqual(['complete']);
    expect(missionCommands(CREW, mission({ status: 'HANDOVER_PENDING' }), transferred, CLINICIAN)).toEqual([]);
    expect(leadOnlyWithheld(CREW, mission({ status: 'HANDOVER_PENDING' }), transferred, CLINICIAN)).toEqual(['complete']);
    expect(leadOnlyWithheld(CREW, mission({ status: 'HANDOVER_PENDING' }), transferred, LEAD)).toEqual([]);
  });

  it('transport commands: destination before arrival; ETA / pre-arrival only while transporting; support up to 4', () => {
    expect(transportCommands(CREW, transport({ status: 'PATIENT_ENCOUNTER', custody: 'ASSOCIATED' }), LEAD)).toEqual(expect.arrayContaining(['selectDestination', 'requestSupport', 'publishPosition']));
    const moving = transport({ status: 'TRANSPORTING', destination: destination() });
    // P16.08 reconciliation replacement of `transportCommands(CREW, moving, DRIVER)).toEqual(['selectDestination', 'setEstimate', 'prearrival', 'requestSupport', 'publishPosition'])`:
    // ATH:30 (destination) and ATH:33 (prearrival) "Udhëheqësi"; the ETA, support and position stay with the crew.
    expect(transportCommands(CREW, moving, LEAD)).toEqual(['selectDestination', 'setEstimate', 'prearrival', 'requestSupport', 'publishPosition']);
    expect(transportCommands(CREW, moving, DRIVER)).toEqual(['setEstimate', 'requestSupport', 'publishPosition']);
    expect(transportCommands(CREW, moving, CLINICIAN)).toEqual(['setEstimate', 'requestSupport', 'publishPosition']);
    expect(transportLeadOnlyWithheld(CREW, moving, DRIVER)).toEqual(['selectDestination', 'prearrival']);
    expect(transportLeadOnlyWithheld(CREW, moving, LEAD)).toEqual([]);
    expect(transportLeadOnlyWithheld(CREW, moving, null)).toEqual([]);
    const arrived = transport({ status: 'AT_HOSPITAL', destination: destination({ arrived: true }) });
    expect(transportCommands(CREW, arrived, DRIVER)).not.toContain('selectDestination');
    expect(transportCommands(CREW, arrived, DRIVER)).not.toContain('setEstimate');
    expect(transportCommands(CREW, { ...moving, openSupportRequests: 4 }, DRIVER)).not.toContain('requestSupport');
    expect(transportCommands(CREW, transport({ status: 'ACCEPTED' }), DRIVER)).not.toContain('publishPosition');
    expect(transportCommands(CREW, transport({ status: 'EN_ROUTE_TO_SCENE' }), DRIVER)).toContain('recordScene');
    expect(transportCommands(CREW, moving, null)).toEqual([]);
  });

  it('clinical commands only for a clinician of the crew', () => {
    expect(clinicalCommands(CREW, 'AT_SCENE', false, CLINICIAN)).toEqual(['registerEncounter']);
    expect(clinicalCommands(CREW, 'AT_SCENE', false, DRIVER)).toEqual([]);
    // P16.08 reconciliation replacement of `clinicalCommands(CREW, 'PATIENT_ENCOUNTER', true, CLINICIAN)).toEqual(['pickUp', …])`:
    // ATH:28 (POST …/pickup) "Udhëheqësi i ekuipazhit" — the pickup is the LEAD's; evidence stays with every clinician.
    expect(clinicalCommands(CREW, 'PATIENT_ENCOUNTER', true, LEAD)).toEqual(['pickUp', 'recordAssessment', 'recordIntervention']);
    expect(clinicalCommands(CREW, 'PATIENT_ENCOUNTER', true, CLINICIAN)).toEqual(['recordAssessment', 'recordIntervention']);
    expect(clinicalCommands(CREW, 'TRANSPORTING', true, LEAD)).toEqual(['recordAssessment', 'recordIntervention']);
    expect(clinicalCommands(CREW, 'COMPLETED', true, LEAD)).toEqual([]);
  });

  it('handover stages and commands follow the server record', () => {
    const arrived = transport({ status: 'AT_HOSPITAL', custody: 'IN_AMBULANCE_CUSTODY', destination: destination({ arrived: true }) });
    expect(handoverStage(null)).toBe('none');
    // P16.08 reconciliation replacement of the `…, CLINICIAN)` handover offers below (prepare / submit / clarify for any
    // clinician): ATH:38–40 "Udhëheqësi" — the same offers for the crew LEAD, and nothing for a non-lead clinician.
    expect(handoverCommands(CREW, arrived, null, LEAD)).toEqual(['prepare']);
    expect(handoverCommands(CREW, arrived, null, CLINICIAN)).toEqual([]);
    expect(handoverCommands(CREW, arrived, null, DRIVER)).toEqual([]);
    expect(handoverCommands(CREW, { ...arrived, destination: destination() }, null, LEAD)).toEqual([]);
    const prepared = handover();
    expect(handoverStage(prepared)).toBe('prepared');
    expect(handoverCommands(CREW, arrived, prepared, LEAD)).toEqual(['prepare', 'submit']);
    expect(handoverCommands(CREW, arrived, prepared, CLINICIAN)).toEqual([]);
    // A prepared record for an earlier destination is never offered for submission.
    expect(handoverCommands(CREW, arrived, handover({ destinationSelectionId: U(99) }), LEAD)).toEqual(['prepare']);
    const submitted = handover({ submittedAt: LATER, receivingRevision: { handoverVersion: 1, incomingVersion: 0 } });
    expect(handoverStage(submitted)).toBe('submitted');
    expect(handoverCommands(CREW, { ...arrived, status: 'HANDOVER_PENDING' }, submitted, LEAD)).toEqual([]);
    const clarify = { ...submitted, clarificationRequired: true };
    expect(handoverStage(clarify)).toBe('clarificationRequired');
    expect(handoverCommands(CREW, { ...arrived, status: 'HANDOVER_PENDING' }, clarify, LEAD)).toEqual(['clarify']);
    expect(handoverCommands(CREW, { ...arrived, status: 'HANDOVER_PENDING' }, clarify, CLINICIAN)).toEqual([]);
    expect(handoverStage({ ...submitted, transferredAt: LATER })).toBe('transferred');
  });

  it('a locally detected stale handover is a version conflict with a known outcome (refresh, never resubmit)', () => {
    const f = staleHandoverFailure();
    expect(f).toMatchObject({ ok: false, outcomeUnknown: false, error: { code: 'EXPECTED_VERSION_CONFLICT' } });
  });
});

describe('responsibilities and unresolved items are separate server facts', () => {
  it('arrival, custody, transfer, allocation and support are never derived from one another', () => {
    const arrived = transport({ status: 'AT_HOSPITAL', custody: 'IN_AMBULANCE_CUSTODY', destination: destination({ arrived: true }) });
    expect(responsibilities(arrived)).toEqual({ vehicleHeld: true, custody: 'IN_AMBULANCE_CUSTODY', transferred: false, arrived: true, openSupportRequests: 0 });
    expect(unresolvedItems(arrived)).toEqual(['patientInCustody', 'vehicleHeld', 'notTransferred']);
    // A transferredAt without TRANSFERRED custody is not a transfer.
    expect(responsibilities({ ...arrived, transferredAt: LATER }).transferred).toBe(false);
    const cancelled = transport({ status: 'CANCELLED', closedAt: LATER, openSupportRequests: 2, allocation: { vehicleId: U(3), shiftId: U(4), assignedAt: AT, endedAt: LATER } });
    expect(unresolvedItems(cancelled)).toEqual(['openSupport']);
    expect(unresolvedItems(transport({ status: 'NO_TRANSPORT', closedAt: LATER, allocation: { vehicleId: U(3), shiftId: U(4), assignedAt: AT, endedAt: LATER } }))).toEqual([]);
  });

  it('evidence correction targets are the effective, non-retracted rows only', () => {
    const row = (n: number, over: Partial<PrehospitalEvidence>): PrehospitalEvidence => ({
      evidenceId: U(n),
      encounterId: U(50),
      authorStaffId: U(51),
      kind: 'ASSESSMENT',
      occurredAt: AT,
      recordedAt: AT,
      supersedesId: null,
      retracted: false,
      effective: true,
      ...over,
    });
    const rows = [row(1, { effective: false }), row(2, { supersedesId: U(1) }), row(3, { retracted: true, supersedesId: U(9) })];
    expect(correctable(rows).map((r) => r.evidenceId)).toEqual([U(2)]);
  });
});

describe('location and ETA semantics', () => {
  const p = { latitude: 41.12345678, longitude: 19.5, accuracyMeters: 12.4, measuredAt: AT, receivedAt: LATER, stale: false };
  it('missing / current / stale come from the server flag only', () => {
    expect(positionState(null)).toEqual({ kind: 'missing' });
    expect(positionState(p).kind).toBe('current');
    expect(positionState({ ...p, stale: true }).kind).toBe('stale');
  });
  it('coordinates, accuracy (not a distance) and receipt delay', () => {
    expect(coordinateText(p.latitude, p.longitude)).toBe('41.12346, 19.50000');
    expect(accuracyMetres(12.4)).toBe(12);
    expect(accuracyMetres(0.2)).toBe(1);
    expect(receiptDelaySeconds(AT, LATER)).toBe(300);
    // Receipt "before" measurement (clock skew) is shown as not determinable, never corrected.
    expect(receiptDelaySeconds(LATER, AT)).toBeNull();
  });
  it('the trajectory window is an exact UTC interval ending at the anchor', () => {
    // P16.08 reconciliation replacement of `trajectoryWindow(AT, 0, 15)).toEqual({ from: '2027-03-27T21:45:00.000Z', to: AT })`:
    // ATH:50 "Trajektorja përdor `[from, to)`" — `to` is exclusive, so the anchored window ends 1 ms after the anchor
    // (still exactly the chosen span) and includes the anchor measurement itself.
    expect(trajectoryWindow(AT, 0, 15)).toEqual({ from: '2027-03-27T21:45:00.001Z', to: '2027-03-27T22:00:00.001Z' });
    const w = trajectoryWindow(AT, 0, 240);
    expect(Date.parse(w.to) - Date.parse(w.from)).toBe(240 * 60_000);
    expect(Date.parse(AT) >= Date.parse(w.from) && Date.parse(AT) < Date.parse(w.to)).toBe(true);
    expect(trajectoryWindow(null, Date.parse('2027-03-27T22:00:42.500Z'), 60)).toEqual({ from: '2027-03-27T21:00:00.000Z', to: '2027-03-27T22:00:00.000Z' });
  });
  it('crew input follows the published ranges; scene needs coordinates or an address', () => {
    expect(parseObservation({ latitude: '41.1', longitude: '19.8', accuracy: '10' })).toEqual({ latitude: 41.1, longitude: 19.8, accuracyMeters: 10 });
    expect(parseObservation({ latitude: '91', longitude: '19.8', accuracy: '10' })).toBeNull();
    expect(parseObservation({ latitude: '41', longitude: '19', accuracy: '0' })).toBeNull();
    expect(parseObservation({ latitude: '41', longitude: '19', accuracy: '10001' })).toBeNull();
    expect(parseSceneDraft({ latitude: '', longitude: '', accuracy: '', address: 'Synthetic street 1' })).toEqual({ latitude: null, longitude: null, accuracyMeters: null, address: 'Synthetic street 1' });
    expect(parseSceneDraft({ latitude: '', longitude: '', accuracy: '5', address: 'Synthetic street 1' })).toBeNull();
    expect(parseSceneDraft({ latitude: '', longitude: '', accuracy: '', address: '' })).toBeNull();
    expect(parseSceneDraft({ latitude: '41', longitude: '', accuracy: '', address: '' })).toBeNull();
    expect(parseSceneDraft({ latitude: '41', longitude: '19', accuracy: '', address: '' })).toEqual({ latitude: 41, longitude: 19, accuracyMeters: null, address: null });
  });
  it('the ETA is unavailable unless every estimate fact is present; uncertainty null is "not reported", never zero', () => {
    expect(etaView(null)).toEqual({ kind: 'unavailable' });
    const f = { etaStatus: 'CURRENT' as const, arrivalEstimate: LATER, estimateSource: 'CREW_ESTIMATE' as const, estimatedAt: AT, uncertaintySeconds: null };
    expect(etaView(f)).toEqual({ kind: 'current', arrivalEstimate: LATER, source: 'CREW_ESTIMATE', estimatedAt: AT, uncertaintyMinutes: null });
    expect(etaView({ ...f, uncertaintySeconds: 61 })).toMatchObject({ uncertaintyMinutes: 2 });
    expect(etaView({ ...f, etaStatus: 'STALE' }).kind).toBe('stale');
    expect(etaView({ ...f, etaStatus: 'UNAVAILABLE' }).kind).toBe('unavailable');
    expect(etaView({ ...f, estimatedAt: null }).kind).toBe('unavailable');
    expect(parseEtaDraft('15', '')).toEqual({ minutes: 15, uncertaintySeconds: null });
    expect(parseEtaDraft('15', '5')).toEqual({ minutes: 15, uncertaintySeconds: 300 });
    expect(parseEtaDraft('0', '')).toBeNull();
    expect(parseEtaDraft('1441', '')).toBeNull();
    expect(parseMinutesAgo('10', Date.parse(AT))).toBe('2027-03-27T21:50:00.000Z');
    expect(parseMinutesAgo('721', Date.parse(AT))).toBeNull();
    expect(parseMinutesAgo('-1', Date.parse(AT))).toBeNull();
  });
});

describe('P16.07-B navigation and localization', () => {
  it('resumes only the fixed mission list and creation screens', () => {
    expect(isResumablePath('/ambulance/missions')).toBe(true);
    expect(isResumablePath('/ambulance/missions/create')).toBe(true);
    for (const sub of ['', '/location', '/transport', '/patient', '/handover']) expect(isResumablePath(`/ambulance/missions/${U(1)}${sub}`)).toBe(false);
    expect(isResumablePath('/ambulance/missions?current=true')).toBe(false);
  });

  it('every dynamic key built from a published enum exists', () => {
    const keys = new Set(Object.keys(emSq));
    const dynamic = [
      ...MISSION_STATUSES.map((x) => `em.mission.status.${x}`),
      ...[...MISSION_REASONS, ...DECLINE_REASONS, ...CANCEL_REASONS].map((x) => `em.mission.reason.${x}`),
      ...CUSTODY_STATES.map((x) => `em.custody.${x}`),
      ...MISSION_EVENT_TYPES.map((x) => `em.event.${x}`),
      ...TRANSPORT_EVENT_TYPES.map((x) => `em.tevent.${x}`),
      ...SCENE_SOURCES.map((x) => `em.scene.source.${x}`),
      ...SUPPORT_KINDS.map((x) => `em.support.kind.${x}`),
      ...PREARRIVAL_KINDS.map((x) => `em.cmd.prearrival.${x}`),
      ...EVIDENCE_KINDS.map((x) => `em.evidence.kind.${x}`),
      ...CLARIFICATION_ANSWERS.map((x) => `em.handover.answer.${x}`),
      ...['none', 'prepared', 'submitted', 'clarificationRequired', 'transferred'].map((x) => `em.handover.stage.${x}`),
      ...['openSupport', 'patientInCustody', 'patientAssociated', 'vehicleHeld', 'notTransferred'].map((x) => `em.unresolved.${x}`),
      ...['true', 'false', 'ALL'].map((x) => `em.missions.current.${x}`),
      ...['new', 'correct', 'retract'].flatMap((x) => [`em.evidence.mode.${x}`, `em.cmd.recordEvidence.${x}`]),
      'em.position.source.CREW_DEVICE',
      'em.eta.source.CREW_ESTIMATE',
      ...['accept', 'decline', 'reassign', 'cancel', 'depart', 'arriveScene', 'noTransport', 'startTransport', 'arriveDestination', 'complete'].flatMap((c) => [`em.cmd.${c}`, `em.cmd.${c}.title`, `em.cmd.${c}.body`]),
      ...['createMission', 'pickUp', 'registerEncounter', 'submitHandover', 'clarifyHandover'].flatMap((c) => [`em.cmd.${c}`, `em.cmd.${c}.title`, `em.cmd.${c}.body`]),
    ];
    expect(dynamic.filter((k) => !keys.has(k))).toEqual([]);
  });
});
