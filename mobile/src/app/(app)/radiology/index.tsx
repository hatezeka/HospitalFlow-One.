import { RadHomeScreen } from '@/features/radiology/screens/RadHomeScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadHomeScreenRoute() {
  return <RadHomeScreen nav={useRadiologyNav()} />;
}
