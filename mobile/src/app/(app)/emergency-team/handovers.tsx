import { TeamHandoversScreen } from '@/features/emergency-team/screens/TeamHomeScreens';
import { useTeamNav } from '@/features/emergency-team/use-team-nav';

export default function TeamHandoversRoute() {
  return <TeamHandoversScreen nav={useTeamNav()} />;
}
