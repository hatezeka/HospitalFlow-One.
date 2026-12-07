/**
 * Route targets of the Emergency Dispatch workspace (P16.07-C). Screens
 * receive these as callbacks so they stay independent of expo-router and
 * testable. Every target carries only path segments (no query string), so a
 * deep link can be checked without a perspective parameter.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { DispatchNav } from './screens/DispatchShared';

export function useDispatchNav(): DispatchNav {
  const router = useRouter();
  return useMemo(
    () => ({
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/dispatch'),
      cases: () => router.push('/dispatch/cases'),
      registerCase: () => router.push('/dispatch/cases/register'),
      ambulances: () => router.push('/dispatch/ambulances'),
      caseDetail: (caseId: string) => router.push({ pathname: '/dispatch/cases/[caseId]', params: { caseId } }),
      locations: (caseId: string) => router.push({ pathname: '/dispatch/cases/[caseId]/locations', params: { caseId } }),
      history: (caseId: string) => router.push({ pathname: '/dispatch/cases/[caseId]/history', params: { caseId } }),
      mission: (caseId: string, missionId: string) => router.push({ pathname: '/dispatch/cases/[caseId]/missions/[missionId]', params: { caseId, missionId } }),
      sharing: (caseId: string, missionId: string) => router.push({ pathname: '/dispatch/cases/[caseId]/missions/[missionId]/sharing', params: { caseId, missionId } }),
      messages: (caseId: string, missionId: string) => router.push({ pathname: '/dispatch/cases/[caseId]/missions/[missionId]/messages', params: { caseId, missionId } }),
    }),
    [router],
  );
}
