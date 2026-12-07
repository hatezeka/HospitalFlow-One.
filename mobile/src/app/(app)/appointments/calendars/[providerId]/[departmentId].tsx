import { useLocalSearchParams } from 'expo-router';

import { AppointmentCalendarScreen } from '@/features/appointments/screens/AppointmentCalendarScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentCalendarRoute() {
  const { providerId, departmentId } = useLocalSearchParams<{ providerId: string; departmentId: string }>();
  return <AppointmentCalendarScreen nav={useAppointmentNav()} providerId={providerId} departmentId={departmentId} />;
}
