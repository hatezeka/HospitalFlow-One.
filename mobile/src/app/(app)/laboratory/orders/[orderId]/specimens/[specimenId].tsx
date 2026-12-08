import { useLocalSearchParams } from 'expo-router';

import { LabSpecimenScreen } from '@/features/laboratory/screens/LabSpecimenScreens';
import { useLaboratoryNav } from '@/features/laboratory/use-laboratory-nav';

export default function LabSpecimenScreenRoute() {
  const { orderId, specimenId } = useLocalSearchParams<{ orderId?: string; specimenId?: string }>();
  return <LabSpecimenScreen nav={useLaboratoryNav()} orderId={orderId} specimenId={specimenId} />;
}
