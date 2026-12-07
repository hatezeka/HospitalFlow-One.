/**
 * Ambulance fleet and crew readiness presentation (P16.07-A): labels and
 * the commands a server-returned state may OFFER. Nothing here changes a
 * state on the client and nothing here decides readiness:
 *
 *  - administrative state (registered / retired: `retiredAt`) and
 *    operational availability (`availability`) are two separate fields and
 *    are shown separately, exactly as returned;
 *  - a vehicle is ready only when the server returns `AVAILABLE`, which it
 *    does after its own readiness or recovery evaluation; vehicle existence,
 *    crew assignment, an active shift or cleaning attestations never imply it;
 *  - recovery confirmation is offered only when the server returns
 *    `readyForConfirmation: true`.
 * See docs/p16-07/AMBULANCE_LIFECYCLE.md.
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import type { TranslationKey, Translator } from '@/localization/translator';

import { canOp, type Perms } from '../ops/ops-access';
import type { InspectionEvidence } from './ambulance-api';
import {
  isAmbulanceCode,
  isAmbulanceLabel,
  type AmbulanceCrew,
  type AmbulanceRecovery,
  type AmbulanceShift,
  type AmbulanceVehicle,
  type CheckResult,
  type ChecklistRequirement,
  type VehicleAvailability,
} from './ambulance-contracts';

type T = Translator['t'];

const AVAILABILITY_TONE: Readonly<Record<VehicleAvailability, PresentedStatus['tone']>> = {
  OFF_DUTY: 'neutral',
  INSPECTION_REQUIRED: 'warning',
  AVAILABLE: 'success',
  RESERVED: 'info',
  ON_MISSION: 'info',
  RECOVERY_REQUIRED: 'warning',
  UNAVAILABLE: 'error',
  MAINTENANCE: 'neutral',
};
/** Operational availability as the server evaluated it (text, never colour alone). */
export const availabilityStatus = (t: T, a: VehicleAvailability): PresentedStatus => ({ label: t(`em.availability.${a}` as TranslationKey), tone: AVAILABILITY_TONE[a] });
/** Administrative state of a registry record (vehicle, crew, fleet type). */
export const recordStatus = (t: T, retiredAt: string | null): PresentedStatus => (retiredAt ? { label: t('em.record.retired'), tone: 'neutral' } : { label: t('em.record.active'), tone: 'info' });
export const crewEligibility = (t: T, crew: AmbulanceCrew): PresentedStatus =>
  crew.retiredAt ? recordStatus(t, crew.retiredAt) : crew.eligible ? { label: t('em.crew.eligible'), tone: 'success' } : { label: t('em.crew.notEligible'), tone: 'warning' };
export const shiftStatus = (t: T, shift: AmbulanceShift): PresentedStatus => (shift.closedAt ? { label: t('em.shift.closed'), tone: 'neutral' } : { label: t('em.shift.open'), tone: 'info' });
const RESULT_TONE: Readonly<Record<CheckResult, PresentedStatus['tone']>> = { PASS: 'success', FAILED: 'error', MISSING: 'warning' };
export const checkResultStatus = (t: T, r: CheckResult): PresentedStatus => ({ label: t(`em.check.${r}` as TranslationKey), tone: RESULT_TONE[r] });

// ---------------------------------------------------------------- vehicle commands

export type VehicleCommand = 'enterMaintenance' | 'leaveMaintenance' | 'restrictUnavailable' | 'requireInspection' | 'retire';

/**
 * Vehicle commands the UI may OFFER for the returned state:
 *  - maintenance only while OFF_DUTY (enter) or MAINTENANCE (leave): "Enter or
 *    leave vehicle maintenance while off duty";
 *  - operational restriction for an ACTIVE (not retired) vehicle, to a state
 *    it is not already in: "Restrict an active vehicle or require a fresh
 *    inspection" (whether a shift is needed is the server's decision);
 *  - retirement only while OFF_DUTY: "Retire an off-duty ambulance while
 *    retaining its history".
 */
export function vehicleCommands(p: Perms, v: AmbulanceVehicle): VehicleCommand[] {
  if (v.retiredAt) return [];
  const out: VehicleCommand[] = [];
  if (canOp(p, 'setAmbulanceMaintenanceState')) {
    if (v.availability === 'OFF_DUTY') out.push('enterMaintenance');
    if (v.availability === 'MAINTENANCE') out.push('leaveMaintenance');
  }
  if (canOp(p, 'setAmbulanceOperationalRestriction') && v.availability !== 'OFF_DUTY' && v.availability !== 'MAINTENANCE') {
    if (v.availability !== 'UNAVAILABLE') out.push('restrictUnavailable');
    if (v.availability !== 'INSPECTION_REQUIRED') out.push('requireInspection');
  }
  if (canOp(p, 'retireAmbulanceVehicle') && v.availability === 'OFF_DUTY') out.push('retire');
  return out;
}

// ---------------------------------------------------------------- shift commands

export type ShiftCommand = 'recordInspection' | 'confirmReadiness' | 'complete';

/**
 * Shift commands for an OPEN shift. Readiness confirmation asks the server
 * to evaluate its prerequisites; the UI offers it while the vehicle the
 * server returned is waiting for inspection (or when the vehicle cannot be
 * read by this caller) and never decides the result.
 */
export function shiftCommands(p: Perms, shift: AmbulanceShift, vehicle: AmbulanceVehicle | null): ShiftCommand[] {
  if (shift.closedAt) return [];
  const out: ShiftCommand[] = [];
  const waiting = vehicle === null || vehicle.availability === 'INSPECTION_REQUIRED';
  if (canOp(p, 'recordAmbulanceInspection') && canOp(p, 'listAmbulanceReadinessChecklist') && waiting) out.push('recordInspection');
  if (canOp(p, 'confirmAmbulanceReadiness') && waiting) out.push('confirmReadiness');
  if (canOp(p, 'completeAmbulanceShift')) out.push('complete');
  return out;
}

export type RecoveryCommand = 'recordRecoveryInspection' | 'confirmRecovery';

/** Recovery commands exactly from the server's `recoveryRequired` / `readyForConfirmation`. */
export function recoveryCommands(p: Perms, r: AmbulanceRecovery): RecoveryCommand[] {
  const out: RecoveryCommand[] = [];
  if (r.recoveryRequired && canOp(p, 'recordAmbulanceRecoveryInspection') && canOp(p, 'listAmbulanceReadinessChecklist')) out.push('recordRecoveryInspection');
  if (r.recoveryRequired && r.readyForConfirmation && canOp(p, 'confirmAmbulanceRecovery')) out.push('confirmRecovery');
  return out;
}

// ---------------------------------------------------------------- inspection drafts

export type InspectionDraft = {
  readonly cleaned: boolean;
  readonly restocked: boolean;
  readonly results: Readonly<Record<string, CheckResult | undefined>>;
};

export const EMPTY_DRAFT: InspectionDraft = { cleaned: false, restocked: false, results: {} };

/**
 * The evidence to send, or null while the draft is incomplete: every listed
 * requirement needs one published result. A complete draft is NOT a
 * readiness claim; the server evaluates the evidence.
 */
export function inspectionEvidence(requirements: readonly ChecklistRequirement[], draft: InspectionDraft): InspectionEvidence | null {
  if (requirements.length === 0) return null;
  const checks: Record<string, CheckResult> = {};
  for (const r of requirements) {
    const result = draft.results[r.requirementId];
    if (!result) return null;
    checks[r.requirementId] = result;
  }
  return { cleaned: draft.cleaned, restocked: draft.restocked, checks };
}

// ---------------------------------------------------------------- registry forms

export type CodeLabelDraft = { readonly code: string; readonly label: string };
export const validCodeLabel = (d: CodeLabelDraft) => isAmbulanceCode(d.code) && isAmbulanceLabel(d.label);
