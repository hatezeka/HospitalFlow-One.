/**
 * Route targets of the Emergency Team workspace (P16.07-D). Screens receive
 * these as callbacks so they stay independent of expo-router and testable.
 * Every target carries only path segments (no query string).
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { TeamNav } from './screens/TeamShared';

export function useTeamNav(): TeamNav {
  const router = useRouter();
  return useMemo(() => {
    const sub = (screen: string) => (incomingId: string) => router.push({ pathname: `/emergency-team/cases/[incomingId]/${screen}` as never, params: { incomingId } });
    return {
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/emergency-team'),
      cases: () => router.push('/emergency-team/cases'),
      handovers: () => router.push('/emergency-team/handovers'),
      personnel: () => router.push('/emergency-team/personnel'),
      configuration: () => router.push('/emergency-team/configuration'),
      incoming: (incomingId: string) => router.push({ pathname: '/emergency-team/cases/[incomingId]', params: { incomingId } }),
      alerts: sub('alerts'),
      tracking: sub('tracking'),
      team: sub('team'),
      room: sub('room'),
      preparations: sub('preparations'),
      specialists: sub('specialists'),
      handover: sub('handover'),
      history: sub('history'),
      messages: sub('messages'),
    };
  }, [router]);
}
