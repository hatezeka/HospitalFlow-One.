import { useLocalSearchParams } from 'expo-router';

import { RadReportScreen } from '@/features/radiology/screens/RadReportScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadReportScreenRoute() {
  const { orderId, itemId } = useLocalSearchParams<{ orderId?: string; itemId?: string }>();
  return <RadReportScreen nav={useRadiologyNav()} orderId={orderId} itemId={itemId} />;
}
