import { useLocalSearchParams } from 'expo-router';

import { TransportHistoryScreen } from '@/features/internal-transport/screens/TransportRequestScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportHistoryScreenRoute() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  return <TransportHistoryScreen nav={useTransportNav()} requestId={requestId} />;
}
