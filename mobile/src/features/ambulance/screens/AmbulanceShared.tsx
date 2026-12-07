/**
 * Shared Ambulance building blocks (P16.07-A): navigation targets, the
 * screen frame, rows and the registry lookups used to show codes instead of
 * bare identifiers. Lookups are bounded complete traversals; a truncated
 * lookup is said, never hidden.
 */
import type { ReactNode } from 'react';

import { ListRow } from '@/design-system/components/collections/Collections';
import { useI18n } from '@/localization/LocalizationProvider';
import { useAllPages } from '@/services/pagination/use-all-pages';

import { EmScreen, useHospitalTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp, type Perms } from '../../ops/ops-access';
import { useAmbulanceApi } from '../ambulance-api';
import type { AmbulanceCrew, AmbulanceShift, AmbulanceVehicle, FleetType } from '../ambulance-contracts';
import { availabilityStatus, crewEligibility, recordStatus, shiftStatus } from '../ambulance-presentation';

export type AmbulanceNav = {
  readonly chooser: () => void;
  readonly account: () => void;
  readonly home: () => void;
  readonly vehicles: () => void;
  readonly vehicle: (vehicleId: string) => void;
  readonly registerVehicle: () => void;
  readonly fleetTypes: () => void;
  readonly crews: () => void;
  readonly crew: (crewId: string) => void;
  readonly personnel: () => void;
  readonly me: () => void;
  readonly shifts: () => void;
  readonly activateShift: () => void;
  readonly shift: (shiftId: string) => void;
  // P16.07-B
  readonly missions: () => void;
  readonly createMission: () => void;
  readonly mission: (missionId: string) => void;
  readonly missionLocation: (missionId: string) => void;
  readonly missionTransport: (missionId: string) => void;
  readonly missionPatient: (missionId: string) => void;
  readonly missionHandover: (missionId: string) => void;
};

/**
 * Frame of every Ambulance route: shared header and, when the workspace or
 * the screen's own operation is not allowed, "access denied" with NO data
 * request (children are rendered only after the check).
 */
export function AmbulanceScreen(props: {
  readonly nav: AmbulanceNav;
  readonly allowed: boolean;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: ReactNode;
}) {
  return <EmScreen {...props} workspace="ambulances" />;
}

/** Registry lookups (codes for identifiers). `null` key = not permitted, no request. */
export function useFleetTypeLookup(p: Perms, enabled = true) {
  const api = useAmbulanceApi();
  return useAllPages<FleetType>({ fetchPage: api.fleetTypesPage('ALL'), getKey: (x) => x.typeId, queryKey: enabled && canOp(p, 'listAmbulanceFleetTypes') ? 'amb-types-all' : null });
}
export function useCrewLookup(p: Perms, enabled = true) {
  const api = useAmbulanceApi();
  return useAllPages<AmbulanceCrew>({ fetchPage: api.crewsPage('ALL'), getKey: (x) => x.crewId, queryKey: enabled && canOp(p, 'listAmbulanceCrews') ? 'amb-crews-all' : null });
}
export function useVehicleLookup(p: Perms, enabled = true) {
  const api = useAmbulanceApi();
  return useAllPages<AmbulanceVehicle>({
    fetchPage: api.vehiclesPage({ state: 'ALL', availability: null, typeId: null }),
    getKey: (x) => x.vehicleId,
    queryKey: enabled && canOp(p, 'listAmbulanceVehicles') ? 'amb-vehicles-all' : null,
  });
}

type Lookup<T> = ReturnType<typeof useAllPages<T>>;
/** Code of a looked-up record, or a clearly-labelled short reference. */
export function lookupCode<T extends { readonly code: string }>(lookup: Lookup<T>, match: (x: T) => boolean, id: string): string {
  const row = lookup.status === 'ready' ? lookup.items.find(match) : undefined;
  return row ? row.code : emRef(id);
}

export function VehicleRow({ vehicle, typeCode, onOpen, testID }: { readonly vehicle: AmbulanceVehicle; readonly typeCode: string; readonly onOpen?: () => void; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={t('em.vehicle.rowTitle', { code: vehicle.code, label: vehicle.label })}
      subtitle={t('em.vehicle.rowSubtitle', { record: recordStatus(t, vehicle.retiredAt).label, type: typeCode })}
      status={availabilityStatus(t, vehicle.availability)}
      icon="ambulance"
      onPress={onOpen}
      testID={testID}
    />
  );
}

export function CrewRow({ crew, onOpen, testID }: { readonly crew: AmbulanceCrew; readonly onOpen?: () => void; readonly testID: string }) {
  const { t } = useI18n();
  const time = useHospitalTimeText();
  return (
    <ListRow
      title={t('em.crew.rowTitle', { code: crew.code, label: crew.label })}
      subtitle={t('em.crew.rowSubtitle', { time: time(crew.createdAt) })}
      status={crewEligibility(t, crew)}
      icon="team"
      onPress={onOpen}
      testID={testID}
    />
  );
}

export function ShiftRow({ shift, vehicleCode, crewCode, onOpen, testID }: { readonly shift: AmbulanceShift; readonly vehicleCode: string; readonly crewCode: string; readonly onOpen?: () => void; readonly testID: string }) {
  const { t } = useI18n();
  const time = useHospitalTimeText();
  return (
    <ListRow
      title={t('em.shift.rowTitle', { vehicle: vehicleCode, crew: crewCode })}
      subtitle={shift.closedAt ? t('em.shift.rowClosed', { opened: time(shift.openedAt), closed: time(shift.closedAt) }) : t('em.shift.rowOpen', { opened: time(shift.openedAt) })}
      status={shiftStatus(t, shift)}
      icon="clock"
      onPress={onOpen}
      testID={testID}
    />
  );
}
