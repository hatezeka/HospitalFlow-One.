import { useLocalSearchParams } from 'expo-router';

import { AmbulanceCrewScreen } from '@/features/ambulance/screens/CrewScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceCrewRoute() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();
  return <AmbulanceCrewScreen nav={useAmbulanceNav()} crewId={crewId} />;
}
