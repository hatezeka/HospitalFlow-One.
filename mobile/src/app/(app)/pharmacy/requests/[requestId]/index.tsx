import { useLocalSearchParams } from 'expo-router';

import { PhRequestScreen } from '@/features/pharmacy/screens/PhRequestScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhRequestScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <PhRequestScreen nav={usePharmacyNav()} requestId={requestId} />;
}
