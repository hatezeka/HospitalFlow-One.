import { useLocalSearchParams } from 'expo-router';

import { EquipmentAssignmentScreen } from '@/features/equipment/screens/EquipmentMaintenanceScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentAssignmentScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <EquipmentAssignmentScreen nav={useEquipmentNav()} requestId={requestId} />;
}
