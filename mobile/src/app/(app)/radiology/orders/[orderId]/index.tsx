import { useLocalSearchParams } from 'expo-router';

import { RadOrderScreen } from '@/features/radiology/screens/RadOrderScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadOrderScreenRoute() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <RadOrderScreen nav={useRadiologyNav()} orderId={orderId} />;
}
