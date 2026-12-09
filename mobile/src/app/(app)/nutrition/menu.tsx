import { NuMenuScreen } from '@/features/nutrition/screens/NuCatalogScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuMenuScreenRoute() {
  return <NuMenuScreen nav={useNutritionNav()} />;
}
