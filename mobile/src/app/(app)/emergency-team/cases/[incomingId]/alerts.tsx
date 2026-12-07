import { useLocalSearchParams } from 'expo-router';

import { TeamAlertsScreen } from '@/features/emergency-team/screens/IncomingScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamAlertsRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamAlertsScreen nav={useTeamNav()} incomingId={incomingId} />;
}
