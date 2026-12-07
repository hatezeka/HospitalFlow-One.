import { useLocalSearchParams } from 'expo-router';

import { DispatchMissionScreen } from '@/features/emergency-dispatch/screens/DispatchMissionScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchMissionRoute() {
  const { caseId, missionId } = useLocalSearchParams<{ caseId?: string; missionId?: string }>();
  return <DispatchMissionScreen nav={useDispatchNav()} caseId={caseId} missionId={missionId} />;
}
