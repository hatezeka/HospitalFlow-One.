/**
 * Patient workspace home (P16.04, MOB-PAT-02/03/06..09/13/16).
 *
 * One screen answers "where am I in my care, and how do I get help": the
 * verified patient record, the current encounter(s) with location and care
 * team, a single primary "request help" action, open requests, and links to
 * history and the profile. Every section depends on its own published
 * operation and permission; nothing is fabricated when data is absent.
 */
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { EmptyState, LoadingState } from '@/design-system/components/StateViews';
import { StatusBadge } from '@/design-system/components/StatusBadge';
import { useI18n } from '@/localization/LocalizationProvider';
import { canEnterWorkspace } from '@/navigation/workspace-catalog';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { usePatientApi } from '../patient-api';
import type { PatientRequest } from '../patient-contracts';
import { patientExtensionPoints } from '../patient-extensions';
import { pageFailure, useApiResource } from '../patient-state';
import {
  CareTeamSection,
  EncounterCard,
  LocationSection,
  PatientScreen,
  RequestRow,
  ResourceStates,
  SectionTitle,
  useFailureText,
  usePatientAccess,
  type PatientNav,
} from './PatientShared';

export function PatientHomeScreen({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  return (
    <PatientScreen nav={nav} requires="profile" title={t('patient.home.title')} subtitle={t('patient.home.subtitle')} testID="screen-patient-home">
      <PatientHomeContent nav={nav} />
    </PatientScreen>
  );
}

function PatientHomeContent({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const access = usePatientAccess();
  const profile = useApiResource('profile', api.profile);
  // The verified patient relationship gates every other section: without it
  // no encounter, location or care-team request is made.
  const linked = profile.status === 'ready';
  const encounters = useApiResource(linked ? 'encounters' : null, () => api.currentEncounters());

  return (
    <>
      <ResourceStates
        view={profile}
        testID="patient-profile"
        notFound={
          <NotificationBanner
            tone="warning"
            title={t('patient.relationship.missingTitle')}
            message={t('patient.relationship.missingBody')}
            testID="patient-relationship-missing"
          />
        }>
        {(p) => (
          <InfoCard
            title={t('patient.profile.recordCode', { code: p.recordCode })}
            icon="verified"
            status={{ label: t('patient.profile.verified'), tone: 'success' }}
            testID="patient-profile-card"
            footer={<SecondaryButton label={t('patient.profile.open')} icon="person" onPress={nav.profile} testID="patient-open-profile" />}
          />
        )}
      </ResourceStates>

      {linked ? (
        <>
          <SectionTitle title={t('patient.home.currentCare')} />
          <ResourceStates view={encounters} testID="patient-encounters" notFound={<NoEncounter />}>
            {({ items }) =>
              items.length === 0 ? (
                <NoEncounter />
              ) : items.length === 1 ? (
                <View style={{ gap: 16 }}>
                  <EncounterCard encounter={items[0]} testID="patient-encounter-current" />
                  <AssistanceAction nav={nav} enabled={access.can('createAssistance')} />
                  {access.can('location') ? <LocationSection encounterId={items[0].encounterId} /> : null}
                  {access.can('careTeam') ? <CareTeamSection encounterId={items[0].encounterId} /> : null}
                </View>
              ) : (
                <View style={{ gap: 12 }}>
                  <InlineMessage tone="info" message={t('patient.home.multipleEncounters', { count: items.length })} testID="patient-multiple-encounters" />
                  <AssistanceAction nav={nav} enabled={access.can('createAssistance')} />
                  {items.map((e) => (
                    <EncounterCard key={e.encounterId} encounter={e} onOpen={() => nav.encounter(e.encounterId)} testID={`patient-encounter-${e.encounterId}`} />
                  ))}
                </View>
              )
            }
          </ResourceStates>

          {access.can('requests') ? <OpenRequests nav={nav} /> : null}

          <SectionTitle title={t('patient.home.more')} />
          <View accessibilityRole="list" style={{ gap: 4 }}>
            {access.can('requests') ? (
              <ListRow title={t('patient.requests.title')} subtitle={t('patient.requests.subtitle')} icon="pending" onPress={nav.requests} testID="patient-link-requests" />
            ) : null}
            {access.can('history') ? (
              <ListRow title={t('patient.history.title')} subtitle={t('patient.history.subtitle')} icon="history" onPress={nav.history} testID="patient-link-history" />
            ) : null}
            <ListRow title={t('patient.profile.title')} subtitle={t('patient.profile.subtitle')} icon="person" onPress={nav.profile} testID="patient-link-profile" />
          </View>

          <PlannedForPatient nav={nav} />
        </>
      ) : null}
    </>
  );
}

function NoEncounter() {
  const { t } = useI18n();
  return <EmptyState title={t('patient.encounter.noneTitle')} body={t('patient.encounter.noneBody')} testID="patient-no-encounter" />;
}

/** The single primary action of the patient workspace (One Click). */
function AssistanceAction({ nav, enabled }: { readonly nav: PatientNav; readonly enabled: boolean }) {
  const { t } = useI18n();
  if (!enabled) return null;
  return (
    <PrimaryButton
      label={t('patient.assistance.cta')}
      icon="add"
      size="comfortable"
      onPress={nav.assistance}
      accessibilityHint={t('patient.assistance.ctaHint')}
      testID="patient-request-help"
    />
  );
}

function OpenRequests({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const failureText = useFailureText();
  const list = useCursorPagination<PatientRequest>({ fetchPage: api.requestsPage('OPEN'), getKey: (r) => r.requestId, queryKey: 'open', limit: 5 });
  const f = failureText(pageFailure(list.error));
  if (list.isInitialLoading) return <LoadingState testID="patient-open-requests-loading" />;
  return (
    <View style={{ gap: 8 }}>
      <SectionTitle title={t('patient.home.openRequests')} />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(r) => r.requestId}
        renderItem={(r) => <RequestRow request={r} onOpen={() => nav.request(r.requestId)} testID={`patient-open-request-${r.requestId}`} />}
        isInitialLoading={false}
        error={list.error}
        errorMessage={f.message}
        errorRequestId={f.requestId}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        loadMoreError={list.loadMoreError}
        onLoadMore={list.loadMore}
        onRetry={list.retry}
        emptyTitle={t('patient.requests.noneOpenTitle')}
        emptyBody={t('patient.requests.noneOpenBody')}
        testID="patient-open-requests"
      />
    </View>
  );
}

/**
 * Extension points: implemented workspaces (P16.06 Appointments, Cleaning)
 * are navigable when the member may enter them; the rest stay "planned".
 */
function PlannedForPatient({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  const access = usePatientAccess();
  const permissions = access.ready?.permissions ?? null;
  const points = patientExtensionPoints(permissions);
  const open = nav.workspace;
  const available = points.filter((p) => p.workspace && open && canEnterWorkspace(permissions, p.workspace));
  const planned = points.filter((p) => !available.includes(p));
  return (
    <>
      {available.length > 0 ? (
        <View style={{ gap: 8 }} accessibilityRole="list" testID="patient-services">
          <SectionTitle title={t('patient.services.title')} description={t('patient.services.body')} />
          {available.map((p) => (
            <ListRow key={p.id} title={t(p.titleKey)} icon={p.workspace === 'appointments' ? 'calendar' : 'check'} onPress={() => open!(p.workspace!)} testID={`patient-service-${p.id}`} />
          ))}
        </View>
      ) : null}
      {planned.length > 0 ? <PlannedList planned={planned} /> : null}
    </>
  );
}

function PlannedList({ planned }: { readonly planned: ReturnType<typeof patientExtensionPoints> }) {
  const { t } = useI18n();
  return (
    <View style={{ gap: 8 }} testID="patient-planned">
      <SectionTitle title={t('workspace.deferred.title')} description={t('patient.planned.body')} />
      {planned.map((p) => (
        <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }} testID={`patient-planned-${p.id}`}>
          <AppText variant="bodyStrong">{t(p.titleKey)}</AppText>
          <StatusBadge kind="feedback" tone="neutral" label={t('workspace.deferred.status')} />
        </View>
      ))}
    </View>
  );
}
