import { useLocalSearchParams } from 'expo-router';

import { DispatchSharingScreen } from '@/features/emergency-dispatch/screens/DispatchMissionScreens';
import { useDispatchNav } from '@/features/emergency-dispatch/use-dispatch-nav';

export default function DispatchSharingRoute() {
  const { caseId, missionId } = useLocalSearchParams<{ caseId?: string; missionId?: string }>();
  return <DispatchSharingScreen nav={useDispatchNav()} caseId={caseId} missionId={missionId} />;
}
