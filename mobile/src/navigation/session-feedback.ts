import { useEffect, useRef } from 'react';

import { useToast } from '@/design-system/components/feedback/Toast';
import { useI18n } from '@/localization/LocalizationProvider';
import type { SessionState } from '@/session/session-controller';

import { hospitalLabel } from './hospital-label';

/**
 * Transient confirmations of session transitions through the global
 * ToastProvider (MOB-NAV-14): a completed hospital switch and a user-initiated
 * sign-out. Expiry, inactivity and revocation are explained by persistent
 * banners on the destination screen instead, because they need attention.
 */
export function useSessionFeedback(state: SessionState) {
  const toast = useToast();
  const { t } = useI18n();
  const lastContext = useRef<string | null>(null);
  const lastStatus = useRef<SessionState['status']>(state.status);

  useEffect(() => {
    if (state.status === 'ready' && state.contextKey !== lastContext.current) {
      const membership = state.memberships.find((m) => m.hospitalId === state.hospitalId);
      if (lastContext.current !== null && membership) {
        toast.show({ tone: 'info', message: t('session.toast.hospitalReady', { hospital: hospitalLabel(t, membership) }) });
      }
      lastContext.current = state.contextKey;
    }
    if (state.status === 'signedOut') {
      if (lastStatus.current !== 'signedOut' && state.reason === 'signedOut') {
        toast.show({ tone: 'success', message: t('session.toast.signedOut') });
      }
      lastContext.current = null;
    }
    lastStatus.current = state.status;
  }, [state, t, toast]);
}
