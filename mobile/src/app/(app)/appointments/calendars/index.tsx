import { AppointmentCalendarsScreen } from '@/features/appointments/screens/AppointmentCalendarScreens';
import { useAppointmentNav } from '@/features/appointments/use-appointment-nav';

export default function AppointmentCalendarsRoute() {
  return <AppointmentCalendarsScreen nav={useAppointmentNav()} />;
}
