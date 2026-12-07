import { DispatchRegisterCaseScreen } from '@/features/emergency-dispatch/screens/CaseScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchRegisterCaseRoute() {
  return <DispatchRegisterCaseScreen nav={useDispatchNav()} />;
}
