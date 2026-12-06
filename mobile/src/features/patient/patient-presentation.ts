/**
 * Patient-facing presentation of contract values (P16.04, MOB-PAT-06/07/08/11/17).
 *
 *  - Only published enum values get a label; anything else is "unknown"
 *    (neutral tone, never success).
 *  - Identifiers are never dressed up as names: the contract has no room,
 *    bed, department, hospital or staff names, so the UI shows a short,
 *    clearly-labelled reference instead.
 *  - Times are shown in the hospital zone when the contract supplies one;
 *    today it does not, so the device zone is used AND named on screen.
 */
import { useCallback } from 'react';

import type { PresentedStatus } from '@/design-system/components/display/Display';
import { formatInstant, type Instant } from '@/design-system/components/forms/date-time-values';
import { useI18n } from '@/localization/LocalizationProvider';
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
import { useSession } from '@/session/SessionProvider';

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
 * Formats authoritative instants. Uses the hospital time zone only when the
 * published contract supplies it; otherwise the device zone, labelled.
 */
export function usePatientTime() {
  const { t, locale } = useI18n();
  const state = useSession();
  const zone = state.status === 'ready' && state.timezone.status === 'available' ? state.timezone.iana : undefined;
  return useCallback(
    (at: Instant) => {
      const text = formatInstant(at, locale, { timeZone: zone });
      return zone ? text : t('patient.time.deviceZone', { time: text });
    },
    [locale, t, zone],
  );
}
