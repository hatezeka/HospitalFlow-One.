import { NuCreateScreen } from '@/features/nutrition/screens/NuHomeScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuCreateScreenRoute() {
  return <NuCreateScreen nav={useNutritionNav()} />;
}
