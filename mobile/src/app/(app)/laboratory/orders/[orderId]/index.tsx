import { useLocalSearchParams } from 'expo-router';

import { LabOrderScreen } from '@/features/laboratory/screens/LabOrderScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabOrderScreenRoute() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <LabOrderScreen nav={useLaboratoryNav()} orderId={orderId} />;
}
