import { CleaningInspectionsScreen } from '@/features/cleaning/screens/CleaningTaskScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningInspectionsRoute() {
  return <CleaningInspectionsScreen nav={useCleaningNav()} />;
}
