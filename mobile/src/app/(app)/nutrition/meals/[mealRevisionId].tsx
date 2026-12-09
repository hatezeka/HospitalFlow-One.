import { useLocalSearchParams } from 'expo-router';

import { NuMealScreen } from '@/features/nutrition/screens/NuCatalogScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuMealScreenRoute() {
  const { mealRevisionId } = useLocalSearchParams<{ mealRevisionId?: string }>();
  return <NuMealScreen nav={useNutritionNav()} mealRevisionId={mealRevisionId} />;
}
