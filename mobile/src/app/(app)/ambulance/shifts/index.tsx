import { AmbulanceShiftsScreen } from '@/features/ambulance/screens/ShiftScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceShiftsRoute() {
  return <AmbulanceShiftsScreen nav={useAmbulanceNav()} />;
}
