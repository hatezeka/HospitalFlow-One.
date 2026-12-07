import { useLocalSearchParams } from 'expo-router';

import { TeamPreparationsScreen } from '@/features/emergency-team/screens/TeamResourceScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamPreparationsRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamPreparationsScreen nav={useTeamNav()} incomingId={incomingId} />;
}
