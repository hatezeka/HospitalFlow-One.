import { NuHomeScreen } from '@/features/nutrition/screens/NuHomeScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuHomeScreenRoute() {
  return <NuHomeScreen nav={useNutritionNav()} />;
}
