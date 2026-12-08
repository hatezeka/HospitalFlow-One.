/**
 * Route targets of the Pharmacy workspace (P16.08-E). Screens receive these
 * as callbacks so they stay independent of expo-router and testable. Every
 * target carries only path segments (no query string).
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { PharmacyNav } from './screens/PhShared';

export function usePharmacyNav(): PharmacyNav {
  const router = useRouter();
  return useMemo(() => {
    const onItem = (screen: string) => (requestId: string, itemId: string) =>
      router.push({ pathname: `/pharmacy/requests/[requestId]/items/[itemId]${screen}` as never, params: { requestId, itemId } });
    return {
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/pharmacy' as never),
      catalog: () => router.push('/pharmacy/catalog' as never),
      catalogAdmin: () => router.push('/pharmacy/catalog-admin' as never),
      create: () => router.push('/pharmacy/create' as never),
      stock: () => router.push('/pharmacy/stock' as never),
      revision: (revisionId: string) => router.push({ pathname: '/pharmacy/revisions/[revisionId]' as never, params: { revisionId } }),
      location: (locationId: string) => router.push({ pathname: '/pharmacy/locations/[locationId]' as never, params: { locationId } }),
      lot: (locationId: string, batchId: string) => router.push({ pathname: '/pharmacy/locations/[locationId]/lots/[batchId]' as never, params: { locationId, batchId } }),
      request: (requestId: string) => router.push({ pathname: '/pharmacy/requests/[requestId]' as never, params: { requestId } }),
      history: (requestId: string) => router.push({ pathname: '/pharmacy/requests/[requestId]/history' as never, params: { requestId } }),
      item: onItem(''),
      preparation: onItem('/preparation'),
      handover: (requestId: string, handoverId: string) => router.push({ pathname: '/pharmacy/requests/[requestId]/handovers/[handoverId]' as never, params: { requestId, handoverId } }),
    };
  }, [router]);
}
