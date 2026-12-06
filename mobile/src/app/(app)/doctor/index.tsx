import { DoctorHomeScreen } from '@/features/doctor/screens/DoctorHomeScreen';
import { useDoctorNav } from '@/features/doctor/use-doctor-nav';

export default function DoctorHomeRoute() {
  return <DoctorHomeScreen nav={useDoctorNav()} />;
}
