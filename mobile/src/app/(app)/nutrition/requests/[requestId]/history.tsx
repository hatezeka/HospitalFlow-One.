import { useLocalSearchParams } from 'expo-router';

import { NuHistoryScreen } from '@/features/nutrition/screens/NuRequestScreens';
import { useNutritionNav } from '@/features/nutrition/use-nutrition-nav';

export default function NuHistoryScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <NuHistoryScreen nav={useNutritionNav()} requestId={requestId} />;
}
