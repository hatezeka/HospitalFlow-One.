import { AmbulanceMissionsScreen } from '@/features/ambulance/screens/MissionScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceMissionsRoute() {
  return <AmbulanceMissionsScreen nav={useAmbulanceNav()} />;
}
