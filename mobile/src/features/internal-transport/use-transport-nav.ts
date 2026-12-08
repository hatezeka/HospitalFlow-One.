/**
 * Route targets of the Internal Transport workspace (P16.08-A). Screens
 * receive these as callbacks so they stay independent of expo-router and
 * testable. Every target carries only path segments (no query string).
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { TransportNav } from './screens/TransportShared';

export function useTransportNav(): TransportNav {
  const router = useRouter();
  return useMemo(() => {
    const sub = (screen: string) => (requestId: string) => router.push({ pathname: `/transport/requests/[requestId]/${screen}` as never, params: { requestId } });
    return {
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/transport' as never),
      requests: () => router.push('/transport/requests' as never),
      inbox: () => router.push('/transport/inbox' as never),
      create: () => router.push('/transport/create' as never),
      equipmentCatalog: () => router.push('/transport/equipment' as never),
      modes: () => router.push('/transport/modes' as never),
      request: (requestId: string) => router.push({ pathname: '/transport/requests/[requestId]' as never, params: { requestId } }),
      assignment: sub('assignment'),
      equipment: sub('equipment'),
      destination: sub('destination'),
      history: sub('history'),
    };
  }, [router]);
}
