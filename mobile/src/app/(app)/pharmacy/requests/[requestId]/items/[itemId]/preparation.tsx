import { useLocalSearchParams } from 'expo-router';

import { PhPreparationScreen } from '@/features/pharmacy/screens/PhRequestScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhPreparationScreenRoute() {
  const { requestId, itemId } = useLocalSearchParams<{ requestId?: string; itemId?: string }>();
  return <PhPreparationScreen nav={usePharmacyNav()} requestId={requestId} itemId={itemId} />;
}
