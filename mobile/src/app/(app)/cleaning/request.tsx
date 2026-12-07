import { useLocalSearchParams } from 'expo-router';

import { CleaningNewRequestScreen } from '@/features/cleaning/screens/CleaningRequestScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningNewRequestRoute() {
  const { encounterId } = useLocalSearchParams<{ encounterId?: string }>();
  return <CleaningNewRequestScreen nav={useCleaningNav()} encounterId={encounterId} />;
}
