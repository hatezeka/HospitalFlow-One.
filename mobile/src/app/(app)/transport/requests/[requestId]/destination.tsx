import { useLocalSearchParams } from 'expo-router';

import { TransportDestinationScreen } from '@/features/internal-transport/screens/TransportRequestScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportDestinationScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <TransportDestinationScreen nav={useTransportNav()} requestId={requestId} />;
}
