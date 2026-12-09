import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { AccessProvider } from '@/access/AccessProvider';
import { UNRESOLVED_ACCESS, type AccessSnapshot } from '@/access/access-snapshot';
import type { ApiResult, HospitalCallOptions, SuccessBody, UntypedCall, UntypedCallOptions } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { toPresentableError } from '@/services/api/errors';

import { SessionController, type SessionState } from './session-controller';

const SessionContext = createContext<SessionController | null>(null);

/** Presentation snapshot for `AccessProvider` / `PresentWhen` (source is always the API). */
export function toAccessSnapshot(state: SessionState): AccessSnapshot {
  switch (state.status) {
    case 'ready':
      return {
        status: 'resolved',
        source: 'api',
        profile: state.identity.profile,
        memberships: state.memberships,
        selectedHospitalId: state.hospitalId,
        permissions: state.permissions,
      };
    case 'selectingHospital':
    case 'loadingContext':
    case 'contextError':
      return {
        status: 'resolved',
        source: 'api',
        profile: state.identity.profile,
        memberships: state.memberships,
        selectedHospitalId: null,
        permissions: null,
      };
    default:
      return UNRESOLVED_ACCESS;
  }
}

const ACTIVITY_CHECK_MS = 30_000;

/**
 * Owns the session controller for the app root (P16.03, MOB-NAV-03/05).
 * Starts restoration on mount, revalidates on foreground, enforces the
 * inactivity limit, and feeds the access snapshot to `AccessProvider`.
 */
export function SessionProvider({ controller, children }: { readonly controller: SessionController; readonly children: ReactNode }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);

  useEffect(() => {
    void controller.start();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void controller.revalidate();
    });
    const timer = setInterval(() => void controller.checkInactivity(), ACTIVITY_CHECK_MS);
    let removeWeb: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onActivity = () => void controller.recordActivity();
      const events = ['pointerdown', 'keydown'] as const;
      events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
      removeWeb = () => events.forEach((e) => window.removeEventListener(e, onActivity));
    }
    return () => {
      sub?.remove();
      clearInterval(timer);
      removeWeb?.();
    };
  }, [controller]);

  const snapshot = useMemo(() => toAccessSnapshot(state), [state]);
  return (
    <SessionContext.Provider value={controller}>
      <AccessProvider snapshot={snapshot}>{children}</AccessProvider>
    </SessionContext.Provider>
  );
}

export function useSessionController(): SessionController {
  const controller = useContext(SessionContext);
  if (!controller) throw new Error('useSessionController must be used inside <SessionProvider>.');
  return controller;
}

export function useSession(): SessionState {
  const controller = useSessionController();
  return useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
}

/**
 * Typed requests bound to the CURRENT hospital context: `X-Hospital-Id` comes
 * from the verified context, requests are aborted on any switch/sign-out, a
 * result from a previous context is reported as aborted (never shown), and
 * revocation-type failures update the session centrally.
 */
export function useHospitalApi() {
  const controller = useSessionController();
  return useCallback(
    async <Id extends OperationId, T = SuccessBody<Id>>(
      operationId: Id,
      options: Id extends OperationId ? HospitalCallOptions<Id, T> : never,
    ): Promise<ApiResult<T>> => {
      const state = controller.getState();
      const api = controller.getServices()?.api;
      const generation = controller.getGeneration();
      if (state.status !== 'ready' || !api) {
        return {
          ok: false,
          kind: 'invalidRequest',
          status: null,
          error: toPresentableError({ code: 'HOSPITAL_CONTEXT_REQUIRED' }),
          outcomeUnknown: false,
          requestId: null,
        };
      }
      // `options` was already checked against HospitalCallOptions<Id, T> by this
      // function's signature; the forward uses the non-generic form because
      // the generic one exceeds TypeScript's union limit (P16.08-0, TS2590).
      const untyped = api.call as unknown as UntypedCall;
      const parts = options as unknown as UntypedCallOptions;
      const context = controller.getContextSignal();
      const feature = parts.signal;
      const combined = feature ? new AbortController() : null;
      const cancel = () => combined?.abort();
      if (combined) {
        if (feature?.aborted || context.aborted) cancel();
        context.addEventListener('abort', cancel, { once: true });
        feature?.addEventListener('abort', cancel, { once: true });
      }
      let result: ApiResult<T>;
      try {
        result = (await untyped(operationId, {
          ...parts,
          hospitalId: state.hospitalId,
          signal: combined?.signal ?? context,
        })) as ApiResult<T>;
      } finally {
        if (combined) {
          context.removeEventListener('abort', cancel);
          feature?.removeEventListener('abort', cancel);
        }
      }
      if (generation !== controller.getGeneration()) {
        // The context changed while waiting: the data belongs to the previous
        // hospital and is never returned. A write sent before the switch may
        // still have been applied there.
        const write = OPERATIONS[operationId].method !== 'GET';
        const outcomeUnknown = write && (result.ok || result.outcomeUnknown);
        const error = outcomeUnknown
          ? { ...toPresentableError(null), category: 'outcomeUnknown' as const, messageKey: 'apiError.outcomeUnknown' as const }
          : toPresentableError(null);
        return { ok: false, kind: 'aborted', status: null, error, outcomeUnknown, requestId: null };
      }
      if (!result.ok) await controller.handleApiFailure(result, generation);
      return result;
    },
    [controller],
  );
}
