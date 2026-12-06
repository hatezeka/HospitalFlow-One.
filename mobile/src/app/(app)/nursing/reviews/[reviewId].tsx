import { useLocalSearchParams } from 'expo-router';

import { NursingReviewScreen } from '@/features/nursing/screens/NursingReviewScreen';
import { useNursingNav } from '@/features/nursing/use-nursing-nav';

export default function NursingReviewRoute() {
  const { reviewId } = useLocalSearchParams<{ reviewId: string }>();
  return <NursingReviewScreen nav={useNursingNav()} reviewId={reviewId} />;
}
