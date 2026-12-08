import { useLocalSearchParams } from 'expo-router';

import { EquipmentAssetScreen } from '@/features/equipment/screens/EquipmentAssetScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentAssetScreenRoute() {
  const { assetId } = useLocalSearchParams<{ assetId?: string }>();
  return <EquipmentAssetScreen nav={useEquipmentNav()} assetId={assetId} />;
}
