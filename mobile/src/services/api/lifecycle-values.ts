import type { FeedbackTone, OperationalUrgency } from '@/design-system/tokens/semantic-colors';
import type { TranslationKey } from '@/localization/translator';

/**
 * Lifecycle values PUBLISHED in the P07 OpenAPI contract
 * (`docs/architecture/openapi.json`; verified by `lifecycle-values.test.ts`).
 * The frontend presents these values; it never derives, advances or invents
 * them. Values outside these lists render as "Unknown value".
 */
export const WORKFLOW_TASK_STATUSES = ['PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED'] as const;
/** `/workflow/tasks/{taskId}/verifications`, `/workflow/verifications/{verificationId}` */
export const VERIFICATION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'VOIDED'] as const;
/** `/workflow/requests` */
export const WORKFLOW_REQUEST_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;
/** `/workflow/requests`, `/workflow/tasks` */
export const WORKFLOW_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
/** `/workflow/tasks/{taskId}/assignments` */
export const TASK_ASSIGNMENT_STATUSES = ['OFFERED', 'ACCEPTED', 'REJECTED', 'REVOKED', 'FINISHED'] as const;
/** `/patients/.../encounters` */
export const ENCOUNTER_STATUSES = ['REGISTERED', 'ACTIVE', 'COMPLETED', 'CANCELLED'] as const;
export const ENCOUNTER_TYPES = ['OUTPATIENT', 'INPATIENT', 'EMERGENCY'] as const;
/** `/encounters/{encounterId}/care-team` duty / kind */
export const CARE_TEAM_DUTIES = ['PHYSICIAN', 'NURSE'] as const;

export type WorkflowTaskStatus = (typeof WORKFLOW_TASK_STATUSES)[number];
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type WorkflowRequestStatus = (typeof WORKFLOW_REQUEST_STATUSES)[number];
export type WorkflowPriority = (typeof WORKFLOW_PRIORITIES)[number];
export type TaskAssignmentStatus = (typeof TASK_ASSIGNMENT_STATUSES)[number];
export type EncounterStatus = (typeof ENCOUNTER_STATUSES)[number];
export type EncounterType = (typeof ENCOUNTER_TYPES)[number];
export type CareTeamDuty = (typeof CARE_TEAM_DUTIES)[number];

export type ValuePresentation = { readonly labelKey: TranslationKey; readonly tone: FeedbackTone };

export const TASK_STATUS_PRESENTATION: Readonly<Record<WorkflowTaskStatus, ValuePresentation>> = {
  PENDING: { labelKey: 'lifecycle.task.PENDING', tone: 'neutral' },
  ASSIGNED: { labelKey: 'lifecycle.task.ASSIGNED', tone: 'info' },
  ACCEPTED: { labelKey: 'lifecycle.task.ACCEPTED', tone: 'info' },
  IN_PROGRESS: { labelKey: 'lifecycle.task.IN_PROGRESS', tone: 'info' },
  PENDING_VERIFICATION: { labelKey: 'lifecycle.task.PENDING_VERIFICATION', tone: 'warning' },
  VERIFIED: { labelKey: 'lifecycle.task.VERIFIED', tone: 'success' },
  COMPLETED: { labelKey: 'lifecycle.task.COMPLETED', tone: 'success' },
  CANCELLED: { labelKey: 'lifecycle.task.CANCELLED', tone: 'neutral' },
};

export const VERIFICATION_PRESENTATION: Readonly<Record<VerificationStatus, ValuePresentation>> = {
  PENDING: { labelKey: 'lifecycle.verification.PENDING', tone: 'warning' },
  APPROVED: { labelKey: 'lifecycle.verification.APPROVED', tone: 'success' },
  REJECTED: { labelKey: 'lifecycle.verification.REJECTED', tone: 'error' },
  VOIDED: { labelKey: 'lifecycle.verification.VOIDED', tone: 'neutral' },
};

export const REQUEST_STATUS_PRESENTATION: Readonly<Record<WorkflowRequestStatus, ValuePresentation>> = {
  OPEN: { labelKey: 'lifecycle.request.OPEN', tone: 'info' },
  COMPLETED: { labelKey: 'lifecycle.request.COMPLETED', tone: 'success' },
  CANCELLED: { labelKey: 'lifecycle.request.CANCELLED', tone: 'neutral' },
};

export const ASSIGNMENT_STATUS_PRESENTATION: Readonly<Record<TaskAssignmentStatus, ValuePresentation>> = {
  OFFERED: { labelKey: 'lifecycle.assignment.OFFERED', tone: 'warning' },
  ACCEPTED: { labelKey: 'lifecycle.assignment.ACCEPTED', tone: 'info' },
  REJECTED: { labelKey: 'lifecycle.assignment.REJECTED', tone: 'neutral' },
  REVOKED: { labelKey: 'lifecycle.assignment.REVOKED', tone: 'neutral' },
  FINISHED: { labelKey: 'lifecycle.assignment.FINISHED', tone: 'success' },
};

export const ENCOUNTER_STATUS_PRESENTATION: Readonly<Record<EncounterStatus, ValuePresentation>> = {
  REGISTERED: { labelKey: 'lifecycle.encounter.REGISTERED', tone: 'info' },
  ACTIVE: { labelKey: 'lifecycle.encounter.ACTIVE', tone: 'success' },
  COMPLETED: { labelKey: 'lifecycle.encounter.COMPLETED', tone: 'neutral' },
  CANCELLED: { labelKey: 'lifecycle.encounter.CANCELLED', tone: 'neutral' },
};

export const ENCOUNTER_TYPE_LABEL: Readonly<Record<EncounterType, TranslationKey>> = {
  OUTPATIENT: 'lifecycle.encounterType.OUTPATIENT',
  INPATIENT: 'lifecycle.encounterType.INPATIENT',
  EMERGENCY: 'lifecycle.encounterType.EMERGENCY',
};

export const CARE_TEAM_DUTY_LABEL: Readonly<Record<CareTeamDuty, TranslationKey>> = {
  PHYSICIAN: 'lifecycle.duty.PHYSICIAN',
  NURSE: 'lifecycle.duty.NURSE',
};

/**
 * Workflow PRIORITY (an operational field of requests/tasks) shown on the
 * operational-urgency scale. Presentation mapping only; it is not clinical
 * triage. `immediate` is deliberately not reachable from workflow priority.
 */
export const PRIORITY_PRESENTATION: Readonly<Record<WorkflowPriority, { readonly labelKey: TranslationKey; readonly urgency: OperationalUrgency }>> = {
  LOW: { labelKey: 'lifecycle.priority.LOW', urgency: 'routine' },
  NORMAL: { labelKey: 'lifecycle.priority.NORMAL', urgency: 'routine' },
  HIGH: { labelKey: 'lifecycle.priority.HIGH', urgency: 'elevated' },
  URGENT: { labelKey: 'lifecycle.priority.URGENT', urgency: 'urgent' },
};

/** Narrowing helper: unknown strings are reported as such instead of being coerced. */
export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
