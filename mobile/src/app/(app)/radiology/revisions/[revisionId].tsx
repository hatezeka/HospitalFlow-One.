import { useLocalSearchParams } from 'expo-router';

import { RadRevisionScreen } from '@/features/radiology/screens/RadCatalogScreens';
import { useRadiologyNav } from '@/features/radiology/use-radiology-nav';

export default function RadRevisionScreenRoute() {
  const { revisionId } = useLocalSearchParams<{ revisionId?: string }>();
  return <RadRevisionScreen nav={useRadiologyNav()} revisionId={revisionId} />;
}
