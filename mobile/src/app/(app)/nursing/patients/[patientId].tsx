import { useLocalSearchParams } from 'expo-router';

import { NursingPatientEncountersScreen } from '@/features/nursing/screens/NursingPatientScreens';
import { useNursingNav } from '@/features/nursing/use-nursing-nav';

export default function NursingPatientEncountersRoute() {
  const { patientId, recordCode } = useLocalSearchParams<{ patientId: string; recordCode?: string }>();
  return <NursingPatientEncountersScreen nav={useNursingNav()} patientId={patientId} recordCode={recordCode} />;
}
