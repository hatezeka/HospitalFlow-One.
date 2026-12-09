import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { canOp } from '@/features/ops/ops-access';
import type { ApiFailure } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useSession, useSessionController } from '@/session/SessionProvider';

import { communicationPage, communicationPageQuery, useCommunicationApi } from './communication-api';
import { type CommunicationData, INBOX_STREAM } from './communication-contract';
import { bindInboxForeground } from './realtime-foreground';
import { startInboxRealtime, type RealtimeStatus } from './realtime-coordinator';

export type InboxRow = CommunicationData<'listNotificationInbox'>[number];
type Target = 'notification' | 'request' | 'thread';
type Listener = (signal: AbortSignal) => Promise<boolean>;
type InboxState = {
  readonly unread: number | null;
  readonly page: CursorPage<InboxRow> | null;
  readonly error: ApiFailure | null;
  readonly revision: number;
};
const EMPTY: InboxState = { unread: null, page: null, error: null, revision: 0 };

type CommunicationContextValue = {
  readonly inbox: InboxState;
  readonly status: RealtimeStatus;
  readonly refresh: (signal?: AbortSignal) => Promise<boolean>;
  readonly registerRefresh: (listener: Listener) => () => void;
  readonly remember: (target: Target, id: string) => void;
  readonly hasTarget: (target: Target, id: string) => boolean;
  readonly threadFor: (requestId: string) => string | undefined;
  readonly linkThread: (requestId: string, threadId: string) => void;
};
const Context = createContext<CommunicationContextValue | null>(null);

export const useCommunication = () => useContext(Context);

/** Owned by the keyed, authenticated application stack. All data is in memory. */
export function CommunicationProvider({ children }: { readonly children: ReactNode }) {
  const api = useCommunicationApi();
  const controller = useSessionController();
  const state = useSession();
  const contextKey = state.status === 'ready' ? state.contextKey : null;
  const hospitalId = state.status === 'ready' ? state.hospitalId : null;
  const permitted = state.status === 'ready' && canOp(state.permissions, INBOX_STREAM);
  const [inbox, setInbox] = useState(EMPTY);
  const [status, setStatus] = useState<RealtimeStatus>('off');
  const pending = useRef<Promise<boolean> | null>(null);
  const listeners = useRef(new Set<Listener>());
  const targets = useRef<Record<Target, Set<string>>>({
    notification: new Set(), request: new Set(), thread: new Set(),
  });
  const threads = useRef(new Map<string, string>());

  const remember = useCallback((target: Target, id: string) => {
    const ids = targets.current[target];
    ids.delete(id);
    ids.add(id);
    if (ids.size > 300) {
      const first = ids.values().next().value;
      if (first) ids.delete(first);
    }
  }, []);
  const hasTarget = useCallback((target: Target, id: string) => targets.current[target].has(id), []);
  const registerRefresh = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => { listeners.current.delete(listener); };
  }, []);
  const threadFor = useCallback((requestId: string) => {
    const threadId = threads.current.get(requestId);
    return threadId && hasTarget('thread', threadId) ? threadId : undefined;
  }, [hasTarget]);
  const linkThread = useCallback((requestId: string, threadId: string) => {
    remember('thread', threadId);
    threads.current.set(requestId, threadId);
    if (threads.current.size > 300) {
      const first = threads.current.keys().next().value;
      if (first) threads.current.delete(first);
    }
  }, [remember]);

  const currentInbox = useCallback(() => {
    const current = controller.getState();
    return current.status === 'ready' && current.contextKey === contextKey && canOp(current.permissions, INBOX_STREAM);
  }, [contextKey, controller]);
  const refresh = useCallback((signal?: AbortSignal): Promise<boolean> => {
    if (signal?.aborted || !currentInbox()) return Promise.resolve(false);
    if (pending.current) return pending.current;
    const contextSignal = controller.getContextSignal();
    const fetchSignal = signal ?? contextSignal;
    const task = (async () => {
      const [unread, rows, extra] = await Promise.all([
        api('countUnreadNotifications', { signal: fetchSignal }),
        api('listNotificationInbox', { query: communicationPageQuery(null, 20), signal: fetchSignal }),
        Promise.all([...listeners.current].map((listener) => listener(fetchSignal).then(
          (ok) => !listeners.current.has(listener) || ok,
          () => !listeners.current.has(listener),
        ))),
      ]);
      if (fetchSignal.aborted || contextSignal.aborted || !currentInbox()) return false;
      if (!unread.ok || !rows.ok) {
        const failure = !unread.ok ? unread : !rows.ok ? rows : null;
        setInbox((previous) => ({
          ...previous, error: failure,
          ...(failure?.status === 401 || failure?.status === 403 ? { page: null, unread: null } : {}),
        }));
        return false;
      }
      const page = communicationPage(rows);
      page.items.forEach((row) => remember('notification', row.recipientId));
      setInbox((previous) => ({
        page, unread: unread.data.data.count, error: null, revision: previous.revision + 1,
      }));
      return extra.every(Boolean);
    })().catch(() => false).finally(() => {
      if (pending.current === task) pending.current = null;
    });
    pending.current = task;
    return task;
  }, [api, controller, currentInbox, remember]);

  const reconcile = useCallback(async (signal: AbortSignal) => {
    // An earlier snapshot may have started before the event being applied.
    while (pending.current && !signal.aborted) await pending.current;
    return refresh(signal);
  }, [refresh]);

  useEffect(() => {
    if (!hospitalId || !permitted) return;
    const open = controller.getServices()?.notificationStream;
    if (!open) {
      void refresh();
      return;
    }
    return bindInboxForeground({
      initial: AppState.currentState,
      subscribe: (next) => {
        const subscription = AppState.addEventListener('change', next);
        return () => subscription?.remove();
      },
      current: currentInbox,
      revalidate: () => controller.revalidate(),
      status: setStatus,
      start: () => startInboxRealtime({
        hospitalId,
        contextSignal: controller.getContextSignal(),
        open,
        reconcile,
        status: setStatus,
        revalidate: async () => {
          await controller.revalidate();
          return currentInbox();
        },
        onDenied: async ({ error, status: httpStatus }) => {
          setInbox(EMPTY);
          targets.current.notification.clear();
          const generation = controller.getGeneration();
          await controller.handleApiFailure({
            ok: false, kind: 'http', status: httpStatus, error, outcomeUnknown: false, requestId: null,
          }, generation);
          if (httpStatus === 403 && currentInbox()) await controller.revalidate();
        },
      }),
    });
  }, [controller, currentInbox, hospitalId, permitted, reconcile, refresh]);

  return (
    <Context.Provider value={{
      inbox: permitted ? inbox : EMPTY,
      status: permitted ? status : 'off',
      refresh, registerRefresh, remember, hasTarget, threadFor, linkThread,
    }}>
      {children}
    </Context.Provider>
  );
}
