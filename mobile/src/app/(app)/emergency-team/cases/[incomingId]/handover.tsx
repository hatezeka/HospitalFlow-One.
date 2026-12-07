import { useLocalSearchParams } from 'expo-router';

import { TeamHandoverScreen } from '@/features/emergency-team/screens/HandoverScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamHandoverRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamHandoverScreen nav={useTeamNav()} incomingId={incomingId} />;
}
