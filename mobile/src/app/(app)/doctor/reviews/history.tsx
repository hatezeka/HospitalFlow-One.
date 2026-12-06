import { DoctorHistoryScreen } from '@/features/doctor/screens/DoctorReviewScreens';
import { useDoctorNav } from '@/features/doctor/use-doctor-nav';

export default function DoctorHistoryRoute() {
  return <DoctorHistoryScreen nav={useDoctorNav()} />;
}
