import { useLocalSearchParams } from 'expo-router';

import { LabRegisterSpecimenScreen } from '@/features/laboratory/screens/LabOrderScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabRegisterSpecimenScreenRoute() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <LabRegisterSpecimenScreen nav={useLaboratoryNav()} orderId={orderId} />;
}
