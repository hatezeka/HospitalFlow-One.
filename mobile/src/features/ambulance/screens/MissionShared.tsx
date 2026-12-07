/**
 * Shared mission building blocks (P16.07-B): the mission frame (identifier
 * and perspective checked BEFORE any request), the authoritative core reads
 * (mission, transport, the caller's crew role from server context), the
 * mission header and the responsibility card.
 *
 * Every protected read lives in a child rendered after the frame's check, so
 * a denied or malformed deep link starts zero requests. Reads are keyed by
 * the mission id: an answer for a previously shown mission is never shown
 * (`useApiResource` derives the view from its key).
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { isBackendUuid } from '@/services/api/contracts';
import { useAllPages } from '@/services/pagination/use-all-pages';

import { Caption, SectionHeader, useEmReady, useExactTimeText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp, type Perms } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { missionCrewRole, missionScreens, type CrewRole } from '../ambulance-access';
import { useAmbulanceApi } from '../ambulance-api';
import type { CrewMember } from '../ambulance-contracts';
import { useMissionApi } from '../mission-api';
import type { AmbulanceMission, AmbulanceTransport } from '../mission-contracts';
import { custodyStatus, missionStatus, responsibilities, unresolvedItems } from '../mission-presentation';
import { AmbulanceScreen, type AmbulanceNav } from './AmbulanceShared';

export type MissionScreenKey = keyof ReturnType<typeof missionScreens>;

/** Frame of a mission route: valid identifier and the screen's own read are checked first. */
export function MissionFrame({
  nav,
  missionId,
  screen,
  title,
  testID,
  children,
}: {
  readonly nav: AmbulanceNav;
  readonly missionId: string | undefined;
  readonly screen: MissionScreenKey;
  readonly title: string;
  readonly testID: string;
  readonly children: (missionId: string) => ReactNode;
}) {
  const { permissions: p } = useEmReady();
  const allowed = isBackendUuid(missionId) && missionScreens(p)[screen];
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={title} testID={testID}>
      {allowed ? children(missionId as string) : null}
    </AmbulanceScreen>
  );
}

/**
 * The caller's role on the mission's crew, from server context only: the
 * own personnel record and the CURRENT membership rows of that crew.
 * `status` says whether it could be determined (never guessed).
 */
export function useMissionCrewRole(p: Perms, crewId: string | null): { readonly role: CrewRole | null; readonly status: 'loading' | 'ready' | 'unavailable' } {
  const api = useAmbulanceApi();
  const canOwn = canOp(p, 'getOwnAmbulancePersonnel');
  const own = useApiResource(canOwn && crewId ? `amb-own|${crewId}` : null, api.ownPersonnel);
  const ownData = own.status === 'ready' ? own.data : null;
  const memberCrew = ownData && crewId && ownData.currentCrewId === crewId && canOp(p, 'listAmbulanceCrewMembers') ? crewId : null;
  const members = useAllPages<CrewMember>({ fetchPage: api.crewMembersPage(memberCrew ?? '', 'CURRENT'), getKey: (m) => m.membershipId, queryKey: memberCrew ? `amb-mission-members|${memberCrew}` : null });
  if (!canOwn || !crewId) return { role: null, status: 'unavailable' };
  if (own.status === 'loading') return { role: null, status: 'loading' };
  if (own.status !== 'ready') return { role: null, status: 'unavailable' };
  if (!memberCrew) return { role: null, status: 'ready' };
  if (members.status === 'loading' || members.status === 'idle') return { role: null, status: 'loading' };
  if (members.status === 'error') return { role: null, status: 'unavailable' };
  return { role: missionCrewRole(ownData, members.items, crewId), status: 'ready' };
}

/** Mission + transport (when permitted) + crew role, keyed by mission id and a refresh token. */
export function useMissionCore(missionId: string, token: number) {
  const api = useMissionApi();
  const { permissions: p } = useEmReady();
  const mission = useApiResource(canOp(p, 'getAmbulanceMission') ? `amb-mission|${missionId}|${token}` : null, () => api.mission(missionId));
  const canTransport = canOp(p, 'getAmbulanceTransport');
  const transport = useApiResource(canTransport ? `amb-transport|${missionId}|${token}` : null, () => api.transport(missionId));
  const m = mission.status === 'ready' ? mission.data : null;
  const crew = useMissionCrewRole(p, m?.assignment?.crewId ?? null);
  return { mission, transport, canTransport, crew, p };
}

export const crewRoleKey = (role: CrewRole): TranslationKey => (role.duty === 'DRIVER' ? 'em.role.driver' : role.lead ? 'em.role.lead' : 'em.role.clinician');

/** Compact mission header for the sub-screens (reference, status, crew role). */
export function MissionHeader({ mission, role, roleStatus, testID }: { readonly mission: AmbulanceMission; readonly role: CrewRole | null; readonly roleStatus: 'loading' | 'ready' | 'unavailable'; readonly testID: string }) {
  const { t } = useI18n();
  return (
    <InfoCard title={t('em.mission.cardTitle', { reference: mission.reference })} status={missionStatus(t, mission.status)} icon="ambulance" testID={testID}>
      <DetailList
        items={[
          { label: t('em.mission.yourRole'), value: role ? t(crewRoleKey(role)) : roleStatus === 'loading' ? t('em.loading') : t('em.mission.notCrew') },
          { label: t('em.version'), value: String(mission.version) },
        ]}
      />
    </InfoCard>
  );
}

/**
 * Responsibilities as SEPARATE server facts: vehicle allocation, patient
 * custody, clinical responsibility, human-confirmed arrival, open support
 * requests. None is inferred from another.
 */
export function ResponsibilitiesCard({ transport, testID }: { readonly transport: AmbulanceTransport; readonly testID: string }) {
  const { t } = useI18n();
  const exact = useExactTimeText();
  const r = responsibilities(transport);
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <SectionHeader title={t('em.resp.title')} description={t('em.resp.description')} />
      <InfoCard title={t('em.resp.custodyTitle')} status={custodyStatus(t, transport.custody)} icon="person" testID={`${testID}-custody`}>
        <DetailList
          items={[
            { label: t('em.resp.vehicle'), value: transport.allocation ? (r.vehicleHeld ? t('em.resp.vehicleHeld', { vehicle: emRef(transport.allocation.vehicleId) }) : t('em.resp.vehicleReleased', { time: exact(transport.allocation.endedAt!) })) : t('em.none') },
            { label: t('em.resp.custody'), value: custodyStatus(t, transport.custody).label },
            { label: t('em.resp.clinical'), value: r.transferred ? t('em.resp.transferredAt', { time: exact(transport.transferredAt!) }) : t('em.resp.notTransferred') },
            { label: t('em.resp.arrival'), value: transport.destination ? t(r.arrived ? 'em.resp.arrivedConfirmed' : 'em.resp.notArrived') : t('em.resp.noDestination') },
            { label: t('em.resp.support'), value: String(r.openSupportRequests) },
          ]}
        />
      </InfoCard>
      <Caption testID={`${testID}-boundaries`}>{t('em.resp.boundaries')}</Caption>
    </View>
  );
}

/** Still-open responsibilities, listed and never hidden (also after a cancellation). */
export function UnresolvedList({ transport, testID }: { readonly transport: AmbulanceTransport; readonly testID: string }) {
  const { t } = useI18n();
  const items = unresolvedItems(transport);
  if (items.length === 0) return <Caption testID={`${testID}-none`}>{t('em.unresolved.none')}</Caption>;
  return (
    <View style={{ gap: 6 }} testID={testID}>
      <InlineMessage tone="warning" message={t('em.unresolved.title')} testID={`${testID}-title`} />
      {items.map((i) => (
        <Caption key={i} testID={`${testID}-${i}`}>
          {t(`em.unresolved.${i}` as TranslationKey, { count: transport.openSupportRequests })}
        </Caption>
      ))}
    </View>
  );
}
