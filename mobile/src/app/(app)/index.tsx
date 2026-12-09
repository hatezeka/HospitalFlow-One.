import { Redirect, useRouter } from 'expo-router';

import { visibleWorkspaces } from '@/navigation/workspace-catalog';
import { useReady, WorkspaceHomeScreen } from '@/navigation/screens/WorkspaceScreens';

export default function WorkspaceHomeRoute() {
  const router = useRouter();
  const ready = useReady();
  if (!ready) return null;
  // A member whose only workspace is the patient one goes straight to the
  // patient dashboard (P16.04). Since the F-01 correction (P16.05) this holds
  // for every patient-only identity, so the dashboard lives at one path,
  // `/patient`, and is never mounted twice in the stack.
  const workspaces = visibleWorkspaces(ready.permissions);
  const clinicalWorkspaces = workspaces.filter((workspace) => workspace.id !== 'notifications');
  if (clinicalWorkspaces.length === 1 && clinicalWorkspaces[0].id === 'patient') return <Redirect href="/patient" />;
  return (
    <WorkspaceHomeScreen
      onOpenWorkspace={(id) => {
        if (id === 'patient') router.push('/patient');
        else if (id === 'nursing') router.push('/nursing');
        else if (id === 'doctor') router.push('/doctor');
        else if (id === 'appointments') router.push('/appointments');
        else if (id === 'cleaning') router.push('/cleaning');
        else if (id === 'ambulances') router.push('/ambulance');
        else if (id === 'dispatch') router.push('/dispatch');
        else if (id === 'emergencyTeam') router.push('/emergency-team');
        else if (id === 'transport') router.push('/transport');
        else if (id === 'equipment') router.push('/equipment');
        else if (id === 'laboratory') router.push('/laboratory');
        else if (id === 'radiology') router.push('/radiology');
        else if (id === 'pharmacy') router.push('/pharmacy');
        else if (id === 'nutrition') router.push('/nutrition');
        else if (id === 'notifications') router.push('/communication' as never);
        else router.push({ pathname: '/workspace/[area]', params: { area: id } });
      }}
      onOpenAccount={() => router.push('/account')}
    />
  );
}
