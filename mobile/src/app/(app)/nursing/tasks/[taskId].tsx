import { useLocalSearchParams } from 'expo-router';

import { NursingTaskScreen } from '@/features/nursing/screens/NursingTaskScreens';
import { useNursingNav } from '@/features/nursing/use-nursing-nav';

export default function NursingTaskRoute() {
  const { taskId } = useLocalSearchParams<{ taskId: string }>();
  return <NursingTaskScreen nav={useNursingNav()} taskId={taskId} />;
}
