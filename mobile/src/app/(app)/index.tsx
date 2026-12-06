import { useRouter } from 'expo-router';

import { PatientHomeScreen } from '@/features/patient/screens/PatientHomeScreen';
import { usePatientNav } from '@/features/patient/use-patient-nav';
import { visibleWorkspaces } from '@/navigation/workspace-catalog';
import { useReady, WorkspaceHomeScreen } from '@/navigation/screens/WorkspaceScreens';

export default function WorkspaceHomeRoute() {
  const router = useRouter();
  const ready = useReady();
  const patientNav = usePatientNav();
  if (!ready) return null;
  // A member whose only workspace is the patient one lands directly on the
  // patient dashboard (P16.04); everyone else gets the workspace chooser.
  const workspaces = visibleWorkspaces(ready.permissions);
  if (workspaces.length === 1 && workspaces[0].id === 'patient') return <PatientHomeScreen nav={patientNav} />;
  return (
    <WorkspaceHomeScreen
      onOpenWorkspace={(id) => (id === 'patient' ? router.push('/patient') : router.push({ pathname: '/workspace/[area]', params: { area: id } }))}
      onOpenAccount={() => router.push('/account')}
    />
  );
}
