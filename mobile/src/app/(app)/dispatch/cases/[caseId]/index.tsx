import { useLocalSearchParams } from 'expo-router';

import { DispatchCaseScreen } from '@/features/emergency-dispatch/screens/CaseScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchCaseRoute() {
  const { caseId } = useLocalSearchParams<{ caseId?: string }>();
  return <DispatchCaseScreen nav={useDispatchNav()} caseId={caseId} />;
}
