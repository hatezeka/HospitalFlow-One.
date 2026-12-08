/**
 * Runtime validation and projection of the 29 P16.08-A Internal Transport
 * operations (`/api/v1/hospitals/internal-transport`) of the pinned P15
 * OpenAPI (docs/p16-08/CONTRACT_SOURCE.md; digest:
 * docs/p16-08/CONTRACT_DIGEST.md § Internal Transport).
 *
 * Every projection accepts exactly the published shape (all required
 * fields, enums, uuid / instant / version formats, numeric and length
 * bounds) and drops unknown fields; a single malformed field rejects the
 * whole row (fail closed). Nothing here derives a lifecycle fact: phase,
 * task status, custody, the awaited return, the applied Care placement,
 * the open escalations, bed occupancy, the Emergency hold, the hygiene
 * evaluation and every reservation are the server's values, shown as
 * returned.
 *
 * Version semantics (docs/p16-08/INTERNAL_TRANSPORT_LIFECYCLE.md § Versions):
 * the `version` of every command body is the REQUEST version of
 * `getInternalTransportRequest` / the list row, exactly as last read;
 * `planId` names the EFFECTIVE plan of that same read.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets

export const TRANSPORT_PHASES = ['REQUESTED', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER', 'COMPLETED', 'CANCELLED'] as const;
export type TransportPhase = (typeof TRANSPORT_PHASES)[number];
export const TRANSPORT_KINDS = ['TEMPORARY', 'PERMANENT'] as const;
export type TransportKind = (typeof TRANSPORT_KINDS)[number];
/** `purpose` of a request row (RETURN only on a return leg). */
export const TRANSPORT_PURPOSES = ['EXAMINATION', 'INTERNAL_SERVICE', 'CARE_RELOCATION', 'RETURN'] as const;
export type TransportPurpose = (typeof TRANSPORT_PURPOSES)[number];
/** `purpose` accepted by createInternalTransportRequest (a return is created only through createInternalTransportReturn). */
export const CREATE_PURPOSES = ['EXAMINATION', 'INTERNAL_SERVICE', 'CARE_RELOCATION'] as const;
export type CreatePurpose = (typeof CREATE_PURPOSES)[number];
export const TRANSPORT_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type TransportPriority = (typeof TRANSPORT_PRIORITIES)[number];
export const TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const ASSIGNMENT_STATUSES = ['OFFERED', 'ACCEPTED', 'REJECTED', 'REVOKED', 'FINISHED'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
export const TRANSPORT_MODES = ['WALKING_ASSISTANCE', 'WHEELCHAIR', 'STRETCHER', 'BED_TRANSPORT'] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];
export const EQUIPMENT_KINDS = ['WHEELCHAIR', 'STRETCHER', 'TRANSPORT_BED'] as const;
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number];
export const ASSIGNMENT_DECISIONS = ['ACCEPT', 'DECLINE'] as const;
export type AssignmentDecision = (typeof ASSIGNMENT_DECISIONS)[number];
export const ESCALATION_REASONS = ['ASSISTANCE', 'SUPERVISOR', 'BLOCKED', 'REASSIGNMENT'] as const;
export type EscalationReason = (typeof ESCALATION_REASONS)[number];
export const RESERVATION_END_REASONS = ['REPLACED', 'CANCELLED', 'CONSUMED'] as const;
export type ReservationEndReason = (typeof RESERVATION_END_REASONS)[number];
/** `view` of listInternalTransportRequests (default ALL). */
export const REQUEST_VIEWS = ['ALL', 'ASSIGNED'] as const;
export type RequestView = (typeof REQUEST_VIEWS)[number];
/** Published bounds. */
export const MODES_MAX = 4;
export const EQUIPMENT_REFERENCE_MAX = 96;
export const STAFF_CODE_MAX = 32;
export const PATIENT_REFERENCE_MAX = 32;
export const EVENT_TYPE_MAX = 48;
const SAFE_INTEGER_MAX = 9007199254740991;

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
export const isPhase = oneOf(TRANSPORT_PHASES);
export const isKind = oneOf(TRANSPORT_KINDS);
export const isPurpose = oneOf(TRANSPORT_PURPOSES);
const isPriority = oneOf(TRANSPORT_PRIORITIES);
const isTaskStatus = oneOf(TASK_STATUSES);
const isAssignmentStatus = oneOf(ASSIGNMENT_STATUSES);
const isMode = oneOf(TRANSPORT_MODES);
export const isEquipmentKind = oneOf(EQUIPMENT_KINDS);
const isEndReason = oneOf(RESERVATION_END_REASONS);
/** Published `integer, exclusiveMinimum 0` revisions. */
const isRevision = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= SAFE_INTEGER_MAX;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= SAFE_INTEGER_MAX;
/** Published `string, maxLength n` (code points). */
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && [...v].length <= max;
const isNullable =
  <T,>(guard: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || guard(v);
const has = (v: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => k in v);

// ---------------------------------------------------------------- projections

/** One transport request (list row and detail share the published shape). */
export type TransportRequest = {
  readonly requestId: string;
  readonly createdAt: Instant;
  readonly version: number;
  readonly planId: string;
  readonly planRevision: number;
  readonly phase: TransportPhase;
  readonly kind: TransportKind;
  readonly purpose: TransportPurpose;
  readonly requestedAt: Instant | null;
  readonly priority: TransportPriority;
  readonly taskStatus: TaskStatus;
  readonly workerStaffId: string | null;
  readonly assignmentId: string | null;
  readonly assignmentStatus: AssignmentStatus | null;
  readonly modeId: string;
  readonly mode: TransportMode;
  readonly equipmentKind: EquipmentKind | null;
  readonly pickupRoomId: string;
  readonly destinationRoomId: string;
  readonly destinationBedId: string | null;
  readonly returnOf: string | null;
  readonly awaitingReturn: boolean;
  readonly custodyActive: boolean;
  readonly originalLocationId: string;
  readonly appliedLocationId: string | null;
  readonly handoverSubmissionId: string | null;
  readonly receivingStaffId: string | null;
  /** Published only to the caller's own ACCEPTED assignment; otherwise null. */
  readonly patientReference: string | null;
  readonly openEscalations: number;
};

const REQUEST_KEYS = [
  'requestId',
  'createdAt',
  'version',
  'planId',
  'planRevision',
  'phase',
  'kind',
  'purpose',
  'requestedAt',
  'priority',
  'taskStatus',
  'workerStaffId',
  'assignmentId',
  'assignmentStatus',
  'modeId',
  'mode',
  'equipmentKind',
  'pickupRoomId',
  'destinationRoomId',
  'destinationBedId',
  'returnOf',
  'awaitingReturn',
  'custodyActive',
  'originalLocationId',
  'appliedLocationId',
  'handoverSubmissionId',
  'receivingStaffId',
  'patientReference',
  'openEscalations',
] as const;

export function toTransportRequest(v: unknown): TransportRequest | null {
  if (!isObject(v) || !has(v, REQUEST_KEYS)) return null;
  if (!isBackendUuid(v.requestId) || !isInstant(v.createdAt) || !isVersion(v.version) || !isBackendUuid(v.planId) || !isRevision(v.planRevision)) return null;
  if (!isPhase(v.phase) || !isKind(v.kind) || !isPurpose(v.purpose) || !isNullableInstant(v.requestedAt) || !isPriority(v.priority) || !isTaskStatus(v.taskStatus)) return null;
  if (!isNullableUuid(v.workerStaffId) || !isNullableUuid(v.assignmentId) || !isNullable(isAssignmentStatus)(v.assignmentStatus)) return null;
  if (!isBackendUuid(v.modeId) || !isMode(v.mode) || !isNullable(isEquipmentKind)(v.equipmentKind)) return null;
  if (!isBackendUuid(v.pickupRoomId) || !isBackendUuid(v.destinationRoomId) || !isNullableUuid(v.destinationBedId) || !isNullableUuid(v.returnOf)) return null;
  if (typeof v.awaitingReturn !== 'boolean' || typeof v.custodyActive !== 'boolean' || !isBackendUuid(v.originalLocationId) || !isNullableUuid(v.appliedLocationId)) return null;
  if (!isNullableUuid(v.handoverSubmissionId) || !isNullableUuid(v.receivingStaffId) || !(v.patientReference === null || isText(v.patientReference, PATIENT_REFERENCE_MAX)) || !isCount(v.openEscalations)) return null;
  const out = {} as Record<string, unknown>;
  for (const k of REQUEST_KEYS) out[k] = v[k];
  return out as TransportRequest;
}

/** One mode of the hospital catalog (`active` as returned; inactive modes cannot be used for new requests). */
export type TransportModeRow = { readonly modeId: string; readonly code: TransportMode; readonly equipmentKind: EquipmentKind | null; readonly active: boolean; readonly version: number };
function toModeRow(v: unknown): TransportModeRow | null {
  if (!isObject(v) || !isBackendUuid(v.modeId) || !isMode(v.code) || !('equipmentKind' in v) || !isNullable(isEquipmentKind)(v.equipmentKind) || typeof v.active !== 'boolean' || !isVersion(v.version)) return null;
  return { modeId: v.modeId, code: v.code, equipmentKind: v.equipmentKind, active: v.active, version: v.version };
}
/** The bounded mode catalog (`items`, at most four). */
export function toModeCatalog(v: unknown): { readonly items: readonly TransportModeRow[] } | null {
  if (!isObject(v) || !Array.isArray(v.items) || v.items.length > MODES_MAX) return null;
  const items = v.items.map(toModeRow);
  return items.every((x): x is TransportModeRow => x !== null) ? { items } : null;
}

/** A canonical equipment asset as Transport sees it (registry and reservation are owned by Equipment). */
export type TransportEquipment = { readonly equipmentId: string; readonly reference: string; readonly kind: EquipmentKind; readonly operationallyAvailable: boolean; readonly reserved: boolean; readonly version: number };
export function toEquipment(v: unknown): TransportEquipment | null {
  if (!isObject(v) || !isBackendUuid(v.equipmentId) || !isText(v.reference, EQUIPMENT_REFERENCE_MAX) || !isEquipmentKind(v.kind)) return null;
  if (typeof v.operationallyAvailable !== 'boolean' || typeof v.reserved !== 'boolean' || !isVersion(v.version)) return null;
  return { equipmentId: v.equipmentId, reference: v.reference, kind: v.kind, operationallyAvailable: v.operationallyAvailable, reserved: v.reserved, version: v.version };
}

/** Destination facts of the EFFECTIVE plan (topology, Care occupancy, Emergency hold, hygiene). */
export type DestinationEvaluation = { readonly checkId: string; readonly checkedAt: Instant; readonly policyVersion: number | null; readonly satisfied: boolean };
export type Destination = {
  readonly planId: string;
  readonly planRevision: number;
  readonly roomId: string;
  readonly bedId: string | null;
  readonly topologyCurrent: boolean;
  readonly bedOccupied: boolean;
  readonly emergencyReserved: boolean;
  readonly hygienePolicyVersion: number | null;
  readonly lastEvaluation: DestinationEvaluation | null;
};
function toEvaluation(v: unknown): DestinationEvaluation | null {
  if (!isObject(v) || !isBackendUuid(v.checkId) || !isInstant(v.checkedAt) || !('policyVersion' in v) || !isNullable(isVersion)(v.policyVersion) || typeof v.satisfied !== 'boolean') return null;
  return { checkId: v.checkId, checkedAt: v.checkedAt, policyVersion: v.policyVersion, satisfied: v.satisfied };
}
export function toDestination(v: unknown): Destination | null {
  if (!isObject(v) || !has(v, ['bedId', 'hygienePolicyVersion', 'lastEvaluation'])) return null;
  if (!isBackendUuid(v.planId) || !isRevision(v.planRevision) || !isBackendUuid(v.roomId) || !isNullableUuid(v.bedId)) return null;
  if (typeof v.topologyCurrent !== 'boolean' || typeof v.bedOccupied !== 'boolean' || typeof v.emergencyReserved !== 'boolean' || !isNullable(isVersion)(v.hygienePolicyVersion)) return null;
  const lastEvaluation = v.lastEvaluation === null ? null : toEvaluation(v.lastEvaluation);
  if (v.lastEvaluation !== null && lastEvaluation === null) return null;
  return { planId: v.planId, planRevision: v.planRevision, roomId: v.roomId, bedId: v.bedId, topologyCurrent: v.topologyCurrent, bedOccupied: v.bedOccupied, emergencyReserved: v.emergencyReserved, hygienePolicyVersion: v.hygienePolicyVersion, lastEvaluation };
}

/** The exclusive destination-bed reservation of the request (not availability, not occupancy). */
export type DestinationReservation = {
  readonly reservationId: string;
  readonly planId: string;
  readonly planRevision: number;
  readonly roomId: string;
  readonly bedId: string;
  readonly reservedAt: Instant;
  readonly endedAt: Instant | null;
  readonly endReason: ReservationEndReason | null;
  readonly legacy: boolean;
};
function toReservation(v: unknown): DestinationReservation | null {
  if (!isObject(v) || !has(v, ['endedAt', 'endReason'])) return null;
  if (!isBackendUuid(v.reservationId) || !isBackendUuid(v.planId) || !isRevision(v.planRevision) || !isBackendUuid(v.roomId) || !isBackendUuid(v.bedId)) return null;
  if (!isInstant(v.reservedAt) || !isNullableInstant(v.endedAt) || !isNullable(isEndReason)(v.endReason) || typeof v.legacy !== 'boolean') return null;
  return { reservationId: v.reservationId, planId: v.planId, planRevision: v.planRevision, roomId: v.roomId, bedId: v.bedId, reservedAt: v.reservedAt, endedAt: v.endedAt, endReason: v.endReason, legacy: v.legacy };
}
export function toReservationView(v: unknown): { readonly reservation: DestinationReservation | null } | null {
  if (!isObject(v) || !('reservation' in v)) return null;
  if (v.reservation === null) return { reservation: null };
  const reservation = toReservation(v.reservation);
  return reservation ? { reservation } : null;
}

/** A transport worker of the pickup department (published for the coordinator only). */
export type TransportWorker = { readonly staffId: string; readonly staffCode: string; readonly assigned: boolean };
export function toWorker(v: unknown): TransportWorker | null {
  if (!isObject(v) || !isBackendUuid(v.staffId) || !isText(v.staffCode, STAFF_CODE_MAX) || typeof v.assigned !== 'boolean') return null;
  return { staffId: v.staffId, staffCode: v.staffCode, assigned: v.assigned };
}

export type TransportEvent = { readonly eventId: string; readonly resourceId: string; readonly eventType: string; readonly occurredAt: Instant };
export function toEvent(v: unknown): TransportEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || !isBackendUuid(v.resourceId) || !isText(v.eventType, EVENT_TYPE_MAX) || !isInstant(v.occurredAt)) return null;
  return { eventId: v.eventId, resourceId: v.resourceId, eventType: v.eventType, occurredAt: v.occurredAt };
}

export type TransportPlan = {
  readonly planId: string;
  readonly revision: number;
  readonly effective: boolean;
  readonly pickupRoomId: string;
  readonly destinationRoomId: string;
  readonly destinationBedId: string | null;
  readonly requestedAt: Instant | null;
  readonly createdAt: Instant;
};
export function toPlan(v: unknown): TransportPlan | null {
  if (!isObject(v) || !has(v, ['destinationBedId', 'requestedAt'])) return null;
  if (!isBackendUuid(v.planId) || !isRevision(v.revision) || typeof v.effective !== 'boolean' || !isBackendUuid(v.pickupRoomId) || !isBackendUuid(v.destinationRoomId)) return null;
  if (!isNullableUuid(v.destinationBedId) || !isNullableInstant(v.requestedAt) || !isInstant(v.createdAt)) return null;
  return { planId: v.planId, revision: v.revision, effective: v.effective, pickupRoomId: v.pickupRoomId, destinationRoomId: v.destinationRoomId, destinationBedId: v.destinationBedId, requestedAt: v.requestedAt, createdAt: v.createdAt };
}

export type TransportAssignment = { readonly assignmentId: string; readonly staffId: string; readonly status: AssignmentStatus; readonly createdAt: Instant; readonly endedAt: Instant | null };
export function toAssignment(v: unknown): TransportAssignment | null {
  if (!isObject(v) || !('endedAt' in v) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.staffId) || !isAssignmentStatus(v.status) || !isInstant(v.createdAt) || !isNullableInstant(v.endedAt)) return null;
  return { assignmentId: v.assignmentId, staffId: v.staffId, status: v.status, createdAt: v.createdAt, endedAt: v.endedAt };
}

/** Event types the mapping recognises as an escalation that the coordinator may resolve (the event `resourceId` is the escalation). */
export const ESCALATED_EVENT = 'transport.condition.escalated';
export const RESOLVED_EVENT = 'transport.condition.resolved';

// ---------------------------------------------------------------- the 29 operations of the area

/** Every Internal Transport operation, by the screen concern that uses it (docs/p16-08/SCREEN_OPERATION_MAPPING.md § A). */
export const TRANSPORT_OPERATIONS = {
  listModes: 'listInternalTransportModes',
  listEquipment: 'listInternalTransportEquipment',
  listRequests: 'listInternalTransportRequests',
  getRequest: 'getInternalTransportRequest',
  createRequest: 'createInternalTransportRequest',
  reschedule: 'rescheduleInternalTransport',
  createReturn: 'createInternalTransportReturn',
  listWorkers: 'listInternalTransportWorkers',
  listAssignments: 'listInternalTransportAssignments',
  assign: 'assignInternalTransportWorker',
  respond: 'respondToInternalTransportAssignment',
  reserveEquipment: 'reserveInternalTransportEquipment',
  releaseEquipment: 'releaseInternalTransportEquipment',
  getDestination: 'getInternalTransportDestination',
  evaluateDestination: 'evaluateInternalTransportDestination',
  getDestinationReservation: 'getInternalTransportDestinationReservation',
  reserveDestination: 'reserveInternalTransportDestination',
  pickup: 'confirmInternalTransportPickup',
  start: 'startInternalTransportMovement',
  arrival: 'confirmInternalTransportArrival',
  submitHandover: 'submitInternalTransportHandover',
  confirmHandover: 'confirmInternalTransportHandover',
  careTransfer: 'applyInternalTransportCareLocationTransfer',
  complete: 'completeInternalTransportRequest',
  cancel: 'cancelInternalTransportRequest',
  escalate: 'escalateInternalTransportRequest',
  resolveEscalation: 'resolveInternalTransportEscalation',
  listEvents: 'listInternalTransportEvents',
  listPlans: 'listInternalTransportPlans',
} as const satisfies Record<string, OperationId>;
export type TransportOperationKey = keyof typeof TRANSPORT_OPERATIONS;
export const TRANSPORT_OPERATION_IDS: readonly OperationId[] = Object.values(TRANSPORT_OPERATIONS);
