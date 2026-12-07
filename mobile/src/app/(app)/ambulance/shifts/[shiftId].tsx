import { useLocalSearchParams } from 'expo-router';

import { AmbulanceShiftScreen } from '@/features/ambulance/screens/ShiftScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceShiftRoute() {
  const { shiftId } = useLocalSearchParams<{ shiftId?: string }>();
  return <AmbulanceShiftScreen nav={useAmbulanceNav()} shiftId={shiftId} />;
}
