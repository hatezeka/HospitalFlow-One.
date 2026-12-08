import { useLocalSearchParams } from 'expo-router';

import { TransportRequestScreen } from '@/features/internal-transport/screens/TransportRequestScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportRequestScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <TransportRequestScreen nav={useTransportNav()} requestId={requestId} />;
}
