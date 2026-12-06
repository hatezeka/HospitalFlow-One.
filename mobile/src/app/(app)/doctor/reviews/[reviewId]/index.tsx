import { useLocalSearchParams } from 'expo-router';

import { DoctorReviewScreen } from '@/features/doctor/screens/DoctorReviewScreens';
import { useDoctorNav } from '@/features/doctor/use-doctor-nav';

export default function DoctorReviewRoute() {
  const { reviewId } = useLocalSearchParams<{ reviewId: string }>();
  return <DoctorReviewScreen nav={useDoctorNav()} reviewId={reviewId} />;
}
