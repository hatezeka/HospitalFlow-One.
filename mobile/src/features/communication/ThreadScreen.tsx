import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { InlineMessage } from '@/design-system/components/feedback/Feedback';
import { LoadingState } from '@/design-system/components/StateViews';
import { TextField } from '@/design-system/components/TextField';
import { isBackendUuid, isInstant } from '@/features/care/contract-guards';
import { OpsScreen, useHospitalTimeText, useOpsReady } from '@/features/ops/OpsShared';
import { canOp } from '@/features/ops/ops-access';
import { ResourceStates } from '@/features/patient/screens/PatientShared';
import { useI18n } from '@/localization/LocalizationProvider';
import { useCursorPagination } from '@/services/pagination/use-cursor-pagination';

import { useCommunication } from './CommunicationProvider';
import { choice, CommunicationActions, NoCommunicationResults, PageFailure, SettingsSection, useReconcilableResource } from './CommunicationShared';
import { communicationData, communicationPage, communicationPageQuery, useCommunicationApi } from './communication-api';
import { type CommunicationData, isMessageText, MAX_MESSAGE_LENGTH, MAX_VERSION } from './communication-contract';
import { useCommunicationNav, type CommunicationNav } from './communication-navigation';

export function AuthorizedConversationEntry({ requestId }: { readonly requestId: string }) {
  const nav = useCommunicationNav();
  return <ConversationEntry requestId={requestId} nav={nav} />;
}

export function ConversationEntry({ requestId, nav }: { readonly requestId: string; readonly nav: CommunicationNav }) {
  const { t } = useI18n();
  const api = useCommunicationApi();
  const { permissions } = useOpsReady();
  const communication = useCommunication();
  if (!communication || !isBackendUuid(requestId) || !canOp(permissions, 'readContextualCommunicationThread')) return null;
  const known = communication.threadFor(requestId);
  if (known) return <SecondaryButton label={t('comm.openThread')} onPress={() => nav.thread(known)} testID="comm-thread-open" />;
  return (
    <View style={{ gap: 8 }}>
      <ExistingConversation requestId={requestId} nav={nav} />
      {canOp(permissions, 'createContextualCommunicationThread') ? <CommunicationActions
      choices={[choice({ kind: 'createContextualCommunicationThread', requestId }, 'comm.createThread', 'comm-thread-create')]}
      run={(action, key) => api(action.kind, { body: { requestId: action.requestId }, idempotencyKey: key })}
      onConfirmed={(action, result) => {
        communication.linkThread(action.requestId, result.data.threadId);
        nav.thread(result.data.threadId);
      }}
      onRefresh={() => { void communication.refresh(); }}
      testID="comm-thread-create-command"
      /> : null}
    </View>
  );
}

function ExistingConversation({ requestId, nav }: { readonly requestId: string; readonly nav: CommunicationNav }) {
  const { t } = useI18n();
  const api = useCommunicationApi();
  const communication = useCommunication();
  const [reference, setReference] = useState('');
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [requestId]);
  const checkReference = async () => {
    const threadId = reference.trim();
    if (!communication || pending.current || !isBackendUuid(threadId)) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setUnavailable(false);
    try {
      const result = await api('readContextualCommunicationThread', { pathParams: { threadId }, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (result.ok && result.data.data.threadId === threadId && result.data.data.requestId === requestId) {
        communication.linkThread(requestId, threadId);
        nav.thread(threadId);
      } else setUnavailable(true);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  return (
    <View style={{ gap: 8 }}>
      <TextField label={t('comm.threadReference')} value={reference} onChangeText={setReference} maxLength={36} autoCapitalize="none" testID="comm-existing-thread-reference" />
      <SecondaryButton label={t('comm.openThread')} onPress={checkReference} loading={loading} disabled={!isBackendUuid(reference.trim())} testID="comm-existing-thread-open" />
      {unavailable ? <InlineMessage tone="warning" message={t('comm.unavailable')} testID="comm-thread-unavailable" /> : null}
    </View>
  );
}

export function ThreadScreen({ threadId, nav }: { readonly threadId: unknown; readonly nav: CommunicationNav }) {
  const { t } = useI18n();
  const communication = useCommunication();
  const { permissions } = useOpsReady();
  const id = isBackendUuid(threadId) ? threadId : null;
  const allowed = id !== null && communication?.hasTarget('thread', id) === true && canOp(permissions, 'readContextualCommunicationThread');
  return (
    <OpsScreen nav={nav} workspace="notifications" allowed={allowed} title={t('comm.thread')} testID="screen-comm-thread">
      {allowed && id ? <ThreadBody threadId={id} key={id} /> : null}
    </OpsScreen>
  );
}

function ThreadBody({ threadId }: { readonly threadId: string }) {
  const api = useCommunicationApi();
  const { t } = useI18n();
  const { permissions } = useOpsReady();
  const load = useCallback(async (signal: AbortSignal) => communicationData(await api('readContextualCommunicationThread', { pathParams: { threadId }, signal })), [api, threadId]);
  const view = useReconcilableResource(load, true);
  return (
    <ResourceStates view={view} testID="comm-thread" notFound={<NoCommunicationResults />}>
      {(thread) => (
        <View style={{ gap: 12 }}>
          <AppText selectable testID="comm-thread-reference">{t('comm.threadHandoff', { reference: thread.threadId })}</AppText>
          <ThreadMessages key={thread.participantId} thread={thread} />
          {canOp(permissions, 'addContextualCommunicationParticipant') ? <ParticipantForm thread={thread} onRefresh={view.reload} /> : null}
        </View>
      )}
    </ResourceStates>
  );
}

type Thread = CommunicationData<'readContextualCommunicationThread'>;
type Message = CommunicationData<'listContextualCommunicationMessages'>[number];

function ThreadMessages({ thread }: { readonly thread: Thread }) {
  const { t } = useI18n();
  const { ready, permissions } = useOpsReady();
  const api = useCommunicationApi();
  const [draft, setDraft] = useState('');
  const allowed = canOp(permissions, 'listContextualCommunicationMessages');
  const { threadId, participantId } = thread;
  const view = useCursorPagination<Message>({
    queryKey: participantId + ':' + String(allowed),
    getKey: (message) => message.messageId,
    fetchPage: async ({ cursor, limit, signal }) => allowed
      ? communicationPage(await api('listContextualCommunicationMessages', { pathParams: { threadId }, query: communicationPageQuery(cursor, limit), signal }))
      : { items: [], hasMore: false, nextCursor: null },
  });
  return (
    <SettingsSection title={t('comm.messages')}>
      {allowed && view.isInitialLoading ? <LoadingState testID="comm-messages-loading" /> : null}
      {allowed && view.error ? <PageFailure error={view.error} retry={view.retry} /> : null}
      {allowed && !view.error && !view.isInitialLoading && !view.items.length ? <NoCommunicationResults /> : null}
      {allowed && !view.refreshError ? view.items.map((message) => (
        <MessageRow key={message.messageId} threadId={threadId} message={message} own={message.senderMembershipId === ready?.membershipId} refresh={view.refresh} />
      )) : null}
      {allowed && view.refreshError ? <PageFailure error={view.refreshError} retry={view.refresh} /> : null}
      {allowed && view.loadMoreError ? <PageFailure error={view.loadMoreError} retry={view.loadMore} /> : null}
      {allowed && view.hasMore ? <SecondaryButton label={t('comm.more')} onPress={view.loadMore} disabled={view.loadingMore} testID="comm-message-more" /> : null}
      {allowed ? <SecondaryButton label={t('comm.refresh')} onPress={view.refresh} loading={view.refreshing} testID="comm-messages-refresh" /> : null}
      {canOp(permissions, 'sendContextualCommunicationMessage') ? (
        <View style={{ gap: 8 }}>
          <TextField label={t('comm.draft')} value={draft} onChangeText={setDraft} maxLength={MAX_MESSAGE_LENGTH} testID="comm-message-draft" />
          <CommunicationActions
            choices={isMessageText(draft) ? [choice({ kind: 'sendContextualCommunicationMessage', text: draft }, 'comm.send', 'comm-message-send')] : []}
            run={(action, key) => api(action.kind, { pathParams: { threadId }, body: { text: action.text }, idempotencyKey: key })}
            onConfirmed={(action) => {
              setDraft((current) => current === action.text ? '' : current);
              view.refresh();
            }}
            onRefresh={view.refresh} nextDraft testID="comm-send-command"
          />
        </View>
      ) : null}
    </SettingsSection>
  );
}

function MessageRow({ threadId, message, own, refresh }: { readonly threadId: string; readonly message: Message; readonly own: boolean; readonly refresh: () => void }) {
  const { t } = useI18n();
  const time = useHospitalTimeText();
  const api = useCommunicationApi();
  const { permissions } = useOpsReady();
  return (
    <View style={{ gap: 6 }} testID={'comm-message-' + message.messageId}>
      <AppText variant="bodyStrong">{t(own ? 'comm.self' : 'comm.participant')}</AppText>
      <AppText>{message.body}</AppText>
      <AppText tone="secondary">{isInstant(message.createdAt) ? time(message.createdAt) : t('comm.unavailable')}</AppText>
      {message.receivedAt ? <AppText tone="secondary">{t('comm.received')}</AppText> : null}
      {!own && !message.receivedAt && canOp(permissions, 'confirmContextualMessageReceipt') ? (
        <CommunicationActions choices={[choice({ kind: 'confirmContextualMessageReceipt' }, 'comm.receipt', 'comm-message-receipt')]}
          run={(action) => api(action.kind, { pathParams: { threadId, messageId: message.messageId }, body: {} })}
          onConfirmed={refresh} onRefresh={refresh} testID="comm-receipt-command" />
      ) : null}
    </View>
  );
}

type ParticipantAction = {
  readonly kind: 'addContextualCommunicationParticipant' | 'removeContextualCommunicationParticipant';
  readonly reference: string;
  readonly version: number;
};

function ParticipantForm({ thread, onRefresh }: { readonly thread: Thread; readonly onRefresh: () => void }) {
  const api = useCommunicationApi();
  const { t } = useI18n();
  const [membership, setMembership] = useState('');
  const [participant, setParticipant] = useState('');
  const [last, setLast] = useState<string | null>(null);
  const version = thread.version;
  const choices = [];
  if (version <= MAX_VERSION && isBackendUuid(membership.trim())) choices.push(choice<ParticipantAction>(
    { kind: 'addContextualCommunicationParticipant', reference: membership.trim(), version }, 'comm.add', 'comm-participant-add', 'comm.participantConfirm',
  ));
  if (version <= MAX_VERSION && isBackendUuid(participant.trim())) choices.push(choice<ParticipantAction>(
    { kind: 'removeContextualCommunicationParticipant', reference: participant.trim(), version }, 'comm.remove', 'comm-participant-remove', 'comm.participantConfirm',
  ));
  const refresh = onRefresh;
  return (
    <SettingsSection title={t('comm.participants')}>
      <InlineMessage tone="info" message={t('comm.participantBoundary')} />
      <TextField label={t('comm.membershipId')} value={membership} onChangeText={setMembership} maxLength={36} autoCapitalize="none" testID="comm-participant-membership" />
      <TextField label={t('comm.participantId')} value={participant} onChangeText={setParticipant} maxLength={36} autoCapitalize="none" testID="comm-participant-reference" />
      {last ? <AppText testID="comm-participant-result">{t('comm.participantReference', { reference: last })}</AppText> : null}
      <CommunicationActions
        choices={choices}
        run={(action, key) => action.kind === 'addContextualCommunicationParticipant'
          ? api('addContextualCommunicationParticipant', { pathParams: { threadId: thread.threadId }, body: { membershipId: action.reference, expectedVersion: action.version }, idempotencyKey: key })
          : api('removeContextualCommunicationParticipant', { pathParams: { threadId: thread.threadId, participantId: action.reference }, body: { expectedVersion: action.version }, idempotencyKey: key })}
        onConfirmed={(action, result) => {
          if (action.kind === 'addContextualCommunicationParticipant') setLast(result.data.participantId);
          else setLast(null);
          refresh();
        }}
        onRefresh={refresh} nextDraft testID="comm-participant-command"
      />
    </SettingsSection>
  );
}
