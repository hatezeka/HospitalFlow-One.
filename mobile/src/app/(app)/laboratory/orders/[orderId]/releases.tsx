import { useLocalSearchParams } from 'expo-router';

import { LabReleasesScreen } from '@/features/laboratory/screens/LabOrderScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabReleasesScreenRoute() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <LabReleasesScreen nav={useLaboratoryNav()} orderId={orderId} />;
}
