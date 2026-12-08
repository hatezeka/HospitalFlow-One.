import { useLocalSearchParams } from 'expo-router';

import { EquipmentScheduleScreen } from '@/features/equipment/screens/EquipmentAssetScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentScheduleScreenRoute() {
  const { assetId } = useLocalSearchParams<{ assetId?: string }>();
  return <EquipmentScheduleScreen nav={useEquipmentNav()} assetId={assetId} />;
}
