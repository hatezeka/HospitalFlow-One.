import { PhCatalogAdminScreen } from '@/features/pharmacy/screens/PhHomeScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhCatalogAdminScreenRoute() {
  return <PhCatalogAdminScreen nav={usePharmacyNav()} />;
}
