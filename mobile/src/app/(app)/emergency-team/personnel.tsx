import { TeamPersonnelScreen } from '@/features/emergency-team/screens/TeamHomeScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamPersonnelRoute() {
  return <TeamPersonnelScreen nav={useTeamNav()} />;
}
