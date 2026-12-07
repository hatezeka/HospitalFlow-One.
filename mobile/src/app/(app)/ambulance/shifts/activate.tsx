import { AmbulanceActivateShiftScreen } from '@/features/ambulance/screens/ShiftScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceActivateShiftRoute() {
  return <AmbulanceActivateShiftScreen nav={useAmbulanceNav()} />;
}
