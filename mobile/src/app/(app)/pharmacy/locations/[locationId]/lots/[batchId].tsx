import { useLocalSearchParams } from 'expo-router';

import { PhLotScreen } from '@/features/pharmacy/screens/PhStockScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhLotScreenRoute() {
  const { locationId, batchId } = useLocalSearchParams<{ locationId?: string; batchId?: string }>();
  return <PhLotScreen nav={usePharmacyNav()} locationId={locationId} batchId={batchId} />;
}
