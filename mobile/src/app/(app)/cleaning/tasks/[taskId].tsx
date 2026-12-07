import { useLocalSearchParams } from 'expo-router';

import { CleaningTaskScreen } from '@/features/cleaning/screens/CleaningTaskScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningTaskRoute() {
  const { taskId, perspective } = useLocalSearchParams<{ taskId?: string; perspective?: string }>();
  return <CleaningTaskScreen nav={useCleaningNav()} taskId={taskId} perspective={perspective} />;
}
