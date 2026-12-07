import { AmbulanceCreateMissionScreen } from '@/features/ambulance/screens/MissionScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceCreateMissionRoute() {
  return <AmbulanceCreateMissionScreen nav={useAmbulanceNav()} />;
}
