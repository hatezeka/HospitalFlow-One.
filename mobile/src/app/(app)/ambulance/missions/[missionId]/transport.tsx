import { useLocalSearchParams } from 'expo-router';

import { AmbulanceMissionTransportScreen } from '@/features/ambulance/screens/MissionTransportScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceMissionTransportRoute() {
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  return <AmbulanceMissionTransportScreen nav={useAmbulanceNav()} missionId={missionId} />;
}
