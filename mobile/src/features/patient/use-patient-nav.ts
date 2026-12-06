/**
 * Route targets of the patient workspace (P16.04). Screens receive these as
 * callbacks so they stay independent of expo-router and testable.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import { canEnterWorkspace, visibleWorkspaces } from '@/navigation/workspace-catalog';
import { useReady } from '@/navigation/screens/WorkspaceScreens';

import type { PatientNav } from './screens/PatientShared';

/**
 * "Home" of a patient screen: the patient dashboard. For a member whose only
 * workspace is the patient one that dashboard is `/`; a member with other
 * workspaces returns to `/patient`; without patient access, to `/`.
 */
export function patientHomePath(permissions: Parameters<typeof visibleWorkspaces>[0]): '/' | '/patient' {
  if (!canEnterWorkspace(permissions, 'patient')) return '/';
  return visibleWorkspaces(permissions).length === 1 ? '/' : '/patient';
}

export function usePatientNav(): PatientNav {
  const router = useRouter();
  const permissions = useReady()?.permissions ?? null;
  const home = patientHomePath(permissions);
  return useMemo(
    () => ({
      home: () => router.replace(home),
      account: () => router.push('/account'),
      profile: () => router.push('/patient/profile'),
      assistance: () => router.push('/patient/assistance'),
      requests: () => router.push('/patient/requests'),
      request: (requestId: string) => router.push({ pathname: '/patient/requests/[requestId]', params: { requestId } }),
      history: () => router.push('/patient/history'),
      encounter: (encounterId: string) => router.push({ pathname: '/patient/encounter/[encounterId]', params: { encounterId } }),
    }),
    [router, home],
  );
}
