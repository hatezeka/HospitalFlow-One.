import { AppointmentBookScreen } from '@/features/appointments/screens/AppointmentScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentBookRoute() {
  return <AppointmentBookScreen nav={useAppointmentNav()} />;
}
