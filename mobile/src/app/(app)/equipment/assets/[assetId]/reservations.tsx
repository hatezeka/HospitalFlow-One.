import { useLocalSearchParams } from 'expo-router';

import { EquipmentReservationsScreen } from '@/features/equipment/screens/EquipmentAssetScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentReservationsScreenRoute() {
  const { assetId } = useLocalSearchParams<{ assetId?: string }>();
  return <EquipmentReservationsScreen nav={useEquipmentNav()} assetId={assetId} />;
}
