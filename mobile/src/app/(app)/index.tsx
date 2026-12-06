import { useRouter } from 'expo-router';

import { WorkspaceHomeScreen } from '@/navigation/screens/WorkspaceScreens';

export default function WorkspaceHomeRoute() {
  const router = useRouter();
  return (
    <WorkspaceHomeScreen
      onOpenWorkspace={(id) => router.push({ pathname: '/workspace/[area]', params: { area: id } })}
      onOpenAccount={() => router.push('/account')}
    />
  );
}
