import { useLocalSearchParams } from 'expo-router';

import { TeamSpecialistsScreen } from '@/features/emergency-team/screens/TeamResourceScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamSpecialistsRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <TeamSpecialistsScreen nav={useTeamNav()} incomingId={incomingId} />;
}
