import { useLocalSearchParams } from 'expo-router';

import { TeamHistoryScreen } from '@/features/emergency-team/screens/IncomingScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamHistoryRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamHistoryScreen nav={useTeamNav()} incomingId={incomingId} />;
}
