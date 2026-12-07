import { useLocalSearchParams } from 'expo-router';

import { IncomingCaseScreen } from '@/features/emergency-team/screens/IncomingScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamIncomingRoute() {
  const { incomingId } = useLocalSearchParams<{ incomingId?: string }>();
  return <IncomingCaseScreen nav={useTeamNav()} incomingId={incomingId} />;
}
