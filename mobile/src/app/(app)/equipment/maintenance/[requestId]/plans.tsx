import { useLocalSearchParams } from 'expo-router';

import { EquipmentPlansScreen } from '@/features/equipment/screens/EquipmentMaintenanceScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentPlansScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <EquipmentPlansScreen nav={useEquipmentNav()} requestId={requestId} />;
}
