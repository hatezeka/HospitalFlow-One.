import { useLocalSearchParams } from 'expo-router';

import { RadScheduleFormScreen } from '@/features/radiology/screens/RadItemScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadScheduleFormScreenRoute() {
  const { orderId, itemId } = useLocalSearchParams<{ orderId?: string; itemId?: string }>();
  return <RadScheduleFormScreen nav={useRadiologyNav()} orderId={orderId} itemId={itemId} />;
}
