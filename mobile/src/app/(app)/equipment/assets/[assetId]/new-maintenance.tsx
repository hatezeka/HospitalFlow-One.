import { useLocalSearchParams } from 'expo-router';

import { EquipmentNewMaintenanceScreen } from '@/features/equipment/screens/EquipmentAssetScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentNewMaintenanceScreenRoute() {
  const { assetId } = useLocalSearchParams<{ assetId?: string }>();
  return <EquipmentNewMaintenanceScreen nav={useEquipmentNav()} assetId={assetId} />;
}
