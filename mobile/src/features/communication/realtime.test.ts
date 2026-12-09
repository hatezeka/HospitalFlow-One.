import { TextDecoder as NodeDecoder, TextEncoder as NodeEncoder } from 'node:util';

import { toPresentableError } from '@/services/api/errors';
import { COM } from '@/test-utils/communication-backend';

import { createInboxParser, type InboxFrame } from './sse-parser';
import { DEFAULT_RETRY_MS, reconnectDelay, startInboxRealtime, type RealtimeStatus } from './realtime-coordinator';
import { parseRetryAfter, type StreamRequest, type StreamResult } from './realtime-transport';

const original = globalThis.TextDecoder;
beforeAll(() => { globalThis.TextDecoder = NodeDecoder as typeof TextDecoder; });
afterAll(() => { globalThis.TextDecoder = original; });
const encoder = new NodeEncoder();
const signalFrame = (id: string) => ({ kind: 'invalidate' as const, id });
const flush = async () => { for (let count = 0; count < 30; count += 1) await Promise.resolve(); };
function frames(...batches: (readonly InboxFrame[])[]): StreamResult {
  return { ok: true, frames: { async *[Symbol.asyncIterator]() { for (const batch of batches) yield batch; } } };
}
const failure = (status: number, code: string, retryAfterMs: number | null = null): StreamResult =>
  ({ ok: false, status, error: toPresentableError({ code }), retryAfterMs });

describe('P15 realtime transport framing and reconciliation', () => {
  it('parses split UTF-8, comment heartbeats, retry and multiline payload across CRLF boundaries', () => {
    const parser = createInboxParser();
    const bytes = encoder.encode(': përshëndetje\r\nretry: 3000\r\n\r\nevent: inbox.invalidate\r\nid: opaque-1\r\ndata: {\r\ndata: "resource":"notification.inbox"}\r\n\r\n');
    const frames = [...bytes].flatMap((byte) => parser.push(Uint8Array.of(byte)));
    expect(frames).toEqual([{ kind: 'activity' }, { kind: 'retry', milliseconds: 3000 }, signalFrame('opaque-1')]);
  });

  it.each([
    'event: inbox.invalidate\ndata: {"resource":"notification.inbox"}\n\n',
    'event: different\nid: x\ndata: {"resource":"notification.inbox"}\n\n',
    'event: inbox.invalidate\nid: x\ndata: {"resource":"notification.inbox","clinical":true}\n\n',
    'event: inbox.invalidate\nid: signed token\ndata: nope\n\n',
    'data: ' + 'x'.repeat(4100),
  ])('rejects a malformed or unsupported frame without emitting data', (input) => {
    expect(() => createInboxParser().push(encoder.encode(input))).toThrow('Invalid notification stream.');
  });

  it('rejects an oversized batch of otherwise valid heartbeat frames', () => {
    const parser = createInboxParser();
    expect(() => parser.push(encoder.encode(': heartbeat\n\n'.repeat(129)))).toThrow('Invalid notification stream.');
  });

  it('bounds reconnect delay and honors Retry-After seconds or HTTP dates', () => {
    expect(reconnectDelay(0, DEFAULT_RETRY_MS, null)).toBe(3000);
    expect(reconnectDelay(20, DEFAULT_RETRY_MS, null)).toBe(30000);
    expect(reconnectDelay(2, 4000, 62000)).toBe(62000);
    expect(parseRetryAfter('7')).toBe(7000);
    expect(parseRetryAfter('Thu, 01 Jan 1970 00:00:06 GMT', 1000)).toBe(5000);
  });

  it('coalesces repeated IDs, commits only a reconciled cursor and resumes after EOF', async () => {
    const context = new AbortController();
    const states: RealtimeStatus[] = [];
    const opens: (string | null)[] = [];
    const reconcile = jest.fn(async () => true);
    const wait = jest.fn(async () => { if (opens.length === 2) context.abort(); });
    startInboxRealtime({
      hospitalId: COM.hospital, contextSignal: context.signal,
      open: async (request) => {
        opens.push(request.cursor);
        return opens.length === 1 ? frames([signalFrame('opaque-1'), signalFrame('opaque-1'), signalFrame('opaque-2')]) : frames([signalFrame('opaque-2')]);
      },
      reconcile, revalidate: async () => true, onDenied: async () => undefined,
      status: (status) => states.push(status), wait,
    });
    await flush();
    expect(opens).toEqual([null, 'opaque-2']);
    expect(states).toContain('live');
    expect(states).toContain('stale');
    expect(reconcile.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('marks EOF stale immediately and never advertises live after the final refresh', async () => {
    const context = new AbortController();
    const states: RealtimeStatus[] = [];
    let finish!: (ok: boolean) => void;
    startInboxRealtime({
      hospitalId: COM.hospital, contextSignal: context.signal,
      open: async () => frames([signalFrame('in-flight')]),
      reconcile: jest.fn(async () => true).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })),
      revalidate: async () => true, onDenied: async () => undefined,
      status: (status) => states.push(status), wait: async () => context.abort(),
    });
    await flush();
    expect(states.at(-1)).toBe('stale');
    finish(true);
    await flush();
    expect(states).not.toContain('live');
  });

  it('leaves a failed authoritative refresh unapplied and resets an invalid resume cursor', async () => {
    const context = new AbortController();
    const opens: (string | null)[] = [];
    const reconcile = jest.fn(async () => true).mockResolvedValueOnce(false);
    const responses = [frames([signalFrame('failed')]), frames([signalFrame('applied')]), failure(400, 'CURSOR_INVALID'), frames([signalFrame('fresh')])];
    startInboxRealtime({
      hospitalId: COM.hospital, contextSignal: context.signal,
      open: async (request) => { opens.push(request.cursor); return responses[opens.length - 1]; },
      reconcile, revalidate: async () => true, onDenied: async () => undefined, status: () => undefined,
      wait: async () => { if (opens.length === 4) context.abort(); },
    });
    await flush();
    expect(opens.slice(0, 4)).toEqual([null, null, 'applied', null]);
  });

  it.each([401, 403])('stops retrying after HTTP %s and rechecks session authority', async (status) => {
    const context = new AbortController();
    const open = jest.fn(async () => failure(status, status === 401 ? 'AUTH_TOKEN_EXPIRED' : 'PERMISSION_DENIED'));
    const denied = jest.fn(async () => undefined);
    const state = jest.fn();
    const wait = jest.fn(async () => undefined);
    startInboxRealtime({
      hospitalId: COM.hospital, contextSignal: context.signal, open, wait,
      reconcile: async () => true, revalidate: async () => false, onDenied: denied, status: state,
    });
    await flush();
    expect(open).toHaveBeenCalledTimes(1);
    expect(denied).toHaveBeenCalledTimes(1);
    expect(state).toHaveBeenLastCalledWith('denied');
    expect(wait).not.toHaveBeenCalled();
  });

  it('waits for server capacity guidance and aborts an obsolete hospital before it can become live', async () => {
    const context = new AbortController();
    const requests: StreamRequest[] = [];
    const state = jest.fn();
    const wait = jest.fn(async () => undefined);
    let finish!: (ok: boolean) => void;
    startInboxRealtime({
      hospitalId: COM.hospital, contextSignal: context.signal,
      open: async (request) => {
        requests.push(request);
        return requests.length === 1 ? failure(429, 'REALTIME_CAPACITY_REACHED', 8000) : frames([signalFrame('from-old')]);
      },
      status: state, wait, revalidate: async () => true, onDenied: async () => undefined,
      reconcile: () => new Promise((resolve) => { finish = resolve; }),
    });
    await flush();
    expect(wait).toHaveBeenCalledWith(8000, expect.any(AbortSignal));
    context.abort();
    finish(true);
    await flush();
    expect(requests[1].signal.aborted).toBe(true);
    expect(state).not.toHaveBeenCalledWith('live');
  });
});
