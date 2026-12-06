import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { boundedInteger, uuidInput } from '../../http/request-fields.js';
import { localDateInput, utcTimestampText } from '../../http/time-fields.js';
import { encounterContextPermissions } from '../contextual-access/care-context.service.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const cleaningPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/cleaning';
export const patientIntakePermissions = [
  'cleaning.request.create.self',
] as const;
export const assistedIntakePermissions = [
  'cleaning.request.create.assisted',
  ...encounterContextPermissions,
] as const;
export const operationalIntakePermissions = [
  'cleaning.request.create.operational',
] as const;
export const ownRequestPermissions = ['cleaning.request.read.self'] as const;
export const workerReadPermissions = ['cleaning.task.read.assigned'] as const;
export const supervisorReadPermissions = [
  'cleaning.task.read.department',
] as const;
export const taskScopePermissions = {
  worker: workerReadPermissions,
  supervisor: supervisorReadPermissions,
} as const satisfies Record<string, OperationPermissions>;
export const taskReadPermissions = [
  ...workerReadPermissions,
  ...supervisorReadPermissions,
] as const;
export const priorityPermissions = [
  'cleaning.priority.manage',
  'workflow.request.priority.manage',
  'workflow.task.priority.manage',
] as const;
export const assignPermissions = ['cleaning.task.assign'] as const;
export const respondPermissions = ['cleaning.task.accept'] as const;
export const startPermissions = ['cleaning.task.execute'] as const;
export const recordPermissions = ['cleaning.checklist.record'] as const;
export const submitPermissions = ['cleaning.task.completion.submit'] as const;
export const verifyPermissions = ['cleaning.task.verify'] as const;
export const inspectionReadPermissions = [
  ...supervisorReadPermissions,
  ...verifyPermissions,
] as const;
export const auditPermissions = ['cleaning.audit.read'] as const;
export const schedulePermissions = ['cleaning.schedule.manage'] as const;
export const checklistManagePermissions = [
  'cleaning.checklist.manage',
] as const;

export const requestKey = z.strictObject({ requestId: uuidInput });
export const departmentKey = z.strictObject({ departmentId: uuidInput });
export const taskKey = z.strictObject({ taskId: uuidInput });
export const assignmentKey = z.strictObject({ assignmentId: uuidInput });
export const resultKey = z.strictObject({ resultId: uuidInput });
export const verificationKey = z.strictObject({ verificationId: uuidInput });
export const attemptKey = z.strictObject({ attemptId: uuidInput });
export const itemKey = z.strictObject({ itemId: uuidInput });
export const taskItemKey = taskKey.extend({
  ...attemptKey.shape,
  ...itemKey.shape,
});
export const scheduleKey = z.strictObject({ scheduleId: uuidInput });
export const templateKey = z.strictObject({ templateId: uuidInput });
export const revisionKey = z.strictObject({ revisionId: uuidInput });

export const noCleaningQuery = z.strictObject({});
export const cleaningPage = paginationQuery();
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
const inspectionStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'VOIDED']);
const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const category = z.enum([
  'ROOM_CLEANING',
  'BATHROOM_CLEANING',
  'COMMON_AREA_CLEANING',
  'LINEN_REPLACEMENT',
  'WASTE_COLLECTION',
]);
const locationKind = z.enum(['ROOM', 'BATHROOM', 'COMMON_AREA']);
const requestScopeFields = { perspective: z.enum(['patient', 'originator']) };
const taskScopeFields = { perspective: z.enum(['worker', 'supervisor']) };
export const requestScope = z.strictObject(requestScopeFields);
export const ownRequestPage = cleaningPage.extend({
  ...requestScopeFields,
  status: requestStatus.optional(),
});
export const taskScope = z.strictObject(taskScopeFields);
export const taskScopePage = cleaningPage.extend(taskScopeFields);
export const departmentTaskPage = taskScopePage.extend({
  status: taskStatus.optional(),
});
export const checklistQuery = taskScope.extend({
  attemptId: uuidInput.optional(),
});

const locationAndCategory = { locationId: uuidInput, categoryId: uuidInput };
export const encounterCleaningBody = z.strictObject({ encounterId: uuidInput });
export const operationalCleaningBody = z.strictObject(locationAndCategory);
export const cleaningVersion = versionBody;
export const assignCleaningBody = versionBody.extend({
  workerId: uuidInput,
  replaceActive: z.boolean(),
});
export const respondCleaningBody = versionBody.extend({ accept: z.boolean() });
const checkOutcome = z.enum(['PASS', 'FAILED', 'NOT_APPLICABLE']);
export const checklistOutcomeBody = versionBody.extend({
  outcome: checkOutcome,
});
const rejectionReason = z.enum([
  'CHECKLIST_FAILED',
  'WORK_INCOMPLETE',
  'AREA_UNAVAILABLE',
]);
export const inspectionBody = z.discriminatedUnion('decision', [
  versionBody.extend({ decision: z.literal('APPROVE') }),
  versionBody.extend({
    decision: z.literal('REJECT'),
    reason: rejectionReason,
  }),
]);
export const finishCleaningBody = z.strictObject({
  cancel: z.boolean(),
  taskVersion: versionBody.shape.version,
  requestVersion: versionBody.shape.version,
});

export const changePriorityBody = z.strictObject({
  priority,
  taskVersion: versionBody.shape.version,
  requestVersion: versionBody.shape.version,
});

const code = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[A-Z0-9][A-Z0-9_-]*$/);
const label = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^(?!\s)(?!.*\p{Cc}).*\S$/u);
const checklistItemInput = z.strictObject({
  code,
  label: label(160),
  mandatory: z.boolean(),
});
export const createChecklistBody = z.strictObject({
  categoryId: uuidInput,
  code,
  name: label(120),
});
export const publishChecklistBody = versionBody.extend({
  items: z
    .array(checklistItemInput)
    .min(1)
    .max(64)
    .refine(
      (items) =>
        items.some((item) => item.mandatory) &&
        new Set(items.map((item) => item.code)).size === items.length,
      { message: 'Use distinct codes and at least one mandatory item.' },
    ),
});

const localTime = z
  .string()
  .regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/);
const weekday = boundedInteger(1, 7)
  .nullable()
  .describe('ISO weekday for a weekly schedule, or null for daily.');
const scheduleFields = {
  ...locationAndCategory,
  active: z.boolean(),
  effectiveFrom: localDateInput,
  effectiveTo: localDateInput,
  localTime,
  weekday,
};
const orderedDates = (schedule: {
  effectiveFrom: string;
  effectiveTo: string;
}) => schedule.effectiveFrom <= schedule.effectiveTo;
export const createCleaningScheduleBody = z
  .strictObject(scheduleFields)
  .refine(orderedDates);
export const reviseCleaningScheduleBody = versionBody
  .extend(scheduleFields)
  .refine(orderedDates);
export const occurrenceBody = versionBody.extend({ localDate: localDateInput });

const boundedCode = z.string().min(1).max(32);
const name = z.string().min(1).max(120);
const revision = boundedInteger(1, 2147483647);
const nullableTime = utcTimestampText.nullable();
export const cleaningRequestView = requestKey.extend({
  category,
  locationCode: boundedCode,
  priority,
  status: requestStatus,
  taskStatus,
  createdAt: utcTimestampText,
});
export const cleaningSupervisorDepartmentView = departmentKey.extend({
  code: boundedCode,
  name: z.string().min(1).meta({ maxLength: 160 }),
});
export const cleaningWorkerView = departmentKey.extend({
  staffId: uuidInput,
  staffCode: boundedCode,
  departmentName: name,
});
export const cleaningLocationView = z.strictObject({
  locationId: uuidInput,
  code: boundedCode,
  kind: locationKind,
  roomId: uuidInput,
  roomCode: boundedCode,
});
export const cleaningCategoryView = z.strictObject({
  categoryId: uuidInput,
  code: category,
  name,
  kind: locationKind,
});
export const cleaningTaskView = taskKey.extend({
  ...requestKey.shape,
  ...departmentKey.shape,
  roomId: uuidInput,
  roomCode: boundedCode,
  category,
  locationCode: boundedCode,
  priority,
  requestStatus,
  taskStatus,
  taskVersion: versionBody.shape.version,
  requestVersion: versionBody.shape.version,
  assignmentId: uuidInput.nullable(),
  attemptId: uuidInput.nullable(),
  pendingVerificationId: uuidInput.nullable(),
  createdAt: utcTimestampText,
});
export const cleaningAssignmentView = assignmentKey.extend({
  staffId: uuidInput,
  status: assignmentStatus,
  createdAt: utcTimestampText,
  endedAt: nullableTime,
});
export const cleaningAttemptView = attemptKey.extend({
  attemptNumber: revision,
  ...assignmentKey.shape,
  ...revisionKey.shape,
  openedAt: utcTimestampText,
  correctsVerificationId: uuidInput.nullable(),
  verificationId: uuidInput.nullable(),
  inspectionStatus: inspectionStatus.nullable(),
  submittedAt: nullableTime,
  decidedAt: nullableTime,
  rejectionReason: rejectionReason.nullable(),
});
const checklistItemView = itemKey.extend({
  code,
  label: z.string().min(1).max(160),
  position: boundedInteger(1, 64),
  mandatory: z.boolean(),
});
export const cleaningChecklistView = taskKey.extend({
  ...revisionKey.shape,
  revision,
  attemptId: uuidInput.nullable(),
  items: z
    .array(
      checklistItemView.extend({
        outcome: checkOutcome.nullable(),
        recordedAt: nullableTime,
      }),
    )
    .min(1)
    .max(64),
});
export const cleaningEventView = z.strictObject({
  eventId: uuidInput,
  eventType: z.string().min(1).max(48),
  resourceId: uuidInput,
  occurredAt: utcTimestampText,
});
export const cleaningScheduleView = scheduleKey.extend({
  ...revisionKey.shape,
  ...departmentKey.shape,
  ...scheduleFields,
  version: revision,
  timeZone: z.string().min(1).max(64),
  createdAt: utcTimestampText,
});
export const cleaningOccurrenceView = requestKey.extend({
  occurrenceId: uuidInput,
  scheduleVersion: revision,
  localDate: localDateInput,
  dueAt: utcTimestampText,
});
export const cleaningChecklistTemplateView = z.strictObject({
  categoryId: uuidInput,
  category,
  templateId: uuidInput.nullable(),
  code: boundedCode.nullable(),
  name: name.nullable(),
  version: versionBody.shape.version,
});
export const cleaningChecklistRevisionView = revisionKey.extend({
  version: revision,
  publishedAt: utcTimestampText,
  items: z.array(checklistItemView).min(1).max(64),
});

export const cleaningReadErrors = [
  'RESOURCE_NOT_FOUND',
  'CURSOR_INVALID',
  'REQUEST_VALIDATION_FAILED',
] as const;
export const cleaningCommandErrors = [
  'RESOURCE_NOT_FOUND',
  'REQUEST_VALIDATION_FAILED',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_INVALID',
  'IDEMPOTENCY_CONFLICT',
  'BUSINESS_STATE_CONFLICT',
  'EXPECTED_VERSION_CONFLICT',
  'DATABASE_TRANSACTION_CONFLICT',
  'TRANSACTION_OUTCOME_UNKNOWN',
] as const;
