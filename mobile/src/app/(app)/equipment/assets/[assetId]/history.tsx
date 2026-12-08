import { useLocalSearchParams } from 'expo-router';

import { EquipmentHistoryScreen } from '@/features/equipment/screens/EquipmentAssetScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentHistoryScreenRoute() {
  const { assetId } = useLocalSearchParams<{ assetId?: string }>();
  return <EquipmentHistoryScreen nav={useEquipmentNav()} assetId={assetId} />;
}
