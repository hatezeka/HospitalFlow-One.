import { useLocalSearchParams } from 'expo-router';

import { AmbulanceVehicleScreen } from '@/features/ambulance/screens/FleetScreens';
import { useAmbulanceNav } from '@/features/ambulance/use-ambulance-nav';

export default function AmbulanceVehicleRoute() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId?: string }>();
  return <AmbulanceVehicleScreen nav={useAmbulanceNav()} vehicleId={vehicleId} />;
}
