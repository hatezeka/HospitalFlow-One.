import { useLocalSearchParams } from 'expo-router';

import { PhHistoryScreen } from '@/features/pharmacy/screens/PhRequestScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhHistoryScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <PhHistoryScreen nav={usePharmacyNav()} requestId={requestId} />;
}
