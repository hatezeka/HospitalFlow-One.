import { useLocalSearchParams } from 'expo-router';

import { PatientRequestProgressScreen } from '@/features/patient/screens/PatientRequestScreens';
import { usePatientNav } from '@/features/patient/use-patient-nav';

export default function PatientRequestRoute() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  return <PatientRequestProgressScreen nav={usePatientNav()} requestId={requestId} />;
}
