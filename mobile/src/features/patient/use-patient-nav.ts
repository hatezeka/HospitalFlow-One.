/**
 * Route targets of the patient workspace (P16.04). Screens receive these as
 * callbacks so they stay independent of expo-router and testable.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import { canEnterWorkspace } from '@/navigation/workspace-catalog';
import { useReady } from '@/navigation/screens/WorkspaceScreens';

import type { PatientNav } from './screens/PatientShared';

const patientServices = { appointments: '/appointments', cleaning: '/cleaning', nutrition: '/nutrition' } as const;

/**
 * "Home" of a patient screen: the patient dashboard at `/patient` (patient-only
 * members are redirected there from `/`); without patient access, `/`.
 */
export function patientHomePath(permissions: Parameters<typeof canEnterWorkspace>[0]): '/' | '/patient' {
  return canEnterWorkspace(permissions, 'patient') ? '/patient' : '/';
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
      workspace: (id: keyof typeof patientServices) => router.push(patientServices[id]),
    }),
    [router, home],
  );
}
