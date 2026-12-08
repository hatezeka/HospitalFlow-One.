import { EquipmentCatalogScreen } from '@/features/equipment/screens/EquipmentHomeScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentCatalogScreenRoute() {
  return <EquipmentCatalogScreen nav={useEquipmentNav()} />;
}
