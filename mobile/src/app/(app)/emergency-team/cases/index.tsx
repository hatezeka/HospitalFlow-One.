import { TeamCasesScreen } from '@/features/emergency-team/screens/TeamHomeScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamCasesRoute() {
  return <TeamCasesScreen nav={useTeamNav()} />;
}
