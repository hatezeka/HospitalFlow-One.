import { useLocalSearchParams } from 'expo-router';

import { PhHandoverScreen } from '@/features/pharmacy/screens/PhRequestScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhHandoverScreenRoute() {
  const { requestId, handoverId } = useLocalSearchParams<{ requestId?: string; handoverId?: string }>();
  return <PhHandoverScreen nav={usePharmacyNav()} requestId={requestId} handoverId={handoverId} />;
}
