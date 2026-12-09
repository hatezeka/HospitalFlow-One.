import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';

import { WorkspaceAreaScreen } from '@/navigation/screens/WorkspaceScreens';

export default function WorkspaceAreaRoute() {
  const { area } = useLocalSearchParams<{ area: string }>();
  const router = useRouter();
  // The patient workspace is implemented (P16.04) and has its own stack;
  // its screens re-check the patient permissions themselves.
  if (area === 'patient') return <Redirect href="/patient" />;
  // The Nurse workspace is implemented (P16.05); its screens re-check access.
  if (area === 'nursing') return <Redirect href="/nursing" />;
  // The Doctor workspace is implemented (P16.05, P11 contracts); its screens re-check access.
  if (area === 'doctor') return <Redirect href="/doctor" />;
  // Appointment and Cleaning workspaces are implemented (P16.06); their screens re-check access per perspective.
  if (area === 'appointments') return <Redirect href="/appointments" />;
  if (area === 'cleaning') return <Redirect href="/cleaning" />;
  // The Ambulance fleet and crew readiness workspace is implemented (P16.07-A); its screens re-check access.
  if (area === 'ambulances') return <Redirect href="/ambulance" />;
  if (area === 'dispatch') return <Redirect href="/dispatch" />;
  // The Emergency Team workspace is implemented (P16.07-D); its screens re-check access.
  if (area === 'emergencyTeam') return <Redirect href="/emergency-team" />;
  // The Internal Transport workspace is implemented (P16.08-A); its screens re-check access.
  if (area === 'transport') return <Redirect href="/transport" />;
  if (area === 'equipment') return <Redirect href="/equipment" />;
  if (area === 'laboratory') return <Redirect href="/laboratory" />;
  if (area === 'radiology') return <Redirect href="/radiology" />;
  if (area === 'pharmacy') return <Redirect href="/pharmacy" />;
  // The Nutrition workspace is implemented (P16.08-F); its screens re-check access per perspective.
  if (area === 'nutrition') return <Redirect href="/nutrition" />;
  if (area === 'notifications') return <Redirect href={'/communication' as never} />;
  return (
    <WorkspaceAreaScreen
      area={area}
      onGoHome={() => router.replace('/')}
      onOpenAccount={() => router.push('/account')}
    />
  );
}
