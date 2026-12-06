import { useLocalSearchParams } from 'expo-router';

import { PatientEncounterScreen } from '@/features/patient/screens/PatientEncounterScreen';
import { usePatientNav } from '@/features/patient/use-patient-nav';

export default function PatientEncounterRoute() {
  const { encounterId } = useLocalSearchParams<{ encounterId: string }>();
  return <PatientEncounterScreen nav={usePatientNav()} encounterId={encounterId} />;
}
