/**
 * Runtime validation and projection of the published nursing and workflow
 * operations used by the Nurse workspace (P07 OpenAPI, SHA-256
 * ad2f634c5d5f983ad70a3d4f4990755c7f8b52d58fda821681a37c9a26b280e4).
 * P16.05, MOB-CARE-04..08/14.
 *
 * Every success body is validated before use and projected to the fields this
 * build presents. The contract publishes NO patient names, diagnoses, room
 * labels, department names or staff names: none are invented here.
 * Enumerated values are accepted as bounded upper-case tokens so a value
 * added by a newer backend is presented as "unknown", never as a known state.
 */
import { isInstant, type Instant } from '@/design-system/components/forms/date-time-values';
import { isBackendUuid } from '@/services/api/contracts';
import type { OperationId } from '@/services/api/generated/openapi.generated';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Z][A-Z_]{0,39}$/.test(v);
const isNullableInstant = (v: unknown): v is Instant | null => v === null || isInstant(v);
const isNullableUuid = (v: unknown): v is string | null => v === null || isBackendUuid(v);
/** Published task / resource version: integer 0..2147483647. */
export const VERSION_MAX = 2147483647;
export const isVersion = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= VERSION_MAX;
const isOrdinal = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

// ---------------------------------------------------------------- records

export type NursingRole = 'HEAD_NURSE' | 'NURSE';
export type NursingContext = { readonly staffId: string; readonly staffCode: string; readonly roles: readonly string[] };
export type NursingDepartment = { readonly assignmentId: string; readonly departmentId: string; readonly wardId: string | null; readonly startedAt: Instant };
export type NursingPatient = { readonly patientId: string; readonly recordCode: string; readonly identityStatus: string; readonly createdAt: Instant };
export type NursingEncounter = {
  readonly encounterId: string;
  readonly patientId: string;
  readonly encounterCode: string;
  readonly type: string;
  readonly status: string;
  readonly openedAt: Instant;
  readonly updatedAt: Instant;
};
export type AssistanceAssignment = {
  readonly assignmentId: string;
  readonly requestId: string;
  readonly encounterId: string;
  readonly taskId: string;
  readonly reviewId: string | null;
  readonly assignmentStatus: string;
  readonly requestStatus: string;
  readonly taskStatus: string;
  readonly taskVersion: number;
  readonly assignedAt: Instant;
  readonly endedAt: Instant | null;
};
export type PatientAssistance = { readonly requestId: string; readonly encounterId: string; readonly description: string | null };
export type WorkflowTask = {
  readonly taskId: string;
  readonly requestId: string;
  readonly taskCode: string;
  readonly departmentId: string | null;
  readonly required: boolean;
  readonly requiresVerification: boolean;
  readonly status: string;
  readonly priority: string;
  readonly version: number;
  readonly ownAssignmentId: string | null;
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
};
export type TaskEscalation = {
  readonly escalationId: string;
  readonly taskId: string;
  readonly requestId: string;
  readonly status: string;
  readonly reason: string;
  readonly destinationDepartmentId: string;
  readonly createdAt: Instant;
  readonly resolvedAt: Instant | null;
};
export type CareTeamMember = { readonly encounterId: string; readonly staffId: string; readonly kind: string; readonly assignmentId: string; readonly startedAt: Instant; readonly endedAt: Instant | null };
export type DoctorResponse = {
  readonly responseId: string;
  readonly ordinal: number;
  readonly outcome: string;
  readonly submittedAt: Instant;
  readonly clarification: { readonly answer: string; readonly recordedAt: Instant } | null;
  readonly acknowledgedAt: Instant | null;
};
export type DoctorReview = {
  readonly reviewId: string;
  readonly requestId: string;
  readonly encounterId: string;
  readonly nursingTaskId: string;
  readonly nursingTaskVersion: number;
  readonly doctorTaskId: string;
  readonly doctorTaskStatus: string;
  readonly reviewStatus: string;
  /** The EFFECTIVE response version as published by the backend (or none yet). */
  readonly response: DoctorResponse | null;
  readonly followUp: { readonly taskId: string; readonly status: string; readonly version: number } | null;
};

export function toNursingContext(v: unknown): NursingContext | null {
  if (!isObject(v) || !isBackendUuid(v.staffId)) return null;
  if (typeof v.staffCode !== 'string' || v.staffCode.length < 1 || v.staffCode.length > 32) return null;
  if (!Array.isArray(v.roles) || v.roles.length < 1 || v.roles.length > 2 || !v.roles.every(isToken)) return null;
  return { staffId: v.staffId, staffCode: v.staffCode, roles: v.roles as string[] };
}

export function toNursingDepartment(v: unknown): NursingDepartment | null {
  if (!isObject(v) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.departmentId) || !isNullableUuid(v.wardId) || !isInstant(v.startedAt)) return null;
  return { assignmentId: v.assignmentId, departmentId: v.departmentId, wardId: v.wardId, startedAt: v.startedAt };
}

export function toNursingPatient(v: unknown): NursingPatient | null {
  if (!isObject(v) || !isBackendUuid(v.patientId) || !isToken(v.identityStatus) || !isInstant(v.createdAt)) return null;
  if (typeof v.recordCode !== 'string' || !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(v.recordCode)) return null;
  return { patientId: v.patientId, recordCode: v.recordCode, identityStatus: v.identityStatus, createdAt: v.createdAt };
}

export function toNursingEncounter(v: unknown): NursingEncounter | null {
  if (!isObject(v) || !isBackendUuid(v.encounterId) || !isBackendUuid(v.patientId) || !isToken(v.type) || !isToken(v.status)) return null;
  if (typeof v.encounterCode !== 'string' || v.encounterCode.length < 1 || v.encounterCode.length > 32) return null;
  if (!isInstant(v.openedAt) || !isInstant(v.updatedAt)) return null;
  return { encounterId: v.encounterId, patientId: v.patientId, encounterCode: v.encounterCode, type: v.type, status: v.status, openedAt: v.openedAt, updatedAt: v.updatedAt };
}

export function toAssistanceAssignment(v: unknown): AssistanceAssignment | null {
  if (!isObject(v)) return null;
  const ids = [v.assignmentId, v.requestId, v.encounterId, v.taskId];
  if (!ids.every(isBackendUuid) || !isNullableUuid(v.reviewId)) return null;
  if (!isToken(v.assignmentStatus) || !isToken(v.requestStatus) || !isToken(v.taskStatus) || !isVersion(v.taskVersion)) return null;
  if (!isInstant(v.assignedAt) || !isNullableInstant(v.endedAt)) return null;
  return {
    assignmentId: v.assignmentId as string,
    requestId: v.requestId as string,
    encounterId: v.encounterId as string,
    taskId: v.taskId as string,
    reviewId: v.reviewId,
    assignmentStatus: v.assignmentStatus,
    requestStatus: v.requestStatus,
    taskStatus: v.taskStatus,
    taskVersion: v.taskVersion,
    assignedAt: v.assignedAt,
    endedAt: v.endedAt,
  };
}

export function toPatientAssistance(v: unknown): PatientAssistance | null {
  if (!isObject(v) || !isBackendUuid(v.requestId) || !isBackendUuid(v.encounterId)) return null;
  if (v.description !== null && (typeof v.description !== 'string' || !/^[^\p{Cc}\p{Cs}]+$/u.test(v.description))) return null;
  return { requestId: v.requestId, encounterId: v.encounterId, description: v.description };
}

export function toWorkflowTask(v: unknown): WorkflowTask | null {
  if (!isObject(v) || !isBackendUuid(v.taskId) || !isBackendUuid(v.requestId) || !isNullableUuid(v.departmentId) || !isNullableUuid(v.ownAssignmentId)) return null;
  if (typeof v.taskCode !== 'string' || !/^[A-Z][A-Z0-9_]{0,31}$/.test(v.taskCode)) return null;
  if (typeof v.required !== 'boolean' || typeof v.requiresVerification !== 'boolean') return null;
  if (!isToken(v.status) || !isToken(v.priority) || !isVersion(v.version) || !isInstant(v.createdAt) || !isInstant(v.updatedAt)) return null;
  return {
    taskId: v.taskId,
    requestId: v.requestId,
    taskCode: v.taskCode,
    departmentId: v.departmentId,
    required: v.required,
    requiresVerification: v.requiresVerification,
    status: v.status,
    priority: v.priority,
    version: v.version,
    ownAssignmentId: v.ownAssignmentId,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

export function toTaskEscalation(v: unknown): TaskEscalation | null {
  if (!isObject(v) || ![v.escalationId, v.taskId, v.requestId, v.destinationDepartmentId].every(isBackendUuid)) return null;
  if (!isToken(v.status) || !isToken(v.reason) || !isInstant(v.createdAt) || !isNullableInstant(v.resolvedAt)) return null;
  return {
    escalationId: v.escalationId as string,
    taskId: v.taskId as string,
    requestId: v.requestId as string,
    status: v.status,
    reason: v.reason,
    destinationDepartmentId: v.destinationDepartmentId as string,
    createdAt: v.createdAt,
    resolvedAt: v.resolvedAt,
  };
}

export function toCareTeamMember(v: unknown): CareTeamMember | null {
  if (!isObject(v) || ![v.encounterId, v.staffId, v.assignmentId].every(isBackendUuid) || !isToken(v.kind)) return null;
  if (!isInstant(v.startedAt) || !isNullableInstant(v.endedAt)) return null;
  return { encounterId: v.encounterId as string, staffId: v.staffId as string, kind: v.kind, assignmentId: v.assignmentId as string, startedAt: v.startedAt, endedAt: v.endedAt };
}

function toDoctorResponse(v: unknown): DoctorResponse | null | undefined {
  if (v === null) return null;
  if (!isObject(v) || !isBackendUuid(v.responseId) || !isOrdinal(v.ordinal) || !isToken(v.outcome) || !isInstant(v.submittedAt)) return undefined;
  if (!isNullableInstant(v.acknowledgedAt)) return undefined;
  let clarification: DoctorResponse['clarification'] = null;
  if (v.clarification !== null) {
    const c = v.clarification;
    if (!isObject(c) || !isToken(c.answer) || !isInstant(c.recordedAt)) return undefined;
    clarification = { answer: c.answer, recordedAt: c.recordedAt };
  }
  return { responseId: v.responseId, ordinal: v.ordinal, outcome: v.outcome, submittedAt: v.submittedAt, clarification, acknowledgedAt: v.acknowledgedAt };
}

export function toDoctorReview(v: unknown): DoctorReview | null {
  if (!isObject(v) || ![v.reviewId, v.requestId, v.encounterId, v.nursingTaskId, v.doctorTaskId].every(isBackendUuid)) return null;
  if (!isVersion(v.nursingTaskVersion) || !isToken(v.doctorTaskStatus) || !isToken(v.reviewStatus)) return null;
  const response = toDoctorResponse(v.response);
  if (response === undefined) return null;
  let followUp: DoctorReview['followUp'] = null;
  if (v.followUp !== null) {
    const f = v.followUp;
    if (!isObject(f) || !isBackendUuid(f.taskId) || !isToken(f.status) || !isVersion(f.version)) return null;
    followUp = { taskId: f.taskId, status: f.status, version: f.version };
  }
  return {
    reviewId: v.reviewId as string,
    requestId: v.requestId as string,
    encounterId: v.encounterId as string,
    nursingTaskId: v.nursingTaskId as string,
    nursingTaskVersion: v.nursingTaskVersion,
    doctorTaskId: v.doctorTaskId as string,
    doctorTaskStatus: v.doctorTaskStatus,
    reviewStatus: v.reviewStatus,
    response,
    followUp,
  };
}

const idOf = (field: string) => (v: unknown): string | null => (isObject(v) && isBackendUuid(v[field]) ? (v[field] as string) : null);
export const toTaskIdResult = idOf('taskId');
export const toAssignmentIdResult = idOf('assignmentId');
export const toEscalationIdResult = idOf('escalationId');
export const toReviewIdResult = idOf('reviewId');
export const toResponseIdResult = idOf('responseId');

// ---------------------------------------------------------------- published values used by the Nurse UI

export const ESCALATION_REASONS = ['ASSISTANCE', 'SUPERVISOR', 'BLOCKED', 'REASSIGNMENT'] as const;
export type EscalationReason = (typeof ESCALATION_REASONS)[number];
export const CLARIFICATION_ANSWERS = ['INFORMATION_PROVIDED', 'NO_CHANGE_REPORTED'] as const;
export type ClarificationAnswer = (typeof CLARIFICATION_ANSWERS)[number];
export const RESPONSE_OUTCOMES = ['REVIEW_COMPLETED', 'ADDITIONAL_INFORMATION_REQUIRED', 'NURSING_FOLLOW_UP_REQUIRED'] as const;
export const REVIEW_STATUSES = ['OPEN', 'RESOLVED'] as const;
export const NURSING_ASSIGNMENT_STATUSES = ['OFFERED', 'ACCEPTED', 'REJECTED', 'FINISHED'] as const;
export const NURSING_ROLES = ['HEAD_NURSE', 'NURSE'] as const;
export const IDENTITY_STATUSES = ['TEMPORARY', 'VERIFIED'] as const;

/** Published operations of the Nurse workspace, by screen concern. */
export const NURSING_OPERATIONS = {
  context: 'readOwnNursingContext',
  departments: 'listOwnNursingDepartmentAssignments',
  patients: 'listNursingAssignedPatients',
  patientEncounters: 'listNursingAssignedEncounters',
  assignments: 'listNursingAssistanceAssignments',
  assistance: 'readNursingAssignedPatientAssistance',
  careTeam: 'listEncounterCareTeam',
  tasks: 'listAssignedWorkflowTasks',
  task: 'readWorkflowTask',
  accept: 'acceptWorkflowAssignment',
  reject: 'rejectWorkflowAssignment',
  start: 'startWorkflowTask',
  submit: 'submitWorkflowTask',
  complete: 'completeWorkflowTask',
  escalate: 'escalateWorkflowTask',
  escalations: 'listWorkflowTaskEscalations',
  requestReview: 'requestNursingDoctorReview',
  review: 'readNursingDoctorReview',
  acknowledge: 'acknowledgeNursingDoctorResponse',
  clarify: 'clarifyNursingDoctorResponse',
  resolve: 'resolveNursingDoctorReview',
} as const satisfies Record<string, OperationId>;

export type NursingOperationKey = keyof typeof NURSING_OPERATIONS;
