/**
 * In-memory state for patient screens (P16.04, MOB-PAT-10/13/14).
 *
 * Nothing here is persisted. Every hook is created inside the `(app)` tree,
 * which P16.03 remounts on every hospital switch, sign-out and revocation, so
 * protected patient data cannot outlive its context; late responses from a
 * previous context are reported as `aborted` by `useHospitalApi` and dropped.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { createUuidV4, type ApiFailure, type ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { OperationStatus } from '@/services/operations/operation-status';
import { useIdempotentCommand } from '@/services/operations/use-idempotent-command';

import type { PatientApi } from './patient-api';
import { ApiPageError } from '../care/api-helpers';

export type ResourceView<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: T; readonly refreshing: boolean }
  | { readonly status: 'notFound' }
  | { readonly status: 'error'; readonly failure: ApiFailure };

/**
 * Loads one authoritative resource for `key` (null = nothing to load).
 * `RESOURCE_NOT_FOUND` is its own state (e.g. "no current location"), not an
 * error. A superseded request (context change) leaves the view loading.
 * `reload()` keeps the previous data visible until the new answer arrives.
 */
export function useApiResource<T>(key: string | null, load: () => Promise<ApiResult<T>>): ResourceView<T> & { readonly reload: () => void } {
  const [view, setView] = useState<{ key: string | null; attempt: number; value: ResourceView<T> }>({ key: null, attempt: 0, value: { status: 'loading' } });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (key === null) return;
    let active = true;
    void loadRef.current().then((r) => {
      if (!active) return;
      if (r.ok) setView({ key, attempt, value: { status: 'ready', data: r.data, refreshing: false } });
      else if (r.kind === 'aborted') return;
      else if (r.error.code === 'RESOURCE_NOT_FOUND') setView({ key, attempt, value: { status: 'notFound' } });
      else setView({ key, attempt, value: { status: 'error', failure: r } });
    });
    return () => {
      active = false;
    };
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  // Derived, not stored: an answer for another key is never shown; a newer
  // attempt for the same key keeps ready data visible as "refreshing" and
  // otherwise shows loading until its own answer arrives.
  let value: ResourceView<T>;
  if (key === null || view.key !== key) value = { status: 'loading' };
  else if (view.attempt === attempt) value = view.value;
  else value = view.value.status === 'ready' ? { ...view.value, refreshing: true } : { status: 'loading' };
  return { ...value, reload } as ResourceView<T> & { readonly reload: () => void };
}

/** Extracts the structured failure a page loader threw (or a neutral one). */
export function pageFailure(error: unknown): ApiFailure | null {
  if (!error) return null;
  if (error instanceof ApiPageError) return error.failure;
  return { ok: false, kind: 'invalidResponse', status: null, error: toPresentableError(null), outcomeUnknown: false, requestId: null };
}

// ---------------------------------------------------------------- assistance submission

export type AssistancePayload = { readonly encounterId: string; readonly description: string | null };

export type SubmissionState = {
  readonly status: OperationStatus;
  /** Server id of the created request (only after an authoritative 201). */
  readonly requestId: string | null;
  readonly failure: ApiFailure | null;
  /** The logical submission in flight or unresolved: payload + its Idempotency-Key. */
  readonly pending: { readonly payload: AssistancePayload; readonly key: string } | null;
};

const samePayload = (a: AssistancePayload, b: AssistancePayload) => a.encounterId === b.encounterId && a.description === b.description;

/**
 * One logical assistance request = one Idempotency-Key (MOB-PAT-09/10), on the
 * shared `useIdempotentCommand` model (P16.05):
 *
 *  - The key is created on the first submit and kept for that exact payload.
 *  - After an unknown outcome the payload is LOCKED: the only actions are an
 *    explicit re-send of the same payload with the same key (the backend
 *    returns the same request for the same key and content) or checking the
 *    request list. Nothing is retried automatically.
 *  - A changed payload after a definite rejection gets a new key.
 *  - `confirmed` means the hospital system recorded the request, not that
 *    anyone accepted it.
 */
export function useAssistanceSubmission(api: PatientApi, createKey: () => string | null = createUuidV4) {
  const command = useIdempotentCommand<AssistancePayload, { readonly requestId: string }>(
    (payload, key) => api.createAssistance({ ...payload, idempotencyKey: key }),
    { same: samePayload, createKey },
  );
  const { state: c, submit, resendSame, reset } = command;
  const state: SubmissionState = { status: c.status, requestId: c.result?.requestId ?? null, failure: c.failure, pending: c.pending };
  /** Start a new, separate request after a confirmed one (or after an idempotency conflict). */
  const startNew = useCallback(() => {
    if (c.status === 'confirmed' || c.status === 'conflict') reset();
  }, [c.status, reset]);
  return { state, submit, resendSame, startNew };
}
