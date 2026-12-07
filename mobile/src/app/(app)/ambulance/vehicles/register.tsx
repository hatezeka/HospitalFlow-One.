import { AmbulanceRegisterVehicleScreen } from '@/features/ambulance/screens/FleetScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceRegisterVehicleRoute() {
  return <AmbulanceRegisterVehicleScreen nav={useAmbulanceNav()} />;
}
