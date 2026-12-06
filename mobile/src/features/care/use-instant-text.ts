/**
 * Presentation of authoritative instants for patient and professional screens
 * (P16.05, MOB-CARE-18).
 *
 *  - With a hospital time zone from the published contract: the instant is
 *    shown in that zone.
 *  - Without one (P07 publishes no hospital time zone): the instant is shown
 *    in UTC AND labelled "UTC". The device time zone is never substituted for
 *    the missing hospital zone.
 * Instants (UTC timestamps) are kept distinct from local dates and local
 * times, which are formatted elsewhere without any zone conversion.
 */
import { useCallback } from 'react';

import { formatInstantInZone, type Instant } from '@/design-system/components/forms/date-time-values';
import { useI18n } from '@/localization/LocalizationProvider';
import { useSession } from '@/session/SessionProvider';

export function useInstantText() {
  const { t, locale } = useI18n();
  const state = useSession();
  const zone = state.status === 'ready' && state.timezone.status === 'available' ? state.timezone.iana : null;
  return useCallback(
    (at: Instant) => {
      const inHospital = zone ? formatInstantInZone(at, locale, zone) : null;
      if (inHospital) return inHospital;
      return t('time.utc', { time: formatInstantInZone(at, locale, 'UTC') ?? at });
    },
    [locale, t, zone],
  );
}
