import { AmbulanceVehiclesScreen } from '@/features/ambulance/screens/FleetScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceVehiclesRoute() {
  return <AmbulanceVehiclesScreen nav={useAmbulanceNav()} />;
}
