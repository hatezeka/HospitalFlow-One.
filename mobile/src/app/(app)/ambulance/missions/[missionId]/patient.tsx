import { useLocalSearchParams } from 'expo-router';

import { AmbulanceMissionPatientScreen } from '@/features/ambulance/screens/MissionPatientScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceMissionPatientRoute() {
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  return <AmbulanceMissionPatientScreen nav={useAmbulanceNav()} missionId={missionId} />;
}
