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
  assistanceDescription,
  staffPatientReadPermissions,
} from '../patient-management/patient-contracts.js';
import {
  newEscalationBody,
  requestView,
  taskView,
  versionBody,
} from '../workflow/workflow-contracts.js';

export const nursingPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/nursing';
export const nursingContextPermissions = encounterContextPermissions;
export const nursingPatientPermissions = staffPatientReadPermissions;
export const nursingAssignmentPermissions = [
  ...nursingContextPermissions,
  'workflow.request.read.assigned',
  'workflow.task.read.assigned',
  'workflow.task.execute',
] as const satisfies OperationPermissions;
export const nursingReviewReadPermissions = [
  ...nursingContextPermissions,
  'clinical.coordination.history.read',
] as const satisfies OperationPermissions;
export const escalateReviewPermissions = [
  ...nursingContextPermissions,
  'nursing.review.escalate',
] as const satisfies OperationPermissions;
export const clarifyResponsePermissions = [
  ...nursingContextPermissions,
  'nursing.clarification.respond',
] as const satisfies OperationPermissions;
export const acknowledgeResponsePermissions = [
  ...nursingContextPermissions,
  'nursing.response.acknowledge',
] as const satisfies OperationPermissions;

export const nursingProfile = z.strictObject({
  staffId: uuidInput,
  staffCode: z.string().min(1).max(32),
  roles: z
    .array(z.enum(['HEAD_NURSE', 'NURSE']))
    .min(1)
    .max(2),
});
export const departmentAssignment = z.strictObject({
  assignmentId: uuidInput,
  departmentId: uuidInput,
  wardId: uuidInput.nullable(),
  startedAt: utcTimestampText,
});
export const departmentPage = paginationQuery();
export const nursingAssignmentsPage = paginationQuery().extend({
  scope: z
    .enum(['current', 'history'])
    .default('current')
    .meta({ 'x-wire-default': 'current' }),
  requestId: uuidInput.optional(),
});
export const nursingAssignment = z.strictObject({
  assignmentId: uuidInput,
  requestId: uuidInput,
  encounterId: uuidInput,
  taskId: uuidInput,
  reviewId: uuidInput.nullable(),
  assignmentStatus: z.enum(['OFFERED', 'ACCEPTED', 'REJECTED', 'FINISHED']),
  requestStatus: requestView.shape.status,
  taskStatus: taskView.shape.status,
  taskVersion: versionBody.shape.version,
  assignedAt: utcTimestampText,
  endedAt: utcTimestampText.nullable(),
});
export const assignedAssistance = z.strictObject({
  requestId: uuidInput,
  encounterId: uuidInput,
  description: assistanceDescription.nullable(),
});

export const escalationBody = newEscalationBody.extend({
  doctorStaffId: uuidInput,
});
const clarificationAnswer = z.enum([
  'INFORMATION_PROVIDED',
  'NO_CHANGE_REPORTED',
]);
export const clarificationBody = versionBody.extend({
  answer: clarificationAnswer,
});
export const reviewIdentity = z.strictObject({ reviewId: uuidInput });
export const responseIdentity = z.strictObject({ responseId: uuidInput });
export const nursingReview = reviewIdentity.extend({
  requestId: uuidInput,
  encounterId: uuidInput,
  nursingTaskId: uuidInput,
  nursingTaskVersion: versionBody.shape.version,
  doctorTaskId: uuidInput,
  doctorTaskStatus: taskView.shape.status,
  reviewStatus: z.enum(['OPEN', 'RESOLVED']),
  response: responseIdentity
    .extend({
      ordinal: z.int().positive(),
      outcome: z.enum([
        'REVIEW_COMPLETED',
        'ADDITIONAL_INFORMATION_REQUIRED',
        'NURSING_FOLLOW_UP_REQUIRED',
      ]),
      submittedAt: utcTimestampText,
      clarification: z
        .strictObject({
          answer: clarificationAnswer,
          recordedAt: utcTimestampText,
        })
        .nullable(),
      acknowledgedAt: utcTimestampText.nullable(),
    })
    .nullable(),
  followUp: taskView
    .pick({ taskId: true, status: true, version: true })
    .nullable(),
});
