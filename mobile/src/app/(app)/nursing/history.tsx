import { NursingHistoryScreen } from '@/features/nursing/screens/NursingTaskScreens';
import { useNursingNav } from '@/features/nursing/use-nursing-nav';

export default function NursingHistoryRoute() {
  return <NursingHistoryScreen nav={useNursingNav()} />;
}
