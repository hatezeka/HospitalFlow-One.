/**
 * Route targets of the Laboratory workspace (P16.08-C). Screens receive these
 * as callbacks so they stay independent of expo-router and testable. Every
 * target carries only path segments (no query string).
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { LaboratoryNav } from './screens/LabShared';

export function useLaboratoryNav(): LaboratoryNav {
  const router = useRouter();
  return useMemo(() => {
    const onOrder = (screen: string) => (orderId: string) => router.push({ pathname: `/laboratory/orders/[orderId]/${screen}` as never, params: { orderId } });
    const onItem = (screen: string) => (orderId: string, itemId: string) => router.push({ pathname: `/laboratory/orders/[orderId]/items/[itemId]/${screen}` as never, params: { orderId, itemId } });
    return {
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/laboratory' as never),
      catalog: () => router.push('/laboratory/catalog' as never),
      create: () => router.push('/laboratory/create' as never),
      order: (orderId: string) => router.push({ pathname: '/laboratory/orders/[orderId]' as never, params: { orderId } }),
      history: onOrder('history'),
      releases: onOrder('releases'),
      registerSpecimen: onOrder('register-specimen'),
      specimen: (orderId: string, specimenId: string) => router.push({ pathname: '/laboratory/orders/[orderId]/specimens/[specimenId]' as never, params: { orderId, specimenId } }),
      item: (orderId: string, itemId: string) => router.push({ pathname: '/laboratory/orders/[orderId]/items/[itemId]' as never, params: { orderId, itemId } }),
      processing: onItem('processing'),
      results: onItem('results'),
    };
  }, [router]);
}
