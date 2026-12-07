/**
 * Route targets of the Ambulance workspace (P16.07-A; missions P16.07-B). Screens receive these
 * as callbacks so they stay independent of expo-router and testable. Every
 * target carries only path segments: no query string is ever needed, so a
 * deep link can be checked without a perspective parameter.
 */
import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import type { AmbulanceNav } from './screens/AmbulanceShared';

export function useAmbulanceNav(): AmbulanceNav {
  const router = useRouter();
  return useMemo(
    () => ({
      chooser: () => router.replace('/'),
      account: () => router.push('/account'),
      home: () => router.replace('/ambulance'),
      vehicles: () => router.push('/ambulance/vehicles'),
      vehicle: (vehicleId: string) => router.push({ pathname: '/ambulance/vehicles/[vehicleId]', params: { vehicleId } }),
      registerVehicle: () => router.push('/ambulance/vehicles/register'),
      fleetTypes: () => router.push('/ambulance/fleet-types'),
      crews: () => router.push('/ambulance/crews'),
      crew: (crewId: string) => router.push({ pathname: '/ambulance/crews/[crewId]', params: { crewId } }),
      personnel: () => router.push('/ambulance/personnel'),
      me: () => router.push('/ambulance/me'),
      shifts: () => router.push('/ambulance/shifts'),
      activateShift: () => router.push('/ambulance/shifts/activate'),
      shift: (shiftId: string) => router.push({ pathname: '/ambulance/shifts/[shiftId]', params: { shiftId } }),
      missions: () => router.push('/ambulance/missions'),
      createMission: () => router.push('/ambulance/missions/create'),
      mission: (missionId: string) => router.push({ pathname: '/ambulance/missions/[missionId]', params: { missionId } }),
      missionLocation: (missionId: string) => router.push({ pathname: '/ambulance/missions/[missionId]/location', params: { missionId } }),
      missionTransport: (missionId: string) => router.push({ pathname: '/ambulance/missions/[missionId]/transport', params: { missionId } }),
      missionPatient: (missionId: string) => router.push({ pathname: '/ambulance/missions/[missionId]/patient', params: { missionId } }),
      missionHandover: (missionId: string) => router.push({ pathname: '/ambulance/missions/[missionId]/handover', params: { missionId } }),
    }),
    [router],
  );
}
