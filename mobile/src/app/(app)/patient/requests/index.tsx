import { PatientRequestsScreen } from '@/features/patient/screens/PatientRequestScreens';
import { usePatientNav } from '@/features/patient/use-patient-nav';

export default function PatientRequestsRoute() {
  return <PatientRequestsScreen nav={usePatientNav()} />;
}
