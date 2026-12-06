import { NursingPatientsScreen } from '@/features/nursing/screens/NursingPatientScreens';
import { useNursingNav } from '@/features/nursing/use-nursing-nav';

export default function NursingPatientsRoute() {
  return <NursingPatientsScreen nav={useNursingNav()} />;
}
