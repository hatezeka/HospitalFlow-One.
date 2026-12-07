import { useLocalSearchParams } from 'expo-router';

import { DispatchHistoryScreen } from '@/features/emergency-dispatch/screens/CaseScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchHistoryRoute() {
  const { caseId } = useLocalSearchParams<{ caseId?: string }>();
  return <DispatchHistoryScreen nav={useDispatchNav()} caseId={caseId} />;
}
