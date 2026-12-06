import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { encounterContextPermissions } from '../contextual-access/care-context.service.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import {
  departmentAssignment,
  nursingReview,
  responseIdentity,
  reviewIdentity,
} from '../nursing/nursing-contracts.js';
import { staffPatientReadPermissions } from '../patient-management/patient-contracts.js';
import {
  assignmentIdentity,
  taskIdentity,
  taskView,
  versionBody,
} from '../workflow/workflow-contracts.js';

export {
  assignmentIdentity,
  departmentAssignment,
  responseIdentity,
  reviewIdentity,
  taskIdentity,
};

export const doctorPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/doctors';
export const doctorContextPermissions = encounterContextPermissions;
export const doctorPatientPermissions = staffPatientReadPermissions;
export const doctorInboxPermissions = [
  ...doctorContextPermissions,
  'doctor.review.accept',
  'doctor.review.execute',
] as const satisfies OperationPermissions;
export const doctorHistoryPermissions = [
  ...doctorInboxPermissions,
  'clinical.coordination.history.read',
] as const satisfies OperationPermissions;
export const acceptDoctorReviewPermissions = [
  ...doctorContextPermissions,
  'doctor.review.accept',
  'workflow.task.accept',
] as const satisfies OperationPermissions;
export const executeDoctorReviewPermissions = [
  ...doctorContextPermissions,
  'doctor.review.execute',
  'workflow.task.execute',
] as const satisfies OperationPermissions;
export const createDoctorResponsePermissions = [
  ...doctorContextPermissions,
  'doctor.review.execute',
  'doctor.response.create',
] as const satisfies OperationPermissions;
export const amendDoctorResponsePermissions = [
  ...doctorContextPermissions,
  'doctor.review.execute',
  'doctor.response.amend',
] as const satisfies OperationPermissions;
export const requestDoctorClarificationPermissions = [
  ...doctorContextPermissions,
  'doctor.review.execute',
  'doctor.clarification.request',
] as const satisfies OperationPermissions;

export const doctorProfile = z.strictObject({
  staffId: uuidInput,
  staffCode: z.string().min(1).max(32),
  role: z.literal('DOCTOR'),
});
export const doctorPage = paginationQuery();
export const specializationAssignment = z.strictObject({
  assignmentId: uuidInput,
  specializationId: uuidInput,
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(120),
  assignedAt: utcTimestampText,
});
const doctorAssignmentStatus = z.enum(['OFFERED', 'ACCEPTED', 'FINISHED']);
const reviewStatus = z.enum(['OPEN', 'RESOLVED']);

export const doctorReviewAssignment = reviewIdentity.extend({
  requestId: uuidInput,
  encounterId: uuidInput,
  doctorTaskId: uuidInput,
  taskVersion: versionBody.shape.version,
  taskStatus: taskView.shape.status,
  assignmentId: uuidInput,
  assignmentStatus: doctorAssignmentStatus,
  assignedAt: utcTimestampText,
  endedAt: utcTimestampText.nullable(),
  reviewStatus,
});
export const doctorReview = reviewIdentity.extend({
  requestId: uuidInput,
  encounterId: uuidInput,
  nursingTaskId: uuidInput,
  doctorTaskId: uuidInput,
  taskVersion: versionBody.shape.version,
  taskStatus: taskView.shape.status,
  assignmentId: uuidInput,
  assignmentStatus: doctorAssignmentStatus,
  reviewStatus,
  response: nursingReview.shape.response,
  followUp: nursingReview.shape.followUp,
});
export const doctorResponseHistory = nursingReview.shape.response
  .unwrap()
  .extend({
    effective: z.boolean(),
  });

const finalOutcome = z.enum(['REVIEW_COMPLETED', 'NURSING_FOLLOW_UP_REQUIRED']);
export const doctorResponseBody = versionBody.extend({ outcome: finalOutcome });
export const doctorAmendmentPath = reviewIdentity.extend({
  responseId: uuidInput,
});
export const doctorClarificationRequestBody = versionBody.extend({
  effectiveResponseId: uuidInput.optional(),
});
