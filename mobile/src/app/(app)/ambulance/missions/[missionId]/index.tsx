import { useLocalSearchParams } from 'expo-router';

import { AmbulanceMissionScreen } from '@/features/ambulance/screens/MissionScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceMissionRoute() {
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  return <AmbulanceMissionScreen nav={useAmbulanceNav()} missionId={missionId} />;
}
