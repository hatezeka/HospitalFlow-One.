import * as z from 'zod';
import {
  VERSIONED_API_PATH,
  HOSPITAL_NAMESPACE,
} from '../../http/api-routes.js';
import { MAX_CURSOR_LENGTH, MAX_PAGE_LIMIT, paginationQuery } from '../../http/pagination.js';
import { boundedInteger, uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import { taskContextPermissions } from '../contextual-access/workflow-context.service.js';

export const workflowPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/workflow';
export const emptyQuery = z.strictObject({});
export const requestPath = z.strictObject({ requestId: uuidInput });
export const taskPath = z.strictObject({ taskId: uuidInput });
export const requestTaskPath = requestPath.extend({ taskId: uuidInput });
export const assignmentPath = z.strictObject({ assignmentId: uuidInput });
export const taskAssignmentPath = taskPath.extend({ assignmentId: uuidInput });
export const escalationPath = z.strictObject({ escalationId: uuidInput });
export const verificationPath = z.strictObject({ verificationId: uuidInput });

const version = boundedInteger(0, 2_147_483_647);
const verificationStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'VOIDED']);
const escalationStatus = z.enum(['OPEN', 'RESOLVED']);
const dependencyDirection = z.enum(['prerequisites', 'dependents']);
const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const requestStatus = z.enum(['OPEN', 'COMPLETED', 'CANCELLED']);
const taskStatus = z.enum([
  'PENDING',
  'ASSIGNED',
  'ACCEPTED',
  'IN_PROGRESS',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'COMPLETED',
  'CANCELLED',
]);
const assignmentStatus = z.enum([
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'REVOKED',
  'FINISHED',
]);
const taskCode = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[A-Z][A-Z0-9_]{0,31}$/);

export const newRequestBody = z.discriminatedUnion('category', [
  z.strictObject({ category: z.literal('CLEANING'), roomId: uuidInput }),
  z.strictObject({
    category: z.literal('PATIENT_ASSISTANCE'),
    patientId: uuidInput,
    encounterId: uuidInput,
    roomId: uuidInput.optional(),
  }),
]);
export const versionBody = z.strictObject({ version });
export const newTaskBody = versionBody.extend({
  taskCode,
  departmentId: uuidInput.optional(),
  required: z.boolean().default(true).describe('Defaults to true.'),
  requiresVerification: z
    .boolean()
    .default(false)
    .describe(
      'Defaults to false. PostgreSQL also applies the minimum required by the category.',
    ),
});
export const newAssignmentBody = versionBody.extend({ staffId: uuidInput });
export const newDependencyBody = versionBody.extend({
  predecessorId: uuidInput,
  kind: z.enum(['FINISH_TO_START', 'FINISH_TO_FINISH']),
});
export const newEscalationBody = versionBody.extend({
  destinationDepartmentId: uuidInput,
  reason: z.enum(['ASSISTANCE', 'SUPERVISOR', 'BLOCKED', 'REASSIGNMENT']),
});

export const assignmentPage = paginationQuery();
export const requestPage = assignmentPage.extend({
  scope: z
    .enum(['mine', 'accessible'])
    .default('accessible')
    .meta({ 'x-wire-default': 'accessible' }),
  status: requestStatus.optional(),
});
export const taskPage = assignmentPage.extend({
  status: taskStatus.optional(),
});
export const pendingVerificationPage = paginationQuery().extend({
  requestId: uuidInput.optional(),
});
export const verificationHistoryPage = paginationQuery().extend({
  status: verificationStatus.optional(),
});
export const dependencyPage = paginationQuery().extend({
  direction: dependencyDirection
    .default('prerequisites')
    .meta({ 'x-wire-default': 'prerequisites' }),
});
export const escalationPage = paginationQuery().extend({
  status: escalationStatus.optional(),
});

export const requestIdentity = z.strictObject({ requestId: uuidInput });
export const taskIdentity = z.strictObject({ taskId: uuidInput });
export const assignmentIdentity = z.strictObject({ assignmentId: uuidInput });
export const verificationIdentity = z.strictObject({ verificationId: uuidInput });
export const dependencyIdentity = z.strictObject({ dependencyId: uuidInput });
export const escalationIdentity = z.strictObject({ escalationId: uuidInput });
export const requestView = requestIdentity.extend({
  categoryId: uuidInput,
  roomId: uuidInput.nullable(),
  status: requestStatus,
  priority,
  version,
  createdAt: utcTimestampText,
  updatedAt: utcTimestampText,
});
export const taskView = taskIdentity.extend({
  requestId: uuidInput,
  taskCode,
  departmentId: uuidInput.nullable(),
  required: z.boolean(),
  requiresVerification: z.boolean(),
  status: taskStatus,
  priority,
  version,
  ownAssignmentId: uuidInput.nullable(),
  createdAt: utcTimestampText,
  updatedAt: utcTimestampText,
});
export const pendingVerificationView = taskView
  .pick({
    taskId: true,
    requestId: true,
    taskCode: true,
    version: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({ status: z.literal('PENDING_VERIFICATION') });
export const verificationView = verificationIdentity.extend({
  taskId: uuidInput,
  requestId: uuidInput,
  status: verificationStatus,
  submittedTaskVersion: version.nullable(),
  decidedByMembershipId: uuidInput.nullable(),
  createdAt: utcTimestampText,
  decidedAt: utcTimestampText.nullable(),
});
export const dependencyView = dependencyIdentity.extend({
  taskId: uuidInput,
  prerequisiteTaskId: uuidInput,
  kind: newDependencyBody.shape.kind,
  required: z.literal(true),
  prerequisiteStatus: taskStatus,
  createdAt: utcTimestampText,
});
export const dependencyGraphView = taskIdentity.extend({
  requestId: uuidInput,
  blockedForStart: z.boolean(),
  blockedForFinish: z.boolean(),
  edges: z.array(dependencyView).max(MAX_PAGE_LIMIT),
  pagination: z.strictObject({
    limit: boundedInteger(1, MAX_PAGE_LIMIT),
    nextCursor: z.string().min(1).max(MAX_CURSOR_LENGTH).nullable(),
    hasMore: z.boolean(),
  }),
});
export const escalationView = escalationIdentity.extend({
  taskId: uuidInput,
  requestId: uuidInput,
  status: escalationStatus,
  reason: newEscalationBody.shape.reason,
  destinationDepartmentId: uuidInput,
  openedByMembershipId: uuidInput,
  resolvedByMembershipId: uuidInput.nullable(),
  createdAt: utcTimestampText,
  resolvedAt: utcTimestampText.nullable(),
});

export const assignmentView = assignmentIdentity.extend({
  taskId: uuidInput,
  staffId: uuidInput,
  status: assignmentStatus,
  createdAt: utcTimestampText,
  endedAt: utcTimestampText.nullable(),
});

export const requestReadPermissions = [
  'workflow.request.read.self',
  'workflow.request.read.assigned',
] as const satisfies OperationPermissions;
export const completeRequestPermissions = [
  'workflow.request.complete',
] as const satisfies OperationPermissions;
export const cancelRequestPermissions = [
  'workflow.request.cancel',
] as const satisfies OperationPermissions;
export const assignPermissions = [
  'workflow.task.assign',
] as const satisfies OperationPermissions;
export const reassignPermissions = [
  'workflow.task.reassign',
] as const satisfies OperationPermissions;
export const acceptPermissions = [
  'workflow.task.accept',
  ...taskContextPermissions,
] as const satisfies OperationPermissions;
export const rejectPermissions = [
  'workflow.task.reject',
] as const satisfies OperationPermissions;
export const assignmentReadPermissions = [
  ...taskContextPermissions,
  ...assignPermissions,
] as const satisfies OperationPermissions;

export const verifyPermissions = [
  'workflow.task.verify',
] as const satisfies OperationPermissions;
export const pendingVerificationPermissions = [
  ...verifyPermissions,
  ...taskContextPermissions,
] as const satisfies OperationPermissions;
export const dependencyPermissions = [
  'workflow.task.dependency.manage',
] as const satisfies OperationPermissions;
export const escalatePermissions = [
  'workflow.task.escalate',
] as const satisfies OperationPermissions;
export const resolveEscalationPermissions = [
  'workflow.task.escalation.resolve',
] as const satisfies OperationPermissions;

export const escalationReadPermissions = [
  ...escalatePermissions,
  ...resolveEscalationPermissions,
] as const satisfies OperationPermissions;

export const creationErrors = [
  'RESOURCE_NOT_FOUND',
  'BUSINESS_STATE_CONFLICT',
  'IDEMPOTENCY_CONFLICT',
  'TRANSACTION_OUTCOME_UNKNOWN',
] as const;
export const commandErrors = [
  ...creationErrors,
  'EXPECTED_VERSION_CONFLICT',
] as const;
