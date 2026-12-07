import { useLocalSearchParams } from 'expo-router';

import { CleaningRequestsScreen } from '@/features/cleaning/screens/CleaningRequestScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningRequestsRoute() {
  const { perspective } = useLocalSearchParams<{ perspective?: string }>();
  return <CleaningRequestsScreen nav={useCleaningNav()} perspective={perspective} />;
}
