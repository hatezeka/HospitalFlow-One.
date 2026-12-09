/**
 * Typed HTTP client for the published P07 operations (P16.03, MOB-NAV-06).
 *
 * Only operations present in the generated contract can be called: the
 * operation id is the key into `OPERATIONS`, which carries the method, path
 * template and header requirements from docs/architecture/openapi.json.
 *
 * Guarantees:
 *  - Bearer token from the auth session for authenticated operations; no
 *    token means no request (`unauthenticated`).
 *  - `X-Hospital-Id` sent only where the contract requires it, and only a
 *    valid nonzero UUID; `Idempotency-Key` required where the contract does.
 *  - `X-Request-Id` correlation hint (UUID v4) when the platform can generate
 *    one; the server-confirmed id is read from the response.
 *  - Bounded timeout and caller cancellation through AbortSignal.
 *  - Every success body passes a runtime validator before it is returned.
 *  - Errors become `PresentableError` (machine code + category; server text
 *    is never shown). No automatic retries of anything.
 *  - TRANSACTION_OUTCOME_UNKNOWN, or a lost connection/timeout on a non-GET
 *    request, is reported as `outcomeUnknown`: the write may have happened.
 *  - JSON numbers stay JSON numbers; exact decimals and timestamps are
 *    strings in the contract and are passed through untouched.
 *  - Tokens, headers and bodies are never logged.
 *  - Streaming (`responseMedia: 'event-stream'`) operations are refused
 *    locally before any request: the JSON parser never reads an SSE body.
 */
import { isBackendUuid } from '../contracts';
import { toPresentableError, type PresentableError } from '../errors';
import { OPERATIONS, type OperationId, type Operations } from '../generated/openapi.generated';

type Op<Id extends OperationId> = Operations[Id];
type SuccessCode = 200 | 201 | 202 | 204;
export type SuccessBody<Id extends OperationId> = {
  [S in keyof Op<Id>['responses']]: S extends SuccessCode ? Op<Id>['responses'][S] : never;
}[keyof Op<Id>['responses']];

type Empty = Record<string, never>;
type Maybe<K extends string, T> = T extends Empty ? { readonly [P in K]?: T } : { readonly [P in K]: T };

/** Path, query and body of one operation, exactly as the contract defines them. */
export type RequestParts<Id extends OperationId> = Maybe<'pathParams', Op<Id>['pathParams']> &
  Maybe<'query', Op<Id>['query']> &
  ([Op<Id>['requestBody']] extends [never] ? { readonly body?: never } : { readonly body: Op<Id>['requestBody'] });

/** Options of a call bound to the current hospital context (`useHospitalApi`). */
export type HospitalCallOptions<Id extends OperationId, T = SuccessBody<Id>> = RequestParts<Id> & {
  /** Required for operations whose contract requires `Idempotency-Key`. */
  readonly idempotencyKey?: string;
  /** Optional cancellation of a feature request within the current hospital context. */
  readonly signal?: AbortSignal;
  /**
   * Runtime shape check of the success body. Invalid bodies are never
   * returned. `T` defaults to the contract type; a caller may validate a
   * deliberately wider type (e.g. permission codes as `string` so codes
   * added by a newer backend are isolated and denied, not rejected).
   */
  readonly validate: (body: unknown) => body is T;
};

export type CallOptions<Id extends OperationId, T = SuccessBody<Id>> = HospitalCallOptions<Id, T> & {
  /** Required for operations whose contract requires `X-Hospital-Id`. */
  readonly hospitalId?: string;
  readonly signal?: AbortSignal;
};

export type ApiFailureKind =
  | 'http'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'invalidResponse'
  | 'unauthenticated'
  | 'invalidRequest';

export type ApiSuccess<T> = {
  readonly ok: true;
  readonly status: number;
  readonly data: T;
  readonly requestId: string | null;
};

export type ApiFailure = {
  readonly ok: false;
  readonly kind: ApiFailureKind;
  readonly status: number | null;
  readonly error: PresentableError;
  /** True when a write may have been applied; the UI must not offer a blind retry. */
  readonly outcomeUnknown: boolean;
  readonly requestId: string | null;
};

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export type ApiClientOptions = {
  readonly baseUrl: string;
  /** Current access token, or null when signed out. Never cached by the client. */
  readonly getAccessToken: () => Promise<string | null>;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'headers' | 'text'>>;
  readonly timeoutMs?: number;
  readonly createRequestId?: () => string | null;
};

export interface ApiClient {
  call<Id extends OperationId, T = SuccessBody<Id>>(operationId: Id, options: Id extends OperationId ? CallOptions<Id, T> : never): Promise<ApiResult<T>>;
}

/**
 * Non-generic form of `ApiClient.call`, used only inside the client and by
 * generic wrappers that forward an already type-checked call (P16.08-0).
 */
export type UntypedCallOptions = {
  readonly pathParams?: Record<string, string>;
  readonly query?: Record<string, unknown>;
  readonly body?: unknown;
  readonly hospitalId?: string;
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
  readonly validate: (body: unknown) => boolean;
};
export type UntypedCall = (operationId: OperationId, options: UntypedCallOptions) => Promise<ApiResult<unknown>>;

type OperationMeta = {
  readonly method: string;
  readonly path: string;
  readonly hospitalContext: boolean;
  readonly idempotencyKey: boolean;
  readonly authenticated: boolean;
  readonly hasRequestBody: boolean;
  readonly successStatuses: readonly number[];
  readonly responseMedia: string;
};

export const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;

/** RFC 4122 version 4 UUID from a CSPRNG, or null if the platform has none. */
export function createUuidV4(): string | null {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  if (!c || typeof c.getRandomValues !== 'function') return null;
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function localFailure(
  kind: ApiFailureKind,
  code: Parameters<typeof toPresentableError>[0],
  outcomeUnknown = false,
  status: number | null = null,
  requestId: string | null = null,
): ApiFailure {
  const base = toPresentableError(code, requestId);
  const error: PresentableError = outcomeUnknown
    ? { ...base, category: 'outcomeUnknown', messageKey: 'apiError.outcomeUnknown', retryable: false }
    : base;
  return { ok: false, kind, status, error, outcomeUnknown, requestId };
}

function buildUrl(baseUrl: string, path: string, pathParams: Record<string, string>, query: Record<string, unknown>): string | null {
  let resolved = path;
  for (const name of path.match(/\{([^}]+)\}/g) ?? []) {
    const key = name.slice(1, -1);
    const value = pathParams[key];
    if (typeof value !== 'string' || value.length === 0 || value === '.' || value === '..') return null;
    resolved = resolved.replace(name, encodeURIComponent(value));
  }
  const search = Object.keys(query)
    .sort()
    .filter((k) => query[k] !== undefined && query[k] !== null)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(query[k]))}`)
    .join('&');
  return `${baseUrl}${resolved}${search ? `?${search}` : ''}`;
}

async function readJson(response: Pick<Response, 'status' | 'text'>): Promise<{ ok: true; value: unknown } | { ok: false }> {
  if (response.status === 204) return { ok: true, value: null };
  try {
    const text = await response.text();
    if (text.length === 0) return { ok: true, value: null };
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS);
  const newRequestId = options.createRequestId ?? createUuidV4;

  const call: UntypedCall = async (operationId, opts) => {
    const meta = (OPERATIONS as Readonly<Record<string, OperationMeta | undefined>>)[operationId];
    if (!meta) return localFailure('invalidRequest', null);
    // P16.08-0: a text/event-stream (SSE) operation is never sent through the
    // JSON request/response path; it needs a dedicated streaming adapter.
    if (meta.responseMedia === 'event-stream') return localFailure('invalidRequest', { code: 'REQUEST_CONTENT_UNSUPPORTED' });
    const write = meta.method !== 'GET';

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (meta.hospitalContext) {
      if (!isBackendUuid(opts.hospitalId)) return localFailure('invalidRequest', { code: 'HOSPITAL_CONTEXT_REQUIRED' });
      headers['X-Hospital-Id'] = opts.hospitalId.toLowerCase();
    }
    if (meta.idempotencyKey) {
      if (!isBackendUuid(opts.idempotencyKey)) return localFailure('invalidRequest', { code: 'IDEMPOTENCY_KEY_REQUIRED' });
      headers['Idempotency-Key'] = opts.idempotencyKey.toLowerCase();
    }
    const url = buildUrl(options.baseUrl, meta.path, opts.pathParams ?? {}, opts.query ?? {});
    if (!url) return localFailure('invalidRequest', { code: 'REQUEST_PATH_INVALID' });
    if (meta.hasRequestBody) {
      if (opts.body === undefined) return localFailure('invalidRequest', { code: 'REQUEST_BODY_INVALID' });
      headers['Content-Type'] = 'application/json';
    }
    if (opts.signal?.aborted) return localFailure('aborted', null);
    const controller = new AbortController();
    let timedOut = false;
    let sent = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    opts.signal?.addEventListener('abort', onAbort);
    let rejectCancellation!: () => void;
    const cancellation = new Promise<never>((_resolve, reject) => {
      rejectCancellation = () => reject(new Error('Request cancelled'));
    });
    controller.signal.addEventListener('abort', rejectCancellation, { once: true });

    try {
      if (meta.authenticated) {
        const token = await Promise.race([Promise.resolve().then(options.getAccessToken).catch(() => null), cancellation]);
        if (controller.signal.aborted) return localFailure(timedOut ? 'timeout' : 'aborted', timedOut ? { code: 'HTTP_SERVICE_FAILURE' } : null);
        if (!token) return localFailure('unauthenticated', { code: 'AUTH_CREDENTIALS_MISSING' });
        headers.Authorization = `Bearer ${token}`;
      }
      const hint = newRequestId();
      if (hint && isBackendUuid(hint)) headers['X-Request-Id'] = hint;
      const body = meta.hasRequestBody ? JSON.stringify(opts.body) : undefined;
      sent = true;
      const response = await Promise.race([doFetch(url, {
        method: meta.method,
        headers,
        body,
        signal: controller.signal,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      }), cancellation]);
      const headerId = response.headers.get('X-Request-Id');
      const requestId = isBackendUuid(headerId) ? headerId.toLowerCase() : null;
      const parsed = await Promise.race([readJson(response), cancellation]);
      if (opts.signal?.aborted) return localFailure('aborted', null, write, response.status, requestId);
      if (timedOut) return localFailure('timeout', { code: 'HTTP_SERVICE_FAILURE' }, write, response.status, requestId);

      if ((meta.successStatuses as readonly number[]).includes(response.status)) {
        if (!parsed.ok || !opts.validate(parsed.value)) {
          // A malformed success body is never shown; for a write the effect is unknown.
          return localFailure('invalidResponse', { code: 'HTTP_SERVICE_FAILURE' }, write, response.status, requestId);
        }
        return { ok: true, status: response.status, data: parsed.value, requestId };
      }
      const error = toPresentableError(parsed.ok ? parsed.value : null, requestId);
      // An unrecognised server failure on a write (e.g. a gateway 502/504 with no
      // contract error code) cannot prove the write was rolled back.
      const unexplained = write && response.status >= 500 && error.code === null;
      if (unexplained) return localFailure('http', null, true, response.status, requestId);
      const outcomeUnknown = error.category === 'outcomeUnknown';
      return { ok: false, kind: 'http', status: response.status, error, outcomeUnknown, requestId };
    } catch {
      if (timedOut) return localFailure('timeout', { code: 'HTTP_SERVICE_FAILURE' }, sent && write);
      if (opts.signal?.aborted) return localFailure('aborted', null, sent && write);
      return localFailure('network', { code: 'HTTP_SERVICE_FAILURE' }, sent && write);
    } finally {
      controller.signal.removeEventListener('abort', rejectCancellation);
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    }
  };
  // The typed public signature is enforced for every caller; the body above is
  // checked against the non-generic UntypedCall (P16.08-0: with 542 operations
  // the generic signature exceeds TypeScript's union complexity limit, TS2590).
  return { call: call as ApiClient['call'] };
}
