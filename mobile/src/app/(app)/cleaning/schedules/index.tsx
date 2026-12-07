import { CleaningSchedulesScreen } from '@/features/cleaning/screens/CleaningAdminScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningSchedulesRoute() {
  return <CleaningSchedulesScreen nav={useCleaningNav()} />;
}
