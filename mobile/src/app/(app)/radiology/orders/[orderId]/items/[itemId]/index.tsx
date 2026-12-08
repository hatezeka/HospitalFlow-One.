import { useLocalSearchParams } from 'expo-router';

import { RadItemScreen } from '@/features/radiology/screens/RadItemScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadItemScreenRoute() {
  const { orderId, itemId } = useLocalSearchParams<{ orderId?: string; itemId?: string }>();
  return <RadItemScreen nav={useRadiologyNav()} orderId={orderId} itemId={itemId} />;
}
