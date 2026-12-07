import { TeamHomeScreen } from '@/features/emergency-team/screens/TeamHomeScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamHomeRoute() {
  return <TeamHomeScreen nav={useTeamNav()} />;
}
