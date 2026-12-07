import { useLocalSearchParams } from 'expo-router';

import { AmbulanceMissionLocationScreen } from '@/features/ambulance/screens/MissionLocationScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceMissionLocationRoute() {
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  return <AmbulanceMissionLocationScreen nav={useAmbulanceNav()} missionId={missionId} />;
}
