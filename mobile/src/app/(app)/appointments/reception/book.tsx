import { useLocalSearchParams } from 'expo-router';

import { AppointmentAssistedBookScreen } from '@/features/appointments/screens/AppointmentScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentAssistedBookRoute() {
  const { departmentId } = useLocalSearchParams<{ departmentId?: string }>();
  return <AppointmentAssistedBookScreen nav={useAppointmentNav()} departmentId={departmentId} />;
}
