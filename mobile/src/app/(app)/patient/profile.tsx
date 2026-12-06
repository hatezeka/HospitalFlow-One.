import { PatientProfileScreen } from '@/features/patient/screens/PatientProfileScreen';
import { usePatientNav } from '@/features/patient/use-patient-nav';

export default function PatientProfileRoute() {
  return <PatientProfileScreen nav={usePatientNav()} />;
}
