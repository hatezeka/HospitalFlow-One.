/**
 * Runtime validation and projection of the 39 P16.08-B Equipment and
 * Maintenance operations (`/api/v1/hospitals/equipment`) of the pinned P15
 * OpenAPI (docs/p16-08/CONTRACT_SOURCE.md; digest:
 * docs/p16-08/CONTRACT_DIGEST.md § Equipment and Maintenance).
 *
 * Every projection accepts exactly the published shape (all required
 * fields, enums, uuid / instant / date / version formats, numeric and
 * length bounds) and drops unknown fields; a single malformed field rejects
 * the whole row (fail closed). Nothing here derives a lifecycle fact:
 * lifecycle, technical condition, `operationalEnabled`, `eligible`,
 * `reserved`, `available`, the reservation phase, `heldByCaller`, the task
 * and request status, `assignedToCaller` and `passed` are the server's
 * values, shown as returned.
 *
 * Equipment has NO decimal field: nothing here parses or formats a decimal.
 *
 * Version semantics (docs/p16-08/EQUIPMENT_LIFECYCLE.md § Versions): asset
 * commands carry the ASSET `version`, maintenance commands the REQUEST
 * `version`, category commands the CATEGORY `version`, schedule commands
 * the SCHEDULE `version` (0 when none exists), each exactly as last read.
 */
import type { Instant, LocalDate } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';

// ---------------------------------------------------------------- published value sets

export const CATEGORY_CODES = ['WHEELCHAIR', 'STRETCHER', 'TRANSPORT_BED', 'LABORATORY_EQUIPMENT', 'RADIOLOGY_EQUIPMENT', 'EMERGENCY_EQUIPMENT', 'GENERAL_HOSPITAL_EQUIPMENT'] as const;
export type CategoryCode = (typeof CATEGORY_CODES)[number];
export const LIFECYCLES = ['ACTIVE', 'INACTIVE', 'RETIRED'] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];
export const CONDITIONS = ['UNKNOWN', 'DEFECT_REPORTED', 'OUT_OF_SERVICE', 'UNDER_MAINTENANCE', 'PENDING_VERIFICATION', 'VERIFIED', 'SERVICEABLE'] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CAPABILITIES = ['PATIENT_MOVEMENT', 'SPECIMEN_PROCESSING', 'IMAGING_SUPPORT', 'EMERGENCY_SUPPORT', 'GENERAL_USE'] as const;
export type Capability = (typeof CAPABILITIES)[number];
export const RESERVATION_PURPOSES = ['TRANSPORT', 'MAINTENANCE', 'INSPECTION', 'OPERATIONS', 'LABORATORY', 'RADIOLOGY'] as const;
export type ReservationPurpose = (typeof RESERVATION_PURPOSES)[number];
/** Purposes the Equipment API itself reserves and releases (other domains hold their own rows). */
export const EQUIPMENT_PURPOSES = ['OPERATIONS', 'INSPECTION'] as const;
export type EquipmentPurpose = (typeof EQUIPMENT_PURPOSES)[number];
export const RESERVATION_PHASES = ['RELEASED', 'CANCELLED', 'COMPLETED', 'MISSED', 'OVERRUN', 'ACTIVE', 'IMMEDIATE_HELD', 'MISSED_PENDING', 'CONFIRMED', 'PLANNED'] as const;
export type ReservationPhase = (typeof RESERVATION_PHASES)[number];
export const RESERVATION_STATES = ['NONE', 'HELD', 'IN_USE'] as const;
export type ReservationState = (typeof RESERVATION_STATES)[number];
export const DEFECT_SEVERITIES = ['OBSERVED', 'URGENT'] as const;
export type DefectSeverity = (typeof DEFECT_SEVERITIES)[number];
export const RESTRICTION_REASONS = ['SAFETY_CONCERN', 'INSPECTION_REQUIRED', 'PLANNED_WORK'] as const;
export type RestrictionReason = (typeof RESTRICTION_REASONS)[number];
export const OUTCOMES = ['PASS', 'FAILED', 'NOT_TESTED', 'NOT_APPLICABLE'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const MAINTENANCE_KINDS = ['CORRECTIVE', 'PREVENTIVE', 'INSPECTION'] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number];
/** Kinds createEquipmentMaintenanceRequest accepts (PREVENTIVE comes only from a schedule occurrence). */
export const CREATE_KINDS = ['CORRECTIVE', 'INSPECTION'] as const;
export type CreateKind = (typeof CREATE_KINDS)[number];
export const TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const REQUEST_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const ASSIGNMENT_STATUSES = ['OFFERED', 'ACCEPTED', 'REJECTED', 'REVOKED', 'FINISHED'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
export const SUBMISSION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'VOIDED'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export const REJECTION_REASONS = ['FAILED_INSPECTION', 'INCOMPLETE_WORK', 'STALE_EVIDENCE'] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];
export const PLAN_DECISIONS = ['CONFIRM', 'CANCEL', 'MISSED'] as const;
export type PlanDecision = (typeof PLAN_DECISIONS)[number];
export const HISTORY_KINDS = ['event', 'defect', 'inspection'] as const;
export type AssetHistoryKind = (typeof HISTORY_KINDS)[number];
export const MAINTENANCE_HISTORY_KINDS = ['work', 'verification'] as const;
export type MaintenanceHistoryKind = (typeof MAINTENANCE_HISTORY_KINDS)[number];

/** Published bounds. */
export const DISPLAY_NAME_MAX = 120;
export const IDENTITY_TEXT_MAX = 100;
export const DESCRIPTION_MAX = 240;
export const CATEGORY_NAME_MAX = 120;
export const CHECKLIST_LABEL_MAX = 120;
export const CHECKLIST_ITEMS_MAX = 64;
export const CATEGORIES_MAX = 7;
export const TIME_ZONE_MAX = 64;
/** Published request patterns. */
export const ASSET_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_.:-]{0,95}$/;
export const CHECKLIST_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$/;
const DATE_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const INT_MAX = 2147483647;

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
export const isCategoryCode = oneOf(CATEGORY_CODES);
const isLifecycle = oneOf(LIFECYCLES);
export const isCondition = oneOf(CONDITIONS);
const isCapability = oneOf(CAPABILITIES);
const isPurpose = oneOf(RESERVATION_PURPOSES);
const isPhase = oneOf(RESERVATION_PHASES);
const isReservationState = oneOf(RESERVATION_STATES);
const isSeverity = oneOf(DEFECT_SEVERITIES);
const isOutcome = oneOf(OUTCOMES);
const isMaintenanceKind = oneOf(MAINTENANCE_KINDS);
const isTaskStatus = oneOf(TASK_STATUSES);
const isRequestStatus = oneOf(REQUEST_STATUSES);
const isPriority = oneOf(PRIORITIES);
const isAssignmentStatus = oneOf(ASSIGNMENT_STATUSES);
const isSubmissionStatus = oneOf(SUBMISSION_STATUSES);
const isRejectionReason = oneOf(REJECTION_REASONS);
/** Published `string, minLength 1, maxLength n` (code points). */
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && [...v].length <= max;
const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNullableText = (v: unknown, max: number): v is string | null => v === null || isText(v, max);
const isPositive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= INT_MAX;
export const isLocalDate = (v: unknown): v is LocalDate => typeof v === 'string' && DATE_PATTERN.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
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

// ---------------------------------------------------------------- catalog and checklists

export type Category = { readonly categoryId: string; readonly code: CategoryCode; readonly label: string; readonly active: boolean; readonly version: number; readonly revisionId: string | null };
export function toCategory(v: unknown): Category | null {
  if (!isObject(v) || !('revisionId' in v) || !isBackendUuid(v.categoryId) || !isCategoryCode(v.code) || !isText(v.label, CATEGORY_NAME_MAX) || typeof v.active !== 'boolean' || !isVersion(v.version) || !isNullableUuid(v.revisionId)) return null;
  return { categoryId: v.categoryId, code: v.code, label: v.label, active: v.active, version: v.version, revisionId: v.revisionId };
}
export function toCategoryCatalog(v: unknown): { readonly categories: readonly Category[] } | null {
  if (!isObject(v)) return null;
  const categories = listOf(v.categories, toCategory, CATEGORIES_MAX);
  return categories ? { categories } : null;
}

export type ChecklistItem = { readonly code: string; readonly label: string; readonly mandatory: boolean };
const toItem = (v: unknown): ChecklistItem | null =>
  isObject(v) && typeof v.code === 'string' && CHECKLIST_CODE_PATTERN.test(v.code) && isText(v.label, CHECKLIST_LABEL_MAX) && typeof v.mandatory === 'boolean' ? { code: v.code, label: v.label, mandatory: v.mandatory } : null;
export type Checklist = { readonly revisionId: string; readonly revision: number; readonly items: readonly ChecklistItem[] };
export type ChecklistView = { readonly categoryId: string; readonly checklist: Checklist | null };
export function toChecklistView(v: unknown): ChecklistView | null {
  if (!isObject(v) || !('checklist' in v) || !isBackendUuid(v.categoryId)) return null;
  if (v.checklist === null) return { categoryId: v.categoryId, checklist: null };
  const c = v.checklist;
  if (!isObject(c) || !isBackendUuid(c.revisionId) || !isPositive(c.revision)) return null;
  const items = listOf(c.items, toItem, CHECKLIST_ITEMS_MAX);
  if (!items || items.length === 0) return null;
  return { categoryId: v.categoryId, checklist: { revisionId: c.revisionId, revision: c.revision, items } };
}

// ---------------------------------------------------------------- assets

export type AssetLocation = {
  readonly locationId: string;
  readonly buildingId: string | null;
  readonly floorId: string | null;
  readonly roomId: string | null;
  readonly departmentId: string | null;
  readonly wardId: string | null;
  readonly assignedAt: Instant;
};
const LOCATION_KEYS = ['buildingId', 'floorId', 'roomId', 'departmentId', 'wardId'] as const;
function toLocation(v: unknown): AssetLocation | null {
  if (!isObject(v) || !has(v, LOCATION_KEYS) || !isBackendUuid(v.locationId) || !isInstant(v.assignedAt)) return null;
  if (!LOCATION_KEYS.every((k) => isNullableUuid(v[k]))) return null;
  return { locationId: v.locationId, buildingId: v.buildingId as string | null, floorId: v.floorId as string | null, roomId: v.roomId as string | null, departmentId: v.departmentId as string | null, wardId: v.wardId as string | null, assignedAt: v.assignedAt };
}

/** One registry row (list and detail share these fields). */
export type AssetRow = {
  readonly assetId: string;
  readonly assetCode: string;
  readonly displayName: string;
  readonly categoryId: string;
  readonly category: CategoryCode;
  readonly categoryActive: boolean;
  readonly lifecycle: Lifecycle;
  readonly technicalCondition: Condition;
  readonly operationalEnabled: boolean;
  readonly eligible: boolean;
  readonly reserved: boolean;
  readonly available: boolean;
  readonly stewardDepartmentId: string | null;
  readonly checklistRevisionId: string | null;
  readonly version: number;
  readonly transportReference: string | null;
  readonly capabilities: readonly Capability[];
  readonly location: AssetLocation | null;
};
const ROW_KEYS = [
  'assetId',
  'assetCode',
  'displayName',
  'categoryId',
  'category',
  'categoryActive',
  'lifecycle',
  'technicalCondition',
  'operationalEnabled',
  'eligible',
  'reserved',
  'available',
  'stewardDepartmentId',
  'checklistRevisionId',
  'version',
  'transportReference',
  'capabilities',
  'location',
] as const;
export function toAssetRow(v: unknown): AssetRow | null {
  if (!isObject(v) || !has(v, ROW_KEYS)) return null;
  if (!isBackendUuid(v.assetId) || typeof v.assetCode !== 'string' || !ASSET_CODE_PATTERN.test(v.assetCode) || !isText(v.displayName, DISPLAY_NAME_MAX) || !isBackendUuid(v.categoryId) || !isCategoryCode(v.category)) return null;
  if (typeof v.categoryActive !== 'boolean' || !isLifecycle(v.lifecycle) || !isCondition(v.technicalCondition)) return null;
  if (typeof v.operationalEnabled !== 'boolean' || typeof v.eligible !== 'boolean' || typeof v.reserved !== 'boolean' || typeof v.available !== 'boolean') return null;
  if (!isNullableUuid(v.stewardDepartmentId) || !isNullableUuid(v.checklistRevisionId) || !isVersion(v.version) || !(v.transportReference === null || isNonEmpty(v.transportReference))) return null;
  const capabilities = listOf(v.capabilities, (x) => (isCapability(x) ? x : null), CAPABILITIES.length);
  if (!capabilities) return null;
  const location = v.location === null ? null : toLocation(v.location);
  if (v.location !== null && location === null) return null;
  return {
    assetId: v.assetId,
    assetCode: v.assetCode,
    displayName: v.displayName,
    categoryId: v.categoryId,
    category: v.category,
    categoryActive: v.categoryActive,
    lifecycle: v.lifecycle,
    technicalCondition: v.technicalCondition,
    operationalEnabled: v.operationalEnabled,
    eligible: v.eligible,
    reserved: v.reserved,
    available: v.available,
    stewardDepartmentId: v.stewardDepartmentId,
    checklistRevisionId: v.checklistRevisionId,
    version: v.version,
    transportReference: v.transportReference as string | null,
    capabilities,
    location,
  };
}

/** The detail adds the identity facts and the registry instants. */
export type Asset = AssetRow & { readonly manufacturer: string | null; readonly model: string | null; readonly serialNumber: string | null; readonly createdAt: Instant; readonly retiredAt: Instant | null };
export function toAsset(v: unknown): Asset | null {
  const row = toAssetRow(v);
  if (!row || !isObject(v) || !has(v, ['manufacturer', 'model', 'serialNumber', 'retiredAt'])) return null;
  if (!isNullableText(v.manufacturer, IDENTITY_TEXT_MAX) || !isNullableText(v.model, IDENTITY_TEXT_MAX) || !isNullableText(v.serialNumber, IDENTITY_TEXT_MAX) || !isInstant(v.createdAt) || !isNullableInstant(v.retiredAt)) return null;
  return { ...row, manufacturer: v.manufacturer, model: v.model, serialNumber: v.serialNumber, createdAt: v.createdAt, retiredAt: v.retiredAt };
}

// ---------------------------------------------------------------- reservations

export type Reservation = {
  readonly reservationId: string;
  readonly purpose: ReservationPurpose;
  readonly phase: ReservationPhase;
  readonly reservedAt: Instant;
  readonly startsAt: Instant | null;
  readonly endsAt: Instant | null;
  readonly confirmedAt: Instant | null;
  readonly startedAt: Instant | null;
  readonly releasedAt: Instant | null;
  readonly heldByCaller: boolean;
};
const RESERVATION_TIMES = ['startsAt', 'endsAt', 'confirmedAt', 'startedAt', 'releasedAt'] as const;
export function toReservation(v: unknown): Reservation | null {
  if (!isObject(v) || !has(v, RESERVATION_TIMES) || !isBackendUuid(v.reservationId) || !isPurpose(v.purpose) || !isPhase(v.phase) || !isInstant(v.reservedAt) || typeof v.heldByCaller !== 'boolean') return null;
  if (!RESERVATION_TIMES.every((k) => isNullableInstant(v[k]))) return null;
  return {
    reservationId: v.reservationId,
    purpose: v.purpose,
    phase: v.phase,
    reservedAt: v.reservedAt,
    startsAt: v.startsAt as Instant | null,
    endsAt: v.endsAt as Instant | null,
    confirmedAt: v.confirmedAt as Instant | null,
    startedAt: v.startedAt as Instant | null,
    releasedAt: v.releasedAt as Instant | null,
    heldByCaller: v.heldByCaller,
  };
}

// ---------------------------------------------------------------- asset history (event | defect | inspection)

export type EventFacts = { readonly reason?: string; readonly reservationState?: ReservationState; readonly attentionRequired?: boolean };
export type AssetEvent = { readonly kind: 'event'; readonly eventId: string; readonly eventType: string; readonly resourceId: string; readonly occurredAt: Instant; readonly facts: EventFacts };
export type DefectEntry = { readonly kind: 'defect'; readonly defectId: string; readonly severity: DefectSeverity; readonly description: string; readonly reportedAt: Instant; readonly resolvedAt: Instant | null };
export type InspectionItem = ChecklistItem & { readonly outcome: Outcome };
export type InspectionEntry = { readonly kind: 'inspection'; readonly inspectionId: string; readonly reservationId: string; readonly revisionId: string; readonly passed: boolean; readonly inspectedAt: Instant; readonly items: readonly InspectionItem[] };
export type AssetHistoryEntry = AssetEvent | DefectEntry | InspectionEntry;

function toFacts(v: unknown): EventFacts | null {
  if (!isObject(v)) return null;
  const out: { reason?: string; reservationState?: ReservationState; attentionRequired?: boolean } = {};
  if ('reason' in v) {
    if (typeof v.reason !== 'string') return null;
    out.reason = v.reason;
  }
  if ('reservationState' in v) {
    if (!isReservationState(v.reservationState)) return null;
    out.reservationState = v.reservationState;
  }
  if ('attentionRequired' in v) {
    if (typeof v.attentionRequired !== 'boolean') return null;
    out.attentionRequired = v.attentionRequired;
  }
  return out;
}
const toInspectionItem = (v: unknown): InspectionItem | null => {
  const item = toItem(v);
  return item && isObject(v) && isOutcome(v.outcome) ? { ...item, outcome: v.outcome } : null;
};
/** One history row; the variant must match the requested `kind`. */
export function toAssetHistoryEntry(v: unknown): AssetHistoryEntry | null {
  if (!isObject(v)) return null;
  if (v.kind === 'event') {
    const facts = toFacts(v.facts);
    if (!facts || !isBackendUuid(v.eventId) || !isNonEmpty(v.eventType) || !isBackendUuid(v.resourceId) || !isInstant(v.occurredAt)) return null;
    return { kind: 'event', eventId: v.eventId, eventType: v.eventType, resourceId: v.resourceId, occurredAt: v.occurredAt, facts };
  }
  if (v.kind === 'defect') {
    if (!('resolvedAt' in v) || !isBackendUuid(v.defectId) || !isSeverity(v.severity) || !isText(v.description, DESCRIPTION_MAX) || !isInstant(v.reportedAt) || !isNullableInstant(v.resolvedAt)) return null;
    return { kind: 'defect', defectId: v.defectId, severity: v.severity, description: v.description, reportedAt: v.reportedAt, resolvedAt: v.resolvedAt };
  }
  if (v.kind === 'inspection') {
    const items = listOf(v.items, toInspectionItem, CHECKLIST_ITEMS_MAX);
    if (!items || !isBackendUuid(v.inspectionId) || !isBackendUuid(v.reservationId) || !isBackendUuid(v.revisionId) || typeof v.passed !== 'boolean' || !isInstant(v.inspectedAt)) return null;
    return { kind: 'inspection', inspectionId: v.inspectionId, reservationId: v.reservationId, revisionId: v.revisionId, passed: v.passed, inspectedAt: v.inspectedAt, items };
  }
  return null;
}
export const historyOf =
  <K extends AssetHistoryKind>(kind: K) =>
  (v: unknown): Extract<AssetHistoryEntry, { kind: K }> | null => {
    const e = toAssetHistoryEntry(v);
    return e && e.kind === kind ? (e as Extract<AssetHistoryEntry, { kind: K }>) : null;
  };

// ---------------------------------------------------------------- maintenance

export type MaintenanceRequest = {
  readonly requestId: string;
  readonly assetId: string;
  readonly taskId: string;
  readonly departmentId: string;
  readonly defectId: string | null;
  readonly kind: MaintenanceKind;
  readonly taskStatus: TaskStatus;
  readonly requestStatus: RequestStatus;
  readonly priority: Priority;
  readonly version: number;
  readonly attempt: number;
  readonly assignmentId: string | null;
  readonly assignmentStatus: AssignmentStatus | null;
  readonly assignedToCaller: boolean;
  readonly reservationId: string | null;
  readonly inspectionId: string | null;
  readonly submissionId: string | null;
  readonly createdAt: Instant;
  readonly closedAt: Instant | null;
};
const MAINTENANCE_NULLABLE = ['defectId', 'assignmentId', 'assignmentStatus', 'reservationId', 'inspectionId', 'submissionId', 'closedAt'] as const;
export function toMaintenanceRequest(v: unknown): MaintenanceRequest | null {
  if (!isObject(v) || !has(v, MAINTENANCE_NULLABLE)) return null;
  if (!isBackendUuid(v.requestId) || !isBackendUuid(v.assetId) || !isBackendUuid(v.taskId) || !isBackendUuid(v.departmentId) || !isNullableUuid(v.defectId)) return null;
  if (!isMaintenanceKind(v.kind) || !isTaskStatus(v.taskStatus) || !isRequestStatus(v.requestStatus) || !isPriority(v.priority) || !isVersion(v.version) || !isPositive(v.attempt)) return null;
  if (!isNullableUuid(v.assignmentId) || !(v.assignmentStatus === null || isAssignmentStatus(v.assignmentStatus)) || typeof v.assignedToCaller !== 'boolean') return null;
  if (!isNullableUuid(v.reservationId) || !isNullableUuid(v.inspectionId) || !isNullableUuid(v.submissionId) || !isInstant(v.createdAt) || !isNullableInstant(v.closedAt)) return null;
  return {
    requestId: v.requestId,
    assetId: v.assetId,
    taskId: v.taskId,
    departmentId: v.departmentId,
    defectId: v.defectId,
    kind: v.kind,
    taskStatus: v.taskStatus,
    requestStatus: v.requestStatus,
    priority: v.priority,
    version: v.version,
    attempt: v.attempt,
    assignmentId: v.assignmentId,
    assignmentStatus: v.assignmentStatus as AssignmentStatus | null,
    assignedToCaller: v.assignedToCaller,
    reservationId: v.reservationId,
    inspectionId: v.inspectionId,
    submissionId: v.submissionId,
    createdAt: v.createdAt,
    closedAt: v.closedAt,
  };
}

export type WorkEntry = { readonly kind: 'work'; readonly workId: string; readonly attempt: number; readonly description: string; readonly recordedAt: Instant };
export type VerificationEntry = {
  readonly kind: 'verification';
  readonly submissionId: string;
  readonly attempt: number;
  readonly inspectionId: string;
  readonly status: SubmissionStatus;
  readonly rejectionReason: RejectionReason | null;
  readonly submittedAt: Instant;
  readonly decidedAt: Instant | null;
};
export type MaintenanceHistoryEntry = WorkEntry | VerificationEntry;
export function toMaintenanceHistoryEntry(v: unknown): MaintenanceHistoryEntry | null {
  if (!isObject(v)) return null;
  if (v.kind === 'work') {
    if (!isBackendUuid(v.workId) || !isPositive(v.attempt) || !isText(v.description, DESCRIPTION_MAX) || !isInstant(v.recordedAt)) return null;
    return { kind: 'work', workId: v.workId, attempt: v.attempt, description: v.description, recordedAt: v.recordedAt };
  }
  if (v.kind === 'verification') {
    if (!has(v, ['rejectionReason', 'decidedAt']) || !isBackendUuid(v.submissionId) || !isPositive(v.attempt) || !isBackendUuid(v.inspectionId) || !isSubmissionStatus(v.status)) return null;
    if (!(v.rejectionReason === null || isRejectionReason(v.rejectionReason)) || !isInstant(v.submittedAt) || !isNullableInstant(v.decidedAt)) return null;
    return { kind: 'verification', submissionId: v.submissionId, attempt: v.attempt, inspectionId: v.inspectionId, status: v.status, rejectionReason: v.rejectionReason as RejectionReason | null, submittedAt: v.submittedAt, decidedAt: v.decidedAt };
  }
  return null;
}
export const maintenanceHistoryOf =
  <K extends MaintenanceHistoryKind>(kind: K) =>
  (v: unknown): Extract<MaintenanceHistoryEntry, { kind: K }> | null => {
    const e = toMaintenanceHistoryEntry(v);
    return e && e.kind === kind ? (e as Extract<MaintenanceHistoryEntry, { kind: K }>) : null;
  };

export type MaintenanceWorker = { readonly staffId: string; readonly staffCode: string };
export function toWorker(v: unknown): MaintenanceWorker | null {
  return isObject(v) && isBackendUuid(v.staffId) && isNonEmpty(v.staffCode) ? { staffId: v.staffId, staffCode: v.staffCode } : null;
}

// ---------------------------------------------------------------- preventive schedules

export type PreventiveSchedule = {
  readonly scheduleId: string;
  readonly revisionId: string;
  readonly assetId: string;
  readonly departmentId: string;
  readonly version: number;
  readonly active: boolean;
  readonly startDate: LocalDate;
  readonly endDate: LocalDate;
  readonly intervalDays: number;
  readonly timeZone: string;
  readonly revisedAt: Instant;
};
export function toSchedule(v: unknown): PreventiveSchedule | null {
  if (!isObject(v) || !isBackendUuid(v.scheduleId) || !isBackendUuid(v.revisionId) || !isBackendUuid(v.assetId) || !isBackendUuid(v.departmentId) || !isVersion(v.version) || typeof v.active !== 'boolean') return null;
  if (!isLocalDate(v.startDate) || !isLocalDate(v.endDate) || !isPositive(v.intervalDays) || !isText(v.timeZone, TIME_ZONE_MAX) || !isInstant(v.revisedAt)) return null;
  return { scheduleId: v.scheduleId, revisionId: v.revisionId, assetId: v.assetId, departmentId: v.departmentId, version: v.version, active: v.active, startDate: v.startDate, endDate: v.endDate, intervalDays: v.intervalDays, timeZone: v.timeZone, revisedAt: v.revisedAt };
}
export type Occurrence = { readonly requestId: string; readonly occurrenceId: string; readonly revisionId: string; readonly dueDate: LocalDate; readonly createdAt: Instant };
export function toOccurrence(v: unknown): Occurrence | null {
  if (!isObject(v) || !isBackendUuid(v.requestId) || !isBackendUuid(v.occurrenceId) || !isBackendUuid(v.revisionId) || !isLocalDate(v.dueDate) || !isInstant(v.createdAt)) return null;
  return { requestId: v.requestId, occurrenceId: v.occurrenceId, revisionId: v.revisionId, dueDate: v.dueDate, createdAt: v.createdAt };
}

// ---------------------------------------------------------------- command results

/** `{ <field>: uuid }` command results, by field. */
export const COMMAND_RESULT_FIELDS = ['assetId', 'reservationId', 'defectId', 'requestId', 'assignmentId', 'workId', 'inspectionId', 'submissionId', 'releaseId', 'scheduleId', 'categoryId', 'revisionId'] as const;
export type CommandResultField = (typeof COMMAND_RESULT_FIELDS)[number];
export const resultId = (field: CommandResultField) => idOf(field);
/** relocateEquipmentAsset: `{ assetId, locationId | null }`. */
export function toRelocation(v: unknown): { readonly assetId: string; readonly locationId: string | null } | null {
  return isObject(v) && 'locationId' in v && isBackendUuid(v.assetId) && isNullableUuid(v.locationId) ? { assetId: v.assetId, locationId: v.locationId } : null;
}

// ---------------------------------------------------------------- the 39 operations of the area

/** Every Equipment and Maintenance operation, by the screen concern that uses it (docs/p16-08/SCREEN_OPERATION_MAPPING.md § B). */
export const EQUIPMENT_OPERATIONS = {
  listCategories: 'listEquipmentCategories',
  configureCategory: 'configureEquipmentCategory',
  getChecklist: 'getEquipmentChecklist',
  publishChecklist: 'publishEquipmentChecklist',
  listAssets: 'listEquipmentAssets',
  getAsset: 'getEquipmentAsset',
  registerAsset: 'registerEquipmentAsset',
  assignSteward: 'assignEquipmentSteward',
  relocate: 'relocateEquipmentAsset',
  setActivation: 'setEquipmentActivation',
  retire: 'retireEquipmentAsset',
  listReservations: 'listEquipmentReservations',
  reserve: 'reserveEquipmentAsset',
  release: 'releaseEquipmentReservation',
  reportDefect: 'reportEquipmentDefect',
  restrict: 'restrictEquipmentAsset',
  recordInspection: 'recordEquipmentInspection',
  restoreService: 'restoreEquipmentService',
  listAssetHistory: 'listEquipmentAssetHistory',
  listMaintenance: 'listEquipmentMaintenanceRequests',
  getMaintenance: 'getEquipmentMaintenanceRequest',
  createMaintenance: 'createEquipmentMaintenanceRequest',
  listWorkers: 'listEquipmentMaintenanceWorkers',
  assign: 'assignEquipmentMaintenanceWorker',
  respond: 'respondToEquipmentMaintenanceAssignment',
  setPriority: 'setEquipmentMaintenancePriority',
  start: 'startEquipmentMaintenance',
  recordWork: 'recordEquipmentMaintenanceWork',
  submit: 'submitEquipmentMaintenance',
  verify: 'verifyEquipmentMaintenance',
  finish: 'finishEquipmentMaintenance',
  plan: 'planEquipmentMaintenance',
  decidePlan: 'decideEquipmentMaintenancePlan',
  listMaintenanceHistory: 'listEquipmentMaintenanceHistory',
  getSchedule: 'getEquipmentPreventiveSchedule',
  configureSchedule: 'configureEquipmentPreventiveSchedule',
  listScheduleRevisions: 'listEquipmentPreventiveScheduleRevisions',
  listOccurrences: 'listEquipmentPreventiveOccurrences',
  generateOccurrence: 'generateEquipmentPreventiveOccurrence',
} as const satisfies Record<string, OperationId>;
export type EquipmentOperationKey = keyof typeof EQUIPMENT_OPERATIONS;
export const EQUIPMENT_OPERATION_IDS: readonly OperationId[] = Object.values(EQUIPMENT_OPERATIONS);
