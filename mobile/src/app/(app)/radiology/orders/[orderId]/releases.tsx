import { useLocalSearchParams } from 'expo-router';

import { RadReleasesScreen } from '@/features/radiology/screens/RadOrderScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadReleasesScreenRoute() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <RadReleasesScreen nav={useRadiologyNav()} orderId={orderId} />;
}
