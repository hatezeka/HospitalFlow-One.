import { AmbulanceHomeScreen } from '@/features/ambulance/screens/AmbulanceHomeScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceHomeRoute() {
  return <AmbulanceHomeScreen nav={useAmbulanceNav()} />;
}
