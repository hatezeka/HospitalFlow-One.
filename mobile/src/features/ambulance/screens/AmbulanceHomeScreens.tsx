/**
 * Ambulance workspace home and the crew operator's own duty screen
 * (P16.07-A).
 *
 * The home offers only the screens whose operations the caller may use. The
 * crew operator perspective (driver / clinician / crew lead) is derived from
 * the server-returned own personnel record and the CURRENT crew membership
 * rows, never from a role label.
 */
import { View } from 'react-native';

import { SecondaryButton } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { useAllPages } from '@/services/pagination/use-all-pages';

import { Caption, SectionHeader, useEmReady, usePageFailureText } from '../../emergency/EmergencyShared';
import { emRef } from '../../emergency/em-shared';
import { canOp } from '../../ops/ops-access';
import { useApiResource } from '../../patient/patient-state';
import { ResourceStates } from '../../patient/screens/PatientShared';
import { ambulancePerspectives, ambulanceScreens, eligibleDuties, missionScreens, ownCrewRole, type CrewRole } from '../ambulance-access';
import { useAmbulanceApi } from '../ambulance-api';
import type { AmbulancePersonnel, CrewMember } from '../ambulance-contracts';
import { AmbulanceScreen, lookupCode, useCrewLookup, type AmbulanceNav } from './AmbulanceShared';

export function AmbulanceHomeScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const s = ambulanceScreens(p);
  const perspectives = ambulancePerspectives(p);
  const ms = missionScreens(p);
  const allowed = Object.values(s).some(Boolean) || ms.missions;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.home.title')} subtitle={t('em.home.subtitle')} testID="screen-ambulance-home">
      {perspectives.length > 0 ? (
        <Caption testID="ambulance-perspectives">{t('em.home.perspectives', { list: perspectives.map((x) => t(`em.perspective.${x}` as TranslationKey)).join(', ') })}</Caption>
      ) : null}
      <View style={{ gap: 8 }} accessibilityRole="list" testID="ambulance-links">
        {s.me ? <ListRow title={t('em.me.title')} subtitle={t('em.me.subtitle')} icon="person" onPress={nav.me} testID="ambulance-link-me" /> : null}
        {s.vehicles ? <ListRow title={t('em.vehicles.title')} subtitle={t('em.vehicles.subtitle')} icon="ambulance" onPress={nav.vehicles} testID="ambulance-link-vehicles" /> : null}
        {s.registerVehicle ? <ListRow title={t('em.vehicle.register.title')} subtitle={t('em.vehicle.register.subtitle')} icon="add" onPress={nav.registerVehicle} testID="ambulance-link-register" /> : null}
        {s.fleetTypes ? <ListRow title={t('em.types.title')} subtitle={t('em.types.subtitle')} icon="filter" onPress={nav.fleetTypes} testID="ambulance-link-types" /> : null}
        {s.crews ? <ListRow title={t('em.crews.title')} subtitle={t('em.crews.subtitle')} icon="team" onPress={nav.crews} testID="ambulance-link-crews" /> : null}
        {s.personnel ? <ListRow title={t('em.personnel.title')} subtitle={t('em.personnel.subtitle')} icon="person" onPress={nav.personnel} testID="ambulance-link-personnel" /> : null}
        {s.shifts ? <ListRow title={t('em.shifts.title')} subtitle={t('em.shifts.subtitle')} icon="clock" onPress={nav.shifts} testID="ambulance-link-shifts" /> : null}
        {s.activateShift ? <ListRow title={t('em.activate.title')} subtitle={t('em.activate.subtitle')} icon="add" onPress={nav.activateShift} testID="ambulance-link-activate" /> : null}
        {ms.missions ? <ListRow title={t('em.home.missions')} subtitle={t('em.home.missionsHint')} icon="ambulance" onPress={nav.missions} testID="ambulance-link-missions" /> : null}
        {ms.createMission ? <ListRow title={t('em.home.createMission')} subtitle={t('em.home.createMissionHint')} icon="add" onPress={nav.createMission} testID="ambulance-link-create-mission" /> : null}
      </View>
      <Caption>{t('ops.presentationOnly')}</Caption>
    </AmbulanceScreen>
  );
}

// ---------------------------------------------------------------- own duties (crew operator)

export function AmbulanceMeScreen({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const allowed = ambulanceScreens(p).me;
  return (
    <AmbulanceScreen nav={nav} allowed={allowed} title={t('em.me.title')} subtitle={t('em.me.subtitle')} testID="screen-ambulance-me">
      {allowed ? <OwnDuties nav={nav} /> : null}
    </AmbulanceScreen>
  );
}

function OwnDuties({ nav }: { readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const api = useAmbulanceApi();
  const view = useApiResource('amb-own-personnel', api.ownPersonnel);
  return (
    <ResourceStates view={view} testID="ambulance-me" notFound={<NotificationBanner tone="info" title={t('ops.notFound.title')} message={t('em.me.none')} testID="ambulance-me-none" />}>
      {(own) => <OwnDutyCard own={own} nav={nav} />}
    </ResourceStates>
  );
}

const ROLE_KEY = (role: CrewRole): TranslationKey => (role.duty === 'DRIVER' ? 'em.role.driver' : role.lead ? 'em.role.lead' : 'em.role.clinician');

function OwnDutyCard({ own, nav }: { readonly own: AmbulancePersonnel; readonly nav: AmbulanceNav }) {
  const { t } = useI18n();
  const { permissions: p } = useEmReady();
  const api = useAmbulanceApi();
  const failureText = usePageFailureText();
  const crews = useCrewLookup(p, own.currentCrewId !== null);
  const members = useAllPages<CrewMember>({
    fetchPage: api.crewMembersPage(own.currentCrewId ?? '', 'CURRENT'),
    getKey: (m) => m.membershipId,
    queryKey: own.currentCrewId && canOp(p, 'listAmbulanceCrewMembers') ? `amb-own-members|${own.currentCrewId}` : null,
  });
  const role = members.status === 'ready' ? ownCrewRole(own, members.items) : null;
  const duties = eligibleDuties(own);
  return (
    <View style={{ gap: 16 }}>
      <InfoCard title={t('em.me.staff', { code: own.staffCode })} icon="person" testID="ambulance-me-card">
        <DetailList
          items={[
            { label: t('em.me.duties'), value: duties.length ? duties.map((d) => t(`em.duty.${d}` as TranslationKey)).join(', ') : t('em.me.noDuty') },
            { label: t('em.me.roles'), value: own.operationalRoles.length ? own.operationalRoles.map((r) => t(`em.opRole.${r}` as TranslationKey)).join(', ') : t('em.none') },
            { label: t('em.me.crew'), value: own.currentCrewId ? lookupCode(crews, (c) => c.crewId === own.currentCrewId, own.currentCrewId) : t('em.me.noCrew') },
            { label: t('em.me.role'), value: role ? t(ROLE_KEY(role)) : own.currentCrewId ? (members.status === 'loading' ? t('em.loading') : t('em.unknown')) : t('em.none') },
            { label: t('em.me.shift'), value: own.currentShiftId ? emRef(own.currentShiftId) : t('em.me.noShift') },
          ]}
        />
      </InfoCard>
      <Caption>{t('em.me.rolesNote')}</Caption>
      {members.status === 'loading' && own.currentCrewId ? <LoadingState testID="ambulance-me-members-loading" /> : null}
      {members.status === 'error' ? (
        <ErrorState message={failureText(members.error).message} onRetry={members.retry} testID="ambulance-me-members-error" />
      ) : null}
      {role ? <InlineMessage tone="info" message={t(`${ROLE_KEY(role)}.hint` as TranslationKey)} testID="ambulance-me-role" /> : null}
      {own.currentShiftId ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={t('em.me.shiftTitle')} description={t('em.me.shiftHint')} />
          <SecondaryButton label={t('em.me.openShift')} icon="chevronRight" onPress={() => nav.shift(own.currentShiftId!)} testID="ambulance-me-open-shift" />
        </View>
      ) : null}
    </View>
  );
}
