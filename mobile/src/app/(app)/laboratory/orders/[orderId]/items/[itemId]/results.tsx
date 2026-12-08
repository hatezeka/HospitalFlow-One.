import { useLocalSearchParams } from 'expo-router';

import { LabResultsScreen } from '@/features/laboratory/screens/LabItemScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabResultsScreenRoute() {
  const { orderId, itemId } = useLocalSearchParams<{ orderId?: string; itemId?: string }>();
  return <LabResultsScreen nav={useLaboratoryNav()} orderId={orderId} itemId={itemId} />;
}
