import { useLocalSearchParams } from 'expo-router';

import { AppointmentDetailScreen } from '@/features/appointments/screens/AppointmentScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentDetailRoute() {
  const { appointmentId, perspective, departmentId } = useLocalSearchParams<{ appointmentId: string; perspective?: string; departmentId?: string }>();
  return <AppointmentDetailScreen nav={useAppointmentNav()} appointmentId={appointmentId} perspective={perspective} departmentId={departmentId} />;
}
