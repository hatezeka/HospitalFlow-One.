import { useLocalSearchParams, useRouter } from 'expo-router';

import { WorkspaceAreaScreen } from '@/navigation/screens/WorkspaceScreens';

export default function WorkspaceAreaRoute() {
  const { area } = useLocalSearchParams<{ area: string }>();
  const router = useRouter();
  return (
    <WorkspaceAreaScreen
      area={area}
      onGoHome={() => router.replace('/')}
      onOpenAccount={() => router.push('/account')}
    />
  );
}
