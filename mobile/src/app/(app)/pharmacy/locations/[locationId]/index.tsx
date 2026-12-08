import { useLocalSearchParams } from 'expo-router';

import { PhLocationScreen } from '@/features/pharmacy/screens/PhStockScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhLocationScreenRoute() {
  const { locationId } = useLocalSearchParams<{ locationId?: string }>();
  return <PhLocationScreen nav={usePharmacyNav()} locationId={locationId} />;
}
