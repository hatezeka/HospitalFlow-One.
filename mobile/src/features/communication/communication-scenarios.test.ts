import { TextDecoder as NodeDecoder } from 'node:util';

import { parseEffectivePermissions } from '@/access/permissions';
import type { HospitalCall } from '@/features/care/api-helpers';
import { createApiClient, type UntypedCall } from '@/services/api/client/api-client';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';
import { COM, COM_ACTORS, COM_PERMISSIONS, createCommunicationBackend, type CommActor } from '@/test-utils/communication-backend';

import { createCommunicationApi } from './communication-api';
import { COMMUNICATION_OPERATIONS, INBOX_STREAM, isCommunicationBody, isCommunicationResponse, isMessageText } from './communication-contract';
import { createInboxTransport } from './realtime-transport';

const originalDecoder = globalThis.TextDecoder;
beforeAll(() => { globalThis.TextDecoder = NodeDecoder as typeof TextDecoder; });
afterAll(() => { globalThis.TextDecoder = originalDecoder; });

const BASE = 'https://api.hf1.synthetic';
const key = (n: number) => '5e770000-0000-4000-8000-' + String(n).padStart(12, '0');

function client(backend: ReturnType<typeof createCommunicationBackend>, actor: CommActor, override = actor.codes) {
  const client = createApiClient({ baseUrl: BASE, getAccessToken: async () => 'synthetic-session', fetch: backend.fetchAs(actor) });
  const invoke: UntypedCall = (operation, options) =>
    (client.call as unknown as UntypedCall)(operation, { ...options, hospitalId: actor.hospitalId });
  return createCommunicationApi(invoke as HospitalCall, () => parseEffectivePermissions(actor.hospitalId, { permissions: [...override] }));
}

function result<T>(answer: { ok: true; data: T } | { ok: false; error: { code: string | null } }): T {
  if (!answer.ok) throw new Error('Synthetic request refused: ' + answer.error.code);
  return answer.data;
}

describe('P16.09-A actual Communication contract client', () => {
  it('owns exactly the 25 generated hospital operations, including seven keyed commands and one event stream', () => {
    const expected = Object.entries(OPERATIONS).filter(([, operation]) =>
      operation.path.startsWith('/api/v1/hospitals/communication/')).map(([id]) => id).sort();
    expect([...COMMUNICATION_OPERATIONS].sort()).toEqual(expected);
    expect(new Set(COMMUNICATION_OPERATIONS).size).toBe(25);
    expect(COMMUNICATION_OPERATIONS.filter((id) => OPERATIONS[id].idempotencyKey)).toHaveLength(7);
    expect(COMMUNICATION_OPERATIONS.filter((id) => OPERATIONS[id].responseMedia === 'event-stream')).toEqual([INBOX_STREAM]);
    expect(COMMUNICATION_OPERATIONS.every((id) => OPERATIONS[id].hospitalContext && OPERATIONS[id].authenticated)).toBe(true);
  });

  it('reads owned inbox, categories, paginated history and trace, while read, acknowledgement and archive remain independent', async () => {
    const backend = createCommunicationBackend();
    const own = client(backend, COM_ACTORS.owner);
    const other = client(backend, COM_ACTORS.second);
    const params = { recipientId: COM.notice };
    const detail = () => own('readPersonalNotification', { pathParams: params });
    expect(result(await own('listNotificationCategories', {})).data.items).toEqual(['WORKFLOW', 'CLINICAL', 'EMERGENCY', 'OPERATIONS']);
    const first = result(await own('listNotificationInbox', { query: { limit: '1' } }));
    const second = result(await own('listNotificationInbox', { query: { limit: '1', cursor: first.meta.pagination.nextCursor ?? '' } }));
    expect(first.data).toHaveLength(1);
    expect(second.data).toHaveLength(1);
    expect(first.data[0].recipientId).not.toBe(second.data[0].recipientId);
    const invalid = await own('listNotificationInbox', { query: { limit: '1', category: 'CLINICAL', cursor: first.meta.pagination.nextCursor ?? '' } });
    expect(invalid).toMatchObject({ ok: false, error: { code: 'CURSOR_INVALID' } });
    expect(result(await own('countUnreadNotifications', {})).data.count).toBe(2);
    expect(result(await detail()).data).toMatchObject({ readAt: null, acknowledgedAt: null, requestId: COM.request });
    expect(await other('readPersonalNotification', { pathParams: params })).toMatchObject({ ok: false, status: 404 });
    expect(await own('archiveNotification', { pathParams: params, body: {} })).toMatchObject({ ok: false, status: 409 });
    const read = result(await own('markNotificationRead', { pathParams: params, body: {} }));
    expect(read.data.readAt).not.toBeNull();
    expect(read.data.acknowledgedAt).toBeNull();
    expect(result(await own('countUnreadNotifications', {})).data.count).toBe(1);
    expect(await own('archiveNotification', { pathParams: params, body: {} })).toMatchObject({ ok: false, status: 409 });
    const ack = result(await own('acknowledgeNotification', { pathParams: params, body: {} }));
    expect(ack.data.acknowledgedAt).not.toBeNull();
    expect(ack.data.readAt).toBe(read.data.readAt);
    expect(result(await own('archiveNotification', { pathParams: params, body: {} })).data.archivedAt).toBeDefined();
    expect(result(await own('listNotificationHistory', { query: { category: 'WORKFLOW' } })).data[0].archivedAt).toBeDefined();
    expect(result(await own('traceOwnCommunicationNotification', { pathParams: params })).data.kind).toBe('service_requests.created');
  });

  it('validates exact trace ALL permissions and refuses a revoked membership', async () => {
    const backend = createCommunicationBackend();
    const actor = { ...COM_ACTORS.owner, codes: ['notification.inbox.read'] };
    const own = client(backend, actor);
    expect(await own('traceOwnCommunicationNotification', { pathParams: { recipientId: COM.notice } })).toMatchObject({ ok: false, kind: 'invalidRequest' });
    expect(backend.calls).toHaveLength(0);
    backend.revokeMembership(actor);
    expect(await own('listNotificationInbox', { query: {} })).toMatchObject({ ok: false, status: 403, error: { code: 'HOSPITAL_ACCESS_DENIED' } });
  });

  it('updates preferences with exact versions, supports a safe replay, and never exposes endpoint ownership proofs', async () => {
    const backend = createCommunicationBackend();
    const own = client(backend, COM_ACTORS.owner);
    expect(result(await own('listNotificationPreferences', {})).data.defaultEnabledChannels).toEqual(['IN_APP']);
    const body = { category: 'WORKFLOW', channel: 'IN_APP', expectedVersion: 0, enabled: false } as const;
    backend.loseResponse('setNotificationPreference');
    expect(await own('setNotificationPreference', { body, idempotencyKey: key(300) })).toMatchObject({ ok: false, outcomeUnknown: true });
    const replay = result(await own('setNotificationPreference', { body, idempotencyKey: key(300) }));
    expect(replay.data.preferenceId).toBeTruthy();
    expect(await own('setNotificationPreference', { body: { ...body, enabled: true }, idempotencyKey: key(300) })).toMatchObject({ ok: false, error: { code: 'IDEMPOTENCY_CONFLICT' } });
    expect(await own('setNotificationPreference', { body, idempotencyKey: key(301) })).toMatchObject({ ok: false, error: { code: 'EXPECTED_VERSION_CONFLICT' } });
    expect(result(await own('listNotificationPreferences', {})).data.items).toEqual([{ category: 'WORKFLOW', channel: 'IN_APP', enabled: false, revision: 1 }]);

    const registration = result(await own('registerNotificationEndpoint', { body: { channel: 'PUSH', endpointReference: COM.endpointRef }, idempotencyKey: key(302) }));
    const pathParams = { endpointId: registration.data.endpointId };
    const pending = result(await own('readMyNotificationEndpoint', { pathParams })).data;
    expect(pending).toMatchObject({ status: 'PENDING', verifiedAt: null, revokedAt: null });
    expect(Object.keys(pending)).not.toContain('endpointReference');
    expect(await client(backend, COM_ACTORS.nurse)('readMyNotificationEndpoint', { pathParams })).toMatchObject({ ok: false, status: 404 });
    expect(backend.verifyEndpoint(COM_ACTORS.owner, pathParams.endpointId)).toBe(true);
    expect(result(await own('listMyNotificationEndpoints', { query: {} })).data[0].status).toBe('VERIFIED');
    result(await own('revokeNotificationEndpoint', { pathParams, body: {}, idempotencyKey: key(303) }));
    expect(result(await own('readMyNotificationEndpoint', { pathParams })).data.status).toBe('REVOKED');
    expect(backend.verifyEndpoint(COM_ACTORS.owner, pathParams.endpointId)).toBe(false);
  });

  it('authorizes only current Care participants, keeps messages and receipts separate and replays lost submissions safely', async () => {
    const backend = createCommunicationBackend();
    const owner = client(backend, COM_ACTORS.owner);
    const nurse = client(backend, COM_ACTORS.nurse);
    const outsider = client(backend, COM_ACTORS.unassigned);
    expect(await outsider('createContextualCommunicationThread', { body: { requestId: COM.request }, idempotencyKey: key(400) })).toMatchObject({ ok: false, status: 404 });
    const pathParams = { threadId: result(await owner('createContextualCommunicationThread', {
      body: { requestId: COM.request }, idempotencyKey: key(401),
    })).data.threadId };
    const first = result(await owner('readContextualCommunicationThread', { pathParams }));
    expect(await nurse('readContextualCommunicationThread', { pathParams })).toMatchObject({ ok: false, status: 404 });
    const beforeJoin = await owner('sendContextualCommunicationMessage', { pathParams, body: { text: 'Prior participation period.' }, idempotencyKey: key(402) });
    result(beforeJoin);

    const participant = result(await owner('addContextualCommunicationParticipant', {
      pathParams, body: { membershipId: COM.nurse, expectedVersion: first.data.version }, idempotencyKey: key(403),
    }));
    expect(result(await nurse('listContextualCommunicationMessages', { pathParams, query: {} })).data).toEqual([]);
    const body = { text: 'Synthetic context message' };
    backend.loseResponse('sendContextualCommunicationMessage');
    expect(await owner('sendContextualCommunicationMessage', { pathParams, body, idempotencyKey: key(404) })).toMatchObject({ ok: false, outcomeUnknown: true });
    const sent = result(await owner('sendContextualCommunicationMessage', { pathParams, body, idempotencyKey: key(404) }));
    expect(result(await nurse('listContextualCommunicationMessages', { pathParams, query: {} })).data).toMatchObject([{ messageId: sent.data.messageId, body: body.text, receivedAt: null }]);
    const messagePath = { ...pathParams, messageId: sent.data.messageId };
    expect(await owner('confirmContextualMessageReceipt', { pathParams: messagePath, body: {} })).toMatchObject({ ok: false, status: 409 });
    result(await nurse('confirmContextualMessageReceipt', { pathParams: messagePath, body: {} }));
    expect(result(await nurse('listContextualCommunicationMessages', { pathParams, query: {} })).data[0].receivedAt).not.toBeNull();

    const removal = { ...pathParams, participantId: participant.data.participantId };
    expect(await owner('removeContextualCommunicationParticipant', { pathParams: removal, body: { expectedVersion: first.data.version }, idempotencyKey: key(405) })).toMatchObject({ ok: false, error: { code: 'EXPECTED_VERSION_CONFLICT' } });
    const refreshed = result(await owner('readContextualCommunicationThread', { pathParams })).data.version;
    result(await owner('removeContextualCommunicationParticipant', { pathParams: removal, body: { expectedVersion: refreshed }, idempotencyKey: key(406) }));
    expect(await nurse('listContextualCommunicationMessages', { pathParams, query: {} })).toMatchObject({ ok: false, status: 404 });
    expect(await outsider('readContextualCommunicationThread', { pathParams })).toMatchObject({ ok: false, status: 404 });
  });

  it('scopes audit by delegated request and keeps realtime metrics aggregate', async () => {
    const backend = createCommunicationBackend();
    const own = client(backend, COM_ACTORS.owner);
    expect(result(await own('readCommunicationOperationalAudit', { pathParams: { requestId: COM.request } })).data.items).toHaveLength(1);
    expect(await own('readCommunicationOperationalAudit', { pathParams: { requestId: COM.outsideRequest } })).toMatchObject({ ok: false, status: 404 });
    expect(await client(backend, COM_ACTORS.nurse)('readCommunicationOperationalAudit', { pathParams: { requestId: COM.request } })).toMatchObject({ ok: false, status: 404 });
    expect(result(await own('readNotificationRealtimeMetrics', {})).data).toEqual({ activeConnections: 0 });
  });

  it('opens the authenticated SSE operation, resumes opaque progress and rejects another membership cursor', async () => {
    const backend = createCommunicationBackend();
    const open = createInboxTransport(BASE, async () => 'synthetic-session', backend.fetchAs(COM_ACTORS.owner));
    const signal = new AbortController().signal;
    const response = await open({ hospitalId: COM.hospital, cursor: null, signal });
    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error('Synthetic stream rejected.');
    const ids: string[] = [];
    for await (const frames of response.frames) for (const event of frames) if (event.kind === 'invalidate') ids.push(event.id);
    expect(ids).toHaveLength(1);
    expect(backend.calls.at(-1)?.operation).toBe(INBOX_STREAM);
    const resume = await open({ hospitalId: COM.hospital, cursor: ids[0], signal });
    if (!resume.ok) throw new Error('Synthetic stream resume rejected.');
    for await (const frames of resume.frames) expect(frames.some((frame) => frame.kind === 'invalidate')).toBe(false);
    const foreign = createInboxTransport(BASE, async () => 'synthetic-session', backend.fetchAs(COM_ACTORS.second));
    expect(await foreign({ hospitalId: COM.alternative, cursor: ids[0], signal })).toMatchObject({ ok: false, status: 400, error: { code: 'CURSOR_INVALID' } });
  });

  it('rejects malformed protected responses, extra payload keys and invalid message drafts', () => {
    expect(isCommunicationResponse('countUnreadNotifications', { meta: { requestId: COM.request } })).toBe(false);
    expect(isCommunicationResponse('readNotificationRealtimeMetrics', {
      data: { activeConnections: 1, privateMessage: 'invalid field' }, meta: { requestId: COM.request },
    })).toBe(false);
    expect(isCommunicationBody('registerNotificationEndpoint', { channel: 'PUSH', endpointReference: COM.endpointRef, rawToken: 'invalid field' })).toBe(false);
    expect(isMessageText('text\nline two')).toBe(false);
    expect(isMessageText('   ')).toBe(false);
    expect(isMessageText('x'.repeat(1001))).toBe(false);
    expect(isMessageText('Mesazh i autorizuar')).toBe(true);
  });

  it('detects every JSON owner in the typed scenario groups', () => {
    expect(COM_PERMISSIONS).toEqual(expect.arrayContaining(['notification.inbox.read', 'audit.trace.read', 'communication.participant.manage', 'notification.worker.manage']));
  });
});
