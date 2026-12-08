import { PhCatalogScreen } from '@/features/pharmacy/screens/PhHomeScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhCatalogScreenRoute() {
  return <PhCatalogScreen nav={usePharmacyNav()} />;
}
