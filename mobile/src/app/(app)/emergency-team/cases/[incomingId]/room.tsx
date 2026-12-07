import { useLocalSearchParams } from 'expo-router';

import { TeamRoomScreen } from '@/features/emergency-team/screens/TeamResourceScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamRoomRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamRoomScreen nav={useTeamNav()} incomingId={incomingId} />;
}
