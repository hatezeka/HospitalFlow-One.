import { useLocalSearchParams } from 'expo-router';

import { LabItemScreen } from '@/features/laboratory/screens/LabItemScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabItemScreenRoute() {
  const { orderId, itemId } = useLocalSearchParams<{ orderId?: string; itemId?: string }>();
  return <LabItemScreen nav={useLaboratoryNav()} orderId={orderId} itemId={itemId} />;
}
