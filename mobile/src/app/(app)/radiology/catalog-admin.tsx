import { RadCatalogAdminScreen } from '@/features/radiology/screens/RadCatalogScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadCatalogAdminScreenRoute() {
  return <RadCatalogAdminScreen nav={useRadiologyNav()} />;
}
