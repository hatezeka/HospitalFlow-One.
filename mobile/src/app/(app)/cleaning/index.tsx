import { CleaningHomeScreen } from '@/features/cleaning/screens/CleaningRequestScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningHomeRoute() {
  return <CleaningHomeScreen nav={useCleaningNav()} />;
}
