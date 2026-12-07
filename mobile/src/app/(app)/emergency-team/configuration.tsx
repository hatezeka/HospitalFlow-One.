import { TeamConfigurationScreen } from '@/features/emergency-team/screens/TeamHomeScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamConfigurationRoute() {
  return <TeamConfigurationScreen nav={useTeamNav()} />;
}
