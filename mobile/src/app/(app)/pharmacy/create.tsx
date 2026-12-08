import { PhCreateRequestScreen } from '@/features/pharmacy/screens/PhHomeScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhCreateRequestScreenRoute() {
  return <PhCreateRequestScreen nav={usePharmacyNav()} />;
}
