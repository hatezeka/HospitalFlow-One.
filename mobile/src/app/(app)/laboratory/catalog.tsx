import { LabCatalogScreen } from '@/features/laboratory/screens/LabHomeScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabCatalogScreenRoute() {
  return <LabCatalogScreen nav={useLaboratoryNav()} />;
}
