import { DoctorInboxScreen } from '@/features/doctor/screens/DoctorReviewScreens';
import { useDoctorNav } from '@/features/doctor/use-doctor-nav';

export default function DoctorInboxRoute() {
  return <DoctorInboxScreen nav={useDoctorNav()} />;
}
