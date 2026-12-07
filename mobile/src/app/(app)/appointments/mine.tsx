import { AppointmentMineScreen } from '@/features/appointments/screens/AppointmentScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentMineRoute() {
  return <AppointmentMineScreen nav={useAppointmentNav()} />;
}
