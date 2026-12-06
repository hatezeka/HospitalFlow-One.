import { NursingHomeScreen } from '@/features/nursing/screens/NursingHomeScreen';
import { useNursingNav } from '@/features/nursing/use-nursing-nav';

export default function NursingHomeRoute() {
  return <NursingHomeScreen nav={useNursingNav()} />;
}
