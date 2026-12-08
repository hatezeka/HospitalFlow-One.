import { TransportModesScreen } from '@/features/internal-transport/screens/TransportHomeScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportModesScreenRoute() {
  return <TransportModesScreen nav={useTransportNav()} />;
}
