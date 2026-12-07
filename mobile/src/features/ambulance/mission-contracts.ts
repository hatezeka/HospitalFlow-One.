/**
 * Runtime validation and projection of the 37 P16.07-B Ambulance mission
 * operations (missions, transport, scene and position, prehospital
 * encounter and evidence, sender handover, support requests) of the pinned
 * INT-01 OpenAPI (backend commit ea0aa30c, SHA-256 6fdc76ba…8805; digest:
 * docs/p16-07/CONTRACT_DIGEST.md).
 *
 * Every projection accepts exactly the published shape (required fields,
 * enums, uuid / instant / version formats, numeric bounds) and drops
 * unknown fields. Nothing here derives a lifecycle fact: status, custody,
 * ETA status, position freshness (`stale`), arrival and responsibility
 * transfer are the server's values, shown as returned.
 *
 * Version semantics (open question #1 of P16.07-A, resolved for B from the
 * schemas; see docs/p16-07/HANDOVER_AND_RESPONSIBILITY.md):
 *  - every mission / transport command body `version` is the MISSION record
 *    version: the only versioned record under `/missions/{missionId}` is the
 *    mission (`getAmbulanceMission.version`), and the transport projection
 *    (`getAmbulanceTransport.version`) is its operational view; neither the
 *    scene, the encounter, the evidence rows nor the sender handover carry
 *    a version of their own;
 *  - the handover clarification is the only command with other versions:
 *    `handoverVersion` / `incomingVersion`, exactly the pair of the current
 *    `receivingRevision`.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';
import { isAmbulanceCode } from './ambulance-contracts';

// ---------------------------------------------------------------- published value sets

/** `status` of a mission and of its transport projection. */
export const MISSION_STATUSES = [
  'ASSIGNED',
  'ACCEPTED',
  'EN_ROUTE_TO_SCENE',
  'AT_SCENE',
  'PATIENT_ENCOUNTER',
  'PICKED_UP',
  'TRANSPORTING',
  'AT_HOSPITAL',
  'HANDOVER_PENDING',
  'DECLINED',
  'CANCELLED',
  'NO_TRANSPORT',
  'COMPLETED',
] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];
/** Statuses after which a mission is closed (each carries `closedAt`). */
export const TERMINAL_MISSION_STATUSES: readonly MissionStatus[] = ['DECLINED', 'CANCELLED', 'NO_TRANSPORT', 'COMPLETED'];
export const MISSION_REASONS = ['CREW_UNAVAILABLE', 'RESOURCE_UNAVAILABLE', 'DISPATCH_WITHDRAWN', 'NO_PATIENT_ASSUMED'] as const;
export type MissionReason = (typeof MISSION_REASONS)[number];
/** `reason` of declineAmbulanceMission. */
export const DECLINE_REASONS = ['CREW_UNAVAILABLE', 'RESOURCE_UNAVAILABLE'] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];
/** `reason` of cancelAmbulanceMission. */
export const CANCEL_REASONS = ['DISPATCH_WITHDRAWN', 'RESOURCE_UNAVAILABLE'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
/** `current` filter of listAmbulanceMissions (published as the strings `true` / `false`). */
export const MISSION_CURRENT_FILTERS = ['true', 'false'] as const;
export type MissionCurrentFilter = (typeof MISSION_CURRENT_FILTERS)[number];
/** `custody` of the transport projection. */
export const CUSTODY_STATES = ['NONE', 'ASSOCIATED', 'IN_AMBULANCE_CUSTODY', 'TRANSFERRED'] as const;
export type CustodyState = (typeof CUSTODY_STATES)[number];
/** `etaStatus` of the selected destination. */
export const ETA_STATUSES = ['CURRENT', 'STALE', 'UNAVAILABLE'] as const;
export type EtaStatus = (typeof ETA_STATUSES)[number];
/** `estimateSource` (the only published source). */
export const ESTIMATE_SOURCES = ['CREW_ESTIMATE'] as const;
export type EstimateSource = (typeof ESTIMATE_SOURCES)[number];
/** `source` of a scene read. */
export const SCENE_SOURCES = ['DISPATCH_REPORT', 'CREW_REPORT', 'CREW_CONFIRMED'] as const;
export type SceneSource = (typeof SCENE_SOURCES)[number];
/** `source` a crew may record (recordAmbulanceMissionScene). */
export const SCENE_RECORD_SOURCES = ['CREW_REPORT', 'CREW_CONFIRMED'] as const;
export type SceneRecordSource = (typeof SCENE_RECORD_SOURCES)[number];
/** `source` of a position observation (the only published source). */
export const POSITION_SOURCES = ['CREW_DEVICE'] as const;
export type PositionSource = (typeof POSITION_SOURCES)[number];
export const SUPPORT_KINDS = ['AMBULANCE', 'CLINICAL_PERSONNEL', 'EQUIPMENT', 'RECEIVING_COORDINATION'] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number];
/** Published bound of `openSupportRequests`. */
export const MAX_OPEN_SUPPORT_REQUESTS = 4;
export const PREARRIVAL_KINDS = ['PRE_ARRIVAL', 'NEARBY'] as const;
export type PrearrivalKind = (typeof PREARRIVAL_KINDS)[number];
export const EVIDENCE_KINDS = ['ASSESSMENT', 'INTERVENTION'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];
export const CLARIFICATION_ANSWERS = ['EVIDENCE_REVIEWED', 'UNABLE_TO_CLARIFY'] as const;
export type ClarificationAnswer = (typeof CLARIFICATION_ANSWERS)[number];
/** `eventType` of listAmbulanceMissionHistory ("initial mission events"). */
export const MISSION_EVENT_TYPES = [
  'ambulance.fleet.vehicle_registered',
  'ambulance.fleet.vehicle_retired',
  'ambulance.vehicle.availability',
  'ambulance.vehicle.readiness_confirmed',
  'ambulance.mission.assigned',
  'ambulance.mission.accepted',
  'ambulance.mission.declined',
  'ambulance.mission.en_route_to_scene',
  'ambulance.mission.cancelled',
] as const;
export type MissionEventType = (typeof MISSION_EVENT_TYPES)[number];
/** `eventType` of listAmbulanceTransportEvents ("minimized transport timeline"). */
export const TRANSPORT_EVENT_TYPES = [
  'ambulance.mission.at_scene',
  'ambulance.mission.patient_encounter',
  'ambulance.mission.picked_up',
  'ambulance.mission.transporting',
  'ambulance.mission.at_hospital',
  'ambulance.mission.handover_pending',
  'ambulance.mission.no_transport',
  'ambulance.mission.completed',
  'ambulance.destination.selected',
  'ambulance.transport.eta_updated',
  'ambulance.transport.pre_arrival',
  'ambulance.transport.nearby',
  'ambulance.support.requested',
  'ambulance.support.withdrawn',
  'ambulance.handover.prepared',
  'ambulance.handover.submitted',
  'emergency.handover.clarified',
  'emergency.responsibility.transferred',
] as const;
export type TransportEventType = (typeof TRANSPORT_EVENT_TYPES)[number];

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
export const isMissionStatus = oneOf(MISSION_STATUSES);
const isMissionReason = oneOf(MISSION_REASONS);
const isCustody = oneOf(CUSTODY_STATES);
const isEtaStatus = oneOf(ETA_STATUSES);
const isSceneSource = oneOf(SCENE_SOURCES);
const isEvidenceKind = oneOf(EVIDENCE_KINDS);
const isAnswer = oneOf(CLARIFICATION_ANSWERS);
const isMissionEventType = oneOf(MISSION_EVENT_TYPES);
const isTransportEventType = oneOf(TRANSPORT_EVENT_TYPES);

// ---------------------------------------------------------------- numeric and text rules (published bounds)

export const isLatitude = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
export const isLongitude = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;
/** GPS accuracy: exclusive minimum 0, maximum 10 000 m. A measurement uncertainty, never a distance. */
export const isAccuracy = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 10000;
/** ETA uncertainty: integer seconds 0..86 400. */
export const isUncertaintySeconds = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 86400;
/** Scene address rule of recordAmbulanceMissionScene: 1..200, no leading / trailing space, no control characters. */
export const isSceneAddress = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 200 && /^(?!\s)(?!.*\p{Cc}).*\S$/u.test(v);
/** Mission reference: the published code pattern `^[A-Z0-9][A-Z0-9_-]{0,31}$`. */
export const isMissionReference = isAmbulanceCode;
const isReadAddress = (v: unknown): v is string | null => v === null || (typeof v === 'string' && v.length >= 1 && v.length <= 200);
const nullableOr =
  <T,>(guard: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || guard(v);
const isHandoverVersion = (v: unknown): v is number => isVersion(v) && v >= 1;
const isCount = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

// ---------------------------------------------------------------- records

export type MissionAssignment = {
  readonly assignmentId: string;
  readonly vehicleId: string;
  readonly shiftId: string;
  readonly crewId: string;
  readonly assignedAt: Instant;
};
export type AmbulanceMission = {
  readonly missionId: string;
  readonly reference: string;
  readonly status: MissionStatus;
  readonly reason: MissionReason | null;
  readonly version: number;
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
  readonly closedAt: Instant | null;
  readonly assignment: MissionAssignment | null;
};
export type TransportDestination = {
  readonly destinationSelectionId: string;
  readonly receivingHospitalId: string;
  /** Human-confirmed arrival (arriveAtAmbulanceTransportDestination). Never derived from a position. */
  readonly arrived: boolean;
  readonly etaStatus: EtaStatus;
  readonly arrivalEstimate: Instant | null;
  readonly estimateSource: EstimateSource | null;
  readonly estimatedAt: Instant | null;
  readonly uncertaintySeconds: number | null;
};
export type TransportAllocation = { readonly vehicleId: string; readonly shiftId: string; readonly assignedAt: Instant; readonly endedAt: Instant | null };
export type AmbulanceTransport = {
  readonly missionId: string;
  readonly status: MissionStatus;
  readonly version: number;
  readonly closedAt: Instant | null;
  readonly custody: CustodyState;
  readonly transferredAt: Instant | null;
  readonly openSupportRequests: number;
  readonly allocation: TransportAllocation | null;
  readonly destination: TransportDestination | null;
};
export type MissionScene = {
  readonly locationId: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly accuracyMeters: number | null;
  readonly address: string | null;
  readonly source: SceneSource;
  readonly recordedAt: Instant;
};
export type MissionSceneRead = { readonly missionId: string; readonly scene: MissionScene | null };
/** One crew-reported observation. `measuredAt` (device) and `receivedAt` (server) are different facts. */
export type PositionObservation = {
  readonly observationId: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracyMeters: number;
  readonly measuredAt: Instant;
  readonly receivedAt: Instant;
  readonly source: PositionSource;
};
/** Latest effective position with the server's freshness verdict (`stale`). */
export type EffectivePosition = PositionObservation & { readonly stale: boolean };
export type MissionPositionRead = { readonly missionId: string; readonly position: EffectivePosition | null };
export type PrehospitalEncounter = { readonly encounterId: string; readonly patientId: string; readonly recordedAt: Instant };
export type PrehospitalEncounterRead = { readonly missionId: string; readonly encounter: PrehospitalEncounter | null };
/** Attributed, versioned evidence METADATA (no clinical content is published). */
export type PrehospitalEvidence = {
  readonly evidenceId: string;
  readonly encounterId: string;
  readonly authorStaffId: string;
  readonly kind: EvidenceKind;
  readonly occurredAt: Instant;
  readonly recordedAt: Instant;
  readonly supersedesId: string | null;
  readonly retracted: boolean;
  readonly effective: boolean;
};
export type ReceivingRevision = { readonly handoverVersion: number; readonly incomingVersion: number };
export type SenderHandover = {
  readonly handoverId: string;
  readonly destinationSelectionId: string;
  readonly preparedAt: Instant;
  readonly submittedAt: Instant | null;
  readonly transferredAt: Instant | null;
  readonly clarificationRequired: boolean;
  readonly receivingRevision: ReceivingRevision | null;
};
export type SenderHandoverRead = { readonly missionId: string; readonly handover: SenderHandover | null };
export type HandoverRevision = { readonly handoverVersion: number; readonly answer: ClarificationAnswer | null; readonly recordedAt: Instant };
export type MissionEvent = { readonly eventId: string; readonly eventType: MissionEventType; readonly occurredAt: Instant };
export type TransportEvent = { readonly eventId: string; readonly eventType: TransportEventType; readonly occurredAt: Instant };

// ---------------------------------------------------------------- projections

function toAssignment(v: unknown): MissionAssignment | null {
  if (!isObject(v) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.vehicleId) || !isBackendUuid(v.shiftId) || !isBackendUuid(v.crewId) || !isInstant(v.assignedAt)) return null;
  return { assignmentId: v.assignmentId, vehicleId: v.vehicleId, shiftId: v.shiftId, crewId: v.crewId, assignedAt: v.assignedAt };
}

export function toMission(v: unknown): AmbulanceMission | null {
  if (!isObject(v) || !isBackendUuid(v.missionId) || !isMissionReference(v.reference) || !isMissionStatus(v.status) || !nullableOr(isMissionReason)(v.reason)) return null;
  if (!isVersion(v.version) || !isInstant(v.createdAt) || !isInstant(v.updatedAt) || !isNullableInstant(v.closedAt)) return null;
  let assignment: MissionAssignment | null = null;
  if (v.assignment !== null) {
    assignment = toAssignment(v.assignment);
    if (!assignment) return null;
  }
  return { missionId: v.missionId, reference: v.reference, status: v.status, reason: v.reason, version: v.version, createdAt: v.createdAt, updatedAt: v.updatedAt, closedAt: v.closedAt, assignment };
}

function toDestination(v: unknown): TransportDestination | null {
  if (!isObject(v) || !isBackendUuid(v.destinationSelectionId) || !isBackendUuid(v.receivingHospitalId) || typeof v.arrived !== 'boolean' || !isEtaStatus(v.etaStatus)) return null;
  if (!isNullableInstant(v.arrivalEstimate) || !(v.estimateSource === null || v.estimateSource === 'CREW_ESTIMATE') || !isNullableInstant(v.estimatedAt) || !nullableOr(isUncertaintySeconds)(v.uncertaintySeconds)) return null;
  return {
    destinationSelectionId: v.destinationSelectionId,
    receivingHospitalId: v.receivingHospitalId,
    arrived: v.arrived,
    etaStatus: v.etaStatus,
    arrivalEstimate: v.arrivalEstimate,
    estimateSource: v.estimateSource,
    estimatedAt: v.estimatedAt,
    uncertaintySeconds: v.uncertaintySeconds,
  };
}

export function toTransport(v: unknown): AmbulanceTransport | null {
  if (!isObject(v) || !isBackendUuid(v.missionId) || !isMissionStatus(v.status) || !isVersion(v.version) || !isNullableInstant(v.closedAt) || !isCustody(v.custody)) return null;
  if (!isNullableInstant(v.transferredAt) || !isCount(v.openSupportRequests, MAX_OPEN_SUPPORT_REQUESTS)) return null;
  let allocation: TransportAllocation | null = null;
  if (v.allocation !== null) {
    const a = v.allocation;
    if (!isObject(a) || !isBackendUuid(a.vehicleId) || !isBackendUuid(a.shiftId) || !isInstant(a.assignedAt) || !isNullableInstant(a.endedAt)) return null;
    allocation = { vehicleId: a.vehicleId, shiftId: a.shiftId, assignedAt: a.assignedAt, endedAt: a.endedAt };
  }
  let destination: TransportDestination | null = null;
  if (v.destination !== null) {
    destination = toDestination(v.destination);
    if (!destination) return null;
  }
  return {
    missionId: v.missionId,
    status: v.status,
    version: v.version,
    closedAt: v.closedAt,
    custody: v.custody,
    transferredAt: v.transferredAt,
    openSupportRequests: v.openSupportRequests,
    allocation,
    destination,
  };
}

export function toSceneRead(v: unknown): MissionSceneRead | null {
  if (!isObject(v) || !isBackendUuid(v.missionId)) return null;
  if (v.scene === null) return { missionId: v.missionId, scene: null };
  const s = v.scene;
  if (!isObject(s) || !isBackendUuid(s.locationId) || !nullableOr(isLatitude)(s.latitude) || !nullableOr(isLongitude)(s.longitude) || !nullableOr(isAccuracy)(s.accuracyMeters)) return null;
  if (!isReadAddress(s.address) || !isSceneSource(s.source) || !isInstant(s.recordedAt)) return null;
  return {
    missionId: v.missionId,
    scene: { locationId: s.locationId, latitude: s.latitude, longitude: s.longitude, accuracyMeters: s.accuracyMeters, address: s.address, source: s.source, recordedAt: s.recordedAt },
  };
}

export function toObservation(v: unknown): PositionObservation | null {
  if (!isObject(v) || !isBackendUuid(v.observationId) || !isLatitude(v.latitude) || !isLongitude(v.longitude) || !isAccuracy(v.accuracyMeters)) return null;
  if (!isInstant(v.measuredAt) || !isInstant(v.receivedAt) || v.source !== 'CREW_DEVICE') return null;
  return { observationId: v.observationId, latitude: v.latitude, longitude: v.longitude, accuracyMeters: v.accuracyMeters, measuredAt: v.measuredAt, receivedAt: v.receivedAt, source: v.source };
}

export function toPositionRead(v: unknown): MissionPositionRead | null {
  if (!isObject(v) || !isBackendUuid(v.missionId)) return null;
  if (v.position === null) return { missionId: v.missionId, position: null };
  const o = toObservation(v.position);
  if (!o || !isObject(v.position) || typeof v.position.stale !== 'boolean') return null;
  return { missionId: v.missionId, position: { ...o, stale: v.position.stale } };
}

export function toEncounterRead(v: unknown): PrehospitalEncounterRead | null {
  if (!isObject(v) || !isBackendUuid(v.missionId)) return null;
  if (v.encounter === null) return { missionId: v.missionId, encounter: null };
  const e = v.encounter;
  if (!isObject(e) || !isBackendUuid(e.encounterId) || !isBackendUuid(e.patientId) || !isInstant(e.recordedAt)) return null;
  return { missionId: v.missionId, encounter: { encounterId: e.encounterId, patientId: e.patientId, recordedAt: e.recordedAt } };
}

export function toEvidence(v: unknown): PrehospitalEvidence | null {
  if (!isObject(v) || !isBackendUuid(v.evidenceId) || !isBackendUuid(v.encounterId) || !isBackendUuid(v.authorStaffId) || !isEvidenceKind(v.kind)) return null;
  if (!isInstant(v.occurredAt) || !isInstant(v.recordedAt) || !isNullableUuid(v.supersedesId) || typeof v.retracted !== 'boolean' || typeof v.effective !== 'boolean') return null;
  return {
    evidenceId: v.evidenceId,
    encounterId: v.encounterId,
    authorStaffId: v.authorStaffId,
    kind: v.kind,
    occurredAt: v.occurredAt,
    recordedAt: v.recordedAt,
    supersedesId: v.supersedesId,
    retracted: v.retracted,
    effective: v.effective,
  };
}

export function toHandoverRead(v: unknown): SenderHandoverRead | null {
  if (!isObject(v) || !isBackendUuid(v.missionId)) return null;
  if (v.handover === null) return { missionId: v.missionId, handover: null };
  const h = v.handover;
  if (!isObject(h) || !isBackendUuid(h.handoverId) || !isBackendUuid(h.destinationSelectionId) || !isInstant(h.preparedAt) || !isNullableInstant(h.submittedAt)) return null;
  if (!isNullableInstant(h.transferredAt) || typeof h.clarificationRequired !== 'boolean') return null;
  let receivingRevision: ReceivingRevision | null = null;
  if (h.receivingRevision !== null) {
    const r = h.receivingRevision;
    if (!isObject(r) || !isHandoverVersion(r.handoverVersion) || !isVersion(r.incomingVersion)) return null;
    receivingRevision = { handoverVersion: r.handoverVersion, incomingVersion: r.incomingVersion };
  }
  return {
    missionId: v.missionId,
    handover: {
      handoverId: h.handoverId,
      destinationSelectionId: h.destinationSelectionId,
      preparedAt: h.preparedAt,
      submittedAt: h.submittedAt,
      transferredAt: h.transferredAt,
      clarificationRequired: h.clarificationRequired,
      receivingRevision,
    },
  };
}

export function toRevision(v: unknown): HandoverRevision | null {
  if (!isObject(v) || !isHandoverVersion(v.handoverVersion) || !nullableOr(isAnswer)(v.answer) || !isInstant(v.recordedAt)) return null;
  return { handoverVersion: v.handoverVersion, answer: v.answer, recordedAt: v.recordedAt };
}

export function toMissionEvent(v: unknown): MissionEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || !isMissionEventType(v.eventType) || !isInstant(v.occurredAt)) return null;
  return { eventId: v.eventId, eventType: v.eventType, occurredAt: v.occurredAt };
}

export function toTransportEvent(v: unknown): TransportEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || !isTransportEventType(v.eventType) || !isInstant(v.occurredAt)) return null;
  return { eventId: v.eventId, eventType: v.eventType, occurredAt: v.occurredAt };
}

// ---------------------------------------------------------------- operation inventory

/** The 37 P16.07-B operations, by screen concern. Together with the 29 P16.07-A operations: the whole `/ambulances` area. */
export const AMBULANCE_B_OPERATIONS = {
  missions: 'listAmbulanceMissions',
  createMission: 'createAmbulanceMission',
  mission: 'getAmbulanceMission',
  accept: 'acceptAmbulanceMission',
  decline: 'declineAmbulanceMission',
  reassign: 'reassignAmbulanceMission',
  cancel: 'cancelAmbulanceMission',
  depart: 'departOnAmbulanceMission',
  scene: 'getAmbulanceMissionScene',
  recordScene: 'recordAmbulanceMissionScene',
  arriveScene: 'arriveAtAmbulanceMissionScene',
  requestSupport: 'requestAmbulanceMissionSupport',
  withdrawSupport: 'withdrawAmbulanceMissionSupport',
  position: 'getAmbulanceMissionPosition',
  publishPosition: 'publishAmbulanceMissionPosition',
  trajectory: 'listAmbulanceMissionTrajectory',
  encounter: 'getAmbulancePrehospitalEncounter',
  registerEncounter: 'registerAmbulancePrehospitalEncounter',
  pickUp: 'pickUpAmbulancePatient',
  evidence: 'listAmbulancePrehospitalEvidence',
  recordAssessment: 'recordAmbulancePrehospitalAssessment',
  recordIntervention: 'recordAmbulancePrehospitalIntervention',
  noTransport: 'endAmbulanceMissionWithoutTransport',
  transport: 'getAmbulanceTransport',
  startTransport: 'startAmbulanceTransport',
  selectDestination: 'selectAmbulanceTransportDestination',
  setEstimate: 'setAmbulanceTransportEstimate',
  prearrival: 'submitAmbulanceTransportPrearrival',
  arriveDestination: 'arriveAtAmbulanceTransportDestination',
  handover: 'getAmbulanceTransportHandover',
  prepareHandover: 'prepareAmbulanceTransportHandover',
  submitHandover: 'submitAmbulanceTransportHandover',
  clarifyHandover: 'clarifyAmbulanceTransportHandover',
  handoverRevisions: 'listAmbulanceTransportHandoverRevisions',
  complete: 'completeAmbulanceTransport',
  missionHistory: 'listAmbulanceMissionHistory',
  transportEvents: 'listAmbulanceTransportEvents',
} as const satisfies Record<string, OperationId>;

export type AmbulanceBOperationKey = keyof typeof AMBULANCE_B_OPERATIONS;
