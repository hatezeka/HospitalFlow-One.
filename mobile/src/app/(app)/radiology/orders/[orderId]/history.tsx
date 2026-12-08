import { useLocalSearchParams } from 'expo-router';

import { RadHistoryScreen } from '@/features/radiology/screens/RadOrderScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadHistoryScreenRoute() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <RadHistoryScreen nav={useRadiologyNav()} orderId={orderId} />;
}
