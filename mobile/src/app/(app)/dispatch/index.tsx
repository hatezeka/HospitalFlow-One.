import { DispatchHomeScreen } from '@/features/emergency-dispatch/screens/DispatchHomeScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchHomeRoute() {
  return <DispatchHomeScreen nav={useDispatchNav()} />;
}
