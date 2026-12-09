import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { FilterChips, ListRow } from '@/design-system/components/collections/Collections';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { LoadingState } from '@/design-system/components/StateViews';
import { TextField } from '@/design-system/components/TextField';
import { isBackendUuid } from '@/features/care/contract-guards';
import { useOpsReady } from '@/features/ops/OpsShared';
import { canOp } from '@/features/ops/ops-access';
import { useApiResource } from '@/features/patient/patient-state';
import { ResourceStates } from '@/features/patient/screens/PatientShared';
import { useI18n } from '@/localization/LocalizationProvider';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { CommunicationActions, choice, NoCommunicationResults, PageFailure, SettingsSection } from './CommunicationShared';
import { communicationData, communicationPage, communicationPageQuery, useCommunicationApi } from './communication-api';
import { CATEGORIES, CHANNELS, MAX_VERSION, type CommunicationData } from './communication-contract';

type Category = typeof CATEGORIES[number];
type Channel = typeof CHANNELS[number];

export function PreferencesPanel() {
  const api = useCommunicationApi();
  const { t } = useI18n();
  const query = useApiResource('notification-preferences', async () => communicationData(await api('listNotificationPreferences', {})));
  return (
    <SettingsSection title={t('comm.preferences')}>
      <ResourceStates view={query} testID="comm-preferences" notFound={<NoCommunicationResults />}>
        {(data) => <PreferenceForm data={data} refresh={query.reload} refreshing={query.status === 'ready' && query.refreshing} />}
      </ResourceStates>
    </SettingsSection>
  );
}

function PreferenceForm({ data, refresh, refreshing }: {
  readonly data: CommunicationData<'listNotificationPreferences'>;
  readonly refresh: () => void;
  readonly refreshing: boolean;
}) {
  const { t } = useI18n();
  const api = useCommunicationApi();
  const [category, setCategory] = useState<Category>('WORKFLOW');
  const [channel, setChannel] = useState<Channel>('IN_APP');
  const row = data.items.find((item) => item.category === category && item.channel === channel);
  const enabled = row?.enabled ?? data.defaultEnabledChannels.includes(channel);
  const expectedVersion = row?.revision ?? 0;
  const action = {
    kind: 'setNotificationPreference' as const,
    body: { category, channel, expectedVersion, enabled: !enabled },
  };
  return (
    <View style={{ gap: 12 }} testID="comm-preferences">
      <AppText tone="secondary">{t('comm.preferencePolicy')}</AppText>
      <FilterChips label={t('comm.filter')} testID="comm-pref-category" selected={[category]} onChange={(next) => { const value = next.at(-1); if (value) setCategory(value); }}
        options={CATEGORIES.map((value) => ({ value, label: t('comm.cat.' + value as 'comm.cat.WORKFLOW') }))} />
      <FilterChips label={t('comm.channel')} testID="comm-pref-channel" selected={[channel]} onChange={(next) => { const value = next.at(-1); if (value) setChannel(value); }}
        options={CHANNELS.map((value) => ({ value, label: t('comm.channel.' + value as 'comm.channel.IN_APP') }))} />
      <AppText testID="comm-preference-value">{t(enabled ? 'comm.on' : 'comm.off')}</AppText>
      <CommunicationActions
        choices={expectedVersion <= MAX_VERSION ? [choice(action, enabled ? 'comm.disable' : 'comm.enable', 'comm-preference-toggle')] : []}
        run={(cmd, key) => api(cmd.kind, { body: cmd.body, idempotencyKey: key })}
        onConfirmed={refresh} onRefresh={refresh} refreshing={refreshing} nextDraft testID="comm-preference-command"
      />
    </View>
  );
}

export function EndpointsPanel() {
  const api = useCommunicationApi();
  const { t } = useI18n();
  const [reference, setReference] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const view = useCursorPagination<CommunicationData<'listMyNotificationEndpoints'>[number]>({
    queryKey: 'communication-endpoints',
    getKey: (row) => row.endpointId,
    fetchPage: async ({ cursor, limit, signal }) =>
      communicationPage(await api('listMyNotificationEndpoints', { query: communicationPageQuery(cursor, limit), signal })),
  });
  const action = { kind: 'registerNotificationEndpoint' as const, endpointReference: reference.trim() };
  return (
    <SettingsSection title={t('comm.endpoints')}>
      <AppText tone="secondary">{t('comm.endpointBoundary')}</AppText>
      <TextField label={t('comm.endpointReference')} value={reference} onChangeText={setReference} maxLength={36} autoCapitalize="none" testID="comm-endpoint-reference" />
      <CommunicationActions
        choices={isBackendUuid(action.endpointReference) ? [choice(action, 'comm.register', 'comm-endpoint-register')] : []}
        run={(command, key) => api(command.kind, { body: { channel: 'PUSH', endpointReference: command.endpointReference }, idempotencyKey: key })}
        onConfirmed={(_command, result) => {
          setSelected(result.data.endpointId);
          view.refresh();
        }}
        onRefresh={view.refresh} refreshing={view.refreshing} nextDraft testID="comm-register-command"
      />
      {view.isInitialLoading ? <LoadingState testID="comm-endpoints-loading" /> : null}
      {view.error ? <PageFailure error={view.error} retry={view.retry} /> : null}
      {!view.isInitialLoading && !view.error && !view.items.length ? <NoCommunicationResults testID="comm-endpoints-empty" /> : null}
      {view.items.map((endpoint) => (
        <ListRow key={endpoint.endpointId} title={t('comm.channel.' + endpoint.channel as 'comm.channel.PUSH')} subtitle={t('comm.endpoint.' + endpoint.status as 'comm.endpoint.PENDING')}
          onPress={() => setSelected(endpoint.endpointId)} testID={'comm-endpoint-' + endpoint.endpointId} />
      ))}
      {view.hasMore ? <SecondaryButton label={t('comm.more')} onPress={view.loadMore} loading={view.loadingMore} testID="comm-endpoint-more" /> : null}
      {view.refreshError ? <PageFailure error={view.refreshError} retry={view.refresh} /> : null}
      {view.loadMoreError ? <PageFailure error={view.loadMoreError} retry={view.loadMore} /> : null}
      {selected ? <EndpointDetail key={selected} id={selected} refreshList={view.refresh} /> : null}
    </SettingsSection>
  );
}

function EndpointDetail({ id, refreshList }: { readonly id: string; readonly refreshList: () => void }) {
  const { t } = useI18n();
  const api = useCommunicationApi();
  const query = useApiResource(id, async () => communicationData(await api('readMyNotificationEndpoint', { pathParams: { endpointId: id } })));
  const refresh = () => { query.reload(); refreshList(); };
  return (
    <ResourceStates view={query} testID="comm-endpoint-detail" notFound={<NoCommunicationResults />}>
      {(endpoint) => (
        <View style={{ gap: 8 }} testID="comm-endpoint-detail">
          <InlineMessage tone="info" message={t('comm.endpoint.' + endpoint.status as 'comm.endpoint.PENDING')} />
          <SecondaryButton label={t('comm.refresh')} onPress={refresh} testID="comm-endpoint-refresh" />
          <CommunicationActions
            choices={endpoint.status !== 'REVOKED' ? [choice({ kind: 'revokeNotificationEndpoint' }, 'comm.revoke', 'comm-endpoint-revoke', 'comm.revokeConfirm')] : []}
            run={(command, key) => api(command.kind, { pathParams: { endpointId: id }, body: {}, idempotencyKey: key })}
            onConfirmed={refresh} onRefresh={refresh} testID="comm-revoke-command"
          />
        </View>
      )}
    </ResourceStates>
  );
}

export function OversightPanel() {
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  return (
    <SettingsSection title={t('comm.oversight')}>
      {canOp(permissions, 'readCommunicationOperationalAudit') ? <AuditPanel /> : null}
      {canOp(permissions, 'readNotificationRealtimeMetrics') ? <MetricsPanel /> : null}
    </SettingsSection>
  );
}

function AuditPanel() {
  const { t } = useI18n();
  const api = useCommunicationApi();
  const [draft, setDraft] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const id = requestId ?? '';
  const view = useApiResource(requestId, async () => communicationData(await api('readCommunicationOperationalAudit', { pathParams: { requestId: id } })));
  return (
    <View style={{ gap: 8 }} testID="comm-audit">
      <TextField label={t('comm.requestId')} value={draft} onChangeText={setDraft} maxLength={36} autoCapitalize="none" testID="comm-audit-request" />
      <SecondaryButton label={t('comm.audit')} disabled={!isBackendUuid(draft.trim())} onPress={() => {
        if (draft.trim() === requestId) view.reload();
        else setRequestId(draft.trim());
      }} testID="comm-audit-read" />
      {requestId ? (
        <ResourceStates view={view} testID="comm-audit-results" notFound={<NoCommunicationResults />}>
          {(audit) => audit.items.length ? audit.items.map((event) => (
            <ListRow key={event.source + ':' + event.eventId} title={event.eventType} subtitle={event.source} testID="comm-audit-event" />
          )) : <NoCommunicationResults />}
        </ResourceStates>
      ) : null}
    </View>
  );
}

function MetricsPanel() {
  const { t } = useI18n();
  const api = useCommunicationApi();
  const view = useApiResource('communication-metrics', async () => communicationData(await api('readNotificationRealtimeMetrics', {})));
  return (
    <SettingsSection title={t('comm.metrics')}>
      <ResourceStates view={view} testID="comm-metrics" notFound={<NoCommunicationResults />}>
        {(data) => <AppText testID="comm-active-connections">{t('comm.activeConnections', { count: data.activeConnections })}</AppText>}
      </ResourceStates>
      <SecondaryButton label={t('comm.refresh')} onPress={view.reload} testID="comm-metrics-refresh" />
    </SettingsSection>
  );
}
