import { CommunicationHubScreen } from '@/features/communication/CommunicationHubScreen';
import { useCommunicationNav } from '@/features/communication/communication-navigation';

export default function CommunicationRoute() {
  const nav = useCommunicationNav();
  return <CommunicationHubScreen nav={nav} />;
}
