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
  // The Appointment workspace is implemented (P16.06); its screens re-check access per perspective.
  if (area === 'appointments') return <Redirect href="/appointments" />;
  return (
    <WorkspaceAreaScreen
      area={area}
      onGoHome={() => router.replace('/')}
      onOpenAccount={() => router.push('/account')}
    />
  );
}
