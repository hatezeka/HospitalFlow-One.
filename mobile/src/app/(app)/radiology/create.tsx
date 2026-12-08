import { RadCreateOrderScreen } from '@/features/radiology/screens/RadHomeScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadCreateOrderScreenRoute() {
  return <RadCreateOrderScreen nav={useRadiologyNav()} />;
}
