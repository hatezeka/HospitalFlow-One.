/**
 * Building blocks shared by the patient screens (P16.04). They only arrange
 * P16.02 components; no new visual system is introduced.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { EmptyState, ErrorState, LoadingState } from '@/design-system/components/StateViews';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { useI18n } from '@/localization/LocalizationProvider';
import { canEnterWorkspace } from '@/navigation/workspace-catalog';
import { canPresentOperation } from '@/navigation/operation-access';
import { failureFeedback } from '@/navigation/api-feedback';
import { AccessDenied, AuthorizedScreen, useReady } from '@/navigation/screens/WorkspaceScreens';
import { ScreenTitle } from '@/navigation/screens/shared';
import type { ApiFailure } from '@/services/api/client/api-client';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { usePatientApi } from '../patient-api';
import { PATIENT_OPERATIONS, type CareTeamAssignment, type PatientEncounter, type PatientOperationKey, type PatientRequest } from '../patient-contracts';
import { careTeamDuty, encounterStatus, encounterType, requestStatus, shortRef, usePatientTime } from '../patient-presentation';
import { pageFailure, useApiResource, type ResourceView } from '../patient-state';

/** Navigation targets of the patient workspace (provided by the routes). */
export type PatientNav = {
  readonly home: () => void;
  readonly account: () => void;
  readonly profile: () => void;
  readonly assistance: () => void;
  readonly requests: () => void;
  readonly request: (requestId: string) => void;
  readonly history: () => void;
  readonly encounter: (encounterId: string) => void;
  /** P16.06: implemented workspaces opened from the patient home. */
  readonly workspace?: (id: 'appointments' | 'cleaning' | 'nutrition') => void;
};

/** Presentation access for the patient workspace in the selected hospital. */
export function usePatientAccess() {
  const ready = useReady();
  const permissions = ready?.permissions ?? null;
  return {
    ready,
    entered: ready !== null && canEnterWorkspace(permissions, 'patient'),
    can: (key: PatientOperationKey) => canPresentOperation(permissions, PATIENT_OPERATIONS[key]),
  };
}

/**
 * Screen frame for every patient route: shared header, and "access denied"
 * (with no data request) when the operation the screen needs is not allowed.
 */
export function PatientScreen({
  nav,
  requires,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: PatientNav;
  readonly requires: PatientOperationKey;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: ReactNode;
}) {
  const access = usePatientAccess();
  if (!access.ready) return null;
  if (!access.entered || !access.can(requires)) {
    return (
      <AuthorizedScreen onOpenAccount={nav.account} testID={`${testID}-denied`}>
        <AccessDenied onGoHome={nav.home} />
      </AuthorizedScreen>
    );
  }
  return (
    <AuthorizedScreen onOpenAccount={nav.account} testID={testID}>
      <ScreenTitle title={title} subtitle={subtitle} />
      {children}
    </AuthorizedScreen>
  );
}

export function useFailureText() {
  const { t } = useI18n();
  return (failure: ApiFailure | null) => {
    const f = failure ? failureFeedback(failure) : null;
    return f ? { message: t(f.messageKey), requestId: f.requestId } : { message: undefined, requestId: null };
  };
}

/** Loading / error / not-found presentation of a single resource. */
export function ResourceStates<T>({
  view,
  notFound,
  testID,
  children,
}: {
  readonly view: ResourceView<T> & { readonly reload: () => void };
  readonly notFound: ReactNode;
  readonly testID: string;
  readonly children: (data: T) => ReactNode;
}) {
  const failureText = useFailureText();
  if (view.status === 'loading') return <LoadingState testID={`${testID}-loading`} />;
  if (view.status === 'notFound') return <>{notFound}</>;
  if (view.status === 'error') {
    const f = failureText(view.failure);
    return <ErrorState message={f.message} requestId={f.requestId} onRetry={view.reload} testID={`${testID}-error`} />;
  }
  return <>{children(view.data)}</>;
}

export function EncounterCard({ encounter, onOpen, testID }: { readonly encounter: PatientEncounter; readonly onOpen?: () => void; readonly testID?: string }) {
  const { t } = useI18n();
  const time = usePatientTime();
  return (
    <InfoCard
      title={encounterType(t, encounter.type)}
      subtitle={t('patient.encounter.reference', { ref: shortRef(encounter.encounterId) })}
      status={encounterStatus(t, encounter.status)}
      icon="bed"
      testID={testID}
      footer={onOpen ? <SecondaryButton label={t('patient.encounter.open')} icon="chevronRight" onPress={onOpen} testID={testID ? `${testID}-open` : undefined} /> : undefined}>
      <DetailList items={[{ label: t('patient.encounter.openedAt'), value: time(encounter.openedAt) }]} />
    </InfoCard>
  );
}

/** Current location of one encounter, identifiers only (no invented names). */
export function LocationSection({ encounterId, testID = 'patient-location' }: { readonly encounterId: string; readonly testID?: string }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const time = usePatientTime();
  const view = useApiResource(encounterId, () => api.location(encounterId));
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <AppText variant="heading" accessibilityRole="header">
        {t('patient.location.title')}
      </AppText>
      <ResourceStates
        view={view}
        testID={testID}
        notFound={<InlineMessage tone="info" message={t('patient.location.none')} testID={`${testID}-none`} />}>
        {(location) => (
          <View style={{ gap: 8 }}>
            <DetailList
              testID={`${testID}-details`}
              items={[
                { label: t('patient.location.place'), value: t('patient.ref', { ref: shortRef(location.locationId) }) },
                { label: t('patient.location.room'), value: location.roomId ? t('patient.ref', { ref: shortRef(location.roomId) }) : t('patient.location.notAssigned') },
                { label: t('patient.location.bed'), value: location.bedId ? t('patient.ref', { ref: shortRef(location.bedId) }) : t('patient.location.notAssigned') },
                { label: t('patient.location.since'), value: time(location.startedAt) },
              ]}
            />
            <AppText variant="caption" tone="secondary">
              {t('patient.location.namesUnavailable')}
            </AppText>
          </View>
        )}
      </ResourceStates>
    </View>
  );
}

/** Current care-team assignments of one encounter (duty and start only). */
export function CareTeamSection({ encounterId, testID = 'patient-care-team' }: { readonly encounterId: string; readonly testID?: string }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const time = usePatientTime();
  const failureText = useFailureText();
  const list = useCursorPagination<CareTeamAssignment>({
    fetchPage: api.careTeamPage(encounterId),
    getKey: (a) => a.assignmentId,
    queryKey: encounterId,
    limit: 20,
  });
  const f = failureText(pageFailure(list.error));
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="heading" accessibilityRole="header">
        {t('patient.careTeam.title')}
      </AppText>
      <AppText variant="caption" tone="secondary">
        {t('patient.careTeam.scope')}
      </AppText>
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(a) => a.assignmentId}
        renderItem={(a) => (
          <ListRow
            title={careTeamDuty(t, a.duty)}
            subtitle={t('patient.careTeam.since', { time: time(a.startedAt) })}
            icon="team"
            testID={`${testID}-${a.assignmentId}`}
          />
        )}
        isInitialLoading={list.isInitialLoading}
        error={list.error}
        errorMessage={f.message}
        errorRequestId={f.requestId}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        loadMoreError={list.loadMoreError}
        onLoadMore={list.loadMore}
        onRetry={list.retry}
        emptyTitle={t('patient.careTeam.emptyTitle')}
        emptyBody={t('patient.careTeam.emptyBody')}
        testID={testID}
      />
    </View>
  );
}

export function RequestRow({ request, onOpen, testID }: { readonly request: PatientRequest; readonly onOpen: () => void; readonly testID?: string }) {
  const { t } = useI18n();
  const time = usePatientTime();
  return (
    <ListRow
      title={t('patient.request.rowTitle', { ref: shortRef(request.requestId) })}
      subtitle={t('patient.request.createdAt', { time: time(request.createdAt) })}
      status={requestStatus(t, request.status)}
      icon="pending"
      onPress={onOpen}
      accessibilityHint={t('patient.request.openHint')}
      testID={testID}
    />
  );
}

export function SectionTitle({ title, description }: { readonly title: string; readonly description?: string }) {
  const theme = useAppTheme();
  return (
    <View style={{ gap: theme.spacing.xxs, marginTop: theme.spacing.sm }}>
      <AppText variant="heading" accessibilityRole="header">
        {title}
      </AppText>
      {description ? <AppText tone="secondary">{description}</AppText> : null}
    </View>
  );
}

export { EmptyState };
