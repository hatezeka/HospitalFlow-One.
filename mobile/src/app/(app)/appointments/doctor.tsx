import { AppointmentDoctorVisitsScreen } from '@/features/appointments/screens/AppointmentScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentDoctorVisitsRoute() {
  return <AppointmentDoctorVisitsScreen nav={useAppointmentNav()} />;
}
