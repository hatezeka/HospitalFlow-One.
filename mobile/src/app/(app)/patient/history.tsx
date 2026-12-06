import { PatientHistoryScreen } from '@/features/patient/screens/PatientHistoryScreen';
import { usePatientNav } from '@/features/patient/use-patient-nav';

export default function PatientHistoryRoute() {
  return <PatientHistoryScreen nav={usePatientNav()} />;
}
