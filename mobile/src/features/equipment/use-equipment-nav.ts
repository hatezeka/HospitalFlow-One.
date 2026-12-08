/**
 * Route targets of the Equipment and Maintenance workspace (P16.08-B).
 * Screens receive these as callbacks so they stay independent of
 * expo-router and testable. Every target carries only path segments (no
 * query string).
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { EquipmentNav } from './screens/EquipmentShared';

export function useEquipmentNav(): EquipmentNav {
  const router = useRouter();
  return useMemo(() => {
    const onAsset = (screen: string) => (assetId: string) => router.push({ pathname: `/equipment/assets/[assetId]/${screen}` as never, params: { assetId } });
    const onRequest = (screen: string) => (requestId: string) => router.push({ pathname: `/equipment/maintenance/[requestId]/${screen}` as never, params: { requestId } });
    return {
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/equipment' as never),
      assets: () => router.push('/equipment/assets' as never),
      register: () => router.push('/equipment/register' as never),
      catalog: () => router.push('/equipment/catalog' as never),
      maintenance: () => router.push('/equipment/maintenance' as never),
      asset: (assetId: string) => router.push({ pathname: '/equipment/assets/[assetId]' as never, params: { assetId } }),
      reservations: onAsset('reservations'),
      history: onAsset('history'),
      inspection: onAsset('inspection'),
      schedule: onAsset('schedule'),
      newMaintenance: onAsset('new-maintenance'),
      request: (requestId: string) => router.push({ pathname: '/equipment/maintenance/[requestId]' as never, params: { requestId } }),
      assignment: onRequest('assignment'),
      plans: onRequest('plans'),
      requestHistory: onRequest('history'),
    };
  }, [router]);
}
