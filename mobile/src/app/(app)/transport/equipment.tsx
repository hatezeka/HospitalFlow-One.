import { TransportEquipmentCatalogScreen } from '@/features/internal-transport/screens/TransportHomeScreens';
import { useTransportNav } from '@/features/internal-transport/use-transport-nav';

export default function TransportEquipmentCatalogScreenRoute() {
  return <TransportEquipmentCatalogScreen nav={useTransportNav()} />;
}
