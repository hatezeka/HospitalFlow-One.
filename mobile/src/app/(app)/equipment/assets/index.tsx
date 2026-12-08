import { EquipmentAssetsScreen } from '@/features/equipment/screens/EquipmentHomeScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentAssetsScreenRoute() {
  return <EquipmentAssetsScreen nav={useEquipmentNav()} />;
}
