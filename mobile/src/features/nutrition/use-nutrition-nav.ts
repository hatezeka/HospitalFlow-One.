/**
 * Route targets of the Nutrition workspace (P16.08-F). Screens receive these
 * as callbacks so they stay independent of expo-router and testable. Every
 * target carries only path segments (no query string).
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { NutritionNav } from './screens/NuShared';

export function useNutritionNav(): NutritionNav {
  const router = useRouter();
  return useMemo(
    () => ({
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/nutrition' as never),
      create: () => router.push('/nutrition/create' as never),
      context: () => router.push('/nutrition/context' as never),
      catalog: () => router.push('/nutrition/catalog' as never),
      catalogAdmin: () => router.push('/nutrition/catalog-admin' as never),
      menu: () => router.push('/nutrition/menu' as never),
      meal: (mealRevisionId: string) => router.push({ pathname: '/nutrition/meals/[mealRevisionId]' as never, params: { mealRevisionId } }),
      request: (requestId: string) => router.push({ pathname: '/nutrition/requests/[requestId]' as never, params: { requestId } }),
      work: (requestId: string) => router.push({ pathname: '/nutrition/requests/[requestId]/work' as never, params: { requestId } }),
      history: (requestId: string) => router.push({ pathname: '/nutrition/requests/[requestId]/history' as never, params: { requestId } }),
    }),
    [router],
  );
}
