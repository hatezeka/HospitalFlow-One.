import { useLocalSearchParams } from 'expo-router';

import { EquipmentRequestHistoryScreen } from '@/features/equipment/screens/EquipmentMaintenanceScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentRequestHistoryScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <EquipmentRequestHistoryScreen nav={useEquipmentNav()} requestId={requestId} />;
}
