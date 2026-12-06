/**
 * Doctor workspace integration boundary (P16.05, MOB-CARE-09..13) — BLOCKED.
 *
 * The mobile contract snapshot is P07 (architecture 9744482…, OpenAPI SHA-256
 * ad2f634c…). It publishes NO Doctor Management operations: no doctor
 * profile, departments, specializations, patient or encounter views, review
 * inbox, review execution, response submission, clarification request or
 * amendment endpoints. The P08 Doctor Management checkpoint (local P11
 * bae1b57…) is not published on the remote, so it cannot be synchronized.
 *
 * This module therefore contains NO endpoints, schemas, permissions or
 * responses. It names the capabilities the Doctor workspace needs and derives,
 * from the generated contract, whether any doctor operation exists. While
 * none exists the workspace is not offered; the P16.01 registry keeps "doctor"
 * as a deferred, non-navigable area. The nurse side of the coordination (P07
 * `/nursing/*`) shows the doctor task status only.
 */
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

export const DOCTOR_CAPABILITIES = [
  { id: 'profile', criterion: 'MOB-CARE-09' },
  { id: 'departments', criterion: 'MOB-CARE-09' },
  { id: 'specializations', criterion: 'MOB-CARE-09' },
  { id: 'patients', criterion: 'MOB-CARE-10' },
  { id: 'encounters', criterion: 'MOB-CARE-10' },
  { id: 'reviewInbox', criterion: 'MOB-CARE-11' },
  { id: 'reviewDetail', criterion: 'MOB-CARE-11' },
  { id: 'responseHistory', criterion: 'MOB-CARE-11' },
  { id: 'acceptReview', criterion: 'MOB-CARE-12' },
  { id: 'startReview', criterion: 'MOB-CARE-12' },
  { id: 'completeReview', criterion: 'MOB-CARE-12' },
  { id: 'submitResponse', criterion: 'MOB-CARE-13' },
  { id: 'requestClarification', criterion: 'MOB-CARE-13' },
  { id: 'amendResponse', criterion: 'MOB-CARE-13' },
] as const;

const DOCTOR_PATH = /^\/api\/v1\/hospitals\/doctors?(\/|$)/;

/** Published Doctor Management operations in the generated contract (P07: none). */
export function publishedDoctorOperations(): OperationId[] {
  return (Object.keys(OPERATIONS) as OperationId[]).filter((id) => DOCTOR_PATH.test(OPERATIONS[id].path));
}

export type DoctorBoundaryStatus = { readonly status: 'blocked'; readonly reason: 'contractUnavailable' } | { readonly status: 'contractAvailable' };

/** BLOCKED while the contract publishes no doctor operation. Never inferred from permission codes. */
export function doctorBoundaryStatus(): DoctorBoundaryStatus {
  return publishedDoctorOperations().length === 0 ? { status: 'blocked', reason: 'contractUnavailable' } : { status: 'contractAvailable' };
}
