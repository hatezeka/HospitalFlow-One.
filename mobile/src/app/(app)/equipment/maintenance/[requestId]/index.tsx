import { useLocalSearchParams } from 'expo-router';

import { EquipmentRequestScreen } from '@/features/equipment/screens/EquipmentMaintenanceScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentRequestScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <EquipmentRequestScreen nav={useEquipmentNav()} requestId={requestId} />;
}
