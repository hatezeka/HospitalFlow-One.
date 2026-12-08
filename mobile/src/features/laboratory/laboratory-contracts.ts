/**
 * Runtime validation and projection of the 37 P16.08-C Laboratory
 * operations (`/api/v1/hospitals/laboratory`) of the pinned P15 OpenAPI
 * (docs/p16-08/CONTRACT_SOURCE.md; digest: docs/p16-08/CONTRACT_DIGEST.md
 * § Laboratory).
 *
 * Every projection accepts exactly the published shape (all required
 * fields, enums, uuid / instant / version formats, numeric and length
 * bounds) and drops unknown fields; a single malformed field rejects the
 * whole row (fail closed). Nothing here derives a laboratory fact: the order
 * and task status, the specimen stage, the processing status (including
 * INTERRUPTION_REQUIRED), `effective`, `important`, the acknowledgement
 * policy, `acknowledgementSatisfied` and `pendingRequiredAcknowledgements`
 * are the server's values, shown as returned. No reference range, flag,
 * trend or interpretation exists anywhere in this feature.
 *
 * Exact decimals: a NUMERIC component value is accepted only as the
 * published DECIMAL(38,18) TEXT (`hospital-services/decimal.ts`); a JSON
 * number, an exponent or any other form rejects the row.
 *
 * Version semantics (docs/p16-08/LABORATORY_LIFECYCLE.md § 4): every command
 * except the creation carries the ORDER `version`, exactly as last read.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';
import type { OperationId } from '@/services/api/generated/openapi.generated';

import { idOf, isBackendUuid, isInstant, isNullableInstant, isNullableUuid, isObject, isVersion } from '../care/contract-guards';
import { isContractDecimal } from '../hospital-services/decimal';

// ---------------------------------------------------------------- published value sets

export const STAGES = ['REGISTERED', 'COLLECTED', 'HANDED_OVER', 'IN_TRANSIT', 'RECEIVED', 'ACCEPTED', 'REJECTED'] as const;
export type Stage = (typeof STAGES)[number];
export const CUSTODY_KINDS = [...STAGES, 'PROCESSED'] as const;
export type CustodyKind = (typeof CUSTODY_KINDS)[number];
export const SPECIMEN_REJECTION_REASONS = ['IDENTITY_UNRESOLVED', 'TYPE_MISMATCH', 'DOCUMENTATION_MISSING', 'REVIEW_REQUIRED'] as const;
export type SpecimenRejectionReason = (typeof SPECIMEN_REJECTION_REASONS)[number];
export const PROCESSING_STATUSES = ['PREPARED', 'RUNNING', 'COMPLETED', 'INTERRUPTED', 'CANCELLED', 'INTERRUPTION_REQUIRED'] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];
export const COMPONENT_KINDS = ['NUMERIC', 'CODED', 'QUALITATIVE', 'TEXT'] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];
export const VERIFY_REJECTION_REASONS = ['VALUE_REVIEW', 'EVIDENCE_REVIEW', 'DOCUMENTATION_REVIEW'] as const;
export type VerifyRejectionReason = (typeof VERIFY_REJECTION_REASONS)[number];
export const CORRECTION_REASONS = ['VALUE_CORRECTION', 'DOCUMENTATION_CORRECTION', 'VERIFIER_REQUEST'] as const;
export type CorrectionReason = (typeof CORRECTION_REASONS)[number];
export const CANCEL_REASONS = ['ORDERING_REVIEW', 'SPECIMEN_UNAVAILABLE', 'DUPLICATE_REQUEST'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
export const DEPENDENCY_RULES = ['FINISH_TO_START', 'FINISH_TO_FINISH'] as const;
export type DependencyRule = (typeof DEPENDENCY_RULES)[number];
export const EVALUATION_DECISIONS = ['ACCEPTED', 'REJECTED'] as const;
export type EvaluationDecision = (typeof EVALUATION_DECISIONS)[number];
/**
 * Order `status` and item `taskStatus` are published as free strings. These
 * are the Workflow request / task values the Laboratory narrative reuses; a
 * value outside them is still accepted and shown as returned ("unrecognised").
 */
export const KNOWN_ORDER_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;
export const KNOWN_TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;

/** Published bounds and patterns. */
export const LABEL_MAX = 120;
export const ITEMS_MAX = 32;
export const VALUE_TEXT_MAX = 240;
export const UNIT_MAX = 32;
export const EVENT_TYPE_MAX = 100;
export const TEST_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,23}$/;
export const COMPONENT_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$/;
export const ACCESSION_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,47}$/;
const INT_MAX = 2147483647;

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (values as readonly string[]).includes(v);
const isStage = oneOf(STAGES);
const isCustodyKind = oneOf(CUSTODY_KINDS);
const isSpecimenRejection = oneOf(SPECIMEN_REJECTION_REASONS);
export const isProcessingStatus = oneOf(PROCESSING_STATUSES);
const isComponentKind = oneOf(COMPONENT_KINDS);
const isVerifyRejection = oneOf(VERIFY_REJECTION_REASONS);
const isCorrectionReason = oneOf(CORRECTION_REASONS);
/** Published `string, maxLength n` (code points; may be empty). */
const isBounded = (v: unknown, max: number): v is string => typeof v === 'string' && [...v].length <= max;
/** Published `string, minLength 1, maxLength n`. */
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && [...v].length <= max;
const isCount = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max;
const isPositive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= INT_MAX;
const isMatch = (v: unknown, pattern: RegExp): v is string => typeof v === 'string' && pattern.test(v);
const nullableOf =
  <T,>(guard: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || guard(v);
const has = (v: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => k in v);
const listOf = <T,>(v: unknown, project: (x: unknown) => T | null, max: number): T[] | null => {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: T[] = [];
  for (const x of v) {
    const p = project(x);
    if (p === null) return null;
    out.push(p);
  }
  return out;
};

// ---------------------------------------------------------------- catalog

export type CatalogEntry = {
  readonly testId: string;
  readonly code: string;
  readonly label: string;
  readonly testRevisionId: string;
  readonly revision: number;
  readonly specimenTypeRevisionId: string;
  readonly specimenLabel: string;
  /** Category and capability the canonical asset must have, or null for a manual test (as returned). */
  readonly equipmentCategory: string | null;
  readonly equipmentCapability: string | null;
};
export function toCatalogEntry(v: unknown): CatalogEntry | null {
  if (!isObject(v) || !has(v, ['equipmentCategory', 'equipmentCapability'])) return null;
  const { testId, code, label, testRevisionId, revision, specimenTypeRevisionId, specimenLabel, equipmentCategory, equipmentCapability } = v;
  if (!isBackendUuid(testId) || !isMatch(code, TEST_CODE_PATTERN) || !isBounded(label, LABEL_MAX) || !isBackendUuid(testRevisionId) || !isPositive(revision)) return null;
  if (!isBackendUuid(specimenTypeRevisionId) || !isBounded(specimenLabel, LABEL_MAX)) return null;
  if (!(equipmentCategory === null || typeof equipmentCategory === 'string') || !(equipmentCapability === null || typeof equipmentCapability === 'string')) return null;
  return { testId, code, label, testRevisionId, revision, specimenTypeRevisionId, specimenLabel, equipmentCategory, equipmentCapability };
}

export type ResultComponent = {
  readonly componentId: string;
  readonly code: string;
  readonly label: string;
  readonly kind: ComponentKind;
  readonly required: boolean;
  readonly unit: string | null;
  readonly choices: readonly string[] | null;
};
function toComponent(v: unknown): ResultComponent | null {
  if (!isObject(v) || !has(v, ['unit', 'choices'])) return null;
  const { componentId, code, label, kind, required, unit, choices } = v;
  if (!isBackendUuid(componentId) || !isMatch(code, COMPONENT_CODE_PATTERN) || !isBounded(label, LABEL_MAX) || !isComponentKind(kind) || typeof required !== 'boolean') return null;
  if (!(unit === null || isText(unit, UNIT_MAX))) return null;
  const list = choices === null ? null : listOf(choices, (x) => (typeof x === 'string' ? x : null), Number.MAX_SAFE_INTEGER);
  if (choices !== null && list === null) return null;
  return { componentId, code, label, kind, required, unit, choices: list };
}
export function toComponents(v: unknown): { readonly components: readonly ResultComponent[] } | null {
  if (!isObject(v)) return null;
  const components = listOf(v.components, toComponent, ITEMS_MAX);
  return components ? { components } : null;
}

// ---------------------------------------------------------------- orders and items

export type Order = {
  readonly orderId: string;
  readonly patientId: string;
  readonly encounterId: string;
  readonly requesterStaffId: string;
  readonly departmentId: string;
  readonly sourceDepartmentId: string;
  readonly version: number;
  readonly orderedAt: Instant;
  readonly reviewedAt: Instant | null;
  /** Published free string (shown as returned). */
  readonly status: string;
  readonly totalItems: number;
  readonly resolvedItems: number;
  /** Optional in the contract: `null` = not returned (never read as zero). */
  readonly pendingRequiredAcknowledgements: number | null;
};
export function toOrder(v: unknown): Order | null {
  if (!isObject(v) || !has(v, ['reviewedAt'])) return null;
  const { orderId, patientId, encounterId, requesterStaffId, departmentId, sourceDepartmentId, version, orderedAt, reviewedAt, status, totalItems, resolvedItems } = v;
  if (![orderId, patientId, encounterId, requesterStaffId, departmentId, sourceDepartmentId].every(isBackendUuid) || !isVersion(version) || !isInstant(orderedAt) || !isNullableInstant(reviewedAt)) return null;
  if (typeof status !== 'string' || !isCount(totalItems, ITEMS_MAX) || !isCount(resolvedItems, ITEMS_MAX)) return null;
  const pending = v.pendingRequiredAcknowledgements;
  if (pending !== undefined && !isCount(pending, ITEMS_MAX)) return null;
  return {
    orderId: orderId as string,
    patientId: patientId as string,
    encounterId: encounterId as string,
    requesterStaffId: requesterStaffId as string,
    departmentId: departmentId as string,
    sourceDepartmentId: sourceDepartmentId as string,
    version,
    orderedAt,
    reviewedAt,
    status,
    totalItems,
    resolvedItems,
    pendingRequiredAcknowledgements: pending === undefined ? null : pending,
  };
}

export type OrderItem = {
  readonly itemId: string;
  readonly testCode: string;
  readonly testRevisionId: string;
  /** Published free string (shown as returned). */
  readonly taskStatus: string;
  readonly assignmentId: string | null;
  readonly specimenId: string | null;
  readonly processingId: string | null;
  readonly processingStatus: ProcessingStatus | null;
  readonly effectiveReleaseId: string | null;
};
function toItem(v: unknown): OrderItem | null {
  if (!isObject(v) || !has(v, ['assignmentId', 'specimenId', 'processingId', 'processingStatus', 'effectiveReleaseId'])) return null;
  const { itemId, testCode, testRevisionId, taskStatus, assignmentId, specimenId, processingId, processingStatus, effectiveReleaseId } = v;
  if (!isBackendUuid(itemId) || !isMatch(testCode, TEST_CODE_PATTERN) || !isBackendUuid(testRevisionId) || typeof taskStatus !== 'string') return null;
  if (!isNullableUuid(assignmentId) || !isNullableUuid(specimenId) || !isNullableUuid(processingId) || !nullableOf(isProcessingStatus)(processingStatus) || !isNullableUuid(effectiveReleaseId)) return null;
  return { itemId, testCode, testRevisionId, taskStatus, assignmentId, specimenId, processingId, processingStatus, effectiveReleaseId };
}
export function toItems(v: unknown): { readonly items: readonly OrderItem[] } | null {
  if (!isObject(v)) return null;
  const items = listOf(v.items, toItem, ITEMS_MAX);
  return items ? { items } : null;
}

export type HistoryEntry = { readonly eventType: string; readonly resourceId: string; readonly recordedAt: Instant };
export function toHistoryEntry(v: unknown): HistoryEntry | null {
  if (!isObject(v)) return null;
  const { eventType, resourceId, recordedAt } = v;
  if (!isBounded(eventType, EVENT_TYPE_MAX) || !isBackendUuid(resourceId) || !isInstant(recordedAt)) return null;
  return { eventType, resourceId, recordedAt };
}

// ---------------------------------------------------------------- specimens and custody

export type Specimen = { readonly specimenId: string; readonly accession: string; readonly stage: Stage; readonly replacesId: string | null; readonly typeRevisionId: string; readonly registeredAt: Instant };
export function toSpecimen(v: unknown): Specimen | null {
  if (!isObject(v) || !has(v, ['replacesId'])) return null;
  const { specimenId, accession, stage, replacesId, typeRevisionId, registeredAt } = v;
  if (!isBackendUuid(specimenId) || !isMatch(accession, ACCESSION_PATTERN) || !isStage(stage) || !isNullableUuid(replacesId) || !isBackendUuid(typeRevisionId) || !isInstant(registeredAt)) return null;
  return { specimenId, accession, stage, replacesId, typeRevisionId, registeredAt };
}

export type CustodyEvent = {
  readonly eventId: string;
  readonly kind: CustodyKind;
  readonly actorStaffId: string;
  readonly sourceDepartmentId: string;
  readonly destinationDepartmentId: string;
  readonly occurredAt: Instant;
  readonly recordedAt: Instant;
  readonly rejectionReason: SpecimenRejectionReason | null;
  readonly processingId: string | null;
};
export function toCustodyEvent(v: unknown): CustodyEvent | null {
  if (!isObject(v) || !has(v, ['rejectionReason', 'processingId'])) return null;
  const { eventId, kind, actorStaffId, sourceDepartmentId, destinationDepartmentId, occurredAt, recordedAt, rejectionReason, processingId } = v;
  if (!isBackendUuid(eventId) || !isCustodyKind(kind) || !isBackendUuid(actorStaffId) || !isBackendUuid(sourceDepartmentId) || !isBackendUuid(destinationDepartmentId)) return null;
  if (!isInstant(occurredAt) || !isInstant(recordedAt) || !nullableOf(isSpecimenRejection)(rejectionReason) || !isNullableUuid(processingId)) return null;
  return { eventId, kind, actorStaffId, sourceDepartmentId, destinationDepartmentId, occurredAt, recordedAt, rejectionReason, processingId };
}

// ---------------------------------------------------------------- processing

export type ProcessingRun = {
  readonly processingId: string;
  readonly specimenId: string;
  readonly assetId: string | null;
  readonly reservationId: string | null;
  readonly status: ProcessingStatus;
  readonly preparedAt: Instant;
  readonly startedAt: Instant | null;
  readonly endedAt: Instant | null;
};
export function toProcessingRun(v: unknown): ProcessingRun | null {
  if (!isObject(v) || !has(v, ['assetId', 'reservationId', 'startedAt', 'endedAt'])) return null;
  const { processingId, specimenId, assetId, reservationId, status, preparedAt, startedAt, endedAt } = v;
  if (!isBackendUuid(processingId) || !isBackendUuid(specimenId) || !isNullableUuid(assetId) || !isNullableUuid(reservationId) || !isProcessingStatus(status)) return null;
  if (!isInstant(preparedAt) || !isNullableInstant(startedAt) || !isNullableInstant(endedAt)) return null;
  return { processingId, specimenId, assetId, reservationId, status, preparedAt, startedAt, endedAt };
}

// ---------------------------------------------------------------- results

export type ComponentValue = { readonly kind: 'NUMERIC'; readonly value: string; readonly unit: string | null } | { readonly kind: 'CODED' | 'QUALITATIVE' | 'TEXT'; readonly value: string };
function toComponentValue(v: unknown): ComponentValue | null {
  if (!isObject(v)) return null;
  if (v.kind === 'NUMERIC') {
    if (!isContractDecimal(v.value) || !(v.unit === undefined || isText(v.unit, UNIT_MAX))) return null;
    return { kind: 'NUMERIC', value: v.value, unit: v.unit === undefined ? null : v.unit };
  }
  if ((v.kind === 'CODED' || v.kind === 'QUALITATIVE' || v.kind === 'TEXT') && isText(v.value, VALUE_TEXT_MAX)) return { kind: v.kind, value: v.value };
  return null;
}
/** `componentValues`: at most 32 codes, each value of its published kind. */
export function toComponentValues(v: unknown): Readonly<Record<string, ComponentValue>> | null {
  if (!isObject(v)) return null;
  const entries = Object.entries(v);
  if (entries.length > ITEMS_MAX) return null;
  const out: Record<string, ComponentValue> = {};
  for (const [code, raw] of entries) {
    const value = COMPONENT_CODE_PATTERN.test(code) ? toComponentValue(raw) : null;
    if (value === null) return null;
    out[code] = value;
  }
  return out;
}

export type ResultVersion = {
  readonly versionId: string;
  readonly number: number;
  readonly submitted: boolean;
  readonly approved: boolean | null;
  readonly rejectionReason: VerifyRejectionReason | null;
  readonly releaseId: string | null;
  readonly correctionReason: CorrectionReason | null;
  readonly componentValues: Readonly<Record<string, ComponentValue>>;
};
export function toResultVersion(v: unknown): ResultVersion | null {
  if (!isObject(v) || !has(v, ['approved', 'rejectionReason', 'releaseId', 'correctionReason'])) return null;
  const { versionId, number, submitted, approved, rejectionReason, releaseId, correctionReason } = v;
  if (!isBackendUuid(versionId) || !isPositive(number) || typeof submitted !== 'boolean' || !(approved === null || typeof approved === 'boolean')) return null;
  if (!nullableOf(isVerifyRejection)(rejectionReason) || !isNullableUuid(releaseId) || !nullableOf(isCorrectionReason)(correctionReason)) return null;
  const componentValues = toComponentValues(v.componentValues);
  if (!componentValues) return null;
  return { versionId, number, submitted, approved, rejectionReason, releaseId, correctionReason, componentValues };
}

export type ResultRelease = {
  readonly releaseId: string;
  readonly itemId: string;
  readonly versionId: string;
  readonly number: number;
  readonly effective: boolean;
  readonly important: boolean;
  readonly releasedAt: Instant;
  readonly componentValues: Readonly<Record<string, ComponentValue>>;
  /** The reading actor's own acknowledgement of THIS release, as returned. */
  readonly acknowledgedAt: Instant | null;
  /** true / false as declared; `null` = not specified or not returned (never read as false). */
  readonly acknowledgementRequired: boolean | null;
  readonly acknowledgementPolicyNumber: number | null;
  /** `null` = not returned. */
  readonly acknowledgementSatisfied: boolean | null;
};
export function toResultRelease(v: unknown): ResultRelease | null {
  if (!isObject(v) || !has(v, ['acknowledgedAt'])) return null;
  const { releaseId, itemId, versionId, number, effective, important, releasedAt, acknowledgedAt } = v;
  if (!isBackendUuid(releaseId) || !isBackendUuid(itemId) || !isBackendUuid(versionId) || !isPositive(number) || typeof effective !== 'boolean' || typeof important !== 'boolean') return null;
  if (!isInstant(releasedAt) || !isNullableInstant(acknowledgedAt)) return null;
  const { acknowledgementRequired: required, acknowledgementPolicyNumber: policy, acknowledgementSatisfied: satisfied } = v;
  if (!(required === undefined || required === null || typeof required === 'boolean')) return null;
  if (!(policy === undefined || policy === null || isPositive(policy))) return null;
  if (!(satisfied === undefined || typeof satisfied === 'boolean')) return null;
  const componentValues = toComponentValues(v.componentValues);
  if (!componentValues) return null;
  return {
    releaseId,
    itemId,
    versionId,
    number,
    effective,
    important,
    releasedAt,
    componentValues,
    acknowledgedAt,
    acknowledgementRequired: required ?? null,
    acknowledgementPolicyNumber: policy ?? null,
    acknowledgementSatisfied: satisfied ?? null,
  };
}

// ---------------------------------------------------------------- command results and the operation table

export const COMMAND_RESULT_FIELDS = ['orderId', 'itemId', 'dependencyId', 'assignmentId', 'eventId', 'specimenId', 'processingId', 'versionId', 'releaseId', 'acknowledgementId'] as const;
export type CommandResultField = (typeof COMMAND_RESULT_FIELDS)[number];
export const resultId = (field: CommandResultField) => idOf(field);

export const LABORATORY_OPERATIONS = {
  catalog: 'readLaboratoryCatalog',
  components: 'readLaboratoryComponents',
  orders: 'readLaboratoryOrders',
  order: 'readLaboratoryOrder',
  items: 'readLaboratoryItems',
  history: 'readLaboratoryHistory',
  createOrder: 'createOrderLaboratory',
  addItem: 'addItemLaboratory',
  reviewOrder: 'reviewOrderLaboratory',
  addDependency: 'addDependencyLaboratory',
  cancelItem: 'cancelItemLaboratory',
  completeOrder: 'completeOrderLaboratory',
  specimens: 'readLaboratorySpecimens',
  custody: 'readLaboratoryCustody',
  registerSpecimen: 'registerSpecimenLaboratory',
  collect: 'collectSpecimenLaboratory',
  handover: 'handoverSpecimenLaboratory',
  transfer: 'transferSpecimenLaboratory',
  receive: 'receiveSpecimenLaboratory',
  evaluate: 'evaluateSpecimenLaboratory',
  replaceSpecimen: 'replaceSpecimenLaboratory',
  assign: 'assignProcessingLaboratory',
  respond: 'respondAssignmentLaboratory',
  processing: 'readLaboratoryProcessing',
  prepare: 'prepareProcessingLaboratory',
  start: 'startProcessingLaboratory',
  cancelPreparation: 'cancelPreparationLaboratory',
  finish: 'finishProcessingLaboratory',
  interrupt: 'recordInterruptionLaboratory',
  versions: 'readLaboratoryVersions',
  record: 'recordResultLaboratory',
  submit: 'submitResultLaboratory',
  verify: 'verifyResultLaboratory',
  release: 'releaseResultLaboratory',
  correct: 'correctResultLaboratory',
  releases: 'readLaboratoryReleases',
  acknowledge: 'acknowledgeResultLaboratory',
} as const satisfies Record<string, OperationId>;
export type LaboratoryOperationKey = keyof typeof LABORATORY_OPERATIONS;
export const LABORATORY_OPERATION_IDS: readonly OperationId[] = Object.values(LABORATORY_OPERATIONS);
