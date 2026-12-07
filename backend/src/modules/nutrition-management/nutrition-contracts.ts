import * as z from 'zod';
import { localDateInput } from '../../http/time-fields.js';
import { appointmentInstant } from '../appointment-management/appointment-contracts.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';

const version = z.int().min(0).max(2147483647);
const code = z.string().regex(/^[A-Z][A-Z0-9_]{0,23}$/);
const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/);
const label = z.string().min(1).max(120);
const declarations = z.array(
  z.strictObject({
    allergenId: uuidInput,
    declaration: z.enum([
      'PRESENT',
      'ABSENT',
      'POSSIBLE',
      'CROSS_CONTACT',
      'UNKNOWN',
    ]),
    sourceReference: reference,
  }),
);
export const pageQuery = paginationQuery(99);

export function documentNutritionCommand(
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

export function documentNutritionRead(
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
        ? { kind, schema, maximum: 99 }
        : { kind, schema },
    errors:
      kind === 'page'
        ? ['RESOURCE_NOT_FOUND', 'CURSOR_INVALID', 'BUSINESS_STATE_CONFLICT']
        : ['RESOURCE_NOT_FOUND'],
  });
}

export const configurePolicyBody = z.strictObject({
  specializationId: uuidInput,
});
export const configureAllergenBody = z.strictObject({
  code: code,
  label: label,
  sourceReference: reference,
});
export const configureIngredientBody = z.strictObject({ code: code });
export const publishIngredientPath = z.strictObject({
  ingredientId: uuidInput,
});
export const publishIngredientBody = z.strictObject({
  label: label,
  declarationsComplete: z.boolean(),
  sourceReference: reference,
  declarations: declarations,
  version: version,
});
export const configureDietBody = z.strictObject({
  code: code,
  label: label,
  sourceReference: reference,
});
export const configureMealBody = z.strictObject({
  code: code,
  active: z.boolean(),
  version: version,
});
export const publishMealPath = z.strictObject({ mealId: uuidInput });
export const publishMealBody = z.strictObject({
  label: label,
  categoryCode: code,
  textureCode: code,
  compositionComplete: z.boolean(),
  declarationsComplete: z.boolean(),
  sourceReference: reference,
  ingredientRevisionIds: z.array(uuidInput),
  dietIds: z.array(uuidInput),
  declarations: declarations,
  version: version,
});
export const configurePeriodPath = z.strictObject({ departmentId: uuidInput });
export const configurePeriodBody = z.strictObject({
  serviceDate: localDateInput,
  periodCode: code,
  startsAt: appointmentInstant,
  endsAt: appointmentInstant,
  active: z.boolean(),
  version: version,
});
export const configureOfferPath = z.strictObject({ serviceId: uuidInput });
export const configureOfferBody = z.strictObject({
  mealRevisionId: uuidInput,
  capacity: version,
  active: z.boolean(),
  version: version,
});
export const authorizeDietPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const authorizeDietBody = z.strictObject({
  dietId: uuidInput,
  validUntil: appointmentInstant.nullish(),
  sourceReference: reference,
  version: version,
});
export const recordRestrictionPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const recordRestrictionBody = z.strictObject({
  kind: z.enum(['ORAL_HOLD', 'INGREDIENT', 'ALLERGEN', 'CATEGORY', 'TEXTURE']),
  ingredientId: uuidInput.nullish(),
  allergenId: uuidInput.nullish(),
  policyCode: code.nullish(),
  validFrom: appointmentInstant.nullish(),
  validUntil: appointmentInstant.nullish(),
  replacesId: uuidInput.nullish(),
  sourceReference: reference,
  contextVersion: version,
});
export const revokeRestrictionPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  restrictionId: uuidInput,
});
export const revokeRestrictionBody = z.strictObject({
  sourceReference: reference,
  contextVersion: version,
});
export const reportSensitivityPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const reportSensitivityBody = z.strictObject({
  allergenId: uuidInput.nullish(),
  kind: z.enum(['ALLERGY', 'INTOLERANCE']),
  source: z.enum(['PATIENT', 'CARE']),
  sourceReference: reference.nullish(),
});
export const decideSensitivityPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  sensitivityId: uuidInput,
});
export const decideSensitivityBody = z.strictObject({
  decision: z.enum(['REPORTED', 'VERIFIED', 'DISPUTED', 'RESOLVED']),
  sourceReference: reference,
  version: version,
});
export const recordPreferencePath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const recordPreferenceBody = z.strictObject({
  mealId: uuidInput,
  choice: z.enum(['PREFER', 'AVOID']),
});
export const createRequestBody = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  offerId: uuidInput,
  portions: version.min(1),
  preferenceId: uuidInput.nullish(),
  source: z.enum(['PATIENT', 'CARE']),
});
export const reviewRequestPath = z.strictObject({ requestId: uuidInput });
export const reviewRequestBody = z.strictObject({
  approved: z.boolean(),
  reason: z
    .enum([
      'NO_KNOWN_CONFLICT',
      'CONFLICT',
      'MISSING_INFORMATION',
      'AUTHORIZATION_EXPIRED',
      'REVIEW_REQUIRED',
      'UNAVAILABLE',
    ])
    .nullish(),
  version: version,
});
export const modifyRequestPath = z.strictObject({ requestId: uuidInput });
export const modifyRequestBody = z.strictObject({
  offerId: uuidInput,
  portions: version.min(1),
  preferenceId: uuidInput.nullish(),
  source: z.enum(['PATIENT', 'CARE']),
  version: version,
});
export const assignTaskPath = z.strictObject({ requestId: uuidInput });
export const assignTaskBody = z.strictObject({
  staffId: uuidInput,
  replaceActive: z.boolean(),
  version: version,
});
export const respondAssignmentPath = z.strictObject({
  requestId: uuidInput,
  assignmentId: uuidInput,
});
export const respondAssignmentBody = z.strictObject({
  accepted: z.boolean(),
  version: version,
});
export const reservePortionsPath = z.strictObject({ requestId: uuidInput });
export const reservePortionsBody = z.strictObject({ version: version });
export const releasePortionsPath = z.strictObject({ requestId: uuidInput });
export const releasePortionsBody = z.strictObject({ version: version });
export const prepareMealPath = z.strictObject({ requestId: uuidInput });
export const prepareMealBody = z.strictObject({
  mealRevisionId: uuidInput,
  portions: version.min(1),
  version: version,
});
export const verifyPreparationPath = z.strictObject({
  requestId: uuidInput,
  preparationId: uuidInput,
});
export const verifyPreparationBody = z.strictObject({
  approved: z.boolean(),
  reason: z
    .enum([
      'PATIENT_UNAVAILABLE',
      'PATIENT_DECLINED',
      'DESTINATION',
      'INCORRECT_MEAL',
      'CONTEXT_CHANGED',
      'INCOMPLETE_DECLARATION',
      'RECEIPT_DISCREPANCY',
      'DAMAGED',
      'CANCELLATION_REQUESTED',
    ])
    .nullish(),
  version: version,
});
export const issueMealPath = z.strictObject({ requestId: uuidInput });
export const issueMealBody = z.strictObject({
  preparationId: uuidInput,
  portions: version.min(1),
  roomId: uuidInput,
  version: version,
});
export const recordDeliveryPath = z.strictObject({ requestId: uuidInput });
export const recordDeliveryBody = z.strictObject({
  issueId: uuidInput,
  roomId: uuidInput,
  version: version,
});
export const confirmDeliveryPath = z.strictObject({
  requestId: uuidInput,
  deliveryId: uuidInput,
});
export const confirmDeliveryBody = z.strictObject({
  accepted: z.boolean(),
  reportedPortions: version,
  source: z.enum(['PATIENT', 'CARE']),
  version: version,
});
export const reportExceptionPath = z.strictObject({ requestId: uuidInput });
export const reportExceptionBody = z.strictObject({
  reason: z.enum([
    'PATIENT_UNAVAILABLE',
    'PATIENT_DECLINED',
    'DESTINATION',
    'INCORRECT_MEAL',
    'CONTEXT_CHANGED',
    'INCOMPLETE_DECLARATION',
    'RECEIPT_DISCREPANCY',
    'DAMAGED',
    'CANCELLATION_REQUESTED',
  ]),
  asPatient: z.boolean(),
  version: version,
});
export const resolveExceptionPath = z.strictObject({
  requestId: uuidInput,
  exceptionId: uuidInput,
});
export const resolveExceptionBody = z.strictObject({
  outcome: z.enum(['CONTINUE', 'CLOSE_UNFULFILLED']),
  reference: reference,
  version: version,
});
export const cancelRequestPath = z.strictObject({ requestId: uuidInput });
export const cancelRequestBody = z.strictObject({
  source: z.enum(['PATIENT', 'CARE']),
  version: version,
});
export const completeRequestPath = z.strictObject({ requestId: uuidInput });
export const completeRequestBody = z.strictObject({ version: version });
export const hospitalIdResult = z.strictObject({ hospitalId: uuidInput });
export const allergenIdResult = z.strictObject({ allergenId: uuidInput });
export const ingredientIdResult = z.strictObject({ ingredientId: uuidInput });
export const ingredientRevisionIdResult = z.strictObject({
  ingredientRevisionId: uuidInput,
});
export const dietIdResult = z.strictObject({ dietId: uuidInput });
export const mealIdResult = z.strictObject({ mealId: uuidInput });
export const mealRevisionIdResult = z.strictObject({
  mealRevisionId: uuidInput,
});
export const serviceIdResult = z.strictObject({ serviceId: uuidInput });
export const offerIdResult = z.strictObject({ offerId: uuidInput });
export const authorizationIdResult = z.strictObject({
  authorizationId: uuidInput,
});
export const restrictionIdResult = z.strictObject({ restrictionId: uuidInput });
export const sensitivityIdResult = z.strictObject({ sensitivityId: uuidInput });
export const evidenceIdResult = z.strictObject({ evidenceId: uuidInput });
export const preferenceIdResult = z.strictObject({ preferenceId: uuidInput });
export const requestIdResult = z.strictObject({ requestId: uuidInput });
export const selectionIdResult = z.strictObject({ selectionId: uuidInput });
export const assignmentIdResult = z.strictObject({ assignmentId: uuidInput });
export const reservationIdResult = z.strictObject({ reservationId: uuidInput });
export const preparationIdResult = z.strictObject({ preparationId: uuidInput });
export const issueIdResult = z.strictObject({ issueId: uuidInput });
export const deliveryIdResult = z.strictObject({ deliveryId: uuidInput });
export const exceptionIdResult = z.strictObject({ exceptionId: uuidInput });
const allergenView = z.strictObject({
  allergenId: uuidInput,
  declaration: z.enum([
    'PRESENT',
    'ABSENT',
    'POSSIBLE',
    'CROSS_CONTACT',
    'UNKNOWN',
  ]),
});
const ingredientView = z.strictObject({
  id: uuidInput,
  ingredientId: uuidInput,
  label: z.string(),
  declarationsComplete: z.boolean(),
  allergens: z.array(allergenView),
});
export const catalogReadPath = z.strictObject({
  departmentId: uuidInput,
  serviceDate: localDateInput,
});
export const read_catalogView = z.strictObject({
  offerId: uuidInput,
  serviceId: uuidInput,
  mealRevisionId: uuidInput,
  mealCode: z.string(),
  displayName: z.string(),
  periodCode: z.string(),
  opensAt: z.string(),
  closesAt: z.string(),
  declaredCapacity: z.int(),
  availablePortions: z.int(),
  offerVersion: z.int(),
});
export const catalogCollection = z.strictObject({
  items: z.array(read_catalogView),
});
export const mealReadPath = z.strictObject({ mealRevisionId: uuidInput });
export const read_mealView = z.strictObject({
  mealRevisionId: uuidInput,
  mealId: uuidInput,
  revision: z.int(),
  displayName: z.string(),
  categoryCode: z.string(),
  textureCode: z.string(),
  compositionComplete: z.boolean(),
  declarationsComplete: z.boolean(),
  ingredients: z.array(ingredientView),
  allergens: z.array(allergenView),
});
export const contextReadPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const read_api_contextView = z.strictObject({ contextVersion: z.int() });
export const dietsReadPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const read_dietsView = z.strictObject({
  authorizationId: uuidInput,
  dietId: uuidInput,
  revision: z.int(),
  validFrom: z.string(),
  validUntil: z.string().nullable(),
  supersededAt: z.string().nullable(),
  priorId: uuidInput.nullable(),
});
export const dietsCollection = z.strictObject({
  items: z.array(read_dietsView),
});
export const sensitivitiesReadPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const read_sensitivitiesView = z.strictObject({
  sensitivityId: uuidInput,
  evidenceId: uuidInput,
  allergenId: uuidInput.nullable(),
  kind: z.string(),
  evidenceStatus: z.string(),
  currentStatus: z.string(),
  source: z.string(),
  revision: z.int(),
  priorId: uuidInput.nullable(),
  recordedAt: z.string(),
});
export const sensitivitiesCollection = z.strictObject({
  items: z.array(read_sensitivitiesView),
});
export const restrictionsReadPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
});
export const read_restrictionsView = z.strictObject({
  restrictionId: uuidInput,
  kind: z.string(),
  ingredientId: uuidInput.nullable(),
  allergenId: uuidInput.nullable(),
  policyCode: z.string().nullable(),
  validFrom: z.string(),
  validUntil: z.string().nullable(),
  revokedAt: z.string().nullable(),
  priorId: uuidInput.nullable(),
});
export const restrictionsCollection = z.strictObject({
  items: z.array(read_restrictionsView),
});
export const serviceReadPath = z.strictObject({ serviceId: uuidInput });
export const read_api_serviceView = z.strictObject({
  serviceId: uuidInput,
  serviceDate: z.string(),
  timeZone: z.string(),
  periodCode: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  version: z.int(),
});
export const capacityReadPath = z.strictObject({ offerId: uuidInput });
export const read_capacityView = z.strictObject({
  offerId: uuidInput,
  capacity: z.int(),
  committed: z.int(),
  historicalCommitments: z.string(),
  consistent: z.boolean(),
  version: z.int(),
});
export const eligibilityReadPath = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  offerId: uuidInput,
});
export const evaluate_offerView = z.strictObject({ eligibility: z.string() });
export const requestsReadQuery = pageQuery.extend({
  departmentId: uuidInput.optional(),
  encounterId: uuidInput.optional(),
});
export const read_api_requestsView = z.strictObject({
  requestId: uuidInput,
  serviceDate: z.string(),
  periodCode: z.string(),
  requesterSource: z.string(),
  version: z.int(),
  requestStatus: z.string(),
});
export const requestReadPath = z.strictObject({ requestId: uuidInput });
export const read_requestView = z.strictObject({
  requestId: uuidInput,
  requestStatus: z.string(),
  taskStatus: z.string(),
  version: z.int(),
  selectionId: uuidInput,
  selectionRevision: z.int(),
  mealRevisionId: uuidInput,
  displayName: z.string(),
  portions: z.int(),
  eligibility: z.string(),
  reviewApproved: z.boolean().nullable(),
  reservationId: uuidInput.nullable(),
  portionStatus: z.string().nullable(),
  preparationId: uuidInput.nullable(),
  preparationApproved: z.boolean().nullable(),
  verificationCurrent: z.boolean(),
  issueId: uuidInput.nullable(),
  deliveryId: uuidInput.nullable(),
  receiptAccepted: z.boolean().nullable(),
  roomId: uuidInput.nullable(),
  openExceptionId: uuidInput.nullable(),
});
export const preparationsReadPath = z.strictObject({ requestId: uuidInput });
export const read_api_preparationsView = z.strictObject({
  preparationId: uuidInput,
  selectionId: uuidInput,
  reservationId: uuidInput,
  revision: z.int(),
  portions: z.int(),
  contextVersion: z.int(),
  preparedByStaffId: uuidInput,
  preparedAt: z.string(),
  approved: z.boolean().nullable(),
  rejectionReason: z.string().nullable(),
  verifiedByStaffId: uuidInput.nullable(),
  verifiedAt: z.string().nullable(),
});
export const custodyReadPath = z.strictObject({ requestId: uuidInput });
export const read_api_custodyView = z.strictObject({
  issueId: uuidInput,
  preparationId: uuidInput,
  issuedByStaffId: uuidInput,
  issuedAt: z.string(),
  deliveryId: uuidInput.nullable(),
  deliveredByStaffId: uuidInput.nullable(),
  deliveredAt: z.string().nullable(),
  accepted: z.boolean().nullable(),
  reportedPortions: z.int().nullable(),
  receivedAt: z.string().nullable(),
  receivedByStaffId: uuidInput.nullable(),
  receiptSource: z.string().nullable(),
});
export const historyReadPath = z.strictObject({ requestId: uuidInput });
export const read_historyView = z.strictObject({
  eventType: z.string(),
  resourceId: uuidInput,
  recordedAt: z.string(),
});
