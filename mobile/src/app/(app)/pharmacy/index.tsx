import { PhHomeScreen } from '@/features/pharmacy/screens/PhHomeScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhHomeScreenRoute() {
  return <PhHomeScreen nav={usePharmacyNav()} />;
}
