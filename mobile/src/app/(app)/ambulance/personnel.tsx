import { AmbulancePersonnelScreen } from '@/features/ambulance/screens/CrewScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulancePersonnelRoute() {
  return <AmbulancePersonnelScreen nav={useAmbulanceNav()} />;
}
