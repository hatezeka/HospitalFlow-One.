import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { ErrorState, EmptyState } from '@/design-system/components/StateViews';
import { CommandRunner, type CommandChoice } from '@/features/care/CommandRunner';
import { usePageFailureText } from '@/features/ops/OpsShared';
import type { ResourceView } from '@/features/patient/patient-state';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';

import { useCommunication } from './CommunicationProvider';
import type { CommunicationJsonOperation } from './communication-contract';

export function RealtimeIndicator() {
  const context = useCommunication();
  const { t } = useI18n();
  return (
    <View aria-live="polite" accessibilityLiveRegion="polite" testID="comm-realtime-summary" style={{ gap: 4 }}>
      <AppText testID="comm-realtime-status" tone="secondary">{t('comm.rt.' + (context?.status ?? 'off') as TranslationKey)}</AppText>
      <AppText testID="comm-unread-count">
        {context?.inbox.unread == null ? t('comm.unreadUnavailable') : t('comm.unread', { count: context.inbox.unread })}
      </AppText>
    </View>
  );
}

export function NoCommunicationResults({ testID }: { readonly testID?: string }) {
  const { t } = useI18n();
  return <EmptyState title={t('comm.empty')} body={t('comm.unavailable')} testID={testID} />;
}

export function PageFailure({ error, retry }: { readonly error: unknown; readonly retry: () => void }) {
  const feedback = usePageFailureText()(error);
  return <ErrorState message={feedback.message} requestId={feedback.requestId} onRetry={retry} testID="comm-page-error" />;
}

type Action = { readonly kind: CommunicationJsonOperation };

export function choice<A extends Action>(action: A, labelKey: TranslationKey, testID: string, confirmation?: TranslationKey): CommandChoice<A> {
  return {
    action, labelKey, testID, primary: true,
    confirm: confirmation ? { titleKey: labelKey, messageKey: confirmation } : null,
  };
}

export function CommunicationActions<A extends Action, R>({
  choices, run, onConfirmed, onRefresh, testID, nextDraft, refreshing = false,
}: {
  readonly choices: readonly CommandChoice<A>[];
  readonly run: (action: A, key: string) => Promise<ApiResult<R>>;
  readonly onConfirmed: (action: A, result: R) => void;
  readonly onRefresh: () => void;
  readonly testID: string;
  readonly nextDraft?: boolean;
  readonly refreshing?: boolean;
}) {
  return (
    <CommandRunner
      text="ops" choices={choices} run={run}
      same={sameAction} onConfirmed={onConfirmed} onRefresh={onRefresh}
      allowReplay={(action) => OPERATIONS[action.kind].idempotencyKey}
      refreshing={refreshing} allowNextDraft={nextDraft} testID={testID}
    />
  );
}

const sameAction = (first: Action, second: Action) => JSON.stringify(first) === JSON.stringify(second);

/** A registered resource can report its actual refresh outcome to the SSE coordinator. */
export function useReconcilableResource<T>(
  load: (signal: AbortSignal) => Promise<ApiResult<T>>,
  live: boolean,
): ResourceView<T> & { readonly reload: () => void } {
  const register = useCommunication()?.registerRefresh;
  const [view, setView] = useState<ResourceView<T>>({ status: 'loading' });
  const request = useRef<AbortController | null>(null);
  const loadLatest = useCallback(async (parent: AbortSignal) => {
    if (parent.aborted) return false;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const cancel = () => controller.abort();
    parent.addEventListener('abort', cancel, { once: true });
    setView((previous) => previous.status === 'ready' ? { ...previous, refreshing: true } : { status: 'loading' });
    try {
      const result = await load(controller.signal);
      if (controller.signal.aborted) return false;
      if (result.ok) setView({ status: 'ready', data: result.data, refreshing: false });
      else if (result.status === 404) setView({ status: 'notFound' });
      else if (result.kind !== 'aborted') setView({ status: 'error', failure: result });
      return result.ok || result.status === 404 || result.status === 403;
    } finally {
      parent.removeEventListener('abort', cancel);
    }
  }, [load]);

  const reload = useCallback(() => {
    void loadLatest(new AbortController().signal);
  }, [loadLatest]);
  useFocusEffect(useCallback(() => {
    reload();
    const unregister = live ? register?.(loadLatest) : undefined;
    return () => {
      unregister?.();
      request.current?.abort();
    };
  }, [live, loadLatest, register, reload]));

  return { ...view, reload };
}

export function SettingsSection({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return <View style={{ gap: 12 }}><AppText variant="heading" accessibilityRole="header">{title}</AppText>{children}</View>;
}
