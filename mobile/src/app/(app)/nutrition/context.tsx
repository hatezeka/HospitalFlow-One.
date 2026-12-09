import { NuContextScreen } from '@/features/nutrition/screens/NuContextScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuContextScreenRoute() {
  return <NuContextScreen nav={useNutritionNav()} />;
}
