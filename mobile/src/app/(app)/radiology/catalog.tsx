import { RadCatalogScreen } from '@/features/radiology/screens/RadHomeScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadCatalogScreenRoute() {
  return <RadCatalogScreen nav={useRadiologyNav()} />;
}
