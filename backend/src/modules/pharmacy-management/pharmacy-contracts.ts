import * as z from 'zod';
import {
  WorkflowPriority,
  WorkflowDependencyKind,
} from '../../generated/prisma/enums.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';

const version = z.int().min(0).max(2147483647);
const code = z.string().regex(/^[A-Z][A-Z0-9_]{0,23}$/);
const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/);
const label = z.string().min(1).max(120);
const quantity = z.string().regex(/^[0-9]{1,18}(\.[0-9]{1,6})?$/);
const requestItems = z
  .array(z.strictObject({ productId: uuidInput, unitId: uuidInput, quantity }))
  .min(1)
  .max(32);
const conversions = z
  .array(
    z.strictObject({
      unitId: uuidInput,
      kind: z.enum(['PACKAGE', 'DISPENSING']),
      factor: quantity,
    }),
  )
  .max(16);
export const pageQuery = paginationQuery(99);

export function documentPharmacyCommand(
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

export function documentPharmacyRead(
  operationId: string,
  summary: string,
  schema: z.ZodType,
  kind: 'resource' | 'page',
) {
  return DocumentHttpOperation({
    operationId,
    summary,
    success: kind === 'page' ? { kind, schema, maximum: 99 } : { kind, schema },
    errors:
      kind === 'page'
        ? ['RESOURCE_NOT_FOUND', 'CURSOR_INVALID', 'BUSINESS_STATE_CONFLICT']
        : ['RESOURCE_NOT_FOUND'],
  });
}

export const configureUnitBody = z.strictObject({
  code: code,
  label: label,
  decimalPlaces: z.int().min(0).max(6),
});
export const configureProductBody = z.strictObject({
  code: code,
  baseUnitId: uuidInput,
  active: z.boolean(),
  version: version,
});
export const publishProductPath = z.strictObject({ productId: uuidInput });
export const publishProductBody = z.strictObject({
  displayName: label,
  formCode: label,
  strengthLabel: label,
  ingredientReference: reference.nullish(),
  sourceCode: label,
  sourceReference: reference.nullish(),
  specializationId: uuidInput,
  conversions: conversions,
  version: version,
});
export const configureLocationPath = z.strictObject({
  departmentId: uuidInput,
});
export const configureLocationBody = z.strictObject({
  roomId: uuidInput.nullish(),
  code: code,
  label: label,
  kind: z.enum(['ORDINARY', 'QUARANTINE']),
  active: z.boolean(),
  version: version,
});
export const registerBatchPath = z.strictObject({ departmentId: uuidInput });
export const registerBatchBody = z.strictObject({
  revisionId: uuidInput,
  lotCode: z.string().regex(/^[A-Z0-9][A-Z0-9_.-]{0,47}$/),
  expiresOn: z.iso.date().nullish(),
  provenanceReference: reference.nullish(),
});
export const receiveStockPath = z.strictObject({ batchId: uuidInput });
export const receiveStockBody = z.strictObject({
  locationId: uuidInput,
  unitId: uuidInput,
  quantity: quantity,
  reference: reference.nullish(),
});
export const transferStockPath = z.strictObject({ batchId: uuidInput });
export const transferStockBody = z.strictObject({
  sourceLocationId: uuidInput,
  destinationLocationId: uuidInput,
  unitId: uuidInput,
  quantity: quantity,
  reference: reference.nullish(),
});
export const recordDisposalPath = z.strictObject({ batchId: uuidInput });
export const recordDisposalBody = z.strictObject({
  locationId: uuidInput,
  unitId: uuidInput,
  quantity: quantity,
  reference: reference,
});
export const restrictBatchPath = z.strictObject({ batchId: uuidInput });
export const restrictBatchBody = z.strictObject({
  reason: z.enum(['QUARANTINE', 'RECALL', 'EXPIRATION', 'IDENTITY', 'QUALITY']),
  evidenceReference: reference,
  safetyGeneration: version,
});
export const clearRestrictionPath = z.strictObject({
  restrictionId: uuidInput,
});
export const clearRestrictionBody = z.strictObject({
  clearanceReference: reference,
  safetyGeneration: version,
});
export const recordCountPath = z.strictObject({ batchId: uuidInput });
export const recordCountBody = z.strictObject({
  locationId: uuidInput,
  quantity: quantity,
  reason: z.enum(['COUNT_VARIANCE', 'DOCUMENTED_CORRECTION']),
  replacesId: uuidInput.nullish(),
  balanceVersion: version,
});
export const approveCountPath = z.strictObject({ countId: uuidInput });
export const approveCountBody = z.strictObject({ balanceVersion: version });
export const createRequestBody = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  sourceDepartmentId: uuidInput,
  departmentId: uuidInput,
  items: requestItems,
  priority: z.enum(WorkflowPriority),
});
export const reviewItemPath = z.strictObject({ itemId: uuidInput });
export const reviewItemBody = z.strictObject({
  decision: z.enum(['APPROVED', 'CLARIFICATION', 'REJECTED']),
  reason: z
    .enum([
      'ORDERING_REVIEW',
      'CONTEXT_UNRESOLVED',
      'PRODUCT_UNAVAILABLE',
      'DUPLICATE_REQUEST',
      'QUANTITY_CORRECTION',
    ])
    .nullish(),
  version: version,
});
export const correctItemPath = z.strictObject({ itemId: uuidInput });
export const correctItemBody = z.strictObject({
  unitId: uuidInput,
  quantity: quantity,
  version: version,
});
export const cancelItemPath = z.strictObject({ itemId: uuidInput });
export const cancelItemBody = z.strictObject({
  reason: z.enum([
    'ORDERING_REVIEW',
    'CONTEXT_UNRESOLVED',
    'PRODUCT_UNAVAILABLE',
    'DUPLICATE_REQUEST',
    'QUANTITY_CORRECTION',
  ]),
  version: version,
});
export const addDependencyPath = z.strictObject({ itemId: uuidInput });
export const addDependencyBody = z.strictObject({
  predecessorId: uuidInput,
  rule: z.enum(WorkflowDependencyKind),
  version: version,
});
export const assignItemPath = z.strictObject({ itemId: uuidInput });
export const assignItemBody = z.strictObject({
  staffId: uuidInput,
  replaceActive: z.boolean(),
  version: version,
});
export const respondAssignmentPath = z.strictObject({
  itemId: uuidInput,
  assignmentId: uuidInput,
});
export const respondAssignmentBody = z.strictObject({
  accepted: z.boolean(),
  version: version,
});
export const reserveStockPath = z.strictObject({ itemId: uuidInput });
export const reserveStockBody = z.strictObject({
  locationId: uuidInput,
  allowPartial: z.boolean(),
  version: version,
});
export const releaseStockPath = z.strictObject({ itemId: uuidInput });
export const releaseStockBody = z.strictObject({ version: version });
export const prepareItemPath = z.strictObject({ itemId: uuidInput });
export const prepareItemBody = z.strictObject({
  reservationIds: z.array(uuidInput).min(1),
  quantity: quantity,
  version: version,
});
export const verifyPreparationPath = z.strictObject({
  preparationId: uuidInput,
});
export const verifyPreparationBody = z.strictObject({
  approved: z.boolean(),
  reason: z
    .enum(['IDENTITY_REVIEW', 'ALLOCATION_REVIEW', 'DOCUMENTATION_REVIEW'])
    .nullish(),
  version: version,
});
export const issueItemPath = z.strictObject({ preparationId: uuidInput });
export const issueItemBody = z.strictObject({
  receiverStaffId: uuidInput,
  version: version,
});
export const confirmHandoverPath = z.strictObject({ handoverId: uuidInput });
export const confirmHandoverBody = z.strictObject({
  accepted: z.boolean(),
  quantity: quantity,
  discrepancy: z
    .enum(['QUANTITY', 'IDENTITY', 'CONDITION', 'DOCUMENTATION'])
    .nullish(),
  version: version,
});
export const recordReturnPath = z.strictObject({ lineId: uuidInput });
export const recordReturnBody = z.strictObject({
  productId: uuidInput,
  batchId: uuidInput,
  quarantineLocationId: uuidInput,
  unitId: uuidInput,
  quantity: quantity,
  condition: z.enum(['SEALED_REPORTED', 'DAMAGED_REPORTED', 'UNRESOLVED']),
  reference: reference,
});
export const closeRequestPath = z.strictObject({ requestId: uuidInput });
export const closeRequestBody = z.strictObject({ version: version });
export const unitIdResult = z.strictObject({ unitId: uuidInput });
export const productIdResult = z.strictObject({ productId: uuidInput });
export const revisionIdResult = z.strictObject({ revisionId: uuidInput });
export const locationIdResult = z.strictObject({ locationId: uuidInput });
export const batchIdResult = z.strictObject({ batchId: uuidInput });
export const transactionIdResult = z.strictObject({ transactionId: uuidInput });
export const restrictionIdResult = z.strictObject({ restrictionId: uuidInput });
export const countIdResult = z.strictObject({ countId: uuidInput });
export const requestIdResult = z.strictObject({ requestId: uuidInput });
export const itemIdResult = z.strictObject({ itemId: uuidInput });
export const dependencyIdResult = z.strictObject({ dependencyId: uuidInput });
export const assignmentIdResult = z.strictObject({ assignmentId: uuidInput });
export const preparationIdResult = z.strictObject({ preparationId: uuidInput });
export const handoverIdResult = z.strictObject({ handoverId: uuidInput });
export const returnIdResult = z.strictObject({ returnId: uuidInput });
export const read_unitsView = z.strictObject({
  unitId: uuidInput,
  code: z.string(),
  label: z.string(),
  decimalPlaces: z.int(),
});
export const unitsCollection = z.strictObject({
  items: z.array(read_unitsView),
});
export const read_catalogView = z.strictObject({
  productId: uuidInput,
  code: z.string(),
  revisionId: uuidInput,
  revision: z.int(),
  displayName: z.string(),
  formCode: z.string(),
  strengthLabel: z.string(),
  baseUnitId: uuidInput,
});
export const revisionReadPath = z.strictObject({ revisionId: uuidInput });
export const read_api_revisionView = z.strictObject({
  revisionId: uuidInput,
  productId: uuidInput,
  baseUnitId: uuidInput,
  revision: z.int(),
  displayName: z.string(),
  formCode: z.string(),
  strengthLabel: z.string(),
  active: z.boolean(),
  productVersion: z.int(),
});
export const conversionsReadPath = z.strictObject({ revisionId: uuidInput });
export const read_conversionsView = z.strictObject({
  conversionId: uuidInput,
  inputUnitId: uuidInput,
  kind: z.string(),
  factor: z.string(),
});
export const conversionsCollection = z.strictObject({
  items: z.array(read_conversionsView),
});
export const locationsReadPath = z.strictObject({ departmentId: uuidInput });
export const read_locationsView = z.strictObject({
  locationId: uuidInput,
  code: z.string(),
  label: z.string(),
  kind: z.string(),
  active: z.boolean(),
  version: z.int(),
});
export const locationsCollection = z.strictObject({
  items: z.array(read_locationsView),
});
export const availabilityReadPath = z.strictObject({ locationId: uuidInput });
export const availabilityReadQuery = pageQuery.extend({
  productId: uuidInput.optional(),
});
export const read_availabilityView = z.strictObject({
  batchId: uuidInput,
  lotCode: z.string(),
  productId: uuidInput,
  revisionId: uuidInput,
  baseUnitId: uuidInput,
  expiresOn: z.string().nullable(),
  classification: z.string(),
  physicalQuantity: z.string(),
  eligibleQuantity: z.string(),
  reservedQuantity: z.string(),
  availableQuantity: z.string(),
  balanceVersion: z.int(),
  safetyGeneration: z.int(),
});
export const ledgerReadPath = z.strictObject({ locationId: uuidInput });
export const ledgerReadQuery = pageQuery.extend({
  batchId: uuidInput.optional(),
});
export const read_ledgerView = z.strictObject({
  entryId: uuidInput,
  transactionId: uuidInput,
  kind: z.string(),
  batchId: uuidInput,
  baseUnitId: uuidInput,
  inputUnitId: uuidInput,
  conversionId: uuidInput.nullable(),
  inputQuantity: z.string(),
  signedQuantity: z.string(),
  recordedAt: z.string(),
});
export const reconciliationReadPath = z.strictObject({ locationId: uuidInput });
export const reconciliationReadQuery = pageQuery.extend({
  batchId: uuidInput.optional(),
});
export const verify_inventoryView = z.strictObject({
  batchId: uuidInput,
  recordedQuantity: z.string(),
  ledgerQuantity: z.string(),
  recordedReservedQuantity: z.string(),
  allocationQuantity: z.string(),
  consistent: z.boolean(),
});
export const countsReadPath = z.strictObject({ locationId: uuidInput });
export const countsReadQuery = pageQuery.extend({
  batchId: uuidInput.optional(),
});
export const read_countsView = z.strictObject({
  countId: uuidInput,
  batchId: uuidInput,
  recordedQuantity: z.string(),
  countedQuantity: z.string(),
  reservedAtCount: z.string(),
  disposition: z.string().nullable(),
  priorId: uuidInput.nullable(),
  transactionId: uuidInput.nullable(),
});
export const restrictionsReadPath = z.strictObject({ batchId: uuidInput });
export const read_restrictionsView = z.strictObject({
  restrictionId: uuidInput,
  reason: z.string(),
  recordedAt: z.string(),
  clearedAt: z.string().nullable(),
});
export const requestsReadQuery = pageQuery.extend({
  departmentId: uuidInput.optional(),
  encounterId: uuidInput.optional(),
});
export const read_api_requestsView = z.strictObject({
  requestId: uuidInput,
  patientId: uuidInput,
  encounterId: uuidInput,
  departmentId: uuidInput,
  sourceDepartmentId: uuidInput,
  orderedByStaffId: uuidInput,
  orderedAt: z.string(),
  version: z.int(),
  status: z.string(),
  priority: z.string(),
});
export const requestReadPath = z.strictObject({ requestId: uuidInput });
export const itemsReadPath = z.strictObject({ requestId: uuidInput });
export const read_itemsView = z.strictObject({
  itemId: uuidInput,
  itemPosition: z.int(),
  productId: uuidInput,
  revisionId: uuidInput,
  displayName: z.string(),
  orderedUnitId: uuidInput,
  orderedQuantity: z.string(),
  baseUnitId: uuidInput,
  baseQuantity: z.string(),
  reservedQuantity: z.string(),
  reviewDecision: z.string().nullable(),
  taskStatus: z.string(),
  allocationStatus: z.string(),
  preparationId: uuidInput.nullable(),
  verified: z.boolean().nullable(),
  handoverId: uuidInput.nullable(),
  custodyStatus: z.string().nullable(),
  replacesId: uuidInput.nullable(),
  dispositionReason: z.string().nullable(),
});
export const itemsCollection = z.strictObject({
  items: z.array(read_itemsView),
});
export const allocationsReadPath = z.strictObject({ itemId: uuidInput });
export const read_allocationsView = z.strictObject({
  reservationId: uuidInput,
  batchId: uuidInput,
  locationId: uuidInput,
  lotCode: z.string(),
  quantity: z.string(),
  baseUnitId: uuidInput,
  status: z.string(),
  endReason: z.string().nullable(),
});
export const preparationsReadPath = z.strictObject({ itemId: uuidInput });
export const read_api_preparationsView = z.strictObject({
  preparationId: uuidInput,
  revision: z.int(),
  quantity: z.string(),
  preparedByStaffId: uuidInput,
  preparedAt: z.string(),
  approved: z.boolean().nullable(),
  rejectionReason: z.string().nullable(),
  verifiedByStaffId: uuidInput.nullable(),
  verifiedAt: z.string().nullable(),
});
export const handoverReadPath = z.strictObject({ handoverId: uuidInput });
export const read_api_custodyView = z.strictObject({
  handoverId: uuidInput,
  preparationId: uuidInput,
  issuedQuantity: z.string(),
  issuedByStaffId: uuidInput,
  receiverStaffId: uuidInput,
  issuedAt: z.string(),
  accepted: z.boolean().nullable(),
  receivedQuantity: z.string().nullable(),
  receivedAt: z.string().nullable(),
  receivedByStaffId: uuidInput.nullable(),
});
export const handoverLinesReadPath = z.strictObject({ handoverId: uuidInput });
export const read_handoverView = z.strictObject({
  lineId: uuidInput,
  batchId: uuidInput,
  productId: uuidInput,
  baseUnitId: uuidInput,
  lotCode: z.string(),
  issuedQuantity: z.string(),
  returnedQuantity: z.string(),
  issuedAt: z.string(),
  receiptStatus: z.string(),
  discrepancy: z.string().nullable(),
});
export const historyReadPath = z.strictObject({ requestId: uuidInput });
export const read_historyView = z.strictObject({
  eventType: z.string(),
  resourceId: uuidInput,
  recordedAt: z.string(),
});

export const reviewIdResult = z.strictObject({ reviewId: uuidInput });
