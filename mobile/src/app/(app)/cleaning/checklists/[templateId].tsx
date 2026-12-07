import { useLocalSearchParams } from 'expo-router';

import { CleaningChecklistScreen } from '@/features/cleaning/screens/CleaningAdminScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningChecklistRoute() {
  const { templateId } = useLocalSearchParams<{ templateId?: string }>();
  return <CleaningChecklistScreen nav={useCleaningNav()} templateId={templateId} />;
}
