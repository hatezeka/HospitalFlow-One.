import { useLocalSearchParams } from 'expo-router';

import { CleaningScheduleScreen } from '@/features/cleaning/screens/CleaningAdminScreens';
import { useCleaningNav } from '@/features/cleaning/use-cleaning-nav';

export default function CleaningScheduleRoute() {
  const { scheduleId } = useLocalSearchParams<{ scheduleId?: string }>();
  return <CleaningScheduleScreen nav={useCleaningNav()} scheduleId={scheduleId} />;
}
