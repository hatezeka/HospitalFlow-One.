/**
 * Route targets of the Radiology workspace (P16.08-D). Screens receive these
 * as callbacks so they stay independent of expo-router and testable. Every
 * target carries only path segments (no query string).
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { RadiologyNav } from './screens/RadShared';

export function useRadiologyNav(): RadiologyNav {
  const router = useRouter();
  return useMemo(() => {
    const onOrder = (screen: string) => (orderId: string) => router.push({ pathname: `/radiology/orders/[orderId]/${screen}` as never, params: { orderId } });
    const onItem = (screen: string) => (orderId: string, itemId: string) => router.push({ pathname: `/radiology/orders/[orderId]/items/[itemId]/${screen}` as never, params: { orderId, itemId } });
    return {
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/radiology' as never),
      catalog: () => router.push('/radiology/catalog' as never),
      catalogAdmin: () => router.push('/radiology/catalog-admin' as never),
      create: () => router.push('/radiology/create' as never),
      revision: (revisionId: string) => router.push({ pathname: '/radiology/revisions/[revisionId]' as never, params: { revisionId } }),
      order: (orderId: string) => router.push({ pathname: '/radiology/orders/[orderId]' as never, params: { orderId } }),
      history: onOrder('history'),
      releases: onOrder('releases'),
      item: (orderId: string, itemId: string) => router.push({ pathname: '/radiology/orders/[orderId]/items/[itemId]' as never, params: { orderId, itemId } }),
      scheduleForm: onItem('schedule'),
      report: onItem('report'),
      schedule: (orderId: string, itemId: string, scheduleId: string) =>
        router.push({ pathname: '/radiology/orders/[orderId]/items/[itemId]/schedules/[scheduleId]' as never, params: { orderId, itemId, scheduleId } }),
    };
  }, [router]);
}
