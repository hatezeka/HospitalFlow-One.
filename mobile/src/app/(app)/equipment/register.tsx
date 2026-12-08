import { EquipmentRegisterScreen } from '@/features/equipment/screens/EquipmentHomeScreens';
import { useEquipmentNav } from '@/features/equipment/use-equipment-nav';

export default function EquipmentRegisterScreenRoute() {
  return <EquipmentRegisterScreen nav={useEquipmentNav()} />;
}
