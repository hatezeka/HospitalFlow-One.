/**
 * Runtime validation and projection of the 25 P16.07-C Emergency Dispatch
 * operations (`/api/v1/hospitals/emergency-dispatch`) of the pinned INT-01
 * OpenAPI (backend commit ea0aa30c, SHA-256 6fdc76ba…8805; digest:
 * docs/p16-07/CONTRACT_DIGEST.md § Emergency Dispatch).
 *
 * Every projection accepts exactly the published shape (required fields,
 * enums, uuid / instant / version formats, numeric bounds) and drops
 * unknown fields. Nothing here derives a lifecycle fact: case status,
 * priority, the classifier designation, the classification attestation,
 * mission progress, custody, sharing-grant status and message
 * acknowledgement are the server's values, shown as returned.
 *
 * Reuse (no second projection of the same published shape):
 *  - `getEmergencyDispatchMission` publishes exactly the transport projection
 *    of `getAmbulanceTransport` (mission status, version, custody, transfer,
 *    open support, allocation, destination with ETA): `toTransport`;
 *  - `getEmergencyDispatchPosition` / `listEmergencyDispatchTrajectory`
 *    publish exactly the P16.07-B position read and observation rows:
 *    `toPositionRead`, `toObservation`.
 *
 * Version semantics (docs/p16-07/EMERGENCY_DISPATCH_LIFECYCLE.md § Versions):
 *  - `version` of coordinate, classification, location and close bodies and
 *    `caseVersion` of every mission-scoped body = the CASE version
 *    (`EmergencyDispatchCase.version`, the only version the case reads publish);
 *  - `missionVersion` = the MISSION version (`getEmergencyDispatchMission.version`
 *    = `listEmergencyDispatchMissions.version`; for linking an unlinked
 *    mission, `getAmbulanceMission.version`);
 *  - `version` of the revoke body = the GRANT version (`grant.version` of the
 *    exact grant being revoked);
 *  - `version` of the message body = the MISSION version (open question:
 *    the body does not name the record; the path is mission-scoped).
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { isAmbulanceCode } from '../ambulance/ambulance-contracts';
import { isLatitude, isLongitude, isMissionStatus, SUPPORT_KINDS, type MissionStatus, type SupportKind } from '../ambulance/mission-contracts';
import { isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets

/** `status` of an emergency case. */
export const CASE_STATUSES = ['REPORTED', 'COORDINATING', 'CLOSED', 'CANCELLED'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
/** Statuses without `closedAt` (the case is still open). */
export const OPEN_CASE_STATUSES: readonly CaseStatus[] = ['REPORTED', 'COORDINATING'];
/** Operational priority: a dispatcher setting, never a clinical classification. */
export const CASE_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type CasePriority = (typeof CASE_PRIORITIES)[number];
/** Human assessment attestation (the only published classification values; no severity). */
export const CLASSIFICATION_ATTESTATIONS = ['UNKNOWN', 'HUMAN_ASSESSMENT_RECORDED'] as const;
export type ClassificationAttestation = (typeof CLASSIFICATION_ATTESTATIONS)[number];
/** `outcome` of closeEmergencyDispatchCase. */
export const CASE_OUTCOMES = ['COORDINATION_FINISHED', 'REFERRED_EXTERNALLY', 'REPORT_WITHDRAWN'] as const;
export type CaseOutcome = (typeof CASE_OUTCOMES)[number];
/** `state` filter of listEmergencyDispatchCases (default OPEN). */
export const CASE_STATE_FILTERS = ['OPEN', 'ALL'] as const;
export type CaseStateFilter = (typeof CASE_STATE_FILTERS)[number];
/** `source` (provenance) of an incident location revision. */
export const LOCATION_SOURCES = ['UNKNOWN', 'REPORT', 'DISPATCH_VERIFICATION'] as const;
export type LocationSource = (typeof LOCATION_SOURCES)[number];
/** Sources that carry a coordinate pair or a description (the other variant is `UNKNOWN` alone). */
export const LOCATION_DETAIL_SOURCES = ['REPORT', 'DISPATCH_VERIFICATION'] as const;
export type LocationDetailSource = (typeof LOCATION_DETAIL_SOURCES)[number];
/** Published bounds of an incident location accuracy (integer metres). */
export const INCIDENT_ACCURACY_MAX = 100000;
export const INCIDENT_DESCRIPTION_MAX = 200;
/** `patientIdentity` of a linked mission. Registration publishes only `UNKNOWN`. */
export const PATIENT_IDENTITIES = ['UNKNOWN', 'TEMPORARY', 'VERIFIED'] as const;
export type PatientIdentity = (typeof PATIENT_IDENTITIES)[number];
/** Sender-side sharing grant status. */
export const GRANT_STATUSES = ['OFFERED', 'ACKNOWLEDGED', 'REVOKED', 'SUPERSEDED', 'TRANSFERRED'] as const;
export type GrantStatus = (typeof GRANT_STATUSES)[number];
/** Statuses of a grant that has not ended (`endedAt` null): only these can be revoked. */
export const ACTIVE_GRANT_STATUSES: readonly GrantStatus[] = ['OFFERED', 'ACKNOWLEDGED'];
/** The only published sharing scope. */
export const SHARING_SCOPE = 'EMERGENCY_COORDINATION_V1';
/** Message context (the caller's side) and origin / audience values. */
export const MESSAGE_CONTEXTS = ['DISPATCH', 'CREW'] as const;
export type MessageContext = (typeof MESSAGE_CONTEXTS)[number];
export const MESSAGE_KINDS = ['CONTACT_REQUESTED', 'STATUS_REQUESTED', 'COORDINATION_UPDATE'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
/** `reason` of cancelEmergencyDispatchMission. */
export const DISPATCH_CANCEL_REASONS = ['DISPATCH_WITHDRAWN', 'RESOURCE_UNAVAILABLE'] as const;
export type DispatchCancelReason = (typeof DISPATCH_CANCEL_REASONS)[number];
/** `kind` of coordinateEmergencyDispatchSupport (the published support kinds of P16.07-B). */
export const DISPATCH_SUPPORT_KINDS: readonly SupportKind[] = SUPPORT_KINDS;
/** Bounded snapshots (no cursor): available ambulances and messages. */
export const SNAPSHOT_MAX = 100;

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
export const isCaseStatus = oneOf(CASE_STATUSES);
export const isCasePriority = oneOf(CASE_PRIORITIES);
const isAttestation = oneOf(CLASSIFICATION_ATTESTATIONS);
const isOutcome = oneOf(CASE_OUTCOMES);
const isLocationSource = oneOf(LOCATION_SOURCES);
const isPatientIdentity = oneOf(PATIENT_IDENTITIES);
const isGrantStatus = oneOf(GRANT_STATUSES);
const isContext = oneOf(MESSAGE_CONTEXTS);
const isMessageKind = oneOf(MESSAGE_KINDS);

/** Case and mission reference: the published code pattern `^[A-Z0-9][A-Z0-9_-]{0,31}$`. */
export const isDispatchReference = isAmbulanceCode;
/** Read versions are published up to 2^53-1 (case, mission rows, grant). */
const isReadVersion = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
/** Location revisions start at 0; classification revisions at 1 (`exclusiveMinimum: 0`). */
const isRevision = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min;
/** Incident description rule: 1..200, no leading / trailing space, no control characters. */
export const isIncidentDescription = (v: unknown): v is string =>
  typeof v === 'string' && v.length >= 1 && v.length <= INCIDENT_DESCRIPTION_MAX && /^(?!\s)(?!.*\p{Cc}).*\S$/u.test(v);
/** Incident accuracy: integer metres 1..100 000 (an uncertainty radius, never a distance). */
export const isIncidentAccuracy = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= INCIDENT_ACCURACY_MAX;
const nullableOr =
  <T,>(guard: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || guard(v);

// ---------------------------------------------------------------- records

export type CaseClassification = { readonly revision: number; readonly attestation: ClassificationAttestation; readonly recordedAt: Instant };
export type DispatchCase = {
  readonly caseId: string;
  readonly reference: string;
  readonly status: CaseStatus;
  readonly priority: CasePriority;
  readonly version: number;
  /** The authorized emergency classifier designated by the dispatcher (a staff identifier), or none. */
  readonly classifierStaffId: string | null;
  /** The latest HUMAN attestation (no author is published on this read). */
  readonly classification: CaseClassification | null;
  readonly outcome: CaseOutcome | null;
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
  readonly closedAt: Instant | null;
};
export type AvailableAmbulance = { readonly vehicleId: string; readonly vehicleCode: string; readonly shiftId: string; readonly crewId: string };
/** Minimized timeline event: `eventType` is an unconstrained published string, shown as returned. */
export type DispatchEvent = { readonly eventId: string; readonly eventType: string; readonly resourceId: string; readonly occurredAt: Instant };
export type IncidentLocation = {
  readonly locationId: string;
  readonly revision: number;
  readonly source: LocationSource;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly accuracyMeters: number | null;
  readonly description: string | null;
  readonly recordedAt: Instant;
};
export type DispatchAllocation = { readonly vehicleId: string; readonly shiftId: string; readonly crewId: string };
export type DispatchMissionRow = {
  readonly missionId: string;
  readonly version: number;
  readonly status: MissionStatus;
  readonly linkedAt: Instant;
  readonly locationId: string;
  readonly patientIdentity: PatientIdentity;
  readonly destinationId: string | null;
  readonly grantId: string | null;
  readonly openSupport: number;
  readonly activeAllocation: DispatchAllocation | null;
};
export type DispatchMessage = {
  readonly messageId: string;
  readonly origin: MessageContext;
  readonly audience: MessageContext;
  readonly kind: MessageKind;
  readonly recordedAt: Instant;
  readonly acknowledgedAt: Instant | null;
};
export type SharingGrant = {
  readonly grantId: string;
  readonly status: GrantStatus;
  readonly scope: typeof SHARING_SCOPE;
  readonly version: number;
  readonly createdAt: Instant;
  readonly endedAt: Instant | null;
};
export type SharingDestination = { readonly destinationId: string; readonly receivingHospitalId: string };
export type SharingRead = { readonly caseId: string; readonly missionId: string; readonly destination: SharingDestination | null; readonly grant: SharingGrant | null };

// ---------------------------------------------------------------- projections

function toClassification(v: unknown): CaseClassification | null {
  if (!isObject(v) || !isRevision(v.revision, 1) || !isAttestation(v.attestation) || !isInstant(v.recordedAt)) return null;
  return { revision: v.revision, attestation: v.attestation, recordedAt: v.recordedAt };
}

export function toCase(v: unknown): DispatchCase | null {
  if (!isObject(v) || !isBackendUuid(v.caseId) || !isDispatchReference(v.reference) || !isCaseStatus(v.status) || !isCasePriority(v.priority) || !isReadVersion(v.version)) return null;
  if (!isNullableUuid(v.classifierStaffId) || !nullableOr(isOutcome)(v.outcome) || !isInstant(v.createdAt) || !isInstant(v.updatedAt) || !isNullableInstant(v.closedAt)) return null;
  let classification: CaseClassification | null = null;
  if (v.classification !== null) {
    classification = toClassification(v.classification);
    if (!classification) return null;
  }
  return {
    caseId: v.caseId,
    reference: v.reference,
    status: v.status,
    priority: v.priority,
    version: v.version,
    classifierStaffId: v.classifierStaffId,
    classification,
    outcome: v.outcome,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    closedAt: v.closedAt,
  };
}

function toAvailableAmbulance(v: unknown): AvailableAmbulance | null {
  if (!isObject(v) || !isBackendUuid(v.vehicleId) || !isAmbulanceCode(v.vehicleCode) || !isBackendUuid(v.shiftId) || !isBackendUuid(v.crewId)) return null;
  return { vehicleId: v.vehicleId, vehicleCode: v.vehicleCode, shiftId: v.shiftId, crewId: v.crewId };
}

/** `{ items: [...] }` snapshots, at most 100 rows, every row projecting. */
function snapshot<T>(project: (v: unknown) => T | null) {
  return (v: unknown): { readonly items: readonly T[] } | null => {
    if (!isObject(v) || !Array.isArray(v.items) || v.items.length > SNAPSHOT_MAX) return null;
    const items = v.items.map(project);
    return items.every((x): x is T => x !== null) ? { items } : null;
  };
}
export const toAmbulanceSnapshot = snapshot(toAvailableAmbulance);

export function toDispatchEvent(v: unknown): DispatchEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || typeof v.eventType !== 'string' || v.eventType.length < 1 || !isBackendUuid(v.resourceId) || !isInstant(v.occurredAt)) return null;
  return { eventId: v.eventId, eventType: v.eventType, resourceId: v.resourceId, occurredAt: v.occurredAt };
}

export function toIncidentLocation(v: unknown): IncidentLocation | null {
  if (!isObject(v) || !isBackendUuid(v.locationId) || !isRevision(v.revision, 0) || !isLocationSource(v.source)) return null;
  if (!nullableOr(isLatitude)(v.latitude) || !nullableOr(isLongitude)(v.longitude) || !nullableOr(isIncidentAccuracy)(v.accuracyMeters) || !nullableOr(isIncidentDescription)(v.description) || !isInstant(v.recordedAt)) return null;
  return {
    locationId: v.locationId,
    revision: v.revision,
    source: v.source,
    latitude: v.latitude,
    longitude: v.longitude,
    accuracyMeters: v.accuracyMeters,
    description: v.description,
    recordedAt: v.recordedAt,
  };
}

export function toDispatchMission(v: unknown): DispatchMissionRow | null {
  if (!isObject(v) || !isBackendUuid(v.missionId) || !isReadVersion(v.version) || !isMissionStatus(v.status) || !isInstant(v.linkedAt) || !isBackendUuid(v.locationId)) return null;
  if (!isPatientIdentity(v.patientIdentity) || !isNullableUuid(v.destinationId) || !isNullableUuid(v.grantId) || !isRevision(v.openSupport, 0)) return null;
  let activeAllocation: DispatchAllocation | null = null;
  if (v.activeAllocation !== null) {
    const a = v.activeAllocation;
    if (!isObject(a) || !isBackendUuid(a.vehicleId) || !isBackendUuid(a.shiftId) || !isBackendUuid(a.crewId)) return null;
    activeAllocation = { vehicleId: a.vehicleId, shiftId: a.shiftId, crewId: a.crewId };
  }
  return {
    missionId: v.missionId,
    version: v.version,
    status: v.status,
    linkedAt: v.linkedAt,
    locationId: v.locationId,
    patientIdentity: v.patientIdentity,
    destinationId: v.destinationId,
    grantId: v.grantId,
    openSupport: v.openSupport,
    activeAllocation,
  };
}

function toMessage(v: unknown): DispatchMessage | null {
  if (!isObject(v) || !isBackendUuid(v.messageId) || !isContext(v.origin) || !isContext(v.audience) || !isMessageKind(v.kind) || !isInstant(v.recordedAt) || !isNullableInstant(v.acknowledgedAt)) return null;
  return { messageId: v.messageId, origin: v.origin, audience: v.audience, kind: v.kind, recordedAt: v.recordedAt, acknowledgedAt: v.acknowledgedAt };
}
export const toMessageSnapshot = snapshot(toMessage);

export function toSharingRead(v: unknown): SharingRead | null {
  if (!isObject(v) || !isBackendUuid(v.caseId) || !isBackendUuid(v.missionId)) return null;
  let destination: SharingDestination | null = null;
  if (v.destination !== null) {
    const d = v.destination;
    if (!isObject(d) || !isBackendUuid(d.destinationId) || !isBackendUuid(d.receivingHospitalId)) return null;
    destination = { destinationId: d.destinationId, receivingHospitalId: d.receivingHospitalId };
  }
  let grant: SharingGrant | null = null;
  if (v.grant !== null) {
    const g = v.grant;
    if (!isObject(g) || !isBackendUuid(g.grantId) || !isGrantStatus(g.status) || g.scope !== SHARING_SCOPE || !isReadVersion(g.version) || !isInstant(g.createdAt) || !isNullableInstant(g.endedAt)) return null;
    grant = { grantId: g.grantId, status: g.status, scope: SHARING_SCOPE, version: g.version, createdAt: g.createdAt, endedAt: g.endedAt };
  }
  return { caseId: v.caseId, missionId: v.missionId, destination, grant };
}

// ---------------------------------------------------------------- operation inventory

/** The 25 P16.07-C operations, by screen concern: the whole `/emergency-dispatch` area. */
export const DISPATCH_OPERATIONS = {
  ambulances: 'listEmergencyDispatchAmbulances',
  cases: 'listEmergencyDispatchCases',
  registerCase: 'registerEmergencyDispatchCase',
  case: 'getEmergencyDispatchCase',
  classify: 'recordEmergencyDispatchClassification',
  close: 'closeEmergencyDispatchCase',
  coordinate: 'coordinateEmergencyDispatchCase',
  history: 'listEmergencyDispatchHistory',
  locations: 'listEmergencyDispatchLocations',
  recordLocation: 'recordEmergencyDispatchLocation',
  missions: 'listEmergencyDispatchMissions',
  assign: 'assignEmergencyDispatchMission',
  link: 'linkEmergencyDispatchMission',
  mission: 'getEmergencyDispatchMission',
  cancel: 'cancelEmergencyDispatchMission',
  position: 'getEmergencyDispatchPosition',
  messages: 'listEmergencyDispatchMessages',
  send: 'sendEmergencyDispatchMessage',
  acknowledge: 'acknowledgeEmergencyDispatchMessage',
  reassign: 'reassignEmergencyDispatchMission',
  grant: 'getEmergencyDispatchGrant',
  offer: 'offerEmergencyDispatchSharing',
  revoke: 'revokeEmergencyDispatchSharing',
  support: 'coordinateEmergencyDispatchSupport',
  trajectory: 'listEmergencyDispatchTrajectory',
} as const satisfies Record<string, OperationId>;

export type DispatchOperationKey = keyof typeof DISPATCH_OPERATIONS;
