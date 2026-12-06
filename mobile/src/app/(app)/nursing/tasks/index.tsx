import { NursingTasksScreen } from '@/features/nursing/screens/NursingTaskScreens';
import { useNursingNav } from '@/features/nursing/use-nursing-nav';

export default function NursingTasksRoute() {
  return <NursingTasksScreen nav={useNursingNav()} />;
}
