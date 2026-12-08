import { useLocalSearchParams } from 'expo-router';

import { LabHistoryScreen } from '@/features/laboratory/screens/LabOrderScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabHistoryScreenRoute() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <LabHistoryScreen nav={useLaboratoryNav()} orderId={orderId} />;
}
