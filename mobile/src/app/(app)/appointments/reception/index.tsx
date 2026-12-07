import { AppointmentReceptionScreen } from '@/features/appointments/screens/AppointmentScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentReceptionRoute() {
  return <AppointmentReceptionScreen nav={useAppointmentNav()} />;
}
