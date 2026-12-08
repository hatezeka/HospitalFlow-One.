import { TransportHomeScreen } from '@/features/internal-transport/screens/TransportHomeScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportHomeScreenRoute() {
  return <TransportHomeScreen nav={useTransportNav()} />;
}
