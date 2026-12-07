import { AmbulanceMeScreen } from '@/features/ambulance/screens/AmbulanceHomeScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceMeRoute() {
  return <AmbulanceMeScreen nav={useAmbulanceNav()} />;
}
