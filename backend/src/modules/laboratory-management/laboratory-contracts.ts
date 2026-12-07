import * as z from 'zod';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT, paginationQuery } from '../../http/pagination.js';
import {
  booleanQuery,
  boundedInteger,
  uuidInput,
} from '../../http/request-fields.js';
import { instantInput, utcTimestampText } from '../../http/time-fields.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const laboratoryPermissions = {
  catalog: ['laboratory.catalog.read'],
  read: ['laboratory.order.read'],
  history: ['laboratory.history.read'],
  released: ['laboratory.result.read.released'],
  create: ['laboratory.order.create'],
  review: ['laboratory.order.review'],
  assign: ['laboratory.processing.assign'],
  accept: ['laboratory.processing.accept'],
  register: ['laboratory.specimen.register'],
  replace: ['laboratory.specimen.replace'],
  collect: ['laboratory.specimen.collect'],
  handover: ['laboratory.specimen.handover'],
  receive: ['laboratory.specimen.receive'],
  evaluate: ['laboratory.specimen.evaluate'],
  execute: ['laboratory.processing.execute'],
  record: ['laboratory.result.record'],
  correct: ['laboratory.result.correct'],
  verify: ['laboratory.result.verify'],
  release: ['laboratory.result.release'],
  ack: ['laboratory.result.acknowledge'],
  complete: ['laboratory.order.complete'],
  cancel: ['laboratory.order.cancel'],
} as const satisfies Record<string, OperationPermissions>;

export function documentLaboratoryCommand(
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
      'BUSINESS_STATE_CONFLICT',
      'EXPECTED_VERSION_CONFLICT',
      'IDEMPOTENCY_CONFLICT',
      'HOSPITAL_TRANSACTION_CONFLICT',
      'TRANSACTION_OUTCOME_UNKNOWN',
    ],
  });
}

export function documentLaboratoryRead(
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
    errors: ['RESOURCE_NOT_FOUND', 'CURSOR_INVALID'],
  });
}

export const acknowledgementId = z.strictObject({
  acknowledgementId: uuidInput,
});
export const assignmentId = z.strictObject({ assignmentId: uuidInput });
export const departmentId = z.strictObject({ departmentId: uuidInput });
export const dependencyId = z.strictObject({ dependencyId: uuidInput });
export const eventId = z.strictObject({ eventId: uuidInput });
export const itemId = z.strictObject({ itemId: uuidInput });
export const orderId = z.strictObject({ orderId: uuidInput });
export const processingId = z.strictObject({ processingId: uuidInput });
export const releaseId = z.strictObject({ releaseId: uuidInput });
export const specimenId = z.strictObject({ specimenId: uuidInput });
export const testRevisionId = z.strictObject({ testRevisionId: uuidInput });
export const versionId = z.strictObject({ versionId: uuidInput });
export const itemAssignment = itemId.extend(assignmentId.shape);
export const noQuery = z.strictObject({});
export const labPage = paginationQuery(MAX_PAGE_LIMIT);
export const orderPage = labPage.extend({
  departmentId: uuidInput.optional(),
  encounterId: uuidInput.optional(),
});
export const releasePage = labPage.extend({
  includeHistory: booleanQuery.optional(),
});

const distinctIds = z
  .array(uuidInput)
  .min(1)
  .max(32)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    'Identifiers must be distinct.',
  );
const accession = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,47}$/);
const specimenRejection = z.enum([
  'IDENTITY_UNRESOLVED',
  'TYPE_MISMATCH',
  'DOCUMENTATION_MISSING',
  'REVIEW_REQUIRED',
]);
const verificationRejection = z.enum([
  'VALUE_REVIEW',
  'EVIDENCE_REVIEW',
  'DOCUMENTATION_REVIEW',
]);
const correctionReason = z.enum([
  'VALUE_CORRECTION',
  'DOCUMENTATION_CORRECTION',
  'VERIFIER_REQUEST',
]);
const specimenState = z.enum([
  'REGISTERED',
  'COLLECTED',
  'HANDED_OVER',
  'IN_TRANSIT',
  'RECEIVED',
  'ACCEPTED',
  'REJECTED',
]);
const processingState = z.enum([
  'PREPARED',
  'RUNNING',
  'COMPLETED',
  'INTERRUPTED',
  'CANCELLED',
  'INTERRUPTION_REQUIRED',
]);

export const createOrderBody = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  sourceDepartmentId: uuidInput,
  departmentId: uuidInput,
  testIds: distinctIds,
});
export const addItemBody = versionBody.extend({ testId: uuidInput });
export const dependencyBody = versionBody.extend({
  predecessorId: uuidInput,
  rule: z.enum(['FINISH_TO_START', 'FINISH_TO_FINISH']),
});
export const assignBody = versionBody.extend({
  staffId: uuidInput,
  replaceActive: z.boolean(),
});
export const offerBody = versionBody.extend({ accept: z.boolean() });
export const registerBody = versionBody.extend({
  patientId: uuidInput,
  encounterId: uuidInput,
  typeRevisionId: uuidInput,
  accession,
  itemIds: distinctIds,
});
export const replacementBody = versionBody.extend({ accession });
export const custodyBody = versionBody.extend({
  accession: accession.optional(),
  occurredAt: instantInput.optional(),
});
export const receiptBody = custodyBody.extend({ accession });
export const evaluateBody = z.discriminatedUnion('decision', [
  custodyBody.extend({ decision: z.literal('ACCEPTED') }),
  custodyBody.extend({
    decision: z.literal('REJECTED'),
    reason: specimenRejection,
  }),
]);
export const prepareBody = versionBody.extend({
  specimenId: uuidInput,
  assetId: uuidInput.nullable().optional(),
});
export const cancelBody = versionBody.extend({
  reason: z.enum([
    'ORDERING_REVIEW',
    'SPECIMEN_UNAVAILABLE',
    'DUPLICATE_REQUEST',
  ]),
});

const testCode = z.string().regex(/^[A-Z][A-Z0-9_]{0,23}$/);
const componentCode = z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/);
const unit = z.string().min(1).max(32);
const valueText = z.string().min(1).max(240);
const valueInput = z.strictObject({ value: valueText, unit: unit.optional() });
const resultValues = z
  .record(componentCode, valueInput)
  .refine(
    (values) => Object.keys(values).length <= 32,
    'At most 32 components are permitted.',
  )
  .meta({ maxProperties: 32 });
export const recordBody = versionBody.extend({ values: resultValues });
export const correctBody = recordBody.extend({
  priorReleaseId: uuidInput,
  reason: correctionReason,
});
export const verifyBody = z.discriminatedUnion('approve', [
  versionBody.extend({ approve: z.literal(true) }),
  versionBody.extend({
    approve: z.literal(false),
    reason: verificationRejection,
  }),
]);
export const releaseBody = versionBody.extend({
  important: z.boolean(),
  acknowledgementRequired: z
    .boolean()
    .describe('Explicit Laboratory acknowledgement policy. A correction preserves an established decision.')
    .optional(),
});

const exactNumeric = z
  .string()
  .regex(/^-?[0-9]{1,20}\.[0-9]{18}$/)
  .describe('Base-ten text stored by PostgreSQL as DECIMAL(38,18).');
const resultValue = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('NUMERIC'),
    value: exactNumeric,
    unit: unit.optional(),
  }),
  z.strictObject({
    kind: z.enum(['CODED', 'QUALITATIVE', 'TEXT']),
    value: valueText,
  }),
]);
const storedValues = z
  .record(componentCode, resultValue)
  .meta({ maxProperties: 32 });
const nullableId = uuidInput.nullable();
const nullableTime = utcTimestampText.nullable();
const count = boundedInteger(0, 32);
const positive = boundedInteger(1, 2_147_483_647);

export const catalogView = z.strictObject({
  testId: uuidInput,
  code: testCode,
  label: z.string().max(120),
  testRevisionId: uuidInput,
  revision: positive,
  specimenTypeRevisionId: uuidInput,
  specimenLabel: z.string().max(120),
  equipmentCategory: z.string().nullable(),
  equipmentCapability: z.string().nullable(),
});
export const componentView = z.strictObject({
  componentId: uuidInput,
  code: componentCode,
  label: z.string().max(120),
  kind: z.enum(['NUMERIC', 'CODED', 'QUALITATIVE', 'TEXT']),
  required: z.boolean(),
  unit: unit.nullable(),
  choices: z.array(z.string()).nullable(),
});
export const componentsView = z.strictObject({
  components: z.array(componentView).max(32),
});
export const orderView = z.strictObject({
  orderId: uuidInput,
  patientId: uuidInput,
  encounterId: uuidInput,
  requesterStaffId: uuidInput,
  departmentId: uuidInput,
  sourceDepartmentId: uuidInput,
  version: versionBody.shape.version,
  orderedAt: utcTimestampText,
  reviewedAt: nullableTime,
  status: z.string(),
  totalItems: count,
  resolvedItems: count,
  pendingRequiredAcknowledgements: count.optional(),
});
export const itemView = z.strictObject({
  itemId: uuidInput,
  testCode,
  testRevisionId: uuidInput,
  taskStatus: z.string(),
  assignmentId: nullableId,
  specimenId: nullableId,
  processingId: nullableId,
  processingStatus: processingState.nullable(),
  effectiveReleaseId: nullableId,
});
export const itemsView = z.strictObject({ items: z.array(itemView).max(32) });
export const specimenView = z.strictObject({
  specimenId: uuidInput,
  accession,
  stage: specimenState,
  replacesId: nullableId,
  typeRevisionId: uuidInput,
  registeredAt: utcTimestampText,
});
export const custodyView = z.strictObject({
  eventId: uuidInput,
  kind: z.enum([...specimenState.options, 'PROCESSED']),
  actorStaffId: uuidInput,
  sourceDepartmentId: uuidInput,
  destinationDepartmentId: uuidInput,
  occurredAt: utcTimestampText,
  recordedAt: utcTimestampText,
  rejectionReason: specimenRejection.nullable(),
  processingId: nullableId,
});
export const processingView = z.strictObject({
  processingId: uuidInput,
  specimenId: uuidInput,
  assetId: nullableId,
  reservationId: nullableId,
  status: processingState,
  preparedAt: utcTimestampText,
  startedAt: nullableTime,
  endedAt: nullableTime,
});
export const versionView = z.strictObject({
  versionId: uuidInput,
  number: positive,
  submitted: z.boolean(),
  approved: z.boolean().nullable(),
  rejectionReason: verificationRejection.nullable(),
  releaseId: nullableId,
  correctionReason: correctionReason.nullable(),
  componentValues: storedValues,
});
export const releasedView = z.strictObject({
  releaseId: uuidInput,
  itemId: uuidInput,
  versionId: uuidInput,
  number: positive,
  effective: z.boolean(),
  important: z.boolean(),
  releasedAt: utcTimestampText,
  componentValues: storedValues,
  acknowledgedAt: nullableTime,
  acknowledgementRequired: z.boolean().nullable().optional(),
  acknowledgementPolicyNumber: positive.nullable().optional(),
  acknowledgementSatisfied: z.boolean().optional(),
});
export const historyView = z.strictObject({
  eventType: z.string().max(100),
  resourceId: uuidInput,
  recordedAt: utcTimestampText,
});
