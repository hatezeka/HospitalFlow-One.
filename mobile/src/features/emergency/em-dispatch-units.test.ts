/**
 * P16.07-C pure units: dispatch projections (fail closed), perspectives from
 * codes only, command and closure rules, the incident location input, body
 * shapes, resumable paths, the operation inventory and the dynamic
 * em.dispatch.* keys. Synthetic identifiers (`5e700000-`) only.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { emEn } from '@/localization/resources/em.en';
import { emSq } from '@/localization/resources/em.sq';
import { workspaceById } from '@/navigation/workspace-catalog';
import { isResumablePath } from '@/navigation/route-targets';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';
import { EM, EM_CODES } from '@/test-utils/emergency-backend';

import type { AmbulanceTransport } from '../ambulance/mission-contracts';
import { canDispatchPerspective, DISPATCH_PERSPECTIVES, dispatchPerspectives, dispatchScreens, messageContexts } from '../emergency-dispatch/dispatch-access';
import { locationBody, REVALIDATED_ACTIONS, sameDispatchAction, type DispatchAction } from '../emergency-dispatch/dispatch-api';
import {
  CASE_OUTCOMES,
  CASE_PRIORITIES,
  CASE_STATE_FILTERS,
  CASE_STATUSES,
  CLASSIFICATION_ATTESTATIONS,
  DISPATCH_CANCEL_REASONS,
  DISPATCH_OPERATIONS,
  GRANT_STATUSES,
  LOCATION_SOURCES,
  MESSAGE_CONTEXTS,
  MESSAGE_KINDS,
  PATIENT_IDENTITIES,
  toAmbulanceSnapshot,
  toCase,
  toDispatchEvent,
  toDispatchMission,
  toIncidentLocation,
  toMessageSnapshot,
  toSharingRead,
  type DispatchCase,
  type DispatchMissionRow,
  type SharingRead,
} from '../emergency-dispatch/dispatch-contracts';
import {
  canAcknowledge,
  caseCommands,
  caseObligations,
  caseStatus,
  classificationState,
  closureOffered,
  dispatchEventLabel,
  dispatchMissionCommands,
  KNOWN_DISPATCH_EVENTS,
  parseIncidentLocation,
  priorityStatus,
  sharingCommands,
  type IncidentLocationDraft,
} from '../emergency-dispatch/dispatch-presentation';

/** Synthetic identifier from a short label (hex of its characters). */
const id = (n: string) => `5e700000-0000-4000-8000-${Buffer.from(n).toString('hex').padStart(12, '0').slice(-12)}`;
const AT = '2027-03-27T21:00:00.000Z';
const perms = (...codes: string[]) => parseEffectivePermissions(EM.h1, { permissions: codes });
const t = ((key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key)) as never;

const CASE: DispatchCase = {
  caseId: id('c1'),
  reference: 'CASE-U1',
  status: 'COORDINATING',
  priority: 'NORMAL',
  version: 3,
  classifierStaffId: id('d1'),
  classification: null,
  outcome: null,
  createdAt: AT as never,
  updatedAt: AT as never,
  closedAt: null,
};
const TRANSPORT: AmbulanceTransport = {
  missionId: id('m1'),
  status: 'TRANSPORTING',
  version: 7,
  closedAt: null,
  custody: 'IN_AMBULANCE_CUSTODY',
  transferredAt: null,
  openSupportRequests: 0,
  allocation: { vehicleId: id('v1'), shiftId: id('s1'), assignedAt: AT as never, endedAt: null },
  destination: { destinationSelectionId: id('ds1'), receivingHospitalId: id('rh1'), arrived: false, etaStatus: 'UNAVAILABLE', arrivalEstimate: null, estimateSource: null, estimatedAt: null, uncertaintySeconds: null },
};
const ROW: DispatchMissionRow = {
  missionId: id('m1'),
  version: 7,
  status: 'TRANSPORTING',
  linkedAt: AT as never,
  locationId: id('l1'),
  patientIdentity: 'UNKNOWN',
  destinationId: id('ds1'),
  grantId: null,
  openSupport: 0,
  activeAllocation: { vehicleId: id('v1'), shiftId: id('s1'), crewId: id('cr1') },
};

describe('projections fail closed (published shapes only)', () => {
  const raw = { ...CASE, classification: { revision: 1, attestation: 'HUMAN_ASSESSMENT_RECORDED', recordedAt: AT } };
  it('a case with every published field projects; any unknown enum, version or identifier is rejected', () => {
    expect(toCase(raw)).toMatchObject({ caseId: CASE.caseId, classification: { revision: 1 } });
    expect(toCase({ ...raw, status: 'TRIAGED' })).toBeNull();
    expect(toCase({ ...raw, priority: 'CRITICAL' })).toBeNull();
    expect(toCase({ ...raw, version: -1 })).toBeNull();
    expect(toCase({ ...raw, classifierStaffId: 'doctor-1' })).toBeNull();
    expect(toCase({ ...raw, classification: { revision: 1, attestation: 'SEVERE', recordedAt: AT } })).toBeNull();
    expect(toCase({ ...raw, outcome: 'TRANSPORTED' })).toBeNull();
  });

  it('mission rows, locations, events, messages, the snapshot and the grant read', () => {
    expect(toDispatchMission(ROW)).toEqual(ROW);
    expect(toDispatchMission({ ...ROW, patientIdentity: 'NAMED' })).toBeNull();
    expect(toDispatchMission({ ...ROW, openSupport: -1 })).toBeNull();
    const loc = { locationId: id('l1'), revision: 0, source: 'UNKNOWN', latitude: null, longitude: null, accuracyMeters: null, description: null, recordedAt: AT };
    expect(toIncidentLocation(loc)).toEqual(loc);
    expect(toIncidentLocation({ ...loc, accuracyMeters: 12.5 })).toBeNull();
    expect(toIncidentLocation({ ...loc, source: 'GPS' })).toBeNull();
    // eventType is an unconstrained published string: kept as returned.
    expect(toDispatchEvent({ eventId: id('e1'), eventType: 'emergency.future.event', resourceId: id('c1'), occurredAt: AT })).toMatchObject({ eventType: 'emergency.future.event' });
    const message = { messageId: id('x1'), origin: 'DISPATCH', audience: 'CREW', kind: 'STATUS_REQUESTED', recordedAt: AT, acknowledgedAt: null };
    expect(toMessageSnapshot({ items: [message] })).toEqual({ items: [message] });
    expect(toMessageSnapshot({ items: [{ ...message, kind: 'FREE_TEXT' }] })).toBeNull();
    expect(toAmbulanceSnapshot({ items: [{ vehicleId: id('v1'), vehicleCode: 'AMB-01', shiftId: id('s1'), crewId: id('cr1') }] })).not.toBeNull();
    expect(toAmbulanceSnapshot({ items: Array.from({ length: 101 }, () => ({ vehicleId: id('v1'), vehicleCode: 'AMB-01', shiftId: id('s1'), crewId: id('cr1') })) })).toBeNull();
    const grant = { caseId: id('c1'), missionId: id('m1'), destination: { destinationId: id('ds1'), receivingHospitalId: id('rh1') }, grant: { grantId: id('g1'), status: 'OFFERED', scope: 'EMERGENCY_COORDINATION_V1', version: 1, createdAt: AT, endedAt: null } };
    expect(toSharingRead(grant)).toEqual(grant);
    expect(toSharingRead({ ...grant, grant: { ...grant.grant, scope: 'FULL_RECORD' } })).toBeNull();
  });

  it('the enumerations are exactly the published ones', () => {
    expect(CASE_STATUSES).toEqual(['REPORTED', 'COORDINATING', 'CLOSED', 'CANCELLED']);
    expect(CASE_PRIORITIES).toEqual(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
    expect(CLASSIFICATION_ATTESTATIONS).toEqual(['UNKNOWN', 'HUMAN_ASSESSMENT_RECORDED']);
    expect(CASE_OUTCOMES).toEqual(['COORDINATION_FINISHED', 'REFERRED_EXTERNALLY', 'REPORT_WITHDRAWN']);
    expect(CASE_STATE_FILTERS).toEqual(['OPEN', 'ALL']);
    expect(LOCATION_SOURCES).toEqual(['UNKNOWN', 'REPORT', 'DISPATCH_VERIFICATION']);
    expect(PATIENT_IDENTITIES).toEqual(['UNKNOWN', 'TEMPORARY', 'VERIFIED']);
    expect(GRANT_STATUSES).toEqual(['OFFERED', 'ACKNOWLEDGED', 'REVOKED', 'SUPERSEDED', 'TRANSFERRED']);
    expect(MESSAGE_CONTEXTS).toEqual(['DISPATCH', 'CREW']);
    expect(MESSAGE_KINDS).toEqual(['CONTACT_REQUESTED', 'STATUS_REQUESTED', 'COORDINATION_UPDATE']);
    expect(DISPATCH_CANCEL_REASONS).toEqual(['DISPATCH_WITHDRAWN', 'RESOURCE_UNAVAILABLE']);
  });
});

describe('perspectives and screens come from codes only', () => {
  it('the dispatcher, supervisor and emergency doctor perspectives', () => {
    expect(dispatchPerspectives(perms(...EM_CODES.dispatcher))).toEqual([
      'caseReader',
      'intake',
      'coordinator',
      'locationVerifier',
      'missionDispatcher',
      'destinationCoordinator',
      'communicator',
      'supportCoordinator',
      'auditor',
    ]);
    expect(dispatchPerspectives(perms(...EM_CODES.dispatchSupervisor))).toEqual(['caseReader', 'closer', 'auditor']);
    expect(dispatchPerspectives(perms(...EM_CODES.emergencyDoctor))).toEqual(['caseReader', 'classifier']);
    // A role-like label is not a code: it grants nothing.
    for (const p of DISPATCH_PERSPECTIVES) expect(canDispatchPerspective(perms('EMERGENCY_DOCTOR', 'DISPATCHER', 'emergency.dispatcher'), p)).toBe(false);
  });

  it('operations needing both domains are not offered with one domain', () => {
    const emergencyOnly = perms(...EM_CODES.dispatcher.filter((c) => c.startsWith('emergency.')));
    expect(canDispatchPerspective(emergencyOnly, 'missionDispatcher')).toBe(false);
    expect(dispatchScreens(emergencyOnly).mission).toBe(false);
    expect(messageContexts(emergencyOnly)).toEqual([]);
    expect(dispatchScreens(perms(...EM_CODES.dispatcher))).toEqual({ cases: true, case: true, registerCase: true, locations: true, history: true, ambulances: true, mission: true, sharing: true, messages: true });
  });
});

describe('commands for a returned state', () => {
  const dispatcher = perms(...EM_CODES.dispatcher);
  const supervisor = perms(...EM_CODES.dispatchSupervisor);
  const doctor = perms(...EM_CODES.emergencyDoctor);

  it('case commands need an open case; the attestation needs a designation; nothing for closed cases', () => {
    expect(caseCommands(dispatcher, CASE)).toEqual(['coordinate', 'recordLocation', 'assign', 'link']);
    expect(caseCommands(doctor, CASE)).toEqual(['classify']);
    expect(caseCommands(doctor, { ...CASE, classifierStaffId: null })).toEqual([]);
    expect(classificationState(doctor, { ...CASE, classifierStaffId: null })).toBe('noDesignation');
    expect(classificationState(dispatcher, CASE)).toBe('notPermitted');
    expect(caseCommands(supervisor, CASE)).toEqual(['close']);
    for (const status of ['CLOSED', 'CANCELLED'] as const) expect(caseCommands(dispatcher, { ...CASE, status, closedAt: AT as never })).toEqual([]);
  });

  it('mission commands while the mission is open; none when closed', () => {
    expect(dispatchMissionCommands(dispatcher, CASE, TRANSPORT)).toEqual(['reassign', 'cancel', 'support']);
    expect(dispatchMissionCommands(dispatcher, CASE, { ...TRANSPORT, status: 'COMPLETED', closedAt: AT as never })).toEqual([]);
    expect(dispatchMissionCommands(supervisor, CASE, TRANSPORT)).toEqual([]);
  });

  it('sharing: offer only for the CURRENT destination without a live grant; revoke only a live grant', () => {
    const none: SharingRead = { caseId: CASE.caseId, missionId: TRANSPORT.missionId, destination: { destinationId: id('ds1'), receivingHospitalId: id('rh1') }, grant: null };
    expect(sharingCommands(dispatcher, CASE, TRANSPORT, none)).toEqual(['offer']);
    // The read names another destination than the mission's current one (diversion in between): nothing offered.
    expect(sharingCommands(dispatcher, CASE, TRANSPORT, { ...none, destination: { destinationId: id('ds2'), receivingHospitalId: id('rh2') } })).toEqual([]);
    const live: SharingRead = { ...none, grant: { grantId: id('g1'), status: 'ACKNOWLEDGED', scope: 'EMERGENCY_COORDINATION_V1', version: 2, createdAt: AT as never, endedAt: null } };
    expect(sharingCommands(dispatcher, CASE, TRANSPORT, live)).toEqual(['revoke']);
    for (const status of ['REVOKED', 'SUPERSEDED', 'TRANSFERRED'] as const) expect(sharingCommands(dispatcher, CASE, TRANSPORT, { ...live, grant: { ...live.grant!, status, endedAt: AT as never } })).toEqual(['offer']);
    expect(sharingCommands(dispatcher, CASE, TRANSPORT, { ...none, destination: null })).toEqual([]);
  });

  it('acknowledgement only by the unacknowledged audience', () => {
    const m = { messageId: id('x1'), origin: 'DISPATCH', audience: 'CREW', kind: 'STATUS_REQUESTED', recordedAt: AT, acknowledgedAt: null } as const;
    const crew = perms(...EM_CODES.missionCrew, 'emergency.communication');
    expect(canAcknowledge(crew, 'CREW', m as never)).toBe(true);
    expect(canAcknowledge(dispatcher, 'DISPATCH', m as never)).toBe(false);
    expect(canAcknowledge(crew, 'CREW', { ...m, acknowledgedAt: AT } as never)).toBe(false);
  });

  it('closure obligations come from the returned rows; closure only on a complete, obligation-free read', () => {
    expect(caseObligations([ROW])).toEqual([{ missionId: ROW.missionId, items: ['missionOpen', 'allocationHeld'] }]);
    const done: DispatchMissionRow = { ...ROW, status: 'COMPLETED', activeAllocation: null };
    expect(caseObligations([done])).toEqual([]);
    expect(caseObligations([{ ...done, openSupport: 1 }])).toEqual([{ missionId: ROW.missionId, items: ['supportOpen'] }]);
    expect(closureOffered(supervisor, CASE, { complete: true, rows: [done] })).toBe(true);
    expect(closureOffered(supervisor, CASE, { complete: true, rows: [] })).toBe(true);
    expect(closureOffered(supervisor, CASE, { complete: false, rows: [done] })).toBe(false);
    expect(closureOffered(supervisor, CASE, { complete: true, rows: [ROW] })).toBe(false);
    expect(closureOffered(dispatcher, CASE, { complete: true, rows: [done] })).toBe(false);
  });
});

describe('labels: text, not colour; priority is not a severity', () => {
  it('statuses are text with a tone; priority tones are always neutral', () => {
    expect(caseStatus(t, 'REPORTED').label).toBe('em.dispatch.case.status.REPORTED');
    for (const p of CASE_PRIORITIES) expect(priorityStatus(t, p).tone).toBe('neutral');
    expect(dispatchEventLabel(t, 'emergency.case.registered')).toBe('em.dispatch.event.emergency.case.registered');
    expect(dispatchEventLabel(t, 'emergency.future.event')).toBe('em.dispatch.event.other:{"type":"emergency.future.event"}');
  });

  it('every dynamic em.dispatch.* key exists in both languages', () => {
    const keys = [
      ...CASE_STATUSES.map((s) => `em.dispatch.case.status.${s}`),
      ...CASE_PRIORITIES.map((s) => `em.dispatch.priority.${s}`),
      ...CASE_OUTCOMES.flatMap((s) => [`em.dispatch.outcome.${s}`, `em.dispatch.outcome.${s}.hint`]),
      ...CLASSIFICATION_ATTESTATIONS.flatMap((s) => [`em.dispatch.attestation.${s}`, `em.dispatch.attestation.${s}.hint`]),
      ...CASE_STATE_FILTERS.map((s) => `em.dispatch.cases.state.${s}`),
      ...LOCATION_SOURCES.map((s) => `em.dispatch.location.source.${s}`),
      ...PATIENT_IDENTITIES.map((s) => `em.dispatch.identity.${s}`),
      ...GRANT_STATUSES.map((s) => `em.dispatch.grant.status.${s}`),
      ...MESSAGE_CONTEXTS.map((s) => `em.dispatch.side.${s}`),
      ...MESSAGE_KINDS.map((s) => `em.dispatch.message.kind.${s}`),
      ...KNOWN_DISPATCH_EVENTS.map((s) => `em.dispatch.event.${s}`),
      ...DISPATCH_PERSPECTIVES.map((s) => `em.dispatch.perspective.${s}`),
      ...['missionOpen', 'supportOpen', 'allocationHeld'].map((s) => `em.dispatch.obligation.${s}`),
      ...['classify', 'assign', 'link', 'reassign', 'cancel', 'close', 'offer', 'revoke'].flatMap((k) => [`em.dispatch.cmd.${k}.title`, `em.dispatch.cmd.${k}.body`]),
      ...DISPATCH_CANCEL_REASONS.map((s) => `em.mission.reason.${s}`),
    ];
    for (const k of keys) {
      expect({ k, sq: k in emSq }).toEqual({ k, sq: true });
      expect({ k, en: k in emEn }).toEqual({ k, en: true });
    }
  });
});

describe('incident location input and request bodies', () => {
  const draft = (d: Partial<IncidentLocationDraft>): IncidentLocationDraft => ({ source: null, latitude: '', longitude: '', accuracy: '', description: '', ...d });

  it('no source is pre-selected; only the three published variants parse', () => {
    expect(parseIncidentLocation(draft({}))).toBeNull();
    expect(parseIncidentLocation(draft({ latitude: '10', longitude: '20' }))).toBeNull();
    expect(parseIncidentLocation(draft({ source: 'UNKNOWN' }))).toEqual({ source: 'UNKNOWN' });
    expect(parseIncidentLocation(draft({ source: 'UNKNOWN', description: 'x' }))).toBeNull();
    expect(parseIncidentLocation(draft({ source: 'REPORT', description: ' Synthetic street ' }))).toEqual({ source: 'REPORT', description: 'Synthetic street' });
    expect(parseIncidentLocation(draft({ source: 'REPORT', description: 'x', accuracy: '5' }))).toBeNull();
    expect(parseIncidentLocation(draft({ source: 'DISPATCH_VERIFICATION', latitude: '10.5', longitude: '-20.25', accuracy: '30' }))).toEqual({
      source: 'DISPATCH_VERIFICATION',
      latitude: 10.5,
      longitude: -20.25,
      accuracyMeters: 30,
      description: null,
    });
    expect(parseIncidentLocation(draft({ source: 'REPORT', latitude: '10.5' }))).toBeNull();
    expect(parseIncidentLocation(draft({ source: 'REPORT', latitude: '91', longitude: '0' }))).toBeNull();
    expect(parseIncidentLocation(draft({ source: 'REPORT', latitude: '1', longitude: '1', accuracy: '12.5' }))).toBeNull();
    expect(parseIncidentLocation(draft({ source: 'REPORT', latitude: '1', longitude: '1', accuracy: '0' }))).toBeNull();
    expect(parseIncidentLocation(draft({ source: 'REPORT', latitude: '1', longitude: '1', accuracy: '100001' }))).toBeNull();
  });

  it('optional location fields are omitted, never sent as null', () => {
    expect(locationBody(4, { source: 'UNKNOWN' })).toEqual({ version: 4, source: 'UNKNOWN' });
    expect(locationBody(4, { source: 'REPORT', latitude: 1, longitude: 2, accuracyMeters: null, description: null })).toEqual({ version: 4, source: 'REPORT', latitude: 1, longitude: 2 });
    expect(locationBody(4, { source: 'REPORT', description: 'x' })).toEqual({ version: 4, source: 'REPORT', description: 'x' });
  });

  it('consequential acts are re-read first; the same payload reuses its key, another payload never', () => {
    expect([...REVALIDATED_ACTIONS].sort()).toEqual(['assign', 'classify', 'close', 'link', 'offer', 'reassign', 'revoke', 'cancel'].sort());
    const a: DispatchAction = { kind: 'close', caseId: CASE.caseId, version: 3, outcome: 'COORDINATION_FINISHED' };
    expect(sameDispatchAction(a, { ...a })).toBe(true);
    expect(sameDispatchAction(a, { ...a, outcome: 'REFERRED_EXTERNALLY' })).toBe(false);
  });
});

describe('workspace inventory and navigation', () => {
  it('the 25 operations are exactly the dispatch workspace', () => {
    const ops = Object.values(DISPATCH_OPERATIONS);
    expect([...ops].sort()).toEqual([...workspaceById('dispatch').operations].sort());
    for (const op of ops) expect(OPERATIONS[op].path.startsWith('/api/v1/hospitals/emergency-dispatch')).toBe(true);
  });

  it('only fixed dispatch screens are resumable', () => {
    for (const p of ['/dispatch', '/dispatch/cases', '/dispatch/cases/register', '/dispatch/ambulances']) expect(isResumablePath(p)).toBe(true);
    for (const p of [`/dispatch/cases/${id('c1')}`, `/dispatch/cases/${id('c1')}/missions/${id('m1')}/sharing`, '/dispatch/cases?state=ALL', '/dispatch/other']) expect(isResumablePath(p)).toBe(false);
  });
});
