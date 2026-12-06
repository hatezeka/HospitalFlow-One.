import { useLocalSearchParams } from 'expo-router';

import { DoctorPatientEncountersScreen } from '@/features/doctor/screens/DoctorPatientScreens';
import { useDoctorNav } from '@/features/doctor/use-doctor-nav';

export default function DoctorPatientRoute() {
  const { patientId, recordCode } = useLocalSearchParams<{ patientId: string; recordCode?: string }>();
  return <DoctorPatientEncountersScreen nav={useDoctorNav()} patientId={patientId} recordCode={recordCode} />;
}
