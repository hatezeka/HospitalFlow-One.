import { useLocalSearchParams } from 'expo-router';

import { DispatchLocationsScreen } from '@/features/emergency-dispatch/screens/CaseScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchLocationsRoute() {
  const { caseId } = useLocalSearchParams<{ caseId?: string }>();
  return <DispatchLocationsScreen nav={useDispatchNav()} caseId={caseId} />;
}
