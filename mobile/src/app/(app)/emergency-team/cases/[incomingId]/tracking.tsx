import { useLocalSearchParams } from 'expo-router';

import { TeamTrackingScreen } from '@/features/emergency-team/screens/IncomingScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamTrackingRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamTrackingScreen nav={useTeamNav()} incomingId={incomingId} />;
}
