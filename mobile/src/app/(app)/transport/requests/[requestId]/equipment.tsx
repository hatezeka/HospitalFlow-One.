import { useLocalSearchParams } from 'expo-router';

import { TransportEquipmentScreen } from '@/features/internal-transport/screens/TransportRequestScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportEquipmentScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <TransportEquipmentScreen nav={useTransportNav()} requestId={requestId} />;
}
