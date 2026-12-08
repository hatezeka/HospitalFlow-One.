import { useLocalSearchParams } from 'expo-router';

import { LabProcessingScreen } from '@/features/laboratory/screens/LabItemScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabProcessingScreenRoute() {
  const { orderId, itemId } = useLocalSearchParams<{ orderId?: string; itemId?: string }>();
  return <LabProcessingScreen nav={useLaboratoryNav()} orderId={orderId} itemId={itemId} />;
}
