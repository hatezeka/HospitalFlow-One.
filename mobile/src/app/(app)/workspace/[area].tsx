import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';

import { WorkspaceAreaScreen } from '@/navigation/screens/WorkspaceScreens';

export default function WorkspaceAreaRoute() {
  const { area } = useLocalSearchParams<{ area: string }>();
  const router = useRouter();
  // The patient workspace is implemented (P16.04) and has its own stack;
  // its screens re-check the patient permissions themselves.
  if (area === 'patient') return <Redirect href="/patient" />;
  return (
    <WorkspaceAreaScreen
      area={area}
      onGoHome={() => router.replace('/')}
      onOpenAccount={() => router.push('/account')}
    />
  );
}
