/**
 * Own requests and assistance progress (P16.04, MOB-PAT-11/12/13).
 *
 * Progress uses `readOwnPatientAssistanceProgress`; when that projection is
 * not available for a request (404) the basic `readOwnPatientRequest` view is
 * shown instead. Counters are displayed exactly as the server reports them:
 * no estimated times, no derived percentages, no clinical reading of
 * escalations, and an unknown status is never shown as completed.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { CollectionList, FilterChips } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard } from '@/design-system/components/display/Display';
import { EmptyState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import { isBackendUuid } from '@/services/api/contracts';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { usePatientApi, type RequestStatusFilter } from '../patient-api';
import type { AssistanceProgress, PatientRequest } from '../patient-contracts';
import { requestStatus, shortRef, usePatientTime } from '../patient-presentation';
import { pageFailure, useApiResource } from '../patient-state';
import { PatientScreen, RequestRow, ResourceStates, SectionTitle, useFailureText, usePatientAccess, type PatientNav } from './PatientShared';

const REQUEST_FILTERS: readonly RequestStatusFilter[] = ['OPEN', 'COMPLETED', 'CANCELLED'];

export function PatientRequestsScreen({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  return (
    <PatientScreen nav={nav} requires="requests" title={t('patient.requests.title')} subtitle={t('patient.requests.subtitle')} testID="screen-patient-requests">
      <RequestsList nav={nav} />
      <SecondaryButton label={t('patient.nav.back')} onPress={nav.home} testID="patient-requests-home" />
    </PatientScreen>
  );
}

/** Rendered only inside the authorized frame, so a denied screen makes no request. */
function RequestsList({ nav }: { readonly nav: PatientNav }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const failureText = useFailureText();
  const [filter, setFilter] = useState<RequestStatusFilter[]>([]);
  const status = filter[0] ?? null;
  const list = useCursorPagination<PatientRequest>({ fetchPage: api.requestsPage(status), getKey: (r) => r.requestId, queryKey: status ?? 'all', limit: 20 });
  const f = failureText(pageFailure(list.error));
  return (
    <>
      <FilterChips
        label={t('patient.requests.filter')}
        options={REQUEST_FILTERS.map((s) => ({ value: s, label: requestStatus(t, s).label }))}
        selected={filter}
        onChange={(next) => setFilter(next.length > 0 ? [next[next.length - 1]] : [])}
        testID="patient-requests-filter"
      />
      <CollectionList
        virtualized={false}
        items={list.items}
        keyExtractor={(r) => r.requestId}
        renderItem={(r) => <RequestRow request={r} onOpen={() => nav.request(r.requestId)} testID={`patient-request-${r.requestId}`} />}
        isInitialLoading={list.isInitialLoading}
        error={list.error}
        errorMessage={f.message}
        errorRequestId={f.requestId}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        loadMoreError={list.loadMoreError}
        refreshing={list.refreshing}
        refreshError={list.refreshError}
        onLoadMore={list.loadMore}
        onRefresh={list.refresh}
        onRetry={list.retry}
        emptyTitle={t('patient.requests.emptyTitle')}
        emptyBody={t('patient.requests.emptyBody')}
        testID="patient-requests"
      />
      <SecondaryButton label={t('patient.refresh')} icon="refresh" onPress={list.refresh} disabled={list.refreshing || list.isInitialLoading} testID="patient-requests-refresh" />
    </>
  );
}

export function PatientRequestProgressScreen({ nav, requestId }: { readonly nav: PatientNav; readonly requestId: unknown }) {
  const { t } = useI18n();
  const access = usePatientAccess();
  const unavailable = <EmptyState title={t('patient.progress.unavailableTitle')} body={t('patient.progress.unavailableBody')} testID="patient-progress-unavailable" />;
  return (
    <PatientScreen nav={nav} requires="requestDetail" title={t('patient.progress.title')} testID="screen-patient-progress">
      {!isBackendUuid(requestId) ? (
        unavailable
      ) : access.can('progress') ? (
        <Progress requestId={requestId} unavailable={unavailable} />
      ) : (
        <BasicRequest requestId={requestId} unavailable={unavailable} />
      )}
      <SecondaryButton label={t('patient.requests.title')} onPress={nav.requests} testID="patient-progress-requests" />
    </PatientScreen>
  );
}

function Progress({ requestId, unavailable }: { readonly requestId: string; readonly unavailable: React.ReactElement }) {
  const api = usePatientApi();
  const progress = useApiResource(`progress:${requestId}`, () => api.progress(requestId));
  return (
    <ResourceStates view={progress} testID="patient-progress" notFound={<BasicRequest requestId={requestId} unavailable={unavailable} />}>
      {(p) => <ProgressView progress={p} onRefresh={progress.reload} refreshing={progress.status === 'ready' && progress.refreshing} />}
    </ResourceStates>
  );
}

function BasicRequest({ requestId, unavailable }: { readonly requestId: string; readonly unavailable: React.ReactElement }) {
  const { t } = useI18n();
  const api = usePatientApi();
  const time = usePatientTime();
  const detail = useApiResource(`request:${requestId}`, () => api.requestDetailRead(requestId));
  return (
    <ResourceStates view={detail} testID="patient-request-detail" notFound={unavailable}>
      {(r) => (
        <InfoCard title={t('patient.request.rowTitle', { ref: shortRef(r.requestId) })} status={requestStatus(t, r.status)} icon="pending" testID="patient-request-basic">
          <DetailList
            items={[
              { label: t('patient.progress.createdAt'), value: time(r.createdAt) },
              { label: t('patient.progress.updatedAt'), value: time(r.updatedAt) },
            ]}
          />
          <AppText variant="caption" tone="secondary">
            {t('patient.progress.basicOnly')}
          </AppText>
        </InfoCard>
      )}
    </ResourceStates>
  );
}

const TASK_ROWS = [
  ['pending', 'lifecycle.task.PENDING'],
  ['assigned', 'lifecycle.task.ASSIGNED'],
  ['accepted', 'lifecycle.task.ACCEPTED'],
  ['inProgress', 'lifecycle.task.IN_PROGRESS'],
  ['pendingVerification', 'lifecycle.task.PENDING_VERIFICATION'],
  ['verified', 'lifecycle.task.VERIFIED'],
  ['completed', 'lifecycle.task.COMPLETED'],
  ['cancelled', 'lifecycle.task.CANCELLED'],
] as const;

const VERIFICATION_ROWS = [
  ['pending', 'lifecycle.verification.PENDING'],
  ['approved', 'lifecycle.verification.APPROVED'],
  ['rejected', 'lifecycle.verification.REJECTED'],
  ['voided', 'lifecycle.verification.VOIDED'],
] as const;

function ProgressView({ progress, onRefresh, refreshing }: { readonly progress: AssistanceProgress; readonly onRefresh: () => void; readonly refreshing: boolean }) {
  const { t } = useI18n();
  const time = usePatientTime();
  const taskRows = TASK_ROWS.filter(([k]) => progress.tasks[k] > 0).map(([k, label]) => ({ label: t(label), value: String(progress.tasks[k]) }));
  const verificationRows = VERIFICATION_ROWS.filter(([k]) => progress.verifications[k] > 0).map(([k, label]) => ({
    label: t(label),
    value: String(progress.verifications[k]),
  }));
  const escalated = progress.escalations.open + progress.escalations.resolved > 0;
  return (
    <View style={{ gap: 16 }} testID="patient-progress-view">
      <InfoCard title={t('patient.request.rowTitle', { ref: shortRef(progress.requestId) })} status={requestStatus(t, progress.status)} icon="pending" testID="patient-progress-card">
        <DetailList
          items={[
            { label: t('patient.progress.createdAt'), value: time(progress.createdAt) },
            { label: t('patient.progress.updatedAt'), value: time(progress.updatedAt) },
            { label: t('patient.progress.encounter'), value: t('patient.ref', { ref: shortRef(progress.encounterId) }) },
          ]}
        />
      </InfoCard>
      {progress.description ? (
        <View style={{ gap: 4 }}>
          <SectionTitle title={t('patient.progress.yourDescription')} />
          <AppText testID="patient-progress-description">{progress.description}</AppText>
        </View>
      ) : null}
      <SectionTitle title={t('patient.progress.tasks')} description={t('patient.progress.tasksScope')} />
      {taskRows.length > 0 ? <DetailList items={taskRows} testID="patient-progress-tasks" /> : <AppText tone="secondary" testID="patient-progress-no-tasks">{t('patient.progress.noTasks')}</AppText>}
      {verificationRows.length > 0 ? (
        <>
          <SectionTitle title={t('patient.progress.verifications')} />
          <DetailList items={verificationRows} testID="patient-progress-verifications" />
        </>
      ) : null}
      {escalated ? (
        <>
          <SectionTitle title={t('patient.progress.escalations')} description={t('patient.progress.escalationsScope')} />
          <DetailList
            testID="patient-progress-escalations"
            items={[
              { label: t('patient.progress.escalationsOpen'), value: String(progress.escalations.open) },
              { label: t('patient.progress.escalationsResolved'), value: String(progress.escalations.resolved) },
            ]}
          />
        </>
      ) : null}
      <AppText variant="caption" tone="secondary">
        {t('patient.progress.noEstimate')}
      </AppText>
      <SecondaryButton label={t('patient.refresh')} icon="refresh" onPress={onRefresh} loading={refreshing} testID="patient-progress-refresh" />
    </View>
  );
}
