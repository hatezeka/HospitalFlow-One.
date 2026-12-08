import { PhStockScreen } from '@/features/pharmacy/screens/PhStockScreens';
import { usePharmacyNav } from '@/features/pharmacy/use-pharmacy-nav';

export default function PhStockScreenRoute() {
  return <PhStockScreen nav={usePharmacyNav()} />;
}
