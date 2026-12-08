import { LabCreateOrderScreen } from '@/features/laboratory/screens/LabHomeScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabCreateOrderScreenRoute() {
  return <LabCreateOrderScreen nav={useLaboratoryNav()} />;
}
