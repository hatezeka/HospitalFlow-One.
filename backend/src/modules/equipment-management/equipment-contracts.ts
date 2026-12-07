import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import type { ApplicationErrorCode } from '../../http/application-errors.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT, paginationQuery } from '../../http/pagination.js';
import {
  booleanQuery,
  boundedInteger,
  uuidInput,
} from '../../http/request-fields.js';
import { localDateInput, utcTimestampText } from '../../http/time-fields.js';
import { appointmentInstant } from '../appointment-management/appointment-contracts.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const equipmentPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/equipment';

export const equipmentPermissions = {
  read: ['equipment.asset.read'],
  catalog: ['equipment.catalog.manage'],
  register: ['equipment.asset.register'],
  manage: ['equipment.asset.manage'],
  location: ['equipment.location.manage'],
  retire: ['equipment.asset.retire'],
  reserve: ['equipment.reservation.manage'],
  inspect: ['equipment.inspection.record'],
  reservation: ['equipment.reservation.manage', 'equipment.inspection.record'],
  report: ['equipment.defect.report'],
  restrict: ['equipment.restriction.manage'],
  restore: ['equipment.service.restore'],
  history: ['maintenance.history.read'],
  create: ['maintenance.request.create'],
  assign: ['maintenance.task.assign'],
  respond: ['maintenance.task.accept'],
  priority: ['maintenance.priority.manage'],
  start: ['maintenance.task.execute'],
  record: ['maintenance.work.record'],
  submit: ['maintenance.task.submit'],
  verify: ['maintenance.task.verify'],
  finish: ['maintenance.request.close'],
  preventive: ['maintenance.schedule.manage'],
  plan: ['equipment.maintenance.schedule'],
} as const satisfies Record<string, OperationPermissions>;

export const equipmentReadErrors = [
  'RESOURCE_NOT_FOUND',
  'CURSOR_INVALID',
] as const satisfies readonly ApplicationErrorCode[];
export const equipmentCommandErrors = [
  'RESOURCE_NOT_FOUND',
  'IDEMPOTENCY_CONFLICT',
  'EXPECTED_VERSION_CONFLICT',
  'BUSINESS_STATE_CONFLICT',
  'HOSPITAL_TRANSACTION_CONFLICT',
  'TRANSACTION_OUTCOME_UNKNOWN',
] as const satisfies readonly ApplicationErrorCode[];

export function documentEquipmentCommand(
  operationId: string,
  summary: string,
  schema: z.ZodType,
) {
  return DocumentHttpOperation({
    operationId,
    summary,
    success: { kind: 'resource', schema },
    idempotencyKey: true,
    errors: equipmentCommandErrors,
  });
}

export function documentEquipmentRead(
  operationId: string,
  summary: string,
  schema: z.ZodType,
  kind: 'resource' | 'page',
) {
  return DocumentHttpOperation({
    operationId,
    summary,
    success:
      kind === 'page'
        ? { kind, schema, maximum: MAX_PAGE_LIMIT }
        : { kind, schema },
    errors: equipmentReadErrors,
  });
}

export const categoryId = z.strictObject({ categoryId: uuidInput });
export const assetId = z.strictObject({ assetId: uuidInput });
export const departmentId = z.strictObject({ departmentId: uuidInput });
export const reservationId = z.strictObject({ reservationId: uuidInput });
export const defectId = z.strictObject({ defectId: uuidInput });
export const inspectionId = z.strictObject({ inspectionId: uuidInput });
export const releaseId = z.strictObject({ releaseId: uuidInput });
export const requestId = z.strictObject({ requestId: uuidInput });
export const assignmentId = z.strictObject({ assignmentId: uuidInput });
export const workId = z.strictObject({ workId: uuidInput });
export const submissionId = z.strictObject({ submissionId: uuidInput });
export const scheduleId = z.strictObject({ scheduleId: uuidInput });
export const revisionId = z.strictObject({ revisionId: uuidInput });
export const assetReservation = assetId.extend(reservationId.shape);
export const requestAssignment = requestId.extend(assignmentId.shape);
export const requestSubmission = requestId.extend(submissionId.shape);
export const requestReservation = requestId.extend(reservationId.shape);
export const noEquipmentQuery = z.strictObject({});
export const equipmentPage = paginationQuery(MAX_PAGE_LIMIT);

const category = z.enum([
  'WHEELCHAIR',
  'STRETCHER',
  'TRANSPORT_BED',
  'LABORATORY_EQUIPMENT',
  'RADIOLOGY_EQUIPMENT',
  'EMERGENCY_EQUIPMENT',
  'GENERAL_HOSPITAL_EQUIPMENT',
]);
const capability = z.enum([
  'PATIENT_MOVEMENT',
  'SPECIMEN_PROCESSING',
  'IMAGING_SUPPORT',
  'EMERGENCY_SUPPORT',
  'GENERAL_USE',
]);
const condition = z.enum([
  'UNKNOWN',
  'DEFECT_REPORTED',
  'OUT_OF_SERVICE',
  'UNDER_MAINTENANCE',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'SERVICEABLE',
]);
const lifecycle = z.enum(['ACTIVE', 'INACTIVE', 'RETIRED']);
const severity = z.enum(['OBSERVED', 'URGENT']);
const workKind = z.enum(['CORRECTIVE', 'PREVENTIVE', 'INSPECTION']);
const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const rejectionReason = z.enum([
  'FAILED_INSPECTION',
  'INCOMPLETE_WORK',
  'STALE_EVIDENCE',
]);
const outcome = z.enum(['PASS', 'FAILED', 'NOT_TESTED', 'NOT_APPLICABLE']);
const assetCode = z.string().regex(/^[A-Z0-9][A-Z0-9_.:-]{0,95}$/);
const itemCode = z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/);
const description = z.string().min(1).max(240);
const label = z.string().min(1).max(120);
const identification = z.string().min(1).max(100);
const version = versionBody.shape.version;
const nullableTime = utcTimestampText.nullable();

export const assetPage = equipmentPage.extend({
  category: category.optional(),
  departmentId: uuidInput.optional(),
  onlyAvailable: booleanQuery.optional(),
});
export const assetHistoryPage = equipmentPage.extend({
  kind: z.enum(['event', 'defect', 'inspection']),
});
export const maintenancePage = equipmentPage.extend({
  assetId: uuidInput.optional(),
  departmentId: uuidInput.optional(),
});
export const maintenanceHistoryPage = equipmentPage.extend({
  kind: z.enum(['work', 'verification']),
});

export const equipmentCategoryBody = versionBody.extend({
  code: category,
  name: label,
  active: z.boolean(),
});
export const registrationBody = categoryId.extend({
  assetCode,
  displayName: label,
  manufacturer: identification.optional(),
  model: identification.optional(),
  serialNumber: identification.optional(),
  stewardDepartmentId: uuidInput.optional(),
});
export const stewardBody = versionBody.extend(departmentId.shape);
const equipmentLocation = z
  .strictObject({
    buildingId: uuidInput.optional(),
    floorId: uuidInput.optional(),
    roomId: uuidInput.optional(),
    departmentId: uuidInput.optional(),
    wardId: uuidInput.optional(),
  })
  .refine((location) => Object.keys(location).length > 0);
export const relocateBody = versionBody.extend({
  location: equipmentLocation.nullable(),
});
export const activationBody = versionBody.extend({ active: z.boolean() });
export const reservationBody = versionBody.extend({
  purpose: z.enum(['OPERATIONS', 'INSPECTION']),
});
export const reportDefectBody = versionBody.extend({ severity, description });
export const restrictionBody = versionBody.extend({
  reason: z.enum(['SAFETY_CONCERN', 'INSPECTION_REQUIRED', 'PLANNED_WORK']),
});
const checklistItem = z.strictObject({
  code: itemCode,
  label,
  mandatory: z.boolean(),
});
export const checklistBody = versionBody.extend({
  items: z
    .array(checklistItem)
    .min(1)
    .max(64)
    .refine(
      (items) =>
        items.some((item) => item.mandatory) &&
        new Set(items.map((item) => item.code)).size === items.length,
    ),
});
export const inspectionBody = versionBody.extend({
  reservationId: uuidInput,
  revisionId: uuidInput,
  results: z
    .record(itemCode, outcome)
    .refine((results) => Object.keys(results).length <= 64)
    .meta({ maxProperties: 64 }),
});
export const assetLocationResult = assetId.extend({
  locationId: uuidInput.nullable(),
});

const maintenanceBase = versionBody.extend({
  assetId: uuidInput,
  departmentId: uuidInput,
});
export const maintenanceBody = z.discriminatedUnion('kind', [
  maintenanceBase.extend({
    kind: z.literal('CORRECTIVE'),
    defectId: uuidInput,
  }),
  maintenanceBase.extend({ kind: z.literal('INSPECTION') }),
]);
export const assignBody = versionBody.extend({
  staffId: uuidInput,
  replaceActive: z.boolean(),
});
export const assignmentResponseBody = versionBody.extend({
  accept: z.boolean(),
});
export const priorityBody = versionBody.extend({ priority });
export const workBody = versionBody.extend({ description });
export const submissionBody = versionBody.extend(inspectionId.shape);
export const verificationBody = z.discriminatedUnion('decision', [
  versionBody.extend({ decision: z.literal('APPROVE') }),
  versionBody.extend({
    decision: z.literal('REJECT'),
    reason: rejectionReason,
  }),
]);
export const finishBody = versionBody.extend({ cancel: z.boolean() });
export const maintenancePlanBody = versionBody.extend({
  startsAt: appointmentInstant,
  endsAt: appointmentInstant,
});
export const maintenancePlanDecisionBody = versionBody.extend({
  decision: z.enum(['CONFIRM', 'CANCEL', 'MISSED']),
});

export const preventiveBody = versionBody
  .extend({
    departmentId: uuidInput,
    active: z.boolean(),
    startDate: localDateInput,
    endDate: localDateInput,
    intervalDays: boundedInteger(1, 2_147_483_647),
  })
  .refine(({ startDate, endDate }) => startDate < endDate);
export const preventiveGenerateBody = versionBody.extend({
  dueDate: localDateInput,
});

export const categoryView = categoryId.extend({
  code: category,
  label,
  active: z.boolean(),
  version,
  revisionId: uuidInput.nullable(),
});
export const categoriesView = z.strictObject({
  categories: z.array(categoryView).max(7),
});
const checklistRevision = revisionId.extend({
  revision: boundedInteger(1, 2_147_483_647),
  items: z.array(checklistItem).min(1).max(64),
});
export const checklistView = categoryId.extend({
  checklist: checklistRevision.nullable(),
});

const locationView = z.strictObject({
  locationId: uuidInput,
  buildingId: uuidInput.nullable(),
  floorId: uuidInput.nullable(),
  roomId: uuidInput.nullable(),
  departmentId: uuidInput.nullable(),
  wardId: uuidInput.nullable(),
  assignedAt: utcTimestampText,
});
export const assetView = assetId.extend({
  assetCode,
  displayName: label,
  categoryId: uuidInput,
  category,
  categoryActive: z.boolean(),
  lifecycle,
  technicalCondition: condition,
  operationalEnabled: z.boolean(),
  eligible: z.boolean(),
  reserved: z.boolean(),
  available: z.boolean(),
  stewardDepartmentId: uuidInput.nullable(),
  checklistRevisionId: uuidInput.nullable(),
  version,
  transportReference: z.string().min(1).nullable(),
  capabilities: z.array(capability).max(5),
  location: locationView.nullable(),
});
export const assetDetailView = assetView.extend({
  manufacturer: identification.nullable(),
  model: identification.nullable(),
  serialNumber: identification.nullable(),
  createdAt: utcTimestampText,
  retiredAt: nullableTime,
});
export const reservationView = reservationId.extend({
  purpose: z.enum([
    'TRANSPORT',
    'MAINTENANCE',
    'INSPECTION',
    'OPERATIONS',
    'LABORATORY',
    'RADIOLOGY',
  ]),
  phase: z.enum([
    'RELEASED',
    'CANCELLED',
    'COMPLETED',
    'MISSED',
    'OVERRUN',
    'ACTIVE',
    'IMMEDIATE_HELD',
    'MISSED_PENDING',
    'CONFIRMED',
    'PLANNED',
  ]),
  reservedAt: utcTimestampText,
  startsAt: nullableTime,
  endsAt: nullableTime,
  confirmedAt: nullableTime,
  startedAt: nullableTime,
  releasedAt: nullableTime,
  heldByCaller: z.boolean(),
});
export const assetHistoryView = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('event'),
    eventId: uuidInput,
    eventType: z.string().min(1),
    resourceId: uuidInput,
    occurredAt: utcTimestampText,
    facts: z.strictObject({
      reason: z.string().optional(),
      reservationState: z.enum(['NONE', 'HELD', 'IN_USE']).optional(),
      attentionRequired: z.boolean().optional(),
    }),
  }),
  defectId.extend({
    kind: z.literal('defect'),
    severity,
    description,
    reportedAt: utcTimestampText,
    resolvedAt: nullableTime,
  }),
  inspectionId.extend({
    kind: z.literal('inspection'),
    reservationId: uuidInput,
    revisionId: uuidInput,
    passed: z.boolean(),
    inspectedAt: utcTimestampText,
    items: z.array(checklistItem.extend({ outcome })).max(64),
  }),
]);
export const maintenanceView = requestId.extend({
  assetId: uuidInput,
  taskId: uuidInput,
  departmentId: uuidInput,
  defectId: uuidInput.nullable(),
  kind: workKind,
  taskStatus: z.enum([
    'PENDING',
    'ASSIGNED',
    'ACCEPTED',
    'IN_PROGRESS',
    'PENDING_VERIFICATION',
    'VERIFIED',
    'COMPLETED',
    'CANCELLED',
  ]),
  requestStatus: z.enum(['OPEN', 'COMPLETED', 'CANCELLED']),
  priority,
  version,
  attempt: boundedInteger(1, 2_147_483_647),
  assignmentId: uuidInput.nullable(),
  assignmentStatus: z
    .enum(['OFFERED', 'ACCEPTED', 'REJECTED', 'REVOKED', 'FINISHED'])
    .nullable(),
  assignedToCaller: z.boolean(),
  reservationId: uuidInput.nullable(),
  inspectionId: uuidInput.nullable(),
  submissionId: uuidInput.nullable(),
  createdAt: utcTimestampText,
  closedAt: nullableTime,
});
export const maintenanceHistoryView = z.discriminatedUnion('kind', [
  workId.extend({
    kind: z.literal('work'),
    attempt: boundedInteger(1, 2_147_483_647),
    description,
    recordedAt: utcTimestampText,
  }),
  submissionId.extend({
    kind: z.literal('verification'),
    attempt: boundedInteger(1, 2_147_483_647),
    inspectionId: uuidInput,
    status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'VOIDED']),
    rejectionReason: rejectionReason.nullable(),
    submittedAt: utcTimestampText,
    decidedAt: nullableTime,
  }),
]);
export const workerView = z.strictObject({
  staffId: uuidInput,
  staffCode: z.string().min(1),
});
export const preventiveView = scheduleId.extend({
  revisionId: uuidInput,
  assetId: uuidInput,
  departmentId: uuidInput,
  version,
  active: z.boolean(),
  startDate: localDateInput,
  endDate: localDateInput,
  intervalDays: boundedInteger(1, 2_147_483_647),
  timeZone: z.string().min(1).max(64),
  revisedAt: utcTimestampText,
});
export const preventiveOccurrenceView = requestId.extend({
  occurrenceId: uuidInput,
  revisionId: uuidInput,
  dueDate: localDateInput,
  createdAt: utcTimestampText,
});
