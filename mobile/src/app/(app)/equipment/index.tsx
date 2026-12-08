import { EquipmentHomeScreen } from '@/features/equipment/screens/EquipmentHomeScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentHomeScreenRoute() {
  return <EquipmentHomeScreen nav={useEquipmentNav()} />;
}
