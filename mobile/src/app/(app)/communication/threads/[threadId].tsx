import { useLocalSearchParams } from 'expo-router';

import { ThreadScreen } from '@/features/communication/ThreadScreen';
import { useCommunicationNav } from '@/features/communication/communication-navigation';

export default function CommunicationRoute() {
  const nav = useCommunicationNav();
  const { threadId } = useLocalSearchParams<{ threadId?: string }>();
  return <ThreadScreen nav={nav} threadId={threadId} />;
}
