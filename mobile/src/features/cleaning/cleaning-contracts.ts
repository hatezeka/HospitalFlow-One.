/**
 * Runtime validation and projection of the 36 published Cleaning and Hygiene
 * operations (P10 + INT-01, verified snapshot ea0aa30c, OpenAPI SHA-256
 * 6fdc76ba535817fff09002f4725da981d4d9f3febbf95fe5367a797de82e8805).
 * P16.06 MOB-OPS-11..16, P16.06.01 SD-P16.06-01/02.
 *
 * The contract publishes operational identifiers, room / location codes,
 * staff codes, department names, categories, statuses, versions, checklist
 * steps and outcomes, and UTC instants. It publishes NO patient identity,
 * diagnosis or clinical record to cleaning staff, and none is requested or
 * invented here. The legacy `public.kerkesat_pastrimit` table is never read.
 */
import { isLocalDate, type Instant, type LocalDate } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isBoundedText, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';
import type { OpsCriterion } from '../appointments/appointment-contracts';

// ---------------------------------------------------------------- published value sets

export const CLEANING_CATEGORIES = ['ROOM_CLEANING', 'BATHROOM_CLEANING', 'COMMON_AREA_CLEANING', 'LINEN_REPLACEMENT', 'WASTE_COLLECTION'] as const;
export type CleaningCategory = (typeof CLEANING_CATEGORIES)[number];
export const LOCATION_KINDS = ['ROOM', 'BATHROOM', 'COMMON_AREA'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type CleaningPriority = (typeof PRIORITIES)[number];
export const REQUEST_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;
export type CleaningRequestStatus = (typeof REQUEST_STATUSES)[number];
export const TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;
export type CleaningTaskStatus = (typeof TASK_STATUSES)[number];
export const ASSIGNMENT_STATUSES = ['OFFERED', 'ACCEPTED', 'REJECTED', 'REVOKED', 'FINISHED'] as const;
export type CleaningAssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
export const INSPECTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'VOIDED'] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];
export const REJECTION_REASONS = ['CHECKLIST_FAILED', 'WORK_INCOMPLETE', 'AREA_UNAVAILABLE'] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];
export const ITEM_OUTCOMES = ['PASS', 'FAILED', 'NOT_APPLICABLE'] as const;
export type ItemOutcome = (typeof ITEM_OUTCOMES)[number];

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
const isCategory = oneOf(CLEANING_CATEGORIES);
const isLocationKind = oneOf(LOCATION_KINDS);
const isPriority = oneOf(PRIORITIES);
const isRequestStatus = oneOf(REQUEST_STATUSES);
const isTaskStatus = oneOf(TASK_STATUSES);
const isAssignmentStatus = oneOf(ASSIGNMENT_STATUSES);
const isInspectionStatus = oneOf(INSPECTION_STATUSES);
const isRejectionReason = oneOf(REJECTION_REASONS);
const isItemOutcome = oneOf(ITEM_OUTCOMES);
export const isChecklistCode = (v: unknown): v is string => typeof v === 'string' && v.length <= 32 && /^[A-Z0-9][A-Z0-9_-]*$/.test(v);
/** Published label/name rule for writes: no leading/trailing space, no control characters. */
export const isPublishableText = (v: string, max: number) => v.length >= 1 && v.length <= max && /^(?!\s)(?!.*\p{Cc}).*\S$/u.test(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const isZoneText = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;
/** `HH:mm:ss` wall-clock time (schedule `localTime`). */
export const isLocalTimeWithSeconds = (v: unknown): v is string => typeof v === 'string' && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/.test(v);

// ---------------------------------------------------------------- records

export type CleaningDepartment = { readonly departmentId: string; readonly code: string; readonly name: string };
export type CleaningWorkerContext = { readonly departmentId: string; readonly staffId: string; readonly staffCode: string; readonly departmentName: string };
export type CleaningCategoryRow = { readonly categoryId: string; readonly code: CleaningCategory; readonly name: string; readonly kind: LocationKind };
export type CleaningLocation = { readonly locationId: string; readonly code: string; readonly kind: LocationKind; readonly roomId: string; readonly roomCode: string };
export type CleaningRequest = {
  readonly requestId: string;
  readonly category: CleaningCategory;
  readonly locationCode: string;
  readonly priority: CleaningPriority;
  readonly status: CleaningRequestStatus;
  readonly taskStatus: CleaningTaskStatus;
  readonly createdAt: Instant;
};
export type CleaningRequestEvent = { readonly eventId: string; readonly eventType: string; readonly resourceId: string; readonly occurredAt: Instant };
export type CleaningTask = {
  readonly taskId: string;
  readonly requestId: string;
  readonly departmentId: string;
  readonly roomId: string;
  readonly roomCode: string;
  readonly category: CleaningCategory;
  readonly locationCode: string;
  readonly priority: CleaningPriority;
  readonly requestStatus: CleaningRequestStatus;
  readonly taskStatus: CleaningTaskStatus;
  readonly taskVersion: number;
  readonly requestVersion: number;
  readonly assignmentId: string | null;
  readonly attemptId: string | null;
  readonly pendingVerificationId: string | null;
  readonly createdAt: Instant;
};
export type CleaningWorker = { readonly departmentId: string; readonly staffId: string; readonly staffCode: string; readonly departmentName: string };
export type CleaningAssignment = { readonly assignmentId: string; readonly staffId: string; readonly status: CleaningAssignmentStatus; readonly createdAt: Instant; readonly endedAt: Instant | null };
export type CleaningAttempt = {
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly assignmentId: string;
  readonly revisionId: string;
  readonly openedAt: Instant;
  readonly correctsVerificationId: string | null;
  readonly verificationId: string | null;
  readonly inspectionStatus: InspectionStatus | null;
  readonly submittedAt: Instant | null;
  readonly decidedAt: Instant | null;
  readonly rejectionReason: RejectionReason | null;
};
export type TaskChecklistItem = {
  readonly itemId: string;
  readonly code: string;
  readonly label: string;
  readonly position: number;
  readonly mandatory: boolean;
  readonly outcome: ItemOutcome | null;
  readonly recordedAt: Instant | null;
};
export type TaskChecklist = { readonly taskId: string; readonly revisionId: string; readonly revision: number; readonly attemptId: string | null; readonly items: readonly TaskChecklistItem[] };
export type CleaningSchedule = {
  readonly scheduleId: string;
  readonly revisionId: string;
  readonly departmentId: string;
  readonly locationId: string;
  readonly categoryId: string;
  readonly active: boolean;
  readonly effectiveFrom: LocalDate;
  readonly effectiveTo: LocalDate;
  readonly localTime: string;
  readonly weekday: number | null;
  readonly version: number;
  readonly timeZone: string;
  readonly createdAt: Instant;
};
export type CleaningOccurrence = { readonly requestId: string; readonly occurrenceId: string; readonly scheduleVersion: number; readonly localDate: LocalDate; readonly dueAt: Instant };
export type ChecklistTemplate = {
  readonly categoryId: string;
  readonly category: CleaningCategory;
  readonly templateId: string | null;
  readonly code: string | null;
  readonly name: string | null;
  readonly version: number;
};
export type ChecklistRevisionItem = { readonly itemId: string; readonly code: string; readonly label: string; readonly position: number; readonly mandatory: boolean };
export type ChecklistRevision = { readonly revisionId: string; readonly version: number; readonly publishedAt: Instant; readonly items: readonly ChecklistRevisionItem[] };

// ---------------------------------------------------------------- projections

export function toCleaningDepartment(v: unknown): CleaningDepartment | null {
  if (!isObject(v) || !isBackendUuid(v.departmentId) || !isBoundedText(v.code, 32) || !isBoundedText(v.name, 160)) return null;
  return { departmentId: v.departmentId, code: v.code, name: v.name };
}

export function toWorkerContext(v: unknown): CleaningWorkerContext | null {
  if (!isObject(v) || !isBackendUuid(v.departmentId) || !isBackendUuid(v.staffId) || !isBoundedText(v.staffCode, 32) || !isBoundedText(v.departmentName, 120)) return null;
  return { departmentId: v.departmentId, staffId: v.staffId, staffCode: v.staffCode, departmentName: v.departmentName };
}
export const toCleaningWorker: (v: unknown) => CleaningWorker | null = toWorkerContext;

export function toCategory(v: unknown): CleaningCategoryRow | null {
  if (!isObject(v) || !isBackendUuid(v.categoryId) || !isCategory(v.code) || !isBoundedText(v.name, 120) || !isLocationKind(v.kind)) return null;
  return { categoryId: v.categoryId, code: v.code, name: v.name, kind: v.kind };
}

export function toLocation(v: unknown): CleaningLocation | null {
  if (!isObject(v) || !isBackendUuid(v.locationId) || !isBoundedText(v.code, 32) || !isLocationKind(v.kind) || !isBackendUuid(v.roomId) || !isBoundedText(v.roomCode, 32)) return null;
  return { locationId: v.locationId, code: v.code, kind: v.kind, roomId: v.roomId, roomCode: v.roomCode };
}

export function toCleaningRequest(v: unknown): CleaningRequest | null {
  if (!isObject(v) || !isBackendUuid(v.requestId) || !isCategory(v.category) || !isBoundedText(v.locationCode, 32) || !isPriority(v.priority)) return null;
  if (!isRequestStatus(v.status) || !isTaskStatus(v.taskStatus) || !isInstant(v.createdAt)) return null;
  return { requestId: v.requestId, category: v.category, locationCode: v.locationCode, priority: v.priority, status: v.status, taskStatus: v.taskStatus, createdAt: v.createdAt };
}

export function toRequestEvent(v: unknown): CleaningRequestEvent | null {
  if (!isObject(v) || !isBackendUuid(v.eventId) || !isBoundedText(v.eventType, 48) || !isBackendUuid(v.resourceId) || !isInstant(v.occurredAt)) return null;
  return { eventId: v.eventId, eventType: v.eventType, resourceId: v.resourceId, occurredAt: v.occurredAt };
}

export function toCleaningTask(v: unknown): CleaningTask | null {
  if (!isObject(v) || ![v.taskId, v.requestId, v.departmentId, v.roomId].every(isBackendUuid)) return null;
  if (!isBoundedText(v.roomCode, 32) || !isBoundedText(v.locationCode, 32) || !isCategory(v.category) || !isPriority(v.priority)) return null;
  if (!isRequestStatus(v.requestStatus) || !isTaskStatus(v.taskStatus) || !isVersion(v.taskVersion) || !isVersion(v.requestVersion)) return null;
  if (![v.assignmentId, v.attemptId, v.pendingVerificationId].every(isNullableUuid) || !isInstant(v.createdAt)) return null;
  return {
    taskId: v.taskId as string,
    requestId: v.requestId as string,
    departmentId: v.departmentId as string,
    roomId: v.roomId as string,
    roomCode: v.roomCode,
    category: v.category,
    locationCode: v.locationCode,
    priority: v.priority,
    requestStatus: v.requestStatus,
    taskStatus: v.taskStatus,
    taskVersion: v.taskVersion,
    requestVersion: v.requestVersion,
    assignmentId: v.assignmentId as string | null,
    attemptId: v.attemptId as string | null,
    pendingVerificationId: v.pendingVerificationId as string | null,
    createdAt: v.createdAt,
  };
}

export function toAssignment(v: unknown): CleaningAssignment | null {
  if (!isObject(v) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.staffId) || !isAssignmentStatus(v.status) || !isInstant(v.createdAt) || !isNullableInstant(v.endedAt)) return null;
  return { assignmentId: v.assignmentId, staffId: v.staffId, status: v.status, createdAt: v.createdAt, endedAt: v.endedAt };
}

export function toAttempt(v: unknown): CleaningAttempt | null {
  if (!isObject(v) || !isBackendUuid(v.attemptId) || !isInt(v.attemptNumber, 1, 2147483647) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.revisionId) || !isInstant(v.openedAt)) return null;
  if (!isNullableUuid(v.correctsVerificationId) || !isNullableUuid(v.verificationId)) return null;
  if (!(v.inspectionStatus === null || isInspectionStatus(v.inspectionStatus)) || !isNullableInstant(v.submittedAt) || !isNullableInstant(v.decidedAt)) return null;
  if (!(v.rejectionReason === null || isRejectionReason(v.rejectionReason))) return null;
  return {
    attemptId: v.attemptId,
    attemptNumber: v.attemptNumber,
    assignmentId: v.assignmentId,
    revisionId: v.revisionId,
    openedAt: v.openedAt,
    correctsVerificationId: v.correctsVerificationId,
    verificationId: v.verificationId,
    inspectionStatus: v.inspectionStatus as InspectionStatus | null,
    submittedAt: v.submittedAt,
    decidedAt: v.decidedAt,
    rejectionReason: v.rejectionReason as RejectionReason | null,
  };
}

function toChecklistItem(v: unknown): TaskChecklistItem | null {
  if (!isObject(v) || !isBackendUuid(v.itemId) || !isChecklistCode(v.code) || !isBoundedText(v.label, 160) || !isInt(v.position, 1, 64) || typeof v.mandatory !== 'boolean') return null;
  if (!(v.outcome === null || isItemOutcome(v.outcome)) || !isNullableInstant(v.recordedAt)) return null;
  return { itemId: v.itemId, code: v.code, label: v.label, position: v.position, mandatory: v.mandatory, outcome: v.outcome as ItemOutcome | null, recordedAt: v.recordedAt };
}

export function toTaskChecklist(v: unknown): TaskChecklist | null {
  if (!isObject(v) || !isBackendUuid(v.taskId) || !isBackendUuid(v.revisionId) || !isInt(v.revision, 1, 2147483647) || !isNullableUuid(v.attemptId)) return null;
  if (!Array.isArray(v.items) || v.items.length > 64) return null;
  const items = v.items.map(toChecklistItem);
  if (items.some((i) => i === null)) return null;
  return { taskId: v.taskId, revisionId: v.revisionId, revision: v.revision, attemptId: v.attemptId, items: (items as TaskChecklistItem[]).slice().sort((a, b) => a.position - b.position) };
}

export function toSchedule(v: unknown): CleaningSchedule | null {
  if (!isObject(v) || ![v.scheduleId, v.revisionId, v.departmentId, v.locationId, v.categoryId].every(isBackendUuid) || typeof v.active !== 'boolean') return null;
  if (!isLocalDate(v.effectiveFrom) || !isLocalDate(v.effectiveTo) || !isLocalTimeWithSeconds(v.localTime) || !(v.weekday === null || isInt(v.weekday, 1, 7))) return null;
  if (!isInt(v.version, 1, 2147483647) || !isZoneText(v.timeZone) || !isInstant(v.createdAt)) return null;
  return {
    scheduleId: v.scheduleId as string,
    revisionId: v.revisionId as string,
    departmentId: v.departmentId as string,
    locationId: v.locationId as string,
    categoryId: v.categoryId as string,
    active: v.active,
    effectiveFrom: v.effectiveFrom,
    effectiveTo: v.effectiveTo,
    localTime: v.localTime,
    weekday: v.weekday as number | null,
    version: v.version,
    timeZone: v.timeZone,
    createdAt: v.createdAt,
  };
}

export function toOccurrence(v: unknown): CleaningOccurrence | null {
  if (!isObject(v) || !isBackendUuid(v.requestId) || !isBackendUuid(v.occurrenceId) || !isInt(v.scheduleVersion, 1, 2147483647) || !isLocalDate(v.localDate) || !isInstant(v.dueAt)) return null;
  return { requestId: v.requestId, occurrenceId: v.occurrenceId, scheduleVersion: v.scheduleVersion, localDate: v.localDate, dueAt: v.dueAt };
}

export function toChecklistTemplate(v: unknown): ChecklistTemplate | null {
  if (!isObject(v) || !isBackendUuid(v.categoryId) || !isCategory(v.category) || !isNullableUuid(v.templateId) || !isVersion(v.version)) return null;
  if (!(v.code === null || isBoundedText(v.code, 32)) || !(v.name === null || isBoundedText(v.name, 120))) return null;
  return { categoryId: v.categoryId, category: v.category, templateId: v.templateId, code: v.code as string | null, name: v.name as string | null, version: v.version };
}

export function toChecklistRevision(v: unknown): ChecklistRevision | null {
  if (!isObject(v) || !isBackendUuid(v.revisionId) || !isInt(v.version, 1, 2147483647) || !isInstant(v.publishedAt) || !Array.isArray(v.items) || v.items.length > 64) return null;
  const items: ChecklistRevisionItem[] = [];
  for (const i of v.items) {
    if (!isObject(i) || !isBackendUuid(i.itemId) || !isChecklistCode(i.code) || !isBoundedText(i.label, 160) || !isInt(i.position, 1, 64) || typeof i.mandatory !== 'boolean') return null;
    items.push({ itemId: i.itemId, code: i.code, label: i.label, position: i.position, mandatory: i.mandatory });
  }
  return { revisionId: v.revisionId, version: v.version, publishedAt: v.publishedAt, items: items.sort((a, b) => a.position - b.position) };
}

export const toRequestIdResult = idOf('requestId');
export const toAssignmentIdResult = idOf('assignmentId');
export const toAttemptIdResult = idOf('attemptId');
export const toResultIdResult = idOf('resultId');
export const toVerificationIdResult = idOf('verificationId');
export const toTaskIdResult = idOf('taskId');
export const toScheduleIdResult = idOf('scheduleId');
export const toTemplateIdResult = idOf('templateId');
export const toRevisionIdResult = idOf('revisionId');

// ---------------------------------------------------------------- operation inventory

/** The 36 published Cleaning operations (P10 35 + INT-01 supervisor departments). */
export const CLEANING_OPERATIONS = {
  createSelf: 'createOwnCleaningRequest',
  createAssisted: 'createNurseAssistedCleaningRequest',
  createOperational: 'createOperationalCleaningRequest',
  requests: 'listCleaningRequests',
  request: 'getCleaningRequest',
  requestHistory: 'listCleaningRequestHistory',
  finish: 'finishCleaningRequest',
  categories: 'listCleaningCategories',
  locations: 'listCleaningLocations',
  workerContext: 'listOwnCleaningWorkerContext',
  supervisorDepartments: 'listOwnCleaningSupervisorDepartments',
  tasks: 'listCleaningTasks',
  task: 'getCleaningTask',
  workers: 'listEligibleCleaningWorkers',
  assignments: 'listCleaningAssignments',
  assign: 'assignCleaningWorker',
  respond: 'respondToCleaningAssignment',
  start: 'startCleaningTask',
  attempts: 'listCleaningAttempts',
  checklist: 'getCleaningTaskChecklist',
  recordItem: 'recordCleaningChecklistItem',
  submit: 'submitCleaningForInspection',
  inspections: 'listPendingCleaningInspections',
  inspect: 'decideCleaningInspection',
  priority: 'changeCleaningPriority',
  schedules: 'listCleaningSchedules',
  createSchedule: 'createCleaningSchedule',
  schedule: 'getCleaningSchedule',
  reviseSchedule: 'reviseCleaningSchedule',
  scheduleRevisions: 'listCleaningScheduleRevisions',
  occurrences: 'listCleaningOccurrences',
  generateOccurrence: 'generateCleaningOccurrence',
  templates: 'listCleaningChecklistTemplates',
  createTemplate: 'createCleaningChecklistTemplate',
  revisions: 'listCleaningChecklistRevisions',
  publishRevision: 'publishCleaningChecklistRevision',
} as const satisfies Record<string, OperationId>;

export type CleaningOperationKey = keyof typeof CLEANING_OPERATIONS;

/** Primary acceptance criterion each Cleaning operation serves (traceability). */
export const CLEANING_OPERATION_CRITERIA: Record<CleaningOperationKey, OpsCriterion> = {
  createSelf: 'MOB-OPS-11',
  createAssisted: 'MOB-OPS-11',
  createOperational: 'MOB-OPS-11',
  requests: 'MOB-OPS-11',
  request: 'MOB-OPS-11',
  requestHistory: 'MOB-OPS-15',
  finish: 'MOB-OPS-15',
  categories: 'MOB-OPS-11',
  locations: 'MOB-OPS-11',
  workerContext: 'MOB-OPS-12',
  supervisorDepartments: 'MOB-OPS-16',
  tasks: 'MOB-OPS-12',
  task: 'MOB-OPS-13',
  workers: 'MOB-OPS-13',
  assignments: 'MOB-OPS-13',
  assign: 'MOB-OPS-13',
  respond: 'MOB-OPS-13',
  start: 'MOB-OPS-13',
  attempts: 'MOB-OPS-14',
  checklist: 'MOB-OPS-14',
  recordItem: 'MOB-OPS-14',
  submit: 'MOB-OPS-14',
  inspections: 'MOB-OPS-15',
  inspect: 'MOB-OPS-15',
  priority: 'MOB-OPS-13',
  schedules: 'MOB-OPS-16',
  createSchedule: 'MOB-OPS-16',
  schedule: 'MOB-OPS-16',
  reviseSchedule: 'MOB-OPS-16',
  scheduleRevisions: 'MOB-OPS-16',
  occurrences: 'MOB-OPS-16',
  generateOccurrence: 'MOB-OPS-16',
  templates: 'MOB-OPS-16',
  createTemplate: 'MOB-OPS-16',
  revisions: 'MOB-OPS-16',
  publishRevision: 'MOB-OPS-16',
};
