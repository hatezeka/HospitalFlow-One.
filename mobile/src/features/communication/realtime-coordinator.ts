import type { OpenInboxStream, StreamResult } from './realtime-transport';

export const DEFAULT_RETRY_MS = 3_000;
const MAX_BACKOFF_MS = 30_000;
const RESUME_TTL_MS = 15 * 60_000;
const INACTIVITY_MS = 25_000;
const MAX_CONNECTION_MS = 65_000;
const APPLIED_HISTORY = 64;

export type RealtimeStatus = 'off' | 'paused' | 'connecting' | 'synchronizing' | 'live' | 'stale' | 'denied';
type Failure = Extract<StreamResult, { ok: false }>;
type Options = {
  readonly hospitalId: string;
  readonly contextSignal: AbortSignal;
  readonly open: OpenInboxStream;
  readonly reconcile: (signal: AbortSignal) => Promise<boolean>;
  readonly revalidate: () => Promise<boolean>;
  readonly onDenied: (failure: Failure) => Promise<void>;
  readonly status: (status: RealtimeStatus) => void;
  readonly now?: () => number;
  readonly wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
};

export function reconnectDelay(tryNumber: number, retryInstruction: number, retryAfter: number | null): number {
  const minimum = Math.max(DEFAULT_RETRY_MS, retryInstruction);
  const backoff = Math.min(MAX_BACKOFF_MS, minimum * 2 ** Math.min(tryNumber, 4));
  return Math.max(backoff, retryAfter ?? 0);
}

function waitForRetry(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, Math.min(milliseconds, 2_147_483_647));
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

/** One cancellable coordinator per ready session generation. */
export function startInboxRealtime(options: Options): () => void {
  const lifetime = new AbortController();
  const stop = () => lifetime.abort();
  const { signal } = lifetime;
  const { contextSignal } = options;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? waitForRetry;
  const known = new Set<string>();
  let cursor: { id: string; appliedAt: number } | null = null;
  let retry = DEFAULT_RETRY_MS;
  let failures = 0;

  if (contextSignal.aborted) return stop;
  contextSignal.addEventListener('abort', stop, { once: true });
  const report = (next: RealtimeStatus) => {
    if (!signal.aborted) options.status(next);
  };

  async function loop() {
    while (!signal.aborted) {
      if (cursor && now() - cursor.appliedAt >= RESUME_TTL_MS) {
        cursor = null;
        known.clear();
      }
      report('connecting');
      const connection = new AbortController();
      const abort = () => connection.abort();
      const markStale = () => report('stale');
      connection.signal.addEventListener('abort', markStale, { once: true });
      signal.addEventListener('abort', abort, { once: true });
      let inactivity: ReturnType<typeof setTimeout>;
      const activity = () => {
        clearTimeout(inactivity);
        inactivity = setTimeout(abort, INACTIVITY_MS);
      };
      activity();
      const duration = setTimeout(abort, MAX_CONNECTION_MS);
      let retryAfter: number | null = null;
      let usable = false;

      try {
        const stream = await options.open({ hospitalId: options.hospitalId, cursor: cursor?.id ?? null, signal: connection.signal });
        if (signal.aborted) break;
        if (!stream.ok) {
          retryAfter = stream.retryAfterMs;
          if (stream.status === 401 || stream.status === 403) {
            cursor = null;
            known.clear();
            report('denied');
            await options.onDenied(stream);
            return;
          }
          if (stream.error.code === 'CURSOR_INVALID') {
            cursor = null;
            known.clear();
            report('synchronizing');
            await options.reconcile(connection.signal);
          }
        } else {
          const received = new Set<string>();
          let batch: Promise<void> | null = null;
          let needsSnapshot = true;
          let ended = false;
          const schedule = () => {
            if (batch || connection.signal.aborted) return;
            batch = Promise.resolve().then(async () => {
              while ((needsSnapshot || received.size) && !connection.signal.aborted) {
                needsSnapshot = false;
                const applied = [...received];
                received.clear();
                if (!ended) report('synchronizing');
                const success = await options.reconcile(connection.signal);
                if (connection.signal.aborted) return;
                if (!success) {
                  abort();
                  return;
                }
                const last = applied.at(-1);
                if (last) {
                  cursor = { id: last, appliedAt: now() };
                  for (const id of applied) {
                    known.add(id);
                    received.delete(id);
                  }
                  while (known.size > APPLIED_HISTORY) known.delete(known.values().next().value!);
                }
                usable = true;
                if (!ended) report('live');
              }
            }).catch(() => {
              abort();
            }).finally(() => {
              batch = null;
              if (received.size) schedule();
            });
          };
          // Reconciliation also runs with a resume token and a silent stream.
          // An unchanged revision may send no invalidation at all.
          schedule();
          for await (const frames of stream.frames) {
            if (connection.signal.aborted) break;
            activity();
            for (const frame of frames) {
              if (frame.kind === 'retry') retry = frame.milliseconds;
              if (frame.kind === 'invalidate' && !known.has(frame.id) && cursor?.id !== frame.id) received.add(frame.id);
            }
            if (received.size > APPLIED_HISTORY) {
              abort();
              break;
            }
            if (received.size) schedule();
          }
          ended = true;
          markStale();
          while (batch) await batch;
        }
      } catch {
        // The adapter deliberately exposes no raw content. A malformed frame
        // or network failure enters the same bounded reconciliation path.
        abort();
      } finally {
        connection.signal.removeEventListener('abort', markStale);
        abort();
        clearTimeout(inactivity!);
        clearTimeout(duration);
        signal.removeEventListener('abort', abort);
      }
      if (signal.aborted) break;
      report('stale');
      failures = usable ? 0 : failures + 1;
      await wait(reconnectDelay(usable ? 0 : failures - 1, retry, retryAfter), signal);
      // EOF also represents token expiry or revocation after response headers.
      if (!signal.aborted && !(await options.revalidate())) {
        cursor = null;
        known.clear();
        report('denied');
        return;
      }
    }
  }

  void loop().catch(() => report('stale')).finally(() => contextSignal.removeEventListener('abort', stop));
  return () => {
    stop();
    contextSignal.removeEventListener('abort', stop);
    cursor = null;
    known.clear();
  };
}
