import { useLocalSearchParams } from 'expo-router';

import { RadScheduleScreen } from '@/features/radiology/screens/RadScheduleScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadScheduleScreenRoute() {
  const { orderId, itemId, scheduleId } = useLocalSearchParams<{ orderId?: string; itemId?: string; scheduleId?: string }>();
  return <RadScheduleScreen nav={useRadiologyNav()} orderId={orderId} itemId={itemId} scheduleId={scheduleId} />;
}
