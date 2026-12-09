/**
 * One logical mutation = one Idempotency-Key (P16.04 MOB-PAT-09/10, generalised
 * in P16.05 MOB-CARE-16). Shared by the patient assistance form and every
 * nursing action, so there is exactly one client-side submission model.
 *
 *  - The key is created on the first submit and kept for that exact payload
 *    (a definite failure followed by a re-submit of the SAME payload reuses it).
 *  - A different payload (e.g. a refreshed `version`) gets a new key.
 *  - While a submission is in flight, every further submit is ignored.
 *  - After an UNKNOWN outcome the payload is locked: the only ways forward are
 *    an explicit re-send of the same payload with the same key, or refreshing
 *    the authoritative state. Nothing is retried automatically and an unknown
 *    outcome is never retried with a new key.
 *  - `confirmed` is reached only from an authoritative 2xx response.
 *  - Codes listed in `conflictCodes` end in `conflict` (refresh required);
 *    the draft payload is kept, never overwritten.
 *
 * This tracks what the client knows about its own request; it is not a
 * backend state machine.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { createUuidV4, type ApiFailure, type ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';

import type { OperationStatus } from './operation-status';

export type CommandState<P, R> = {
  readonly status: OperationStatus;
  readonly result: R | null;
  readonly failure: ApiFailure | null;
  /** The logical submission in flight or unresolved: payload + its Idempotency-Key. */
  readonly pending: { readonly payload: P; readonly key: string } | null;
};

export type CommandOptions<P> = {
  readonly same: (a: P, b: P) => boolean;
  readonly conflictCodes?: readonly string[];
  readonly createKey?: () => string | null;
};

const idle = <P, R>(): CommandState<P, R> => ({ status: 'idle', result: null, failure: null, pending: null });

export function useIdempotentCommand<P, R>(run: (payload: P, key: string) => Promise<ApiResult<R>>, options: CommandOptions<P>) {
  const { same, conflictCodes = ['IDEMPOTENCY_CONFLICT'], createKey = createUuidV4 } = options;
  const [state, setState] = useState<CommandState<P, R>>(idle);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const send = useCallback(
    async (payload: P, key: string) => {
      inFlight.current = true;
      setState((s) => ({ ...s, status: 'submitting', failure: null, pending: { payload, key } }));
      const r = await runRef.current(payload, key);
      inFlight.current = false;
      if (!mounted.current) return;
      if (r.ok) setState({ status: 'confirmed', result: r.data, failure: null, pending: null });
      else if (r.outcomeUnknown) setState({ status: 'outcomeUnknown', result: null, failure: r, pending: { payload, key } });
      else if (r.kind === 'aborted') setState(idle());
      else {
        const conflict = r.error.code !== null && conflictCodes.includes(r.error.code);
        setState({ status: conflict ? 'conflict' : 'failed', result: null, failure: r, pending: { payload, key } });
      }
    },
    // conflictCodes is a constant list per call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** Submit a payload. Ignored while sending, while an unknown outcome is unresolved, or after confirmation. */
  const submit = useCallback(
    (payload: P): boolean => {
      if (inFlight.current || state.status === 'outcomeUnknown' || state.status === 'confirmed' || state.status === 'conflict') return false;
      const key = state.pending && same(state.pending.payload, payload) ? state.pending.key : createKey();
      if (!key) {
        setState({
          status: 'failed',
          result: null,
          pending: null,
          failure: { ok: false, kind: 'invalidRequest', status: null, error: toPresentableError(null), outcomeUnknown: false, requestId: null },
        });
        return false;
      }
      void send(payload, key);
      return true;
    },
    [createKey, same, send, state.pending, state.status],
  );

  /** Explicit re-send of the SAME logical mutation (same payload, same key). */
  const resendSame = useCallback((): boolean => {
    if (inFlight.current || !state.pending || (state.status !== 'outcomeUnknown' && state.status !== 'failed')) return false;
    void send(state.pending.payload, state.pending.key);
    return true;
  }, [send, state.pending, state.status]);

  /**
   * Leave a settled submission (confirmed, conflict, failed). An unknown outcome
   * is left only through `abandonAfterRefresh`, after the caller re-read the
   * authoritative state.
   */
  const reset = useCallback(() => {
    if (!inFlight.current && (state.status === 'confirmed' || state.status === 'conflict' || state.status === 'failed')) setState(idle());
  }, [state.status]);

  /**
   * After an unknown outcome the caller refreshed the authoritative resource
   * (e.g. the task version advanced): the old payload can no longer apply, so
   * the lock is released. The old key is never reused for a new payload.
   */
  const abandonAfterRefresh = useCallback(() => {
    if (!inFlight.current && state.status === 'outcomeUnknown') setState(idle());
  }, [state.status]);

  return { state, submit, resendSame, reset, abandonAfterRefresh };
}
