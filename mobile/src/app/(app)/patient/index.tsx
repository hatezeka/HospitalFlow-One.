import { PatientHomeScreen } from '@/features/patient/screens/PatientHomeScreen';
import { usePatientNav } from '@/features/patient/use-patient-nav';

export default function PatientHomeRoute() {
  return <PatientHomeScreen nav={usePatientNav()} />;
}
