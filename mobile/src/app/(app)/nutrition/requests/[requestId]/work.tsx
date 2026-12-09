import { useLocalSearchParams } from 'expo-router';

import { NuWorkScreen } from '@/features/nutrition/screens/NuRequestScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuWorkScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <NuWorkScreen nav={useNutritionNav()} requestId={requestId} />;
}
