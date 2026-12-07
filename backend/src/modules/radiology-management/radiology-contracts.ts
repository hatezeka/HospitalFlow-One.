import * as z from 'zod';
import {
  EquipmentCapabilityCode,
  EquipmentCategoryCode,
  EquipmentReservationEnd,
  RadiologyCorrectionReason,
  RadiologyExecutionState,
  RadiologyItemDisposition,
  RadiologyItemReason,
  RadiologyModality,
  RadiologyScheduleEnd,
  RadiologyTransportLeg,
  RadiologyVerificationRejection,
  TransportPhase,
  WorkflowPriority,
  WorkflowRequestStatus,
  WorkflowTaskStatus,
} from '../../generated/prisma/enums.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT, paginationQuery } from '../../http/pagination.js';
import {
  booleanQuery,
  boundedInteger,
  uuidInput,
} from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { appointmentInstant } from '../appointment-management/appointment-contracts.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const radiologyPermissions = {
  catalog: ['radiology.catalog.read'],
  manageCatalog: ['radiology.catalog.manage'],
  order: ['radiology.request.read'],
  create: ['radiology.request.create'],
  review: ['radiology.request.review'],
  cancel: ['radiology.request.cancel'],
  close: ['radiology.request.complete'],
  history: ['radiology.history.read'],
  assign: ['radiology.examination.assign'],
  respond: ['radiology.examination.accept'],
  discover: ['radiology.equipment.reserve'],
  schedule: ['radiology.schedule.create', 'radiology.equipment.reserve'],
  reschedule: ['radiology.schedule.reschedule', 'radiology.equipment.reserve'],
  cancelSchedule: ['radiology.schedule.reschedule'],
  preparation: ['radiology.preparation.record'],
  clearance: ['radiology.examination.authorize'],
  transport: ['radiology.transport.coordinate'],
  arrival: ['radiology.arrival.confirm'],
  start: ['radiology.examination.execute'],
  end: ['radiology.examination.complete'],
  study: ['radiology.study.register'],
  assignReporter: ['radiology.report.assign'],
  record: ['radiology.report.record'],
  reportVersions: ['radiology.report.record', 'radiology.report.verify'],
  correct: ['radiology.report.correct'],
  verify: ['radiology.report.verify'],
  release: ['radiology.report.release'],
  released: ['radiology.report.read.released'],
  acknowledge: ['radiology.report.acknowledge'],
} as const satisfies Record<string, OperationPermissions>;

export function documentRadiologyCommand(
  operationId: string,
  summary: string,
  schema: z.ZodType,
) {
  return DocumentHttpOperation({
    operationId,
    summary,
    success: { kind: 'resource', schema },
    idempotencyKey: true,
    errors: [
      'RESOURCE_NOT_FOUND',
      'IDEMPOTENCY_CONFLICT',
      'EXPECTED_VERSION_CONFLICT',
      'BUSINESS_STATE_CONFLICT',
      'HOSPITAL_TRANSACTION_CONFLICT',
      'TRANSACTION_OUTCOME_UNKNOWN',
    ],
  });
}

export function documentRadiologyRead(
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
    errors:
      kind === 'page'
        ? ['RESOURCE_NOT_FOUND', 'CURSOR_INVALID', 'BUSINESS_STATE_CONFLICT']
        : ['RESOURCE_NOT_FOUND'],
  });
}

export const departmentId = z.strictObject({ departmentId: uuidInput });
export const typeId = z.strictObject({ typeId: uuidInput });
export const revisionId = z.strictObject({ revisionId: uuidInput });
export const orderId = z.strictObject({ orderId: uuidInput });
export const itemId = z.strictObject({ itemId: uuidInput });
export const assignmentId = z.strictObject({ assignmentId: uuidInput });
export const itemAssignment = itemId.extend(assignmentId.shape);
export const scheduleId = z.strictObject({ scheduleId: uuidInput });
export const evidenceId = z.strictObject({ evidenceId: uuidInput });
export const clearanceId = z.strictObject({ clearanceId: uuidInput });
export const transportLinkId = z.strictObject({ transportLinkId: uuidInput });
export const arrivalId = z.strictObject({ arrivalId: uuidInput });
export const executionId = z.strictObject({ executionId: uuidInput });
export const studyId = z.strictObject({ studyId: uuidInput });
export const versionId = z.strictObject({ versionId: uuidInput });
export const releaseId = z.strictObject({ releaseId: uuidInput });
export const acknowledgementId = z.strictObject({
  acknowledgementId: uuidInput,
});

export const pageQuery = paginationQuery(MAX_PAGE_LIMIT);
export const orderPage = pageQuery.extend({
  departmentId: uuidInput.optional(),
  encounterId: uuidInput.optional(),
});
export const candidatePage = pageQuery.extend({
  roomId: uuidInput,
  startsAt: appointmentInstant,
});
export const releasePage = pageQuery.extend({
  includeHistory: booleanQuery.optional(),
});

const priority = z.enum(WorkflowPriority);
const modality = z.enum(RadiologyModality);
const category = z.enum(EquipmentCategoryCode);
const capability = z.enum(EquipmentCapabilityCode);
const itemReason = z.enum(RadiologyItemReason);
const correctionReason = z.enum(RadiologyCorrectionReason);
const rejectionReason = z.enum(RadiologyVerificationRejection);
const transportLeg = z.enum(RadiologyTransportLeg);
const examinationCode = z.string().regex(/^[A-Z][A-Z0-9_]{0,23}$/);
function isControl(character: string) {
  const code = character.charCodeAt(0);
  return code < 32 || code === 127;
}

const label = z
  .string()
  .refine((value) => {
    const characters = Array.from(value);
    return (
      characters.length > 0 &&
      characters.length <= 120 &&
      value.trim() === value &&
      !characters.some(isControl)
    );
  })
  .meta({ minLength: 1, maxLength: 120 });
const minutes = boundedInteger(1, 10080);
const durationSeconds = boundedInteger(1, 86400);
const narrative = z
  .string()
  .refine((value) => {
    const characters = Array.from(value);
    return (
      value.trim().length > 0 &&
      characters.length <= 8000 &&
      characters.every(
        (character) =>
          !isControl(character) || ['\n', '\r', '\t'].includes(character),
      )
    );
  })
  .meta({
    minLength: 1,
    maxLength: 8000,
    description: 'Human-authored report text.',
  });
const accession = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,47}$/);
const sourceSystem = z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/);
const distinct = <T>(values: T[]) => new Set(values).size === values.length;

const requirementBody = z.strictObject({
  code: examinationCode,
  label,
  required: z.boolean(),
  validityMinutes: minutes.optional(),
});
export const configureBody = versionBody.extend({
  code: examinationCode,
  active: z.boolean(),
});
export const publishBody = versionBody.extend({
  label,
  modality,
  durationSeconds,
  equipmentCategory: category,
  equipmentCapability: capability,
  specializationId: uuidInput,
  requiresStudy: z.boolean(),
  requirements: z
    .array(requirementBody)
    .max(32)
    .refine(
      (rows) => distinct(rows.map((row) => row.code)),
      'Requirement codes must be distinct.',
    ),
});
export const createOrderBody = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  sourceDepartmentId: uuidInput,
  departmentId: uuidInput,
  typeIds: z
    .array(uuidInput)
    .min(1)
    .max(32)
    .refine(distinct, 'Examination types must be distinct.'),
  priority,
});
export const reviewBody = z.discriminatedUnion('accept', [
  versionBody.extend({ accept: z.literal(true) }),
  versionBody.extend({ accept: z.literal(false), reason: itemReason }),
]);
export const cancelBody = versionBody.extend({ reason: itemReason });
export const staffBody = versionBody.extend({ staffId: uuidInput });
export const operatorBody = staffBody.extend({ replaceActive: z.boolean() });
export const respondBody = versionBody.extend({ accept: z.boolean() });
export const scheduleBody = versionBody.extend({
  assetId: uuidInput,
  roomId: uuidInput,
  startsAt: appointmentInstant,
});
export const rescheduleBody = scheduleBody.extend({
  previousScheduleId: uuidInput,
});
export const cancelScheduleBody = versionBody.extend({ missed: z.boolean() });
export const preparationBody = versionBody.extend({
  requirementId: uuidInput,
  ready: z.boolean(),
});
export const clearanceBody = versionBody.extend({ approved: z.boolean() });
export const transportBody = versionBody.extend({
  transportRequestId: uuidInput,
  leg: transportLeg,
});
const patientContext = { patientId: uuidInput, encounterId: uuidInput };
export const arrivalBody = versionBody.extend({
  ...patientContext,
  roomId: uuidInput,
});
export const endBody = versionBody.extend({ interrupted: z.boolean() });
export const studyBody = versionBody
  .extend({
    ...patientContext,
    sourceSystem,
    accession,
    externalId: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/)
      .optional(),
    studyUid: z
      .string()
      .max(64)
      .regex(/^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))+$/)
      .optional(),
  })
  .refine(
    (row) =>
      row.sourceSystem === 'LOCAL'
        ? row.externalId === undefined && row.studyUid === undefined
        : row.externalId !== undefined,
    'Local references use local accession only. A non-local reference requires an external identifier.',
  );
export const recordBody = versionBody.extend({
  studyId: uuidInput.optional(),
  narrative,
});
export const correctBody = recordBody.extend({
  priorReleaseId: uuidInput,
  reason: correctionReason,
});
export const verifyBody = z.discriminatedUnion('approve', [
  versionBody.extend({ approve: z.literal(true) }),
  versionBody.extend({ approve: z.literal(false), reason: rejectionReason }),
]);
export const releaseBody = versionBody.extend({ important: z.boolean() });

const positive = boundedInteger(1, 2147483647);
const count = boundedInteger(0, 32);
const nullableId = uuidInput.nullable();
const nullableTime = utcTimestampText.nullable();
const definitionFields = {
  revision: positive,
  label,
  modality,
  durationSeconds,
  requiresStudy: z.boolean(),
};
const requirement = z.strictObject({
  requirementId: uuidInput,
  code: examinationCode,
  label,
  required: z.boolean(),
  validityMinutes: minutes.nullable(),
});
export const catalogView = typeId.extend({
  code: examinationCode,
  version: versionBody.shape.version,
  revisionId: uuidInput,
  ...definitionFields,
});
export const revisionView = revisionId.extend({
  typeId: uuidInput,
  departmentId: uuidInput,
  code: examinationCode,
  ...definitionFields,
  equipmentCategory: category,
  equipmentCapability: capability,
  specializationId: uuidInput,
  publishedAt: utcTimestampText,
  requirements: z.array(requirement).max(32),
});
export const orderView = orderId.extend({
  ...patientContext,
  sourceDepartmentId: uuidInput,
  departmentId: uuidInput,
  requesterStaffId: uuidInput,
  version: versionBody.shape.version,
  orderedAt: utcTimestampText,
  status: z.enum(WorkflowRequestStatus),
  priority,
  totalItems: count,
  resolvedItems: count,
});
const reservationPhase = z.enum([
  ...Object.values(EquipmentReservationEnd),
  'OVERRUN',
  'ACTIVE',
  'IMMEDIATE_HELD',
  'MISSED_PENDING',
  'CONFIRMED',
  'PLANNED',
]);
const itemView = itemId.extend({
  code: examinationCode,
  examRevisionId: uuidInput,
  reviewedAt: nullableTime,
  disposition: z.enum(RadiologyItemDisposition).nullable(),
  taskStatus: z.enum(WorkflowTaskStatus),
  executionId: nullableId,
  executionStatus: z
    .enum([...Object.values(RadiologyExecutionState), 'INTERRUPTION_REQUIRED'])
    .nullable(),
  latestScheduleId: nullableId,
  reservationPhase: z
    .enum([...reservationPhase.options, 'REVIEW_REQUIRED'])
    .nullable(),
  arrivalId: nullableId,
  effectiveReleaseId: nullableId,
});
export const itemsView = z.strictObject({ items: z.array(itemView).max(32) });
export const candidateView = z.strictObject({
  assetId: uuidInput,
  assetCode: z.string(),
  displayName: z.string(),
  category,
  capability,
});
export const scheduleView = scheduleId.extend({
  revision: positive,
  assetId: uuidInput,
  roomId: uuidInput,
  operatorStaffId: uuidInput,
  startsAt: utcTimestampText,
  endsAt: utcTimestampText,
  timeZone: z.string().max(64),
  endReason: z.enum(RadiologyScheduleEnd).nullable(),
  reservationId: uuidInput,
  reservationPhase,
  confirmedAt: nullableTime,
  startedAt: nullableTime,
  releasedAt: nullableTime,
  executionId: nullableId,
  executionState: z.enum(RadiologyExecutionState).nullable(),
  executionEndedAt: nullableTime,
});
export const preparationView = scheduleId.extend({
  arrival: arrivalId
    .extend({ receivedByStaffId: uuidInput, arrivedAt: utcTimestampText })
    .nullable(),
  clearance: clearanceId
    .extend({
      approved: z.boolean(),
      recordedByStaffId: uuidInput,
      recordedAt: utcTimestampText,
    })
    .nullable(),
  requirements: z
    .array(
      requirement.extend({
        evidence: evidenceId
          .extend({
            ready: z.boolean(),
            recordedByStaffId: uuidInput,
            recordedAt: utcTimestampText,
            expiresAt: nullableTime,
          })
          .nullable(),
      }),
    )
    .max(32),
});
export const transportView = z.strictObject({
  links: z
    .array(
      z.strictObject({
        transportRequestId: uuidInput,
        leg: transportLeg,
        linkedRevision: positive,
        effectiveRevision: positive,
        phase: z.enum(TransportPhase),
      }),
    )
    .max(2),
});
export const studyView = studyId.extend({
  sourceSystem,
  accession,
  registeredAt: utcTimestampText,
});
export const versionView = versionId.extend({
  number: positive,
  authorStaffId: uuidInput,
  recordedAt: utcTimestampText,
  submitted: z.boolean(),
  approved: z.boolean().nullable(),
  rejectionReason: rejectionReason.nullable(),
  releaseId: nullableId,
  replacesNumber: positive.nullable(),
  correctionReason: correctionReason.nullable(),
  narrative,
  studyId: nullableId,
});
export const releaseView = releaseId.extend({
  itemId: uuidInput,
  versionId: uuidInput,
  number: positive,
  effective: z.boolean(),
  important: z.boolean(),
  releasedAt: utcTimestampText,
  narrative,
  studyId: nullableId,
  acknowledgedAt: nullableTime,
});
export const historyView = z.strictObject({
  eventId: uuidInput,
  eventType: z.string().max(100),
  resourceId: uuidInput,
  recordedAt: utcTimestampText,
});
