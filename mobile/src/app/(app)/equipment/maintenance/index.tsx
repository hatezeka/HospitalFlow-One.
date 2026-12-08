import { EquipmentMaintenanceListScreen } from '@/features/equipment/screens/EquipmentHomeScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentMaintenanceListScreenRoute() {
  return <EquipmentMaintenanceListScreen nav={useEquipmentNav()} />;
}
