/**
 * Route targets of the Doctor workspace (P16.05). Screens receive these as
 * callbacks so they stay independent of expo-router and testable.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { DoctorNav } from './screens/DoctorShared';

export function useDoctorNav(): DoctorNav {
  const router = useRouter();
  return useMemo(
    () => ({
      home: () => router.replace('/doctor'),
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      inbox: () => router.push('/doctor/reviews'),
      history: () => router.push('/doctor/reviews/history'),
      review: (reviewId: string) => router.push({ pathname: '/doctor/reviews/[reviewId]', params: { reviewId } }),
      responses: (reviewId: string) => router.push({ pathname: '/doctor/reviews/[reviewId]/responses', params: { reviewId } }),
      patients: () => router.push('/doctor/patients'),
      patient: (patientId: string, recordCode: string) => router.push({ pathname: '/doctor/patients/[patientId]', params: { patientId, recordCode } }),
    }),
    [router],
  );
}
