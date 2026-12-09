import { createUuidV4 } from '@/services/api/client/api-client';
import { isBackendUuid } from '@/services/api/contracts';
import { toPresentableError, type PresentableError } from '@/services/api/errors';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';

import { INBOX_STREAM } from './communication-contract';
import { createInboxParser, isResumeId, type InboxFrame } from './sse-parser';

export type StreamRequest = { readonly hospitalId: string; readonly cursor: string | null; readonly signal: AbortSignal };
export type StreamResult =
  | { readonly ok: true; readonly frames: AsyncIterable<readonly InboxFrame[]> }
  | { readonly ok: false; readonly status: number | null; readonly error: PresentableError; readonly retryAfterMs: number | null };
export type OpenInboxStream = (request: StreamRequest) => Promise<StreamResult>;
type StreamingFetch = (url: string, init: RequestInit) => Promise<{
  readonly status: number;
  readonly headers: Pick<Headers, 'get'>;
  readonly body: ReadableStream<Uint8Array> | null;
}>;

export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const delay = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : null;
}

async function readError(body: ReadableStream<Uint8Array> | null): Promise<unknown> {
  if (!body || typeof body.getReader !== 'function') return null;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let data = '';
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return JSON.parse(data + decoder.decode());
      data += decoder.decode(next.value, { stream: true });
      if (data.length > 8_192) return null;
    }
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function* framesOf(reader: ReadableStreamDefaultReader<Uint8Array>): AsyncIterable<readonly InboxFrame[]> {
  const parser = createInboxParser();
  try {
    for (;;) {
      const next = await reader.read();
      const frames = parser.push(next.done ? undefined : next.value);
      if (frames.length) yield frames;
      if (next.done) return;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function createInboxTransport(
  baseUrl: string,
  getToken: () => Promise<string | null>,
  fetchStream: StreamingFetch,
): OpenInboxStream {
  return async ({ hospitalId, cursor, signal }) => {
    const fail = (status: number | null, error: unknown, retryAfterMs: number | null = null): StreamResult =>
      ({ ok: false, status, error: toPresentableError(error), retryAfterMs });
    if (!isBackendUuid(hospitalId) || (cursor !== null && !isResumeId(cursor))) return fail(null, { code: 'CURSOR_INVALID' });
    try {
      if (signal.aborted) return fail(null, null);
      let cancelToken!: () => void;
      const cancelled = new Promise<null>((resolve) => { cancelToken = () => resolve(null); });
      signal.addEventListener('abort', cancelToken, { once: true });
      const token = await Promise.race([Promise.resolve().then(getToken), cancelled])
        .finally(() => signal.removeEventListener('abort', cancelToken));
      if (signal.aborted) return fail(null, null);
      if (!token) return fail(401, { code: 'AUTH_CREDENTIALS_MISSING' });
      const url = baseUrl + OPERATIONS[INBOX_STREAM].path;
      const headers: Record<string, string> = {
        Accept: 'text/event-stream',
        Authorization: 'Bearer ' + token,
        'X-Hospital-Id': hospitalId,
      };
      if (cursor !== null) headers['Last-Event-ID'] = cursor;
      const requestId = createUuidV4();
      if (requestId) headers['X-Request-Id'] = requestId;
      const response = await fetchStream(url, {
        method: 'GET', headers, signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
      });
      if (signal.aborted) {
        void response.body?.cancel().catch(() => undefined);
        return fail(null, null);
      }
      const media = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
      if (response.status !== 200 || media !== 'text/event-stream' || !response.body || typeof response.body.getReader !== 'function') {
        const problem = media === 'application/json' ? await readError(response.body) : null;
        if (media !== 'application/json') void response.body?.cancel().catch(() => undefined);
        return fail(response.status, problem, parseRetryAfter(response.headers.get('Retry-After')));
      }
      return { ok: true, frames: framesOf(response.body.getReader()) };
    } catch {
      return fail(null, { code: 'REALTIME_UNAVAILABLE' });
    }
  };
}
