import { NuCatalogAdminScreen } from '@/features/nutrition/screens/NuCatalogScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuCatalogAdminScreenRoute() {
  return <NuCatalogAdminScreen nav={useNutritionNav()} />;
}
