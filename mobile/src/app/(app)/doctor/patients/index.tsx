import { DoctorPatientsScreen } from '@/features/doctor/screens/DoctorPatientScreens';
import { useDoctorNav } from '@/features/doctor/use-doctor-nav';

export default function DoctorPatientsRoute() {
  return <DoctorPatientsScreen nav={useDoctorNav()} />;
}
