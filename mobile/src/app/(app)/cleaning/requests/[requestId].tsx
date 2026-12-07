import { useLocalSearchParams } from 'expo-router';

import { CleaningRequestDetailScreen } from '@/features/cleaning/screens/CleaningRequestScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningRequestDetailRoute() {
  const { requestId, perspective } = useLocalSearchParams<{ requestId?: string; perspective?: string }>();
  return <CleaningRequestDetailScreen nav={useCleaningNav()} requestId={requestId} perspective={perspective} />;
}
