import { PatientAssistanceScreen } from '@/features/patient/screens/PatientAssistanceScreen';
import { usePatientNav } from '@/features/patient/use-patient-nav';

export default function PatientAssistanceRoute() {
  return <PatientAssistanceScreen nav={usePatientNav()} />;
}
