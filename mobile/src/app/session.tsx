import { useConfigIssues } from '@/navigation/config-issues';
import { SessionGateScreen } from '@/navigation/screens/SessionGateScreen';

export default function SessionRoute() {
  return <SessionGateScreen configIssues={useConfigIssues()} />;
}
