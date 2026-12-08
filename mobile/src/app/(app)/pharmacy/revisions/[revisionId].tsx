import { useLocalSearchParams } from 'expo-router';

import { PhRevisionScreen } from '@/features/pharmacy/screens/PhHomeScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhRevisionScreenRoute() {
  const { revisionId } = useLocalSearchParams<{ revisionId?: string }>();
  return <PhRevisionScreen nav={usePharmacyNav()} revisionId={revisionId} />;
}
