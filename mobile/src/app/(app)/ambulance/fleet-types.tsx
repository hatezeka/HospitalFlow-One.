import { AmbulanceFleetTypesScreen } from '@/features/ambulance/screens/FleetScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceFleetTypesRoute() {
  return <AmbulanceFleetTypesScreen nav={useAmbulanceNav()} />;
}
