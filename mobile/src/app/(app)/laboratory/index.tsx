import { LabHomeScreen } from '@/features/laboratory/screens/LabHomeScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabHomeScreenRoute() {
  return <LabHomeScreen nav={useLaboratoryNav()} />;
}
