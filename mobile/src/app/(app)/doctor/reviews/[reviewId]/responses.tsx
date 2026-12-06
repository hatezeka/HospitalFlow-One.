import { useLocalSearchParams } from 'expo-router';

import { DoctorResponsesScreen } from '@/features/doctor/screens/DoctorReviewScreens';
import { useDoctorNav } from '@/features/doctor/use-doctor-nav';

export default function DoctorResponsesRoute() {
  const { reviewId } = useLocalSearchParams<{ reviewId: string }>();
  return <DoctorResponsesScreen nav={useDoctorNav()} reviewId={reviewId} />;
}
