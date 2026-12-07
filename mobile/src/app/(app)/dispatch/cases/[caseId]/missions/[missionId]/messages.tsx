import { useLocalSearchParams } from 'expo-router';

import { DispatchMessagesScreen } from '@/features/emergency-dispatch/screens/DispatchMissionScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchMessagesRoute() {
  const { caseId, missionId } = useLocalSearchParams<{ caseId?: string; missionId?: string }>();
  return <DispatchMessagesScreen nav={useDispatchNav()} caseId={caseId} missionId={missionId} />;
}
