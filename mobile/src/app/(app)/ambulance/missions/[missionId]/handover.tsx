import { useLocalSearchParams } from 'expo-router';

import { AmbulanceMissionHandoverScreen } from '@/features/ambulance/screens/MissionHandoverScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceMissionHandoverRoute() {
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  return <AmbulanceMissionHandoverScreen nav={useAmbulanceNav()} missionId={missionId} />;
}
