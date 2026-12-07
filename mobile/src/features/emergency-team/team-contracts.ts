/**
 * Runtime validation and projection of the 39 P16.07-D Emergency Team
 * operations (`/api/v1/hospitals/emergency-team`) of the pinned INT-01
 * OpenAPI (backend commit ea0aa30c, SHA-256 6fdc76ba…8805; digest:
 * docs/p16-07/CONTRACT_DIGEST.md § Emergency Team).
 *
 * Every projection accepts exactly the published shape (required fields,
 * enums, uuid / instant / version formats, numeric bounds) and drops
 * unknown fields. Nothing here derives a lifecycle fact: the offer status,
 * readiness, arrival observations, the effective review, the handover
 * version, the transfer receipt and every resource state are the server's
 * values, shown as returned.
 *
 * Version semantics (docs/p16-07/EMERGENCY_TEAM_LIFECYCLE.md § Versions):
 *  - `version` of every incoming-case command (offer response, alert receipt,
 *    arrival observation, team assignment and acknowledgement, preparation
 *    assignment and evidence, room reservation, readiness, resource release,
 *    specialist request, handover review and acceptance) = the INCOMING CASE
 *    version (`getEmergencyReceivingCase.version`, also published as
 *    `version` of the handover evidence read and of the handover rows);
 *  - `handoverVersion` of review and acceptance = the CURRENT handover
 *    version of the evidence read (`getEmergencyReceivingHandoverEvidence.handoverVersion`);
 *  - `version` of specialist assignment, cancellation and response = the
 *    SPECIALIST REQUEST version (`SPECIALIST_REQUEST` resource row `version`;
 *    "using the current request version", "at its current version");
 *  - `missionVersion` of a receiving message = the MISSION version of the
 *    linked mission context (`getEmergencyReceivingCase.mission.version`).
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { isAmbulanceCode } from '../ambulance/ambulance-contracts';
import { isLatitude, isLongitude, isMissionStatus, type MissionStatus } from '../ambulance/mission-contracts';
import { isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets

/** `status` of an incoming (destination-specific) case. */
export const INCOMING_STATUSES = ['OFFERED', 'ACKNOWLEDGED'] as const;
export type IncomingStatus = (typeof INCOMING_STATUSES)[number];
/** `decision` of respondToEmergencyReceivingOffer. */
export const OFFER_DECISIONS = ['ACKNOWLEDGE', 'DECLINE'] as const;
export type OfferDecision = (typeof OFFER_DECISIONS)[number];
/** `observation` of an arrival observation (human, attributable; never a position). */
export const ARRIVAL_OBSERVATIONS = ['OBSERVED', 'DISCREPANCY'] as const;
export type ArrivalObservationKind = (typeof ARRIVAL_OBSERVATIONS)[number];
/** Alert kinds (the sender's pre-arrival / nearby declarations). */
export const ALERT_KINDS = ['PRE_ARRIVAL', 'NEARBY'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
/** `action` of processEmergencyReceivingAlert: system receipt vs human acknowledgement. */
export const ALERT_ACTIONS = ['RECEIVE', 'ACKNOWLEDGE'] as const;
export type AlertAction = (typeof ALERT_ACTIONS)[number];
/** Receiving review actions (human choices; none is a default). */
export const REVIEW_ACTIONS = ['REVIEWED', 'CLARIFICATION_REQUIRED', 'DEFERRED'] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];
/** Reasons, required for a clarification request or a deferral; absent for REVIEWED. */
export const REVIEW_REASONS = ['INFORMATION_INCOMPLETE', 'EVIDENCE_INCONSISTENT', 'RECIPIENT_UNAVAILABLE'] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];
/** Sender answers on a handover revision (P16.07-B clarify). */
export const REVISION_ANSWERS = ['EVIDENCE_REVIEWED', 'UNABLE_TO_CLARIFY'] as const;
export type RevisionAnswer = (typeof REVISION_ANSWERS)[number];
/** Kinds of sender care evidence listed on the handover (no clinical content is published). */
export const CARE_EVIDENCE_KINDS = ['ASSESSMENT', 'INTERVENTION'] as const;
export type CareEvidenceKind = (typeof CARE_EVIDENCE_KINDS)[number];
/** Team duties (roster and case members). */
export const TEAM_DUTIES = ['COORDINATOR', 'PHYSICIAN', 'NURSE'] as const;
export type TeamDuty = (typeof TEAM_DUTIES)[number];
/** Preparation obligation kinds and evidence results. */
export const PREPARATION_KINDS = ['ROOM', 'EQUIPMENT'] as const;
export type PreparationKind = (typeof PREPARATION_KINDS)[number];
export const PREPARATION_RESULTS = ['PASS', 'FAILED', 'UNAVAILABLE'] as const;
export type PreparationResult = (typeof PREPARATION_RESULTS)[number];
/** `kind` filter of listEmergencyReceivingResources. */
export const RESOURCE_KINDS = ['TEAM', 'ROOM', 'PREPARATION', 'SPECIALIZATION', 'SPECIALIST_REQUEST'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
/** Specialist request status. */
export const SPECIALIST_STATUSES = ['REQUESTED', 'ASSIGNED', 'ACCEPTED', 'RESOLVED', 'CANCELLED'] as const;
export type SpecialistStatus = (typeof SPECIALIST_STATUSES)[number];
/** "a pending or active specialist request" (cancellable). */
export const CANCELLABLE_SPECIALIST_STATUSES: readonly SpecialistStatus[] = ['REQUESTED', 'ASSIGNED', 'ACCEPTED'];
/** `status` of respondToEmergencyReceivingSpecialist. */
export const SPECIALIST_RESPONSES = ['ACCEPTED', 'RESOLVED'] as const;
export type SpecialistResponse = (typeof SPECIALIST_RESPONSES)[number];
/** `resource` of releaseEmergencyReceivingResources. */
export const RELEASE_RESOURCES = ['ROOM', 'TEAM', 'BOTH'] as const;
export type ReleaseResource = (typeof RELEASE_RESOURCES)[number];
/** Message kinds and sides (the receiving side is `RECEIVING`). */
export const RECEIVING_MESSAGE_KINDS = ['CONTACT_REQUESTED', 'STATUS_REQUESTED', 'COORDINATION_UPDATE'] as const;
export type ReceivingMessageKind = (typeof RECEIVING_MESSAGE_KINDS)[number];
export const MESSAGE_SIDES = ['DISPATCH', 'CREW', 'RECEIVING'] as const;
export type MessageSide = (typeof MESSAGE_SIDES)[number];
/** `roomType` of the receiving unit configuration (or null = any eligible room type). */
export const ROOM_TYPES = ['INPATIENT', 'EXAMINATION', 'EMERGENCY_TREATMENT', 'LABORATORY', 'RADIOLOGY', 'ADMINISTRATIVE', 'STORAGE', 'OTHER'] as const;
export type RoomType = (typeof ROOM_TYPES)[number];
/** The only published sharing scope of the linked mission context. */
export const RECEIVING_SHARING_SCOPE = 'EMERGENCY_COORDINATION_V1';
/** Bounded snapshots (no cursor). */
export const ALERTS_MAX = 2;
export const MESSAGES_MAX = 100;
export const CARE_EVIDENCE_MAX = 40;

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
export const isIncomingStatus = oneOf(INCOMING_STATUSES);
const isArrivalKind = oneOf(ARRIVAL_OBSERVATIONS);
const isAlertKind = oneOf(ALERT_KINDS);
const isReviewAction = oneOf(REVIEW_ACTIONS);
const isReviewReason = oneOf(REVIEW_REASONS);
const isRevisionAnswer = oneOf(REVISION_ANSWERS);
const isCareKind = oneOf(CARE_EVIDENCE_KINDS);
export const isTeamDuty = oneOf(TEAM_DUTIES);
const isPreparationKind = oneOf(PREPARATION_KINDS);
const isPreparationResult = oneOf(PREPARATION_RESULTS);
const isSpecialistStatus = oneOf(SPECIALIST_STATUSES);
const isMessageKind = oneOf(RECEIVING_MESSAGE_KINDS);
const isSide = oneOf(MESSAGE_SIDES);
export const isRoomType = oneOf(ROOM_TYPES);
/** Published code pattern `^[A-Z0-9][A-Z0-9_-]{0,31}$` (teams, rooms, preparations, specializations). */
export const isTeamCode = isAmbulanceCode;
/** Handover versions start at 1 (`minimum: 1`). */
const isHandoverVersion = (v: unknown): v is number => isVersion(v) && v >= 1;
const nullableOr =
  <T,>(guard: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || guard(v);

// ---------------------------------------------------------------- records

export type IncomingCaseRow = {
  readonly incomingId: string;
  readonly hospitalId: string;
  readonly departmentId: string;
  readonly status: IncomingStatus;
  readonly version: number;
  readonly createdAt: Instant;
  readonly acknowledgedAt: Instant | null;
};
/** The authorized linked mission context (minimal: identifiers, phase and version; no patient data). */
export type MissionContext = {
  readonly caseId: string;
  readonly missionId: string;
  readonly destinationId: string;
  readonly senderHospitalId: string;
  readonly phase: MissionStatus;
  readonly version: number;
  readonly sharingScope: typeof RECEIVING_SHARING_SCOPE;
};
/** The latest attributable arrival observation (a human act; never a position). */
export type ArrivalObservation = {
  readonly observationId: string;
  readonly observation: ArrivalObservationKind;
  readonly observedAt: Instant;
  readonly staffId: string;
  readonly declaredPhase: MissionStatus;
  readonly readyAtObservation: boolean;
};
export type IncomingCase = IncomingCaseRow & {
  readonly mission: MissionContext | null;
  readonly teamAssignmentId: string | null;
  readonly roomReservationId: string | null;
  /** Backend-evaluated readiness attestation state (never computed here). */
  readonly ready: boolean;
  readonly latestArrival: ArrivalObservation | null;
};
export type HandoverReview = {
  readonly reviewId: string;
  readonly handoverVersion: number;
  readonly incomingVersion: number;
  readonly reviewerStaffId: string;
  readonly action: ReviewAction;
  readonly reason: ReviewReason | null;
  readonly recordedAt: Instant;
};
export type CareEvidenceItem = { readonly kind: CareEvidenceKind; readonly occurredAt: Instant };
/** Common identity of a submitted handover (the evidence read and the handover rows). */
export type HandoverIdentity = {
  /** The INCOMING CASE version (the `version` of review and acceptance bodies). */
  readonly version: number;
  /** The CURRENT handover version (the `handoverVersion` of review and acceptance bodies). */
  readonly handoverVersion: number;
  readonly incomingId: string;
  readonly hospitalId: string;
  readonly senderHospitalId: string;
  readonly caseId: string;
  readonly missionId: string;
  readonly destinationId: string;
  readonly handoverId: string;
  readonly submittedAt: Instant;
  readonly clarificationRequired: boolean;
};
export type HandoverEvidence = HandoverIdentity & {
  readonly effectiveReview: HandoverReview | null;
  readonly careEvidence: readonly CareEvidenceItem[];
  readonly ready: boolean;
  readonly latestArrival: ArrivalObservation | null;
};
export type HandoverRevision = {
  readonly revisionId: string;
  readonly handoverVersion: number;
  readonly answer: RevisionAnswer | null;
  readonly senderStaffId: string;
  readonly recordedAt: Instant;
};
/** Minimal transfer receipt for the accepting doctor (identifiers and the instant only). */
export type TransferReceipt = { readonly transferId: string; readonly patientId: string; readonly encounterId: string; readonly transferredAt: Instant };
export type TrackingPosition = { readonly latitude: number; readonly longitude: number; readonly accuracyMeters: number; readonly source: string; readonly measuredAt: Instant; readonly stale: boolean };
export type TrackingEta = { readonly estimatedArrival: Instant; readonly source: string; readonly uncertaintySeconds: number | null };
export type Tracking = { readonly position: TrackingPosition | null; readonly eta: TrackingEta | null };
export type ReceivingAlert = { readonly reportId: string; readonly kind: AlertKind; readonly recordedAt: Instant; readonly receivedAt: Instant | null; readonly acknowledgedAt: Instant | null };
export type TeamAssignment = { readonly assignmentId: string; readonly teamId: string; readonly assignedByStaffId: string; readonly createdAt: Instant; readonly releasedAt: Instant | null };
export type TeamMember = {
  readonly memberId: string;
  readonly staffId: string;
  readonly duty: TeamDuty;
  readonly required: boolean;
  readonly acknowledgedAt: Instant | null;
  readonly releasedAt: Instant | null;
};
export type ReceivingEvent = { readonly eventId: string; readonly resourceId: string; readonly eventType: string; readonly occurredAt: Instant };
export type ReceivingMessage = {
  readonly messageId: string;
  readonly kind: ReceivingMessageKind;
  readonly origin: MessageSide;
  readonly audience: MessageSide;
  readonly recordedAt: Instant;
  readonly acknowledgedAt: Instant | null;
};
export type ReceivingPersonnel = { readonly staffId: string; readonly availableUntil: Instant; readonly assigned: boolean; readonly emergencyDoctor: boolean; readonly emergencyNurse: boolean };
export type RoomReservation = { readonly reservationId: string; readonly roomId: string; readonly reservedByStaffId: string; readonly createdAt: Instant; readonly releasedAt: Instant | null };
export type PreparationEvidence = { readonly preparationId: string; readonly assignedStaffId: string; readonly result: PreparationResult | null; readonly recordedAt: Instant | null };
export type ReceivingResource =
  | { readonly kind: 'TEAM'; readonly resourceId: string; readonly code: string; readonly reserved: boolean }
  | { readonly kind: 'ROOM'; readonly resourceId: string; readonly code: string; readonly reserved: boolean; readonly occupied: boolean }
  | {
      readonly kind: 'PREPARATION';
      readonly resourceId: string;
      readonly code: string;
      readonly preparationKind: PreparationKind;
      readonly mandatory: boolean;
      readonly evidence: PreparationEvidence | null;
    }
  | { readonly kind: 'SPECIALIZATION'; readonly resourceId: string; readonly code: string }
  | {
      readonly kind: 'SPECIALIST_REQUEST';
      readonly resourceId: string;
      readonly specializationId: string;
      readonly assignedStaffId: string | null;
      readonly status: SpecialistStatus;
      readonly version: number;
    };
export type ResourceOf<K extends ResourceKind> = Extract<ReceivingResource, { readonly kind: K }>;

// ---------------------------------------------------------------- projections

export function toIncomingRow(v: unknown): IncomingCaseRow | null {
  if (!isObject(v) || !isBackendUuid(v.incomingId) || !isBackendUuid(v.hospitalId) || !isBackendUuid(v.departmentId) || !isIncomingStatus(v.status) || !isVersion(v.version)) return null;
  if (!isInstant(v.createdAt) || !isNullableInstant(v.acknowledgedAt)) return null;
  return { incomingId: v.incomingId, hospitalId: v.hospitalId, departmentId: v.departmentId, status: v.status, version: v.version, createdAt: v.createdAt, acknowledgedAt: v.acknowledgedAt };
}

function toMissionContext(v: unknown): MissionContext | null {
  if (!isObject(v) || !isBackendUuid(v.caseId) || !isBackendUuid(v.missionId) || !isBackendUuid(v.destinationId) || !isBackendUuid(v.senderHospitalId)) return null;
  if (!isMissionStatus(v.phase) || !isVersion(v.version) || v.sharingScope !== RECEIVING_SHARING_SCOPE) return null;
  return { caseId: v.caseId, missionId: v.missionId, destinationId: v.destinationId, senderHospitalId: v.senderHospitalId, phase: v.phase, version: v.version, sharingScope: RECEIVING_SHARING_SCOPE };
}

function toArrival(v: unknown): ArrivalObservation | null {
  if (!isObject(v) || !isBackendUuid(v.observationId) || !isArrivalKind(v.observation) || !isInstant(v.observedAt) || !isBackendUuid(v.staffId)) return null;
  if (!isMissionStatus(v.declaredPhase) || typeof v.readyAtObservation !== 'boolean') return null;
  return { observationId: v.observationId, observation: v.observation, observedAt: v.observedAt, staffId: v.staffId, declaredPhase: v.declaredPhase, readyAtObservation: v.readyAtObservation };
}

/** `null` stays `null`; anything else must project (otherwise the whole read fails closed). */
function optional<T>(v: unknown, project: (x: unknown) => T | null): { ok: true; value: T | null } | { ok: false } {
  if (v === null) return { ok: true, value: null };
  const value = project(v);
  return value === null ? { ok: false } : { ok: true, value };
}

export function toIncomingCase(v: unknown): IncomingCase | null {
  const row = toIncomingRow(v);
  if (!row || !isObject(v)) return null;
  const mission = optional(v.mission, toMissionContext);
  const arrival = optional(v.latestArrival, toArrival);
  if (!mission.ok || !arrival.ok || !isNullableUuid(v.teamAssignmentId) || !isNullableUuid(v.roomReservationId) || typeof v.ready !== 'boolean') return null;
  return { ...row, mission: mission.value, teamAssignmentId: v.teamAssignmentId, roomReservationId: v.roomReservationId, ready: v.ready, latestArrival: arrival.value };
}

export function toReview(v: unknown): HandoverReview | null {
  if (!isObject(v) || !isBackendUuid(v.reviewId) || !isHandoverVersion(v.handoverVersion) || !isVersion(v.incomingVersion) || !isBackendUuid(v.reviewerStaffId)) return null;
  if (!isReviewAction(v.action) || !nullableOr(isReviewReason)(v.reason) || !isInstant(v.recordedAt)) return null;
  return { reviewId: v.reviewId, handoverVersion: v.handoverVersion, incomingVersion: v.incomingVersion, reviewerStaffId: v.reviewerStaffId, action: v.action, reason: v.reason, recordedAt: v.recordedAt };
}

function toIdentity(v: Record<string, unknown>): HandoverIdentity | null {
  if (!isVersion(v.version) || !isHandoverVersion(v.handoverVersion) || !isBackendUuid(v.incomingId) || !isBackendUuid(v.hospitalId) || !isBackendUuid(v.senderHospitalId)) return null;
  if (!isBackendUuid(v.caseId) || !isBackendUuid(v.missionId) || !isBackendUuid(v.destinationId) || !isBackendUuid(v.handoverId) || !isInstant(v.submittedAt) || typeof v.clarificationRequired !== 'boolean') return null;
  return {
    version: v.version,
    handoverVersion: v.handoverVersion,
    incomingId: v.incomingId,
    hospitalId: v.hospitalId,
    senderHospitalId: v.senderHospitalId,
    caseId: v.caseId,
    missionId: v.missionId,
    destinationId: v.destinationId,
    handoverId: v.handoverId,
    submittedAt: v.submittedAt,
    clarificationRequired: v.clarificationRequired,
  };
}

export function toReceivingHandover(v: unknown): HandoverIdentity | null {
  return isObject(v) ? toIdentity(v) : null;
}

export function toHandoverEvidence(v: unknown): HandoverEvidence | null {
  if (!isObject(v)) return null;
  const identity = toIdentity(v);
  const review = optional(v.effectiveReview, toReview);
  const arrival = optional(v.latestArrival, toArrival);
  if (!identity || !review.ok || !arrival.ok || typeof v.ready !== 'boolean' || !Array.isArray(v.careEvidence) || v.careEvidence.length > CARE_EVIDENCE_MAX) return null;
  const careEvidence = v.careEvidence.map((e) => (isObject(e) && isCareKind(e.kind) && isInstant(e.occurredAt) ? { kind: e.kind, occurredAt: e.occurredAt } : null));
  if (!careEvidence.every((e): e is CareEvidenceItem => e !== null)) return null;
  return { ...identity, effectiveReview: review.value, careEvidence, ready: v.ready, latestArrival: arrival.value };
}

export function toRevision(v: unknown): HandoverRevision | null {
  if (!isObject(v) || !isBackendUuid(v.revisionId) || !isHandoverVersion(v.handoverVersion) || !nullableOr(isRevisionAnswer)(v.answer) || !isBackendUuid(v.senderStaffId) || !isInstant(v.recordedAt)) return null;
  return { revisionId: v.revisionId, handoverVersion: v.handoverVersion, answer: v.answer, senderStaffId: v.senderStaffId, recordedAt: v.recordedAt };
}

export function toTransferReceipt(v: unknown): TransferReceipt | null {
  if (!isObject(v) || !isBackendUuid(v.transferId) || !isBackendUuid(v.patientId) || !isBackendUuid(v.encounterId) || !isInstant(v.transferredAt)) return null;
  return { transferId: v.transferId, patientId: v.patientId, encounterId: v.encounterId, transferredAt: v.transferredAt };
}

const isSourceText = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;

export function toTracking(v: unknown): Tracking | null {
  if (!isObject(v)) return null;
  const position = optional(v.position, (p) =>
    isObject(p) && isLatitude(p.latitude) && isLongitude(p.longitude) && typeof p.accuracyMeters === 'number' && Number.isFinite(p.accuracyMeters) && p.accuracyMeters > 0 && isSourceText(p.source) && isInstant(p.measuredAt) && typeof p.stale === 'boolean'
      ? { latitude: p.latitude, longitude: p.longitude, accuracyMeters: p.accuracyMeters, source: p.source, measuredAt: p.measuredAt, stale: p.stale }
      : null,
  );
  const eta = optional(v.eta, (e) =>
    isObject(e) && isInstant(e.estimatedArrival) && isSourceText(e.source) && (e.uncertaintySeconds === null || (typeof e.uncertaintySeconds === 'number' && Number.isSafeInteger(e.uncertaintySeconds) && e.uncertaintySeconds >= 0))
      ? { estimatedArrival: e.estimatedArrival, source: e.source, uncertaintySeconds: e.uncertaintySeconds as number | null }
      : null,
  );
  return position.ok && eta.ok ? { position: position.value, eta: eta.value } : null;
}

function toAlert(v: unknown): ReceivingAlert | null {
  if (!isObject(v) || !isBackendUuid(v.reportId) || !isAlertKind(v.kind) || !isInstant(v.recordedAt) || !isNullableInstant(v.receivedAt) || !isNullableInstant(v.acknowledgedAt)) return null;
  return { reportId: v.reportId, kind: v.kind, recordedAt: v.recordedAt, receivedAt: v.receivedAt, acknowledgedAt: v.acknowledgedAt };
}

/** `{ items: [...] }` snapshots, at most `max` rows, every row projecting. */
function snapshot<T>(project: (v: unknown) => T | null, max: number) {
  return (v: unknown): { readonly items: readonly T[] } | null => {
    if (!isObject(v) || !Array.isArray(v.items) || v.items.length > max) return null;
    const items = v.items.map(project);
    return items.every((x): x is T => x !== null) ? { items } : null;
  };
}
export const toAlertSnapshot = snapshot(toAlert, ALERTS_MAX);

export function toAssignment(v: unknown): TeamAssignment | null {
  if (!isObject(v) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.teamId) || !isBackendUuid(v.assignedByStaffId) || !isInstant(v.createdAt) || !isNullableInstant(v.releasedAt)) return null;
  return { assignmentId: v.assignmentId, teamId: v.teamId, assignedByStaffId: v.assignedByStaffId, createdAt: v.createdAt, releasedAt: v.releasedAt };
}

export function toMember(v: unknown): TeamMember | null {
  if (!isObject(v) || !isBackendUuid(v.memberId) || !isBackendUuid(v.staffId) || !isTeamDuty(v.duty) || typeof v.required !== 'boolean' || !isNullableInstant(v.acknowledgedAt) || !isNullableInstant(v.releasedAt)) return null;
  return { memberId: v.memberId, staffId: v.staffId, duty: v.duty, required: v.required, acknowledgedAt: v.acknowledgedAt, releasedAt: v.releasedAt };
}

export function toReceivingEvent(v: unknown): ReceivingEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || !isBackendUuid(v.resourceId) || typeof v.eventType !== 'string' || v.eventType.length < 1 || v.eventType.length > 120 || !isInstant(v.occurredAt)) return null;
  return { eventId: v.eventId, resourceId: v.resourceId, eventType: v.eventType, occurredAt: v.occurredAt };
}

function toMessage(v: unknown): ReceivingMessage | null {
  if (!isObject(v) || !isBackendUuid(v.messageId) || !isMessageKind(v.kind) || !isSide(v.origin) || !isSide(v.audience) || !isInstant(v.recordedAt) || !isNullableInstant(v.acknowledgedAt)) return null;
  return { messageId: v.messageId, kind: v.kind, origin: v.origin, audience: v.audience, recordedAt: v.recordedAt, acknowledgedAt: v.acknowledgedAt };
}
export const toMessageSnapshot = snapshot(toMessage, MESSAGES_MAX);

export function toPersonnel(v: unknown): ReceivingPersonnel | null {
  if (!isObject(v) || !isBackendUuid(v.staffId) || !isInstant(v.availableUntil) || typeof v.assigned !== 'boolean' || typeof v.emergencyDoctor !== 'boolean' || typeof v.emergencyNurse !== 'boolean') return null;
  return { staffId: v.staffId, availableUntil: v.availableUntil, assigned: v.assigned, emergencyDoctor: v.emergencyDoctor, emergencyNurse: v.emergencyNurse };
}

export function toReservation(v: unknown): RoomReservation | null {
  if (!isObject(v) || !isBackendUuid(v.reservationId) || !isBackendUuid(v.roomId) || !isBackendUuid(v.reservedByStaffId) || !isInstant(v.createdAt) || !isNullableInstant(v.releasedAt)) return null;
  return { reservationId: v.reservationId, roomId: v.roomId, reservedByStaffId: v.reservedByStaffId, createdAt: v.createdAt, releasedAt: v.releasedAt };
}

function toPreparationEvidence(v: unknown): PreparationEvidence | null {
  if (!isObject(v) || !isBackendUuid(v.preparationId) || !isBackendUuid(v.assignedStaffId) || !nullableOr(isPreparationResult)(v.result) || !isNullableInstant(v.recordedAt)) return null;
  return { preparationId: v.preparationId, assignedStaffId: v.assignedStaffId, result: v.result, recordedAt: v.recordedAt };
}

/** One resource row of the published `oneOf` (discriminated by `kind`). */
export function toResource(v: unknown): ReceivingResource | null {
  if (!isObject(v) || !isBackendUuid(v.resourceId)) return null;
  switch (v.kind) {
    case 'TEAM':
      return isTeamCode(v.code) && typeof v.reserved === 'boolean' ? { kind: 'TEAM', resourceId: v.resourceId, code: v.code, reserved: v.reserved } : null;
    case 'ROOM':
      return isTeamCode(v.code) && typeof v.reserved === 'boolean' && typeof v.occupied === 'boolean' ? { kind: 'ROOM', resourceId: v.resourceId, code: v.code, reserved: v.reserved, occupied: v.occupied } : null;
    case 'PREPARATION': {
      if (!isTeamCode(v.code) || !isPreparationKind(v.preparationKind) || typeof v.mandatory !== 'boolean') return null;
      const evidence = optional(v.evidence, toPreparationEvidence);
      return evidence.ok ? { kind: 'PREPARATION', resourceId: v.resourceId, code: v.code, preparationKind: v.preparationKind, mandatory: v.mandatory, evidence: evidence.value } : null;
    }
    case 'SPECIALIZATION':
      return isTeamCode(v.code) ? { kind: 'SPECIALIZATION', resourceId: v.resourceId, code: v.code } : null;
    case 'SPECIALIST_REQUEST':
      return isBackendUuid(v.specializationId) && isNullableUuid(v.assignedStaffId) && isSpecialistStatus(v.status) && isVersion(v.version)
        ? { kind: 'SPECIALIST_REQUEST', resourceId: v.resourceId, specializationId: v.specializationId, assignedStaffId: v.assignedStaffId, status: v.status, version: v.version }
        : null;
    default:
      return null;
  }
}

/** Rows of a resource page must all be of the requested kind (fails closed otherwise). */
export const toResourceOf =
  <K extends ResourceKind>(kind: K) =>
  (v: unknown): ResourceOf<K> | null => {
    const r = toResource(v);
    return r && r.kind === kind ? (r as ResourceOf<K>) : null;
  };

// ---------------------------------------------------------------- operation inventory

/** The 39 P16.07-D operations, by screen concern: the whole `/emergency-team` area. */
export const TEAM_OPERATIONS = {
  // incoming queue and case
  cases: 'listEmergencyReceivingCases',
  case: 'getEmergencyReceivingCase',
  respondToOffer: 'respondToEmergencyReceivingOffer',
  history: 'listEmergencyReceivingHistory',
  // pre-arrival, tracking, arrival
  alerts: 'listEmergencyReceivingAlerts',
  processAlert: 'processEmergencyReceivingAlert',
  tracking: 'getEmergencyReceivingTracking',
  observeArrival: 'observeEmergencyReceivingArrival',
  // team
  assignments: 'listEmergencyReceivingAssignments',
  assignTeam: 'assignEmergencyReceivingTeam',
  members: 'listEmergencyReceivingMembers',
  acknowledgeAssignment: 'acknowledgeEmergencyReceivingAssignment',
  personnel: 'listEmergencyReceivingPersonnel',
  declareAvailability: 'declareEmergencyReceivingAvailability',
  // resources, room, preparations, readiness, release
  resources: 'listEmergencyReceivingResources',
  reservations: 'listEmergencyReceivingReservations',
  reserveRoom: 'reserveEmergencyReceivingRoom',
  assignPreparation: 'assignEmergencyReceivingPreparation',
  recordPreparation: 'recordEmergencyReceivingPreparation',
  confirmReadiness: 'confirmEmergencyReceivingReadiness',
  release: 'releaseEmergencyReceivingResources',
  // specialists
  requestSpecialist: 'requestEmergencyReceivingSpecialist',
  assignSpecialist: 'assignEmergencyReceivingSpecialist',
  cancelSpecialist: 'cancelEmergencyReceivingSpecialist',
  respondSpecialist: 'respondToEmergencyReceivingSpecialist',
  // handover review and acceptance
  handovers: 'listEmergencyReceivingHandovers',
  evidence: 'getEmergencyReceivingHandoverEvidence',
  reviews: 'listEmergencyReceivingHandoverReviews',
  review: 'reviewEmergencyReceivingHandover',
  revisions: 'listEmergencyReceivingHandoverRevisions',
  accept: 'acceptEmergencyReceivingHandover',
  transfer: 'getEmergencyReceivingTransfer',
  // messages
  messages: 'listEmergencyReceivingMessages',
  send: 'sendEmergencyReceivingMessage',
  acknowledgeMessage: 'acknowledgeEmergencyReceivingMessage',
  // unit administration
  configureUnit: 'configureEmergencyReceivingUnit',
  configureTeam: 'configureEmergencyReceivingTeam',
  configureMember: 'configureEmergencyReceivingTeamMember',
  configurePreparation: 'configureEmergencyReceivingPreparation',
} as const satisfies Record<string, OperationId>;

export type TeamOperationKey = keyof typeof TEAM_OPERATIONS;
