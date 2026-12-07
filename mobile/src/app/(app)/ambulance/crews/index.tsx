import { AmbulanceCrewsScreen } from '@/features/ambulance/screens/CrewScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceCrewsRoute() {
  return <AmbulanceCrewsScreen nav={useAmbulanceNav()} />;
}
