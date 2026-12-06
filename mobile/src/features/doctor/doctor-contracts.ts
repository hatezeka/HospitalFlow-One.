/**
 * Runtime validation and projection of the 15 published Doctor Management
 * operations (P08, verified P11 package `bae1b57…`, OpenAPI SHA-256
 * 781db9914ce426e87e3e3c1ed04abc622ca647f98697d53579ba62f0653a85a5).
 * P16.05, MOB-CARE-09..13.
 *
 * Every success body is validated before use and projected to the published
 * fields only. The contract publishes staff codes, specialization codes and
 * NAMES, record and encounter codes, identifiers, statuses, versions and UTC
 * instants. It publishes NO patient names, diagnoses, free-text clinical notes
 * or the patient's private assistance description to the doctor: none are
 * invented or requested here. Responses are STRUCTURED outcomes chosen by the
 * doctor.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import {
  idOf,
  isBackendUuid,
  isBoundedText,
  isInstant,
  isNullableInstant,
  isNullableUuid,
  isObject,
  isRecordCode,
  isToken,
  isVersion,
} from '../care/contract-guards';
import { toDoctorResponse, type DoctorResponse } from '../nursing/nursing-contracts';

// ---------------------------------------------------------------- records

export type DoctorContext = { readonly staffId: string; readonly staffCode: string; readonly role: 'DOCTOR' };
export type DoctorDepartment = { readonly assignmentId: string; readonly departmentId: string; readonly wardId: string | null; readonly startedAt: Instant };
export type DoctorSpecialization = {
  readonly assignmentId: string;
  readonly specializationId: string;
  readonly code: string;
  readonly name: string;
  readonly assignedAt: Instant;
};
export type DoctorPatient = { readonly patientId: string; readonly recordCode: string; readonly identityStatus: string; readonly createdAt: Instant };
export type DoctorEncounter = {
  readonly encounterId: string;
  readonly patientId: string;
  readonly encounterCode: string;
  readonly type: string;
  readonly status: string;
  readonly openedAt: Instant;
  readonly updatedAt: Instant;
};
/** One row of the review inbox (`history = false`) or the review history (`history = true`). */
export type DoctorReviewItem = {
  readonly reviewId: string;
  readonly requestId: string;
  readonly encounterId: string;
  readonly doctorTaskId: string;
  readonly taskVersion: number;
  readonly taskStatus: string;
  readonly assignmentId: string;
  readonly assignmentStatus: string;
  readonly assignedAt: Instant;
  readonly endedAt: Instant | null;
  readonly reviewStatus: string;
};
export type DoctorReviewDetail = {
  readonly reviewId: string;
  readonly requestId: string;
  readonly encounterId: string;
  readonly nursingTaskId: string;
  readonly doctorTaskId: string;
  /** Version of the DOCTOR task: every doctor command sends it. */
  readonly taskVersion: number;
  readonly taskStatus: string;
  readonly assignmentId: string;
  readonly assignmentStatus: string;
  readonly reviewStatus: string;
  /** The EFFECTIVE response version (or none yet). */
  readonly response: DoctorResponse | null;
  readonly followUp: { readonly taskId: string; readonly status: string; readonly version: number } | null;
};
/** One version in the response history (ordinal order, newest first). */
export type DoctorResponseVersion = DoctorResponse & { readonly effective: boolean };

// ---------------------------------------------------------------- projections

export function toDoctorContext(v: unknown): DoctorContext | null {
  if (!isObject(v) || !isBackendUuid(v.staffId) || v.role !== 'DOCTOR') return null;
  if (!isBoundedText(v.staffCode, 32)) return null;
  return { staffId: v.staffId, staffCode: v.staffCode, role: 'DOCTOR' };
}

export function toDoctorDepartment(v: unknown): DoctorDepartment | null {
  if (!isObject(v) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.departmentId) || !isNullableUuid(v.wardId) || !isInstant(v.startedAt)) return null;
  return { assignmentId: v.assignmentId, departmentId: v.departmentId, wardId: v.wardId, startedAt: v.startedAt };
}

export function toDoctorSpecialization(v: unknown): DoctorSpecialization | null {
  if (!isObject(v) || !isBackendUuid(v.assignmentId) || !isBackendUuid(v.specializationId) || !isInstant(v.assignedAt)) return null;
  if (!isBoundedText(v.code, 32) || !isBoundedText(v.name, 120)) return null;
  return { assignmentId: v.assignmentId, specializationId: v.specializationId, code: v.code, name: v.name, assignedAt: v.assignedAt };
}

export function toDoctorPatient(v: unknown): DoctorPatient | null {
  if (!isObject(v) || !isBackendUuid(v.patientId) || !isRecordCode(v.recordCode) || !isToken(v.identityStatus) || !isInstant(v.createdAt)) return null;
  return { patientId: v.patientId, recordCode: v.recordCode, identityStatus: v.identityStatus, createdAt: v.createdAt };
}

export function toDoctorEncounter(v: unknown): DoctorEncounter | null {
  if (!isObject(v) || !isBackendUuid(v.encounterId) || !isBackendUuid(v.patientId) || !isRecordCode(v.encounterCode)) return null;
  if (!isToken(v.type) || !isToken(v.status) || !isInstant(v.openedAt) || !isInstant(v.updatedAt)) return null;
  return { encounterId: v.encounterId, patientId: v.patientId, encounterCode: v.encounterCode, type: v.type, status: v.status, openedAt: v.openedAt, updatedAt: v.updatedAt };
}

export function toDoctorReviewItem(v: unknown): DoctorReviewItem | null {
  if (!isObject(v) || ![v.reviewId, v.requestId, v.encounterId, v.doctorTaskId, v.assignmentId].every(isBackendUuid)) return null;
  if (!isVersion(v.taskVersion) || !isToken(v.taskStatus) || !isToken(v.assignmentStatus) || !isToken(v.reviewStatus)) return null;
  if (!isInstant(v.assignedAt) || !isNullableInstant(v.endedAt)) return null;
  return {
    reviewId: v.reviewId as string,
    requestId: v.requestId as string,
    encounterId: v.encounterId as string,
    doctorTaskId: v.doctorTaskId as string,
    taskVersion: v.taskVersion,
    taskStatus: v.taskStatus,
    assignmentId: v.assignmentId as string,
    assignmentStatus: v.assignmentStatus,
    assignedAt: v.assignedAt,
    endedAt: v.endedAt,
    reviewStatus: v.reviewStatus,
  };
}

export function toDoctorReviewDetail(v: unknown): DoctorReviewDetail | null {
  if (!isObject(v) || ![v.reviewId, v.requestId, v.encounterId, v.nursingTaskId, v.doctorTaskId, v.assignmentId].every(isBackendUuid)) return null;
  if (!isVersion(v.taskVersion) || !isToken(v.taskStatus) || !isToken(v.assignmentStatus) || !isToken(v.reviewStatus)) return null;
  const response = toDoctorResponse(v.response);
  if (response === undefined) return null;
  let followUp: DoctorReviewDetail['followUp'] = null;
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
    doctorTaskId: v.doctorTaskId as string,
    taskVersion: v.taskVersion,
    taskStatus: v.taskStatus,
    assignmentId: v.assignmentId as string,
    assignmentStatus: v.assignmentStatus,
    reviewStatus: v.reviewStatus,
    response,
    followUp,
  };
}

export function toDoctorResponseVersion(v: unknown): DoctorResponseVersion | null {
  if (!isObject(v) || typeof v.effective !== 'boolean') return null;
  const r = toDoctorResponse(v);
  if (!r) return null;
  return { ...r, effective: v.effective };
}

export const toDoctorAssignmentIdResult = idOf('assignmentId');
export const toDoctorTaskIdResult = idOf('taskId');
export const toDoctorResponseIdResult = idOf('responseId');

// ---------------------------------------------------------------- published values used by the Doctor UI

/** Final outcomes a doctor may SUBMIT or AMEND to (clarification has its own operation). */
export const FINAL_OUTCOMES = ['REVIEW_COMPLETED', 'NURSING_FOLLOW_UP_REQUIRED'] as const;
export type FinalOutcome = (typeof FINAL_OUTCOMES)[number];
export const ENCOUNTER_FILTER_STATUSES = ['REGISTERED', 'ACTIVE'] as const;
export const ENCOUNTER_FILTER_TYPES = ['OUTPATIENT', 'INPATIENT', 'EMERGENCY'] as const;
export const PATIENT_IDENTITY_FILTERS = ['TEMPORARY', 'VERIFIED'] as const;
export const DOCTOR_ASSIGNMENT_STATUSES = ['OFFERED', 'ACCEPTED', 'FINISHED'] as const;

/** The 15 published Doctor Management operations, by screen concern. */
export const DOCTOR_OPERATIONS = {
  context: 'readOwnDoctorContext',
  departments: 'listOwnDoctorDepartmentAssignments',
  specializations: 'listOwnDoctorSpecializations',
  patients: 'listDoctorAssignedPatients',
  patientEncounters: 'listDoctorAssignedPatientEncounters',
  inbox: 'listOwnDoctorReviewInbox',
  history: 'listOwnDoctorReviewHistory',
  review: 'readOwnDoctorReview',
  responses: 'listOwnDoctorReviewResponses',
  accept: 'acceptOwnDoctorReview',
  start: 'startOwnDoctorReview',
  complete: 'completeOwnDoctorReview',
  submit: 'submitOwnDoctorReviewResponse',
  amend: 'amendOwnDoctorReviewResponse',
  clarify: 'requestOwnDoctorReviewClarification',
} as const satisfies Record<string, OperationId>;

export type DoctorOperationKey = keyof typeof DOCTOR_OPERATIONS;

/** Acceptance criterion each published Doctor operation serves (P16.05 traceability). */
export const DOCTOR_OPERATION_CRITERIA: Record<DoctorOperationKey, 'MOB-CARE-09' | 'MOB-CARE-10' | 'MOB-CARE-11' | 'MOB-CARE-12' | 'MOB-CARE-13'> = {
  context: 'MOB-CARE-09',
  departments: 'MOB-CARE-09',
  specializations: 'MOB-CARE-09',
  patients: 'MOB-CARE-10',
  patientEncounters: 'MOB-CARE-10',
  inbox: 'MOB-CARE-11',
  history: 'MOB-CARE-11',
  review: 'MOB-CARE-11',
  responses: 'MOB-CARE-11',
  accept: 'MOB-CARE-12',
  start: 'MOB-CARE-12',
  complete: 'MOB-CARE-12',
  submit: 'MOB-CARE-13',
  amend: 'MOB-CARE-13',
  clarify: 'MOB-CARE-13',
};
