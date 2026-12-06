/**
 * Patient-facing presentation of contract values (P16.04, MOB-PAT-06/07/08/11/17).
 *
 *  - Only published enum values get a label; anything else is "unknown"
 *    (neutral tone, never success).
 *  - Identifiers are never dressed up as names: the contract has no room,
 *    bed, department, hospital or staff names, so the UI shows a short,
 *    clearly-labelled reference instead.
 *  - Times: see `useInstantText` (hospital zone, otherwise labelled UTC).
 */
import type { PresentedStatus } from '@/design-system/components/display/Display';
import { useInstantText } from '@/features/care/use-instant-text';
import type { TranslationKey } from '@/localization/translator';
import {
  CARE_TEAM_DUTIES,
  CARE_TEAM_DUTY_LABEL,
  ENCOUNTER_STATUSES,
  ENCOUNTER_STATUS_PRESENTATION,
  ENCOUNTER_TYPES,
  ENCOUNTER_TYPE_LABEL,
  isOneOf,
  REQUEST_STATUS_PRESENTATION,
  WORKFLOW_REQUEST_STATUSES,
} from '@/services/api/lifecycle-values';

type T = (key: TranslationKey, values?: Record<string, string | number>) => string;

const UNKNOWN: PresentedStatus = { label: '', tone: 'neutral' };

export function encounterStatus(t: T, status: string): PresentedStatus {
  if (!isOneOf(ENCOUNTER_STATUSES, status)) return { ...UNKNOWN, label: t('patient.value.unknownStatus') };
  const p = ENCOUNTER_STATUS_PRESENTATION[status];
  return { label: t(p.labelKey), tone: p.tone };
}

export function requestStatus(t: T, status: string): PresentedStatus {
  if (!isOneOf(WORKFLOW_REQUEST_STATUSES, status)) return { ...UNKNOWN, label: t('patient.value.unknownStatus') };
  const p = REQUEST_STATUS_PRESENTATION[status];
  return { label: t(p.labelKey), tone: p.tone };
}

export function encounterType(t: T, type: string): string {
  return isOneOf(ENCOUNTER_TYPES, type) ? t(ENCOUNTER_TYPE_LABEL[type]) : t('patient.value.unknownType');
}

export function careTeamDuty(t: T, duty: string): string {
  return isOneOf(CARE_TEAM_DUTIES, duty) ? t(CARE_TEAM_DUTY_LABEL[duty]) : t('patient.value.unknownDuty');
}

/** Short, upper-case reference from an identifier. Never presented as a name. */
export function shortRef(id: string): string {
  return id.slice(-8).toUpperCase();
}

/**
 * Formats authoritative instants: hospital zone when the contract supplies it,
 * otherwise UTC labelled as such (P16.05 correction: the device zone is no
 * longer substituted for a missing hospital zone).
 */
export const usePatientTime = useInstantText;
