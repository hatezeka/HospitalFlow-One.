/**
 * Runtime validation and projection of the 38 P16.08-D Radiology
 * operations (`/api/v1/hospitals/radiology`) of the pinned P15 OpenAPI
 * (docs/p16-08/CONTRACT_SOURCE.md; digest: docs/p16-08/CONTRACT_DIGEST.md
 * § D Radiology).
 *
 * Every projection accepts exactly the published shape (all required
 * fields, enums, uuid / instant / version formats, numeric and length
 * bounds, the published code patterns) and drops unknown fields; a single
 * malformed field rejects the whole row (fail closed). Nothing here derives
 * a radiology fact: the order and task status, the disposition, the
 * execution status (including INTERRUPTION_REQUIRED), the reservation phase
 * (including the item projection REVIEW_REQUIRED), `effective`, `important`
 * and `acknowledgedAt` are the server's values, shown as returned.
 *
 * There is no image, no viewer, no link, no DICOM and no RIS / PACS: a study
 * is metadata (source system, accession, registration instant) and a report
 * is the human-authored narrative exactly as returned. No finding,
 * impression or interpretation exists anywhere in this feature.
 *
 * Version semantics (docs/p16-08/RADIOLOGY_LIFECYCLE.md § 4): every command
 * except the creation of an order carries the ORDER `version` exactly as
 * last read; the catalog commands carry the examination TYPE `version`.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets

export const MODALITIES = ['XRAY', 'CT', 'MRI', 'ULTRASOUND', 'MAMMOGRAPHY', 'OTHER'] as const;
export type Modality = (typeof MODALITIES)[number];
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const ORDER_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const DISPOSITIONS = ['REJECTED', 'CANCELLED'] as const;
export type Disposition = (typeof DISPOSITIONS)[number];
export const EXECUTION_STATES = ['RUNNING', 'COMPLETED', 'INTERRUPTED'] as const;
export type ExecutionState = (typeof EXECUTION_STATES)[number];
/** The item projection adds INTERRUPTION_REQUIRED (a restriction during use). */
export const EXECUTION_STATUSES = [...EXECUTION_STATES, 'INTERRUPTION_REQUIRED'] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];
/** The canonical reservation phase of a schedule (Equipment's temporal gate). */
export const RESERVATION_PHASES = ['RELEASED', 'CANCELLED', 'COMPLETED', 'MISSED', 'OVERRUN', 'ACTIVE', 'IMMEDIATE_HELD', 'MISSED_PENDING', 'CONFIRMED', 'PLANNED'] as const;
export type ReservationPhase = (typeof RESERVATION_PHASES)[number];
/** The item projection adds REVIEW_REQUIRED (a restriction before the start). */
export const ITEM_PHASES = [...RESERVATION_PHASES, 'REVIEW_REQUIRED'] as const;
export type ItemPhase = (typeof ITEM_PHASES)[number];
export const SCHEDULE_END_REASONS = ['RESCHEDULED', 'CANCELLED', 'MISSED', 'COMPLETED'] as const;
export type ScheduleEndReason = (typeof SCHEDULE_END_REASONS)[number];
export const EQUIPMENT_CATEGORIES = ['WHEELCHAIR', 'STRETCHER', 'TRANSPORT_BED', 'LABORATORY_EQUIPMENT', 'RADIOLOGY_EQUIPMENT', 'EMERGENCY_EQUIPMENT', 'GENERAL_HOSPITAL_EQUIPMENT'] as const;
export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number];
export const EQUIPMENT_CAPABILITIES = ['PATIENT_MOVEMENT', 'SPECIMEN_PROCESSING', 'IMAGING_SUPPORT', 'EMERGENCY_SUPPORT', 'GENERAL_USE'] as const;
export type EquipmentCapability = (typeof EQUIPMENT_CAPABILITIES)[number];
export const LEGS = ['OUTBOUND', 'RETURN'] as const;
export type Leg = (typeof LEGS)[number];
export const TRANSPORT_PHASES = ['REQUESTED', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER', 'COMPLETED', 'CANCELLED'] as const;
export type TransportPhase = (typeof TRANSPORT_PHASES)[number];
/** Review rejection and item cancellation share the published reason set. */
export const ITEM_REASONS = ['ORDERING_REVIEW', 'CONTEXT_UNRESOLVED', 'RESOURCE_UNAVAILABLE', 'DUPLICATE_REQUEST'] as const;
export type ItemReason = (typeof ITEM_REASONS)[number];
export const VERIFY_REJECTION_REASONS = ['CONTENT_REVIEW', 'EVIDENCE_REVIEW', 'DOCUMENTATION_REVIEW'] as const;
export type VerifyRejectionReason = (typeof VERIFY_REJECTION_REASONS)[number];
export const CORRECTION_REASONS = ['DOCUMENTATION_CORRECTION', 'CONTENT_CORRECTION', 'VERIFIER_REQUEST'] as const;
export type CorrectionReason = (typeof CORRECTION_REASONS)[number];

/** Published bounds and patterns. */
export const LABEL_MAX = 120;
export const ITEMS_MAX = 32;
export const REQUIREMENTS_MAX = 32;
export const NARRATIVE_MAX = 8000;
export const EVENT_TYPE_MAX = 100;
export const TIME_ZONE_MAX = 64;
export const DURATION_MIN = 1;
export const DURATION_MAX = 86400;
export const VALIDITY_MIN = 1;
export const VALIDITY_MAX = 10080;
export const STUDY_UID_MAX = 64;
export const CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,23}$/;
export const SOURCE_SYSTEM_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$/;
export const ACCESSION_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,47}$/;
export const EXTERNAL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
export const STUDY_UID_PATTERN = /^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))+$/;
/** The LOCAL study source: no external identifier and no UID ([RC] § Referenca e studimit). */
export const LOCAL_SOURCE = 'LOCAL';
const INT_MAX = 2147483647;

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
const isModality = oneOf(MODALITIES);
const isPriority = oneOf(PRIORITIES);
const isOrderStatus = oneOf(ORDER_STATUSES);
const isTaskStatus = oneOf(TASK_STATUSES);
const isDisposition = oneOf(DISPOSITIONS);
const isExecutionState = oneOf(EXECUTION_STATES);
const isExecutionStatus = oneOf(EXECUTION_STATUSES);
const isReservationPhase = oneOf(RESERVATION_PHASES);
const isItemPhase = oneOf(ITEM_PHASES);
const isEndReason = oneOf(SCHEDULE_END_REASONS);
const isCategory = oneOf(EQUIPMENT_CATEGORIES);
const isCapability = oneOf(EQUIPMENT_CAPABILITIES);
const isLeg = oneOf(LEGS);
const isTransportPhase = oneOf(TRANSPORT_PHASES);
const isVerifyRejection = oneOf(VERIFY_REJECTION_REASONS);
const isCorrectionReason = oneOf(CORRECTION_REASONS);
/** Published `string, maxLength n` (code points; may be empty). */
const isBounded = (v: unknown, max: number): v is string => typeof v === 'string' && [...v].length <= max;
/** Published `string, minLength 1, maxLength n`. */
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && [...v].length <= max;
const isCount = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max;
const isRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const isPositive = (v: unknown): v is number => isRange(v, 1, INT_MAX);
const isMatch = (v: unknown, pattern: RegExp): v is string => typeof v === 'string' && pattern.test(v);
const nullableOf =
  <T,>(guard: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || guard(v);
const has = (v: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => k in v);
const listOf = <T,>(v: unknown, project: (x: unknown) => T | null, max: number): T[] | null => {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: T[] = [];
  for (const x of v) {
    const p = project(x);
    if (p === null) return null;
    out.push(p);
  }
  return out;
};

// ---------------------------------------------------------------- catalog

export type CatalogEntry = {
  readonly typeId: string;
  readonly code: string;
  /** The examination TYPE version (catalog commands carry it). */
  readonly version: number;
  readonly revisionId: string;
  readonly revision: number;
  readonly label: string;
  readonly modality: Modality;
  readonly durationSeconds: number;
  readonly requiresStudy: boolean;
};
export function toCatalogEntry(v: unknown): CatalogEntry | null {
  if (!isObject(v)) return null;
  const { typeId, code, version, revisionId, revision, label, modality, durationSeconds, requiresStudy } = v;
  if (!isBackendUuid(typeId) || !isMatch(code, CODE_PATTERN) || !isVersion(version) || !isBackendUuid(revisionId) || !isPositive(revision)) return null;
  if (!isText(label, LABEL_MAX) || !isModality(modality) || !isRange(durationSeconds, DURATION_MIN, DURATION_MAX) || typeof requiresStudy !== 'boolean') return null;
  return { typeId, code, version, revisionId, revision, label, modality, durationSeconds, requiresStudy };
}

export type Requirement = { readonly requirementId: string; readonly code: string; readonly label: string; readonly required: boolean; readonly validityMinutes: number | null };
function toRequirement(v: unknown): Requirement | null {
  if (!isObject(v) || !has(v, ['validityMinutes'])) return null;
  const { requirementId, code, label, required, validityMinutes } = v;
  if (!isBackendUuid(requirementId) || !isMatch(code, CODE_PATTERN) || !isText(label, LABEL_MAX) || typeof required !== 'boolean') return null;
  if (!(validityMinutes === null || isRange(validityMinutes, VALIDITY_MIN, VALIDITY_MAX))) return null;
  return { requirementId, code, label, required, validityMinutes };
}

export type Revision = {
  readonly revisionId: string;
  readonly typeId: string;
  readonly departmentId: string;
  readonly code: string;
  readonly revision: number;
  readonly label: string;
  readonly modality: Modality;
  readonly durationSeconds: number;
  readonly requiresStudy: boolean;
  readonly equipmentCategory: EquipmentCategory;
  readonly equipmentCapability: EquipmentCapability;
  readonly specializationId: string;
  readonly publishedAt: Instant;
  readonly requirements: readonly Requirement[];
};
export function toRevision(v: unknown): Revision | null {
  if (!isObject(v)) return null;
  const { revisionId, typeId, departmentId, code, revision, label, modality, durationSeconds, requiresStudy, equipmentCategory, equipmentCapability, specializationId, publishedAt } = v;
  if (!isBackendUuid(revisionId) || !isBackendUuid(typeId) || !isBackendUuid(departmentId) || !isMatch(code, CODE_PATTERN) || !isPositive(revision)) return null;
  if (!isText(label, LABEL_MAX) || !isModality(modality) || !isRange(durationSeconds, DURATION_MIN, DURATION_MAX) || typeof requiresStudy !== 'boolean') return null;
  if (!isCategory(equipmentCategory) || !isCapability(equipmentCapability) || !isBackendUuid(specializationId) || !isInstant(publishedAt)) return null;
  const requirements = listOf(v.requirements, toRequirement, REQUIREMENTS_MAX);
  if (!requirements) return null;
  return { revisionId, typeId, departmentId, code, revision, label, modality, durationSeconds, requiresStudy, equipmentCategory, equipmentCapability, specializationId, publishedAt, requirements };
}

// ---------------------------------------------------------------- orders and items

export type Order = {
  readonly orderId: string;
  readonly patientId: string;
  readonly encounterId: string;
  readonly sourceDepartmentId: string;
  readonly departmentId: string;
  readonly requesterStaffId: string;
  readonly version: number;
  readonly orderedAt: Instant;
  readonly status: OrderStatus;
  readonly priority: Priority;
  readonly totalItems: number;
  readonly resolvedItems: number;
};
export function toOrder(v: unknown): Order | null {
  if (!isObject(v)) return null;
  const { orderId, patientId, encounterId, sourceDepartmentId, departmentId, requesterStaffId, version, orderedAt, status, priority, totalItems, resolvedItems } = v;
  if (![orderId, patientId, encounterId, sourceDepartmentId, departmentId, requesterStaffId].every(isBackendUuid) || !isVersion(version) || !isInstant(orderedAt)) return null;
  if (!isOrderStatus(status) || !isPriority(priority) || !isCount(totalItems, ITEMS_MAX) || !isCount(resolvedItems, ITEMS_MAX)) return null;
  return {
    orderId: orderId as string,
    patientId: patientId as string,
    encounterId: encounterId as string,
    sourceDepartmentId: sourceDepartmentId as string,
    departmentId: departmentId as string,
    requesterStaffId: requesterStaffId as string,
    version,
    orderedAt,
    status,
    priority,
    totalItems,
    resolvedItems,
  };
}

export type OrderItem = {
  readonly itemId: string;
  readonly code: string;
  readonly examRevisionId: string;
  readonly reviewedAt: Instant | null;
  readonly disposition: Disposition | null;
  readonly taskStatus: TaskStatus;
  readonly executionId: string | null;
  readonly executionStatus: ExecutionStatus | null;
  readonly latestScheduleId: string | null;
  readonly reservationPhase: ItemPhase | null;
  readonly arrivalId: string | null;
  readonly effectiveReleaseId: string | null;
};
const ITEM_NULLABLE = ['reviewedAt', 'disposition', 'executionId', 'executionStatus', 'latestScheduleId', 'reservationPhase', 'arrivalId', 'effectiveReleaseId'] as const;
function toItem(v: unknown): OrderItem | null {
  if (!isObject(v) || !has(v, ITEM_NULLABLE)) return null;
  const { itemId, code, examRevisionId, reviewedAt, disposition, taskStatus, executionId, executionStatus, latestScheduleId, reservationPhase, arrivalId, effectiveReleaseId } = v;
  if (!isBackendUuid(itemId) || !isMatch(code, CODE_PATTERN) || !isBackendUuid(examRevisionId) || !isNullableInstant(reviewedAt) || !nullableOf(isDisposition)(disposition) || !isTaskStatus(taskStatus)) return null;
  if (!isNullableUuid(executionId) || !nullableOf(isExecutionStatus)(executionStatus) || !isNullableUuid(latestScheduleId) || !nullableOf(isItemPhase)(reservationPhase)) return null;
  if (!isNullableUuid(arrivalId) || !isNullableUuid(effectiveReleaseId)) return null;
  return { itemId, code, examRevisionId, reviewedAt, disposition, taskStatus, executionId, executionStatus, latestScheduleId, reservationPhase, arrivalId, effectiveReleaseId };
}
export function toItems(v: unknown): { readonly items: readonly OrderItem[] } | null {
  if (!isObject(v)) return null;
  const items = listOf(v.items, toItem, ITEMS_MAX);
  return items ? { items } : null;
}

export type HistoryEntry = { readonly eventId: string; readonly eventType: string; readonly resourceId: string; readonly recordedAt: Instant };
export function toHistoryEntry(v: unknown): HistoryEntry | null {
  if (!isObject(v)) return null;
  const { eventId, eventType, resourceId, recordedAt } = v;
  if (!isBackendUuid(eventId) || !isBounded(eventType, EVENT_TYPE_MAX) || !isBackendUuid(resourceId) || !isInstant(recordedAt)) return null;
  return { eventId, eventType, resourceId, recordedAt };
}

// ---------------------------------------------------------------- schedules and equipment candidates

export type Candidate = { readonly assetId: string; readonly assetCode: string; readonly displayName: string; readonly category: EquipmentCategory; readonly capability: EquipmentCapability };
export function toCandidate(v: unknown): Candidate | null {
  if (!isObject(v)) return null;
  const { assetId, assetCode, displayName, category, capability } = v;
  if (!isBackendUuid(assetId) || typeof assetCode !== 'string' || typeof displayName !== 'string' || !isCategory(category) || !isCapability(capability)) return null;
  return { assetId, assetCode, displayName, category, capability };
}

export type Schedule = {
  readonly scheduleId: string;
  readonly revision: number;
  readonly assetId: string;
  readonly roomId: string;
  readonly operatorStaffId: string;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly timeZone: string;
  readonly endReason: ScheduleEndReason | null;
  readonly reservationId: string;
  readonly reservationPhase: ReservationPhase;
  readonly confirmedAt: Instant | null;
  readonly startedAt: Instant | null;
  readonly releasedAt: Instant | null;
  readonly executionId: string | null;
  readonly executionState: ExecutionState | null;
  readonly executionEndedAt: Instant | null;
};
const SCHEDULE_NULLABLE = ['endReason', 'confirmedAt', 'startedAt', 'releasedAt', 'executionId', 'executionState', 'executionEndedAt'] as const;
export function toSchedule(v: unknown): Schedule | null {
  if (!isObject(v) || !has(v, SCHEDULE_NULLABLE)) return null;
  const { scheduleId, revision, assetId, roomId, operatorStaffId, startsAt, endsAt, timeZone, endReason, reservationId, reservationPhase, confirmedAt, startedAt, releasedAt, executionId, executionState, executionEndedAt } = v;
  if (!isBackendUuid(scheduleId) || !isPositive(revision) || !isBackendUuid(assetId) || !isBackendUuid(roomId) || !isBackendUuid(operatorStaffId)) return null;
  if (!isInstant(startsAt) || !isInstant(endsAt) || !isBounded(timeZone, TIME_ZONE_MAX) || !nullableOf(isEndReason)(endReason) || !isBackendUuid(reservationId) || !isReservationPhase(reservationPhase)) return null;
  if (!isNullableInstant(confirmedAt) || !isNullableInstant(startedAt) || !isNullableInstant(releasedAt) || !isNullableUuid(executionId) || !nullableOf(isExecutionState)(executionState) || !isNullableInstant(executionEndedAt)) return null;
  return { scheduleId, revision, assetId, roomId, operatorStaffId, startsAt, endsAt, timeZone, endReason, reservationId, reservationPhase, confirmedAt, startedAt, releasedAt, executionId, executionState, executionEndedAt };
}

// ---------------------------------------------------------------- preparation, arrival, clearance, transport links

export type Evidence = { readonly evidenceId: string; readonly ready: boolean; readonly recordedByStaffId: string; readonly recordedAt: Instant; readonly expiresAt: Instant | null };
function toEvidence(v: unknown): Evidence | null {
  if (!isObject(v) || !has(v, ['expiresAt'])) return null;
  const { evidenceId, ready, recordedByStaffId, recordedAt, expiresAt } = v;
  if (!isBackendUuid(evidenceId) || typeof ready !== 'boolean' || !isBackendUuid(recordedByStaffId) || !isInstant(recordedAt) || !isNullableInstant(expiresAt)) return null;
  return { evidenceId, ready, recordedByStaffId, recordedAt, expiresAt };
}
export type PreparationRequirement = Requirement & { readonly evidence: Evidence | null };
function toPreparationRequirement(v: unknown): PreparationRequirement | null {
  if (!isObject(v) || !has(v, ['evidence'])) return null;
  const base = toRequirement({ requirementId: v.requirementId, code: v.code, label: v.label, required: v.required, validityMinutes: v.validityMinutes });
  if (!base) return null;
  const evidence = v.evidence === null ? null : toEvidence(v.evidence);
  if (v.evidence !== null && evidence === null) return null;
  return { ...base, evidence };
}
export type Arrival = { readonly arrivalId: string; readonly receivedByStaffId: string; readonly arrivedAt: Instant };
export type Clearance = { readonly clearanceId: string; readonly approved: boolean; readonly recordedByStaffId: string; readonly recordedAt: Instant };
export type Preparation = { readonly scheduleId: string; readonly arrival: Arrival | null; readonly clearance: Clearance | null; readonly requirements: readonly PreparationRequirement[] };
export function toPreparation(v: unknown): Preparation | null {
  if (!isObject(v) || !has(v, ['arrival', 'clearance'])) return null;
  const { scheduleId, arrival: a, clearance: c } = v;
  if (!isBackendUuid(scheduleId)) return null;
  let arrival: Arrival | null = null;
  if (a !== null) {
    if (!isObject(a) || !isBackendUuid(a.arrivalId) || !isBackendUuid(a.receivedByStaffId) || !isInstant(a.arrivedAt)) return null;
    arrival = { arrivalId: a.arrivalId, receivedByStaffId: a.receivedByStaffId, arrivedAt: a.arrivedAt };
  }
  let clearance: Clearance | null = null;
  if (c !== null) {
    if (!isObject(c) || !isBackendUuid(c.clearanceId) || typeof c.approved !== 'boolean' || !isBackendUuid(c.recordedByStaffId) || !isInstant(c.recordedAt)) return null;
    clearance = { clearanceId: c.clearanceId, approved: c.approved, recordedByStaffId: c.recordedByStaffId, recordedAt: c.recordedAt };
  }
  const requirements = listOf(v.requirements, toPreparationRequirement, REQUIREMENTS_MAX);
  if (!requirements) return null;
  return { scheduleId, arrival, clearance, requirements };
}

export type TransportLink = { readonly transportRequestId: string; readonly leg: Leg; readonly linkedRevision: number; readonly effectiveRevision: number; readonly phase: TransportPhase };
function toTransportLink(v: unknown): TransportLink | null {
  if (!isObject(v)) return null;
  const { transportRequestId, leg, linkedRevision, effectiveRevision, phase } = v;
  if (!isBackendUuid(transportRequestId) || !isLeg(leg) || !isPositive(linkedRevision) || !isPositive(effectiveRevision) || !isTransportPhase(phase)) return null;
  return { transportRequestId, leg, linkedRevision, effectiveRevision, phase };
}
export function toTransportLinks(v: unknown): { readonly links: readonly TransportLink[] } | null {
  if (!isObject(v)) return null;
  const links = listOf(v.links, toTransportLink, 2);
  return links ? { links } : null;
}

// ---------------------------------------------------------------- studies (metadata only) and reports

export type Study = { readonly studyId: string; readonly sourceSystem: string; readonly accession: string; readonly registeredAt: Instant };
export function toStudy(v: unknown): Study | null {
  if (!isObject(v)) return null;
  const { studyId, sourceSystem, accession, registeredAt } = v;
  if (!isBackendUuid(studyId) || !isMatch(sourceSystem, SOURCE_SYSTEM_PATTERN) || !isMatch(accession, ACCESSION_PATTERN) || !isInstant(registeredAt)) return null;
  return { studyId, sourceSystem, accession, registeredAt };
}

export type ReportVersion = {
  readonly versionId: string;
  readonly number: number;
  readonly authorStaffId: string;
  readonly recordedAt: Instant;
  readonly submitted: boolean;
  readonly approved: boolean | null;
  readonly rejectionReason: VerifyRejectionReason | null;
  readonly releaseId: string | null;
  readonly replacesNumber: number | null;
  readonly correctionReason: CorrectionReason | null;
  /** The human-authored narrative, exactly as returned. */
  readonly narrative: string;
  readonly studyId: string | null;
};
const VERSION_NULLABLE = ['approved', 'rejectionReason', 'releaseId', 'replacesNumber', 'correctionReason', 'studyId'] as const;
export function toReportVersion(v: unknown): ReportVersion | null {
  if (!isObject(v) || !has(v, VERSION_NULLABLE)) return null;
  const { versionId, number, authorStaffId, recordedAt, submitted, approved, rejectionReason, releaseId, replacesNumber, correctionReason, narrative, studyId } = v;
  if (!isBackendUuid(versionId) || !isPositive(number) || !isBackendUuid(authorStaffId) || !isInstant(recordedAt) || typeof submitted !== 'boolean' || !(approved === null || typeof approved === 'boolean')) return null;
  if (!nullableOf(isVerifyRejection)(rejectionReason) || !isNullableUuid(releaseId) || !(replacesNumber === null || isPositive(replacesNumber)) || !nullableOf(isCorrectionReason)(correctionReason)) return null;
  if (!isText(narrative, NARRATIVE_MAX) || !isNullableUuid(studyId)) return null;
  return { versionId, number, authorStaffId, recordedAt, submitted, approved, rejectionReason, releaseId, replacesNumber, correctionReason, narrative, studyId };
}

export type ReportRelease = {
  readonly releaseId: string;
  readonly itemId: string;
  readonly versionId: string;
  readonly number: number;
  readonly effective: boolean;
  readonly important: boolean;
  readonly releasedAt: Instant;
  /** The released narrative, exactly as returned. */
  readonly narrative: string;
  readonly studyId: string | null;
  /** The reading actor's own acknowledgement of THIS release, as returned. */
  readonly acknowledgedAt: Instant | null;
};
export function toReportRelease(v: unknown): ReportRelease | null {
  if (!isObject(v) || !has(v, ['studyId', 'acknowledgedAt'])) return null;
  const { releaseId, itemId, versionId, number, effective, important, releasedAt, narrative, studyId, acknowledgedAt } = v;
  if (!isBackendUuid(releaseId) || !isBackendUuid(itemId) || !isBackendUuid(versionId) || !isPositive(number) || typeof effective !== 'boolean' || typeof important !== 'boolean') return null;
  if (!isInstant(releasedAt) || !isText(narrative, NARRATIVE_MAX) || !isNullableUuid(studyId) || !isNullableInstant(acknowledgedAt)) return null;
  return { releaseId, itemId, versionId, number, effective, important, releasedAt, narrative, studyId, acknowledgedAt };
}

// ---------------------------------------------------------------- command results and the operation table

export const COMMAND_RESULT_FIELDS = [
  'typeId',
  'revisionId',
  'orderId',
  'itemId',
  'assignmentId',
  'scheduleId',
  'evidenceId',
  'clearanceId',
  'arrivalId',
  'transportLinkId',
  'executionId',
  'studyId',
  'versionId',
  'releaseId',
  'acknowledgementId',
] as const;
export type CommandResultField = (typeof COMMAND_RESULT_FIELDS)[number];
export const resultId = (field: CommandResultField) => idOf(field);

export const RADIOLOGY_OPERATIONS = {
  catalog: 'readRadiologyCatalog',
  revision: 'readRadiologyRevision',
  configureType: 'configureExaminationRadiology',
  publishRevision: 'publishExaminationRadiology',
  orders: 'readRadiologyOrders',
  order: 'readRadiologyOrder',
  items: 'readRadiologyItems',
  history: 'readRadiologyHistory',
  createOrder: 'createOrderRadiology',
  reviewItem: 'reviewItemRadiology',
  cancelItem: 'cancelItemRadiology',
  closeOrder: 'closeOrderRadiology',
  assignOperator: 'assignOperatorRadiology',
  respondAssignment: 'respondAssignmentRadiology',
  assignReporter: 'assignReporterRadiology',
  candidates: 'readRadiologyCandidates',
  schedules: 'readRadiologySchedules',
  scheduleExam: 'scheduleExamRadiology',
  rescheduleExam: 'rescheduleExamRadiology',
  cancelSchedule: 'cancelScheduleRadiology',
  preparation: 'readRadiologyPreparation',
  recordPreparation: 'recordPreparationRadiology',
  recordClearance: 'recordClearanceRadiology',
  confirmArrival: 'confirmArrivalRadiology',
  transportLinks: 'readRadiologyTransportLinks',
  linkTransport: 'linkTransportRadiology',
  startExam: 'startExamRadiology',
  endExam: 'endExamRadiology',
  studies: 'readRadiologyStudies',
  registerStudy: 'registerStudyRadiology',
  versions: 'readRadiologyVersions',
  recordReport: 'recordReportRadiology',
  submitReport: 'submitReportRadiology',
  verifyReport: 'verifyReportRadiology',
  releaseReport: 'releaseReportRadiology',
  correctReport: 'correctReportRadiology',
  releases: 'readRadiologyReleases',
  acknowledgeReport: 'acknowledgeReportRadiology',
} as const satisfies Record<string, OperationId>;
export type RadiologyOperationKey = keyof typeof RADIOLOGY_OPERATIONS;
export const RADIOLOGY_OPERATION_IDS: readonly OperationId[] = Object.values(RADIOLOGY_OPERATIONS);
