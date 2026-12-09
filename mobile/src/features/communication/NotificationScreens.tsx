import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { DetailList } from '@/design-system/components/display/Display';
import { FilterChips, ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { LoadingState } from '@/design-system/components/StateViews';
import { isBackendUuid, isInstant } from '@/features/care/contract-guards';
import { useOpsReady, OpsScreen, useHospitalTimeText } from '@/features/ops/OpsShared';
import { canOp } from '@/features/ops/ops-access';
import { useApiResource } from '@/features/patient/patient-state';
import { ResourceStates } from '@/features/patient/screens/PatientShared';
import { useI18n } from '@/localization/LocalizationProvider';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useCommunication, type InboxRow } from './CommunicationProvider';
import { CommunicationActions, choice, NoCommunicationResults, PageFailure, RealtimeIndicator, useReconcilableResource } from './CommunicationShared';
import { communicationData, communicationPage, communicationPageQuery, useCommunicationApi } from './communication-api';
import { CATEGORIES, type CommunicationData } from './communication-contract';
import { relatedTarget, type CommunicationNav } from './communication-navigation';
import { ConversationEntry } from './ThreadScreen';

type Category = typeof CATEGORIES[number];
type Notice = CommunicationData<'readPersonalNotification'>;

export function InboxPanel({ history, nav }: { readonly history: boolean; readonly nav: CommunicationNav }) {
  const api = useCommunicationApi();
  const { t } = useI18n();
  const time = useHospitalTimeText();
  const communication = useCommunication();
  const [category, setCategory] = useState<Category | 'all'>('all');
  const cached = communication?.inbox.page;
  const revision = communication?.inbox.revision;
  const categories = useApiResource('notification-categories', async () => communicationData(await api('listNotificationCategories', {})));
  const view = useCursorPagination<InboxRow>({
    queryKey: (history ? 'history' : 'inbox') + ':' + category + ':' + (revision ?? 0),
    getKey: (row) => row.recipientId,
    fetchPage: async ({ cursor, limit, signal }) => {
      if (!history && category === 'all' && cursor === null && cached) return cached;
      const query = { ...communicationPageQuery(cursor, limit), ...(category === 'all' ? {} : { category }) };
      return history
        ? communicationPage(await api('listNotificationHistory', { query, signal }))
        : communicationPage(await api('listNotificationInbox', { query, signal }));
    },
  });
  const refresh = () => {
    if (communication) void communication.refresh();
    view.refresh();
  };
  return (
    <View style={{ gap: 12 }} testID={history ? 'screen-comm-history' : 'screen-comm-inbox'}>
      <RealtimeIndicator />
      {communication?.inbox.error && cached ? <InlineMessage tone="warning" message={t('comm.stale')} /> : null}
      <ResourceStates view={categories} testID="comm-categories" notFound={<NoCommunicationResults />}>
        {(catalog) => (
          <FilterChips
            label={t('comm.filter')} selected={[category]} onChange={(next) => setCategory(next.at(-1) ?? 'all')} testID="comm-category"
            options={[{ value: 'all' as const, label: t('comm.all') }, ...catalog.items.map((value) => ({ value, label: t('comm.cat.' + value as 'comm.cat.WORKFLOW') }))]}
          />
        )}
      </ResourceStates>
      <SecondaryButton label={t('comm.refresh')} onPress={refresh} loading={view.refreshing} testID="comm-inbox-refresh" />
      {view.isInitialLoading ? <LoadingState testID="comm-list-loading" /> : null}
      {view.error ? <PageFailure error={view.error} retry={view.retry} /> : null}
      {!view.isInitialLoading && !view.error && !view.items.length ? <NoCommunicationResults testID="comm-list-empty" /> : null}
      {view.items.map((row) => (
        <ListRow
          key={row.recipientId}
          title={t('comm.cat.' + row.category as 'comm.cat.WORKFLOW')}
          subtitle={isInstant(row.createdAt) ? time(row.createdAt) : t('comm.unavailable')}
          status={{ label: t(row.readAt ? 'comm.readStatus' : 'comm.unreadStatus'), tone: 'neutral' }}
          testID={'comm-notification-' + row.recipientId}
          onPress={() => {
            communication?.remember('notification', row.recipientId);
            nav.notification(row.recipientId);
          }}
        />
      ))}
      {view.hasMore ? <SecondaryButton label={t('comm.more')} onPress={view.loadMore} loading={view.loadingMore} testID="comm-list-more" /> : null}
      {view.refreshError ? <PageFailure error={view.refreshError} retry={refresh} /> : null}
      {view.loadMoreError ? <PageFailure error={view.loadMoreError} retry={view.loadMore} /> : null}
    </View>
  );
}

export function NotificationScreen({ recipientId, nav }: { readonly recipientId: unknown; readonly nav: CommunicationNav }) {
  const { permissions } = useOpsReady();
  const communication = useCommunication();
  const { t } = useI18n();
  const id = isBackendUuid(recipientId) ? recipientId : null;
  const allowed = id !== null && communication?.hasTarget('notification', id) === true && canOp(permissions, 'readPersonalNotification');
  return (
    <OpsScreen nav={nav} workspace="notifications" allowed={allowed} title={t('comm.notification')} testID="screen-comm-notification">
      {allowed && id ? <NotificationBody recipientId={id} nav={nav} key={id} /> : null}
      <SecondaryButton label={t('comm.inbox')} onPress={nav.hub} testID="comm-notification-back" />
    </OpsScreen>
  );
}

function NotificationBody({ recipientId, nav }: { readonly recipientId: string; readonly nav: CommunicationNav }) {
  const api = useCommunicationApi();
  const load = useCallback(async (signal: AbortSignal) => communicationData(await api('readPersonalNotification', { pathParams: { recipientId }, signal })), [api, recipientId]);
  const view = useReconcilableResource(load, true);
  return (
    <ResourceStates view={view} testID="comm-notification" notFound={<NoCommunicationResults />}>
      {(notice) => <NotificationDetails notice={notice} nav={nav} reload={view.reload} refreshing={view.status === 'ready' && view.refreshing} />}
    </ResourceStates>
  );
}

type NoticeAction = { readonly kind: 'acknowledgeNotification' | 'archiveNotification' | 'markNotificationRead' };

function NotificationDetails({ notice, nav, reload, refreshing }: {
  readonly notice: Notice;
  readonly nav: CommunicationNav;
  readonly reload: () => void;
  readonly refreshing: boolean;
}) {
  const { t } = useI18n();
  const time = useHospitalTimeText();
  const { permissions } = useOpsReady();
  const api = useCommunicationApi();
  const communication = useCommunication();
  const [trace, setTrace] = useState(false);
  const { recipientId, requestId, readAt, acknowledgedAt, archivedAt, acknowledgmentDueAt } = notice;
  const timeOf = (value: unknown) => isInstant(value) ? time(value) : t('comm.unavailable');
  const choices = [];
  if (!archivedAt && !readAt && canOp(permissions, 'markNotificationRead')) choices.push(choice<NoticeAction>({ kind: 'markNotificationRead' }, 'comm.read', 'comm-notice-read'));
  if (!archivedAt && acknowledgmentDueAt && !acknowledgedAt && canOp(permissions, 'acknowledgeNotification')) {
    choices.push(choice<NoticeAction>({ kind: 'acknowledgeNotification' }, 'comm.ack', 'comm-notice-ack', 'comm.ackBoundary'));
  }
  if (!archivedAt && readAt && (!acknowledgmentDueAt || acknowledgedAt) && canOp(permissions, 'archiveNotification')) {
    choices.push(choice<NoticeAction>({ kind: 'archiveNotification' }, 'comm.archive', 'comm-notice-archive', 'comm.archiveConfirm'));
  }
  const refresh = () => {
    // Keep the last authoritative detail visible during reconciliation.
    if (communication) void communication.refresh().then((ok) => { if (!ok) reload(); });
    else reload();
  };
  useEffect(() => {
    if (requestId) communication?.remember('request', requestId);
  }, [communication, requestId]);

  return (
    <View style={{ gap: 12 }}>
      <AppText accessibilityRole="header" variant="heading" testID="comm-notice-title">{notice.title}</AppText>
      <AppText testID="comm-notice-body">{notice.body}</AppText>
      <DetailList items={[
        { label: t('comm.filter'), value: t('comm.cat.' + notice.category as 'comm.cat.WORKFLOW') },
        { label: t(readAt ? 'comm.readStatus' : 'comm.unreadStatus'), value: timeOf(readAt ?? notice.createdAt) },
        ...(acknowledgedAt ? [{ label: t('comm.acknowledged'), value: timeOf(acknowledgedAt) }] : []),
        ...(acknowledgmentDueAt && !acknowledgedAt ? [{ label: t('comm.ackDue'), value: timeOf(acknowledgmentDueAt) }] : []),
        ...(archivedAt ? [{ label: t('comm.archived'), value: timeOf(archivedAt) }] : []),
      ]} />
      {notice.escalation ? <InlineMessage tone="warning" message={t('comm.escalation')} /> : null}
      <AppText tone="secondary">{t('comm.ackBoundary')}</AppText>
      <CommunicationActions
        nextDraft choices={choices}
        run={(action) => api(action.kind, { pathParams: { recipientId }, body: {} })}
        onConfirmed={refresh} onRefresh={refresh} refreshing={refreshing} testID="comm-notice-command"
      />
      {requestId ? <ConversationEntry requestId={requestId} nav={nav} /> : null}
      {canOp(permissions, 'traceOwnCommunicationNotification') ? (
        trace ? <TraceBody recipientId={recipientId} nav={nav} /> :
          <SecondaryButton label={t('comm.trace')} onPress={() => setTrace(true)} testID="comm-trace-open" />
      ) : <AppText tone="secondary">{t('comm.relatedUnavailable')}</AppText>}
    </View>
  );
}

function TraceBody({ recipientId, nav }: { readonly recipientId: string; readonly nav: CommunicationNav }) {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const api = useCommunicationApi();
  const view = useApiResource(recipientId, async () => communicationData(await api('traceOwnCommunicationNotification', { pathParams: { recipientId } })));
  return (
    <ResourceStates view={view} testID="comm-trace" notFound={<NoCommunicationResults />}>
      {(trace) => {
        const target = relatedTarget(trace.kind, trace.resourceId, permissions);
        return (
          <View style={{ gap: 8 }} testID="comm-trace">
            <AppText variant="heading">{t('comm.trace')}</AppText>
            <AppText>{trace.kind}</AppText>
            {trace.jobs?.map((job) => (
              <AppText key={job.jobId}>{t('comm.channel.' + job.channel as 'comm.channel.PUSH')} · {t('comm.delivery.' + job.status as 'comm.delivery.QUEUED')}</AppText>
            ))}
            {target ? <SecondaryButton label={t('comm.requestContext')} onPress={() => nav.related(target)} testID="comm-related-open" /> :
              <AppText tone="secondary">{t('comm.relatedUnavailable')}</AppText>}
          </View>
        );
      }}
    </ResourceStates>
  );
}
