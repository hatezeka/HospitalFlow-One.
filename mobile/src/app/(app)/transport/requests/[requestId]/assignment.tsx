import { useLocalSearchParams } from 'expo-router';

import { TransportAssignmentScreen } from '@/features/internal-transport/screens/TransportRequestScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportAssignmentScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <TransportAssignmentScreen nav={useTransportNav()} requestId={requestId} />;
}
