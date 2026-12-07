import { useLocalSearchParams } from 'expo-router';

import { CleaningTasksScreen } from '@/features/cleaning/screens/CleaningTaskScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningTasksRoute() {
  const { perspective } = useLocalSearchParams<{ perspective?: string }>();
  return <CleaningTasksScreen nav={useCleaningNav()} perspective={perspective} />;
}
