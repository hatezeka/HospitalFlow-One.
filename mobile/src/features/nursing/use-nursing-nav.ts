/**
 * Route targets of the Nurse workspace (P16.05). Screens receive these as
 * callbacks so they stay independent of expo-router and testable.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { NursingNav } from './screens/NursingShared';

export function useNursingNav(): NursingNav {
  const router = useRouter();
  return useMemo(
    () => ({
      home: () => router.replace('/nursing'),
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      tasks: () => router.push('/nursing/tasks'),
      task: (taskId: string) => router.push({ pathname: '/nursing/tasks/[taskId]', params: { taskId } }),
      patients: () => router.push('/nursing/patients'),
      patient: (patientId: string, recordCode: string) => router.push({ pathname: '/nursing/patients/[patientId]', params: { patientId, recordCode } }),
      review: (reviewId: string) => router.push({ pathname: '/nursing/reviews/[reviewId]', params: { reviewId } }),
      history: () => router.push('/nursing/history'),
      cleaningRequest: (encounterId: string) => router.push({ pathname: '/cleaning/request', params: { encounterId } }),
    }),
    [router],
  );
}
