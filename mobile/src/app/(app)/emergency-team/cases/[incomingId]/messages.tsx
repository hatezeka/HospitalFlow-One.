import { useLocalSearchParams } from 'expo-router';

import { TeamMessagesScreen } from '@/features/emergency-team/screens/IncomingScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamMessagesRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamMessagesScreen nav={useTeamNav()} incomingId={incomingId} />;
}
