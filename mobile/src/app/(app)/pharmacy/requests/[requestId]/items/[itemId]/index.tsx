import { useLocalSearchParams } from 'expo-router';

import { PhItemScreen } from '@/features/pharmacy/screens/PhRequestScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhItemScreenRoute() {
  const { requestId, itemId } = useLocalSearchParams<{ requestId?: string; itemId?: string }>();
  return <PhItemScreen nav={usePharmacyNav()} requestId={requestId} itemId={itemId} />;
}
