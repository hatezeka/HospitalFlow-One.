import { useRouter } from 'expo-router';

import { AccountScreen } from '@/navigation/screens/WorkspaceScreens';

export default function AccountRoute() {
  const router = useRouter();
  return <AccountScreen onGoHome={() => router.replace('/')} />;
}
