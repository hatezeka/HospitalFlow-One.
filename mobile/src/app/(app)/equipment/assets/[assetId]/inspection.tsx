import { useLocalSearchParams } from 'expo-router';

import { EquipmentInspectionScreen } from '@/features/equipment/screens/EquipmentAssetScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentInspectionScreenRoute() {
  const { assetId } = useLocalSearchParams<{ assetId?: string }>();
  return <EquipmentInspectionScreen nav={useEquipmentNav()} assetId={assetId} />;
}
