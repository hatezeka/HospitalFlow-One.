import { CleaningChecklistsScreen } from '@/features/cleaning/screens/CleaningAdminScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningChecklistsRoute() {
  return <CleaningChecklistsScreen nav={useCleaningNav()} />;
}
