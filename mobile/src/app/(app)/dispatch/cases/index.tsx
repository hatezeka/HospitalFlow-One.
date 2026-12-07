import { DispatchCasesScreen } from '@/features/emergency-dispatch/screens/CaseScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchCasesRoute() {
  return <DispatchCasesScreen nav={useDispatchNav()} />;
}
