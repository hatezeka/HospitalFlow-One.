import { TransportRequestsScreen } from '@/features/internal-transport/screens/TransportHomeScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportRequestsScreenRoute() {
  return <TransportRequestsScreen nav={useTransportNav()} />;
}
