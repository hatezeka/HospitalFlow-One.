/**
 * Route targets of the Appointment workspace (P16.06). Screens receive these
 * as callbacks so they stay independent of expo-router and testable.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { AppointmentNav } from './screens/AppointmentShared';

export function useAppointmentNav(): AppointmentNav {
  const router = useRouter();
  return useMemo(
    () => ({
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/appointments'),
      book: () => router.push('/appointments/book'),
      mine: () => router.push('/appointments/mine'),
      reception: () => router.push('/appointments/reception'),
      receptionBook: (departmentId: string) => router.push({ pathname: '/appointments/reception/book', params: { departmentId } }),
      doctorVisits: () => router.push('/appointments/doctor'),
      calendars: () => router.push('/appointments/calendars'),
      calendar: (providerId: string, departmentId: string) => router.push({ pathname: '/appointments/calendars/[providerId]/[departmentId]', params: { providerId, departmentId } }),
      detail: (appointmentId, perspective, departmentId) =>
        router.push({ pathname: '/appointments/[appointmentId]', params: { appointmentId, perspective, ...(departmentId ? { departmentId } : {}) } }),
    }),
    [router],
  );
}
