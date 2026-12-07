import { useLocalSearchParams } from 'expo-router';

import { TeamAssignmentScreen } from '@/features/emergency-team/screens/TeamResourceScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamAssignmentRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamAssignmentScreen nav={useTeamNav()} incomingId={incomingId} />;
}
