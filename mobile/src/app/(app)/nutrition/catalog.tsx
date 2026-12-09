import { NuCatalogScreen } from '@/features/nutrition/screens/NuCatalogScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuCatalogScreenRoute() {
  return <NuCatalogScreen nav={useNutritionNav()} />;
}
