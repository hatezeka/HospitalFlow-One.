import { DispatchAmbulancesScreen } from '@/features/emergency-dispatch/screens/DispatchHomeScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchAmbulancesRoute() {
  return <DispatchAmbulancesScreen nav={useDispatchNav()} />;
}
