import { useLocalSearchParams } from 'expo-router';

import { NuRequestScreen } from '@/features/nutrition/screens/NuRequestScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuRequestScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <NuRequestScreen nav={useNutritionNav()} requestId={requestId} />;
}
