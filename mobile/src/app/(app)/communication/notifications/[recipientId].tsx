import { useLocalSearchParams } from 'expo-router';

import { NotificationScreen } from '@/features/communication/NotificationScreens';
import { useCommunicationNav } from '@/features/communication/communication-navigation';

export default function CommunicationRoute() {
  const nav = useCommunicationNav();
  const { recipientId } = useLocalSearchParams<{ recipientId?: string }>();
  return <NotificationScreen nav={nav} recipientId={recipientId} />;
}
