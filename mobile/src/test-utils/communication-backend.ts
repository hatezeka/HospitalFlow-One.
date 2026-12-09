/**
 * Synthetic P15 server for Jest and the loopback browser harness. Only the
 * P15 public projections, current authorization and local test fixtures
 * live here. Delivery providers and PostgreSQL concurrency are separate.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { isBackendUuid, isObject } from '@/features/care/contract-guards';
import { COMMUNICATION_OPERATIONS, CATEGORIES, CHANNELS, INBOX_STREAM, isCommunicationBody, PAGE_LIMIT, PRIORITIES, validCommunicationPath, type CommunicationOperation } from '@/features/communication/communication-contract';
import { canOp } from '@/features/ops/ops-access';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';

const syntheticId = (n: number) => '5e770000-0000-4000-8000-' + String(n).padStart(12, '0');
export const COM = {
  hospital: syntheticId(1), alternative: syntheticId(2), owner: syntheticId(3), nurse: syntheticId(4),
  outsider: syntheticId(5), second: syntheticId(6), request: syntheticId(7), outsideRequest: syntheticId(8),
  notice: syntheticId(9), note2: syntheticId(10), secondNotice: syntheticId(11), endpointRef: syntheticId(12), nurseNotice: syntheticId(13),
};
export const COM_PERMISSIONS = [...new Set(COMMUNICATION_OPERATIONS.flatMap(
  (operation) => OPERATIONS[operation].authorization.requirements?.flatMap((r) => [...r.codes]) ?? [],
))];

export type CommActor = {
  readonly hospitalId: string;
  readonly membershipId: string;
  readonly codes: readonly string[];
  readonly careRequests: ReadonlySet<string>;
  readonly delegatedAudit: ReadonlySet<string>;
};

const member = (hospitalId: string, membershipId: string, codes: readonly string[], care: boolean, audit = false): CommActor => ({
  hospitalId, membershipId, codes,
  careRequests: new Set(care ? [COM.request] : []),
  delegatedAudit: new Set(audit ? [COM.request] : []),
});
export const COM_ACTORS = {
  owner: member(COM.hospital, COM.owner, COM_PERMISSIONS, true, true),
  nurse: member(COM.hospital, COM.nurse, COM_PERMISSIONS.filter((code) => code !== 'communication.participant.manage'), true),
  outsider: member(COM.hospital, COM.outsider, [], false),
  unassigned: member(COM.hospital, COM.outsider, COM_PERMISSIONS, false),
  second: member(COM.alternative, COM.second, ['notification.inbox.read'], false),
};

// P15 communication-event-coverage.md. Audit-only/outbox-only events do not create a notice.
const EVENT_CATEGORIES = new Map<string, typeof CATEGORIES[number]>([
  ['task_assignments.created', 'WORKFLOW'],
  ['service_requests.created', 'WORKFLOW'],
  ['coordination.nursing.assigned', 'CLINICAL'],
  ['coordination.review.created', 'CLINICAL'],
  ['coordination.response.submitted', 'CLINICAL'],
  ['coordination.response.amended', 'CLINICAL'],
  ['laboratory.result.released', 'CLINICAL'],
  ['laboratory.result.important_notice', 'CLINICAL'],
  ['radiology.report.released', 'CLINICAL'],
  ['radiology.report.important_notice', 'CLINICAL'],
  ['nutrition.request.context_changed', 'CLINICAL'],
  ['emergency.communication.recorded', 'EMERGENCY'],
]);

const since = '2026-12-01T08:00:00.000Z';
const due = '2026-12-01T11:00:00.000Z';
const http = (code: string, status: number) => ({ status, body: { error: { code, message: 'Synthetic communication refusal' }, meta: { requestId: syntheticId(30) } } });

type Notice = {
  recipientId: string; membershipId: string; hospitalId: string; category: typeof CATEGORIES[number];
  priority: typeof PRIORITIES[number]; title: string; body: string; createdAt: string;
  readAt: string | null; acknowledgedAt: string | null; archivedAt: string | null;
  acknowledgmentDueAt?: string; requestId?: string; resourceId?: string; kind: string;
};
type Endpoint = { endpointId: string; endpointReference: string; createdAt: string; verifiedAt: string | null; revokedAt: string | null; status: 'PENDING' | 'VERIFIED' | 'REVOKED' };
type Preference = { category: string; channel: string; revision: number; enabled: boolean };
type Participant = { participantId: string; joinedAt: string; joinedSequence: number };
type Message = { messageId: string; senderMembershipId: string; body: string; createdAt: string; sequence: number; receipts: Map<string, { receiptId: string; createdAt: string }> };
type Thread = { threadId: string; requestId: string; createdAt: string; version: number; participants: Map<string, Participant>; messages: Message[] };
type Reply = { status: number; body?: unknown; stream?: string; retryAfter?: string };
const routes = COMMUNICATION_OPERATIONS.map((id) => ({
  id, method: OPERATIONS[id].method,
  path: new RegExp('^' + OPERATIONS[id].path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)') + '$'),
}));

const scopeOf = (actor: CommActor) => actor.hospitalId + ':' + actor.membershipId;
const fixtureNotice = (actor: CommActor, recipientId: string, changes: Partial<Notice> = {}): Notice => ({
  recipientId, membershipId: actor.membershipId, hospitalId: actor.hospitalId, category: 'WORKFLOW', priority: 'NORMAL',
  title: 'Synthetic operational notice', body: 'An authorized workflow item is available.',
  createdAt: since, readAt: null, acknowledgedAt: null, archivedAt: null, kind: 'service_requests.created',
  ...changes,
});
const inboxProjection = ({ recipientId, category, priority, createdAt, readAt, acknowledgedAt }: Notice) =>
  ({ recipientId, category, priority, createdAt, readAt, acknowledgedAt });
const detailProjection = (notice: Notice) => ({
  ...inboxProjection(notice), title: notice.title, body: notice.body, escalation: false,
  ...(notice.archivedAt ? { archivedAt: notice.archivedAt } : {}),
  ...(notice.acknowledgmentDueAt ? { acknowledgmentDueAt: notice.acknowledgmentDueAt } : {}),
  ...(notice.requestId ? { requestId: notice.requestId } : {}),
  ...(notice.resourceId ? { resourceId: notice.resourceId } : {}),
});

export function createCommunicationBackend() {
  let sequence = 100;
  const id = () => syntheticId(++sequence);
  const stamp = () => new Date(Date.parse(since) + ++sequence * 1_000).toISOString();
  const notices: Notice[] = [
    fixtureNotice(COM_ACTORS.owner, COM.notice, { requestId: COM.request, acknowledgmentDueAt: due }),
    fixtureNotice(COM_ACTORS.owner, COM.note2, { category: 'CLINICAL', title: 'Synthetic laboratory release', kind: 'laboratory.result.released', acknowledgmentDueAt: due }),
    fixtureNotice(COM_ACTORS.second, COM.secondNotice, { title: 'Synthetic second-hospital notice', category: 'OPERATIONS' }),
    fixtureNotice(COM_ACTORS.nurse, COM.nurseNotice, { requestId: COM.request }),
  ];
  const endpointLists = new Map<string, Endpoint[]>();
  const preferenceLists = new Map<string, Preference[]>();
  const threads = new Map<string, Thread>();
  const revisions = new Map<string, number>();
  const revoked = new Set<string>();
  const idempotency = new Map<string, { request: string; outcome: Reply }>();
  const pages = new Map<string, { scope: string; offset: number }>();
  const resumes = new Map<string, { scope: string; rev: number }>();
  const calls: { operation: CommunicationOperation; membershipId: string; idempotencyKey: string | null; body: unknown }[] = [];
  const faults: { operation: CommunicationOperation; reply: Reply | 'lost' }[] = [];
  const envelope = (data: unknown, status = 200): Reply => ({ status, body: { data, meta: { requestId: id() } } });
  const conflict = (code = 'BUSINESS_STATE_CONFLICT') => http(code, 409);
  const missing = () => http('RESOURCE_NOT_FOUND', 404);
  const denied = () => http('PERMISSION_DENIED', 403);
  const bump = (scope: string) => revisions.set(scope, (revisions.get(scope) ?? 0) + 1);
  const ownNotices = (actor: CommActor) => notices.filter((notice) => notice.membershipId === actor.membershipId && notice.hospitalId === actor.hospitalId);

  function paginate<T>(rows: readonly T[], scope: string, query: URLSearchParams): Reply {
    const limit = Number(query.get('limit') ?? '20');
    if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_LIMIT) return http('REQUEST_QUERY_INVALID', 400);
    const token = query.get('cursor');
    const prior = token ? pages.get(token) : undefined;
    if (token && prior?.scope !== scope) return http('CURSOR_INVALID', 400);
    const offset = prior?.offset ?? 0;
    const hasMore = offset + limit < rows.length;
    const nextCursor = hasMore ? id() : null;
    if (nextCursor) pages.set(nextCursor, { scope, offset: offset + limit });
    return { status: 200, body: {
      data: rows.slice(offset, offset + limit),
      meta: { requestId: id(), pagination: { limit, hasMore, nextCursor } },
    } };
  }

  function stream(actor: CommActor, headers: Headers): Reply {
    const scope = scopeOf(actor);
    const revision = revisions.get(scope) ?? 0;
    const previous = headers.get('Last-Event-ID');
    const known = previous ? resumes.get(previous) : undefined;
    if (previous && known?.scope !== scope) return http('CURSOR_INVALID', 400);
    const resume = 'opaque-' + id();
    resumes.set(resume, { scope, rev: revision });
    return {
      status: 200,
      stream: 'retry: 3000\n\n: heartbeat\n\n' + (known?.rev === revision ? '' :
        'event: inbox.invalidate\nid: ' + resume + '\ndata: {"resource":"notification.inbox"}\n\n'),
    };
  }

  function handle(actor: CommActor, method: string, pathname: string, query: URLSearchParams, headers: Headers, raw: unknown): Reply | 'lost' {
    const match = routes.find((route) => route.method === method && route.path.test(pathname));
    if (!match) return missing();
    const operation = match.id;
    const params = match.path.exec(pathname)?.groups;
    if (!validCommunicationPath(operation, params)) return http('REQUEST_PATH_INVALID', 400);
    const scope = scopeOf(actor);
    const key = headers.get('Idempotency-Key');
    calls.push({ operation, membershipId: actor.membershipId, idempotencyKey: key, body: raw });
    if (!headers.get('Authorization')?.startsWith('Bearer ')) return http('AUTH_CREDENTIALS_MISSING', 401);
    if (headers.get('X-Hospital-Id') !== actor.hospitalId || revoked.has(scope)) return http('HOSPITAL_ACCESS_DENIED', 403);
    if (!canOp(parseEffectivePermissions(actor.hospitalId, { permissions: [...actor.codes] }), operation)) return denied();
    if (operation !== INBOX_STREAM && !isCommunicationBody(operation, raw)) return http('REQUEST_BODY_INVALID', 400);
    if (OPERATIONS[operation].idempotencyKey && !isBackendUuid(key)) return http('IDEMPOTENCY_KEY_REQUIRED', 400);

    const thread = params?.threadId ? threads.get(params.threadId) : undefined;
    const participant = thread?.participants.get(actor.membershipId);
    if (params?.threadId && (actor.hospitalId !== COM.hospital || !thread || !participant || !actor.careRequests.has(thread.requestId))) return missing();
    if (operation === 'createContextualCommunicationThread' && (!isObject(raw) || typeof raw.requestId !== 'string' || !actor.careRequests.has(raw.requestId))) return missing();

    const fingerprint = JSON.stringify([pathname, raw]);
    const actionKey = OPERATIONS[operation].idempotencyKey ? scope + ':' + operation + ':' + key : null;
    const previous = actionKey ? idempotency.get(actionKey) : undefined;
    if (previous) {
      if (previous.request !== fingerprint) return conflict('IDEMPOTENCY_CONFLICT');
      if (operation === 'createContextualCommunicationThread' && isObject(previous.outcome.body) && isObject(previous.outcome.body.data)) {
        const previousId = previous.outcome.body.data.threadId;
        if (typeof previousId !== 'string' || !threads.get(previousId)?.participants.has(actor.membershipId)) return missing();
      }
      return previous.outcome;
    }
    const faultIndex = faults.findIndex((fault) => fault.operation === operation);
    const fault = faultIndex >= 0 ? faults.splice(faultIndex, 1)[0]?.reply : undefined;
    if (fault && fault !== 'lost') return fault;
    const response = execute();
    if (actionKey && response.status >= 200 && response.status < 300) idempotency.set(actionKey, { request: fingerprint, outcome: response });
    return fault === 'lost' && response.status < 300 ? 'lost' : response;

    function execute(): Reply {
      const body = isObject(raw) ? raw : {};
      const scopeQuery = new URLSearchParams(query);
      scopeQuery.delete('cursor');
      scopeQuery.sort();
      const pageScope = JSON.stringify([scope, operation, pathname, scopeQuery.toString()]);
      const personal = ownNotices(actor);
      const notice = personal.find((row) => row.recipientId === params?.recipientId);
      switch (operation) {
        case 'listNotificationCategories':
          return envelope({ items: CATEGORIES, preferenceChannels: CHANNELS, registrationChannels: ['PUSH'] });
        case 'countUnreadNotifications':
          return envelope({ count: personal.filter((row) => !row.archivedAt && !row.readAt).length });
        case 'listNotificationInbox':
        case 'listNotificationHistory': {
          const category = query.get('category');
          const priority = query.get('priority');
          if ((category && !(CATEGORIES as readonly string[]).includes(category)) || (priority && !(PRIORITIES as readonly string[]).includes(priority))) return http('REQUEST_QUERY_INVALID', 400);
          const filtered = personal.filter((row) =>
            (operation === 'listNotificationHistory' || query.get('includeArchived') === 'true' || !row.archivedAt) &&
            (!category || row.category === category) && (!priority || row.priority === priority),
          ).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.recipientId.localeCompare(a.recipientId));
          return paginate(filtered.map((row) => operation === 'listNotificationHistory'
            ? { ...inboxProjection(row), archivedAt: row.archivedAt } : inboxProjection(row)), pageScope, query);
        }
        case 'readPersonalNotification':
          return notice ? envelope(detailProjection(notice)) : missing();
        case 'markNotificationRead':
        case 'acknowledgeNotification':
        case 'archiveNotification': {
          if (!notice) return missing();
          if (operation === 'markNotificationRead' && !notice.readAt) { notice.readAt = stamp(); bump(scope); }
          if (operation === 'acknowledgeNotification') {
            if (!notice.acknowledgmentDueAt) return conflict();
            if (!notice.acknowledgedAt) { notice.acknowledgedAt = stamp(); bump(scope); }
          }
          if (operation === 'archiveNotification') {
            if (!notice.readAt || (notice.acknowledgmentDueAt && !notice.acknowledgedAt)) return conflict();
            if (!notice.archivedAt) { notice.archivedAt = stamp(); bump(scope); }
          }
          return envelope(detailProjection(notice));
        }
        case 'traceOwnCommunicationNotification':
          return notice ? envelope({ kind: notice.kind, recipientId: notice.recipientId, createdAt: notice.createdAt,
            ...(notice.requestId ? { requestId: notice.requestId } : {}), ...(notice.resourceId ? { resourceId: notice.resourceId } : {}), jobs: [] }) : missing();
        case 'listNotificationPreferences':
          return envelope({ items: preferenceLists.get(scope) ?? [], defaultEnabledChannels: ['IN_APP'] });
        case 'setNotificationPreference': {
          const items = preferenceLists.get(scope) ?? [];
          const category = String(body.category);
          const channel = String(body.channel);
          const before = items.find((item) => item.category === category && item.channel === channel);
          if ((before?.revision ?? 0) !== body.expectedVersion) return conflict('EXPECTED_VERSION_CONFLICT');
          const next = { category, channel, enabled: body.enabled === true, revision: (before?.revision ?? 0) + 1 };
          preferenceLists.set(scope, [...items.filter((item) => item !== before), next]);
          return envelope({ preferenceId: id() });
        }
        case 'registerNotificationEndpoint':
        case 'listMyNotificationEndpoints':
        case 'readMyNotificationEndpoint':
        case 'revokeNotificationEndpoint': {
          const items = endpointLists.get(scope) ?? [];
          const project = (endpoint: Endpoint) => ({
            endpointId: endpoint.endpointId, channel: 'PUSH', createdAt: endpoint.createdAt,
            verifiedAt: endpoint.verifiedAt, revokedAt: endpoint.revokedAt, status: endpoint.status,
          });
          if (operation === 'registerNotificationEndpoint') {
            const reference = String(body.endpointReference);
            if (items.some((item) => item.endpointReference === reference && item.status !== 'REVOKED')) return conflict();
            const endpointId = id();
            endpointLists.set(scope, [...items, { endpointId, endpointReference: reference, createdAt: stamp(), verifiedAt: null, revokedAt: null, status: 'PENDING' }]);
            return envelope({ endpointId });
          }
          if (operation === 'listMyNotificationEndpoints') return paginate(items.map(project), pageScope, query);
          const endpoint = items.find((item) => item.endpointId === params?.endpointId);
          if (!endpoint) return missing();
          if (operation === 'readMyNotificationEndpoint') return envelope(project(endpoint));
          endpoint.status = 'REVOKED';
          endpoint.revokedAt ??= stamp();
          return envelope({ endpointId: endpoint.endpointId });
        }
        case 'createContextualCommunicationThread': {
          if (actor.hospitalId !== COM.hospital) return missing();
          const requestId = String(body.requestId);
          const existing = [...threads.values()].find((row) => row.requestId === requestId);
          if (existing) return conflict();
          const threadId = id();
          const createdAt = stamp();
          threads.set(threadId, { threadId, requestId, createdAt, version: 1, messages: [],
            participants: new Map([[actor.membershipId, { participantId: id(), joinedAt: createdAt, joinedSequence: sequence }]]) });
          return envelope({ threadId });
        }
        case 'readContextualCommunicationThread':
          return thread && participant ? envelope({ threadId: thread.threadId, requestId: thread.requestId, version: thread.version,
            participantId: participant.participantId, joinedAt: participant.joinedAt, createdAt: thread.createdAt }) : missing();
        case 'listContextualCommunicationMessages': {
          if (!thread || !participant) return missing();
          const own = participant.participantId;
          const messages = thread.messages.filter((message) => message.sequence > participant.joinedSequence);
          return paginate([...messages].reverse().map((message) => ({
            messageId: message.messageId, senderMembershipId: message.senderMembershipId, body: message.body,
            createdAt: message.createdAt, receivedAt: message.receipts.get(own)?.createdAt ?? null,
          })), pageScope + ':' + own, query);
        }
        case 'sendContextualCommunicationMessage': {
          if (!thread) return missing();
          const messageId = id();
          const createdAt = stamp();
          thread.messages.push({ messageId, senderMembershipId: actor.membershipId, body: String(body.text), createdAt, sequence, receipts: new Map() });
          return envelope({ messageId });
        }
        case 'confirmContextualMessageReceipt': {
          const message = thread?.messages.find((row) => row.messageId === params?.messageId);
          if (!participant || !message || message.sequence <= participant.joinedSequence) return missing();
          if (message.senderMembershipId === actor.membershipId) return conflict();
          const old = message.receipts.get(participant.participantId);
          if (old) return envelope({ receiptId: old.receiptId });
          const receiptId = id();
          message.receipts.set(participant.participantId, { receiptId, createdAt: stamp() });
          return envelope({ receiptId });
        }
        case 'addContextualCommunicationParticipant':
        case 'removeContextualCommunicationParticipant': {
          if (!thread) return missing();
          if (thread.version !== body.expectedVersion) return conflict('EXPECTED_VERSION_CONFLICT');
          if (operation === 'addContextualCommunicationParticipant') {
            const membershipId = String(body.membershipId);
            if (membershipId !== COM.nurse && membershipId !== COM.owner) return missing();
            if (thread.participants.has(membershipId)) return conflict();
            const participantId = id();
            thread.participants.set(membershipId, { participantId, joinedAt: stamp(), joinedSequence: sequence });
            thread.version += 1;
            return envelope({ participantId });
          }
          const target = [...thread.participants.entries()].find(([, entry]) => entry.participantId === params?.participantId);
          if (!target) return missing();
          thread.participants.delete(target[0]);
          thread.version += 1;
          return envelope({ participantId: target[1].participantId });
        }
        case 'readCommunicationOperationalAudit':
          return params?.requestId && actor.delegatedAudit.has(params.requestId)
            ? envelope({ items: [{ eventId: syntheticId(29), source: 'WORKFLOW', eventType: 'service_requests.created', resourceId: params.requestId, createdAt: since }] })
            : missing();
        case 'readNotificationRealtimeMetrics':
          return envelope({ activeConnections: 0 });
        case INBOX_STREAM:
          return stream(actor, headers);
      }
    }
  }

  function fetchAs(actor: CommActor): typeof fetch {
    return async (input, init) => {
      if (init?.signal?.aborted) throw new Error('Synthetic request cancelled.');
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      const raw = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
      const response = handle(actor, init?.method ?? 'GET', url.pathname, url.searchParams, new Headers(init?.headers), raw);
      if (response === 'lost') throw new Error('Synthetic response was lost.');
      const headers = response.stream === undefined ? { 'content-type': 'application/json' } : { 'content-type': 'text/event-stream; charset=utf-8' };
      return new Response(response.stream ?? JSON.stringify(response.body), {
        status: response.status, headers: { ...headers, ...(response.retryAfter ? { 'Retry-After': response.retryAfter } : {}) },
      });
    };
  }

  return {
    calls, handle, fetchAs,
    /** Feed only published event kinds as an already authorized synthetic projection. */
    observeEvent(actor: CommActor, kind: string, resourceId?: string) {
      const category = EVENT_CATEGORIES.get(kind);
      const scope = scopeOf(actor);
      if (!category || revoked.has(scope) || !actor.codes.includes('notification.inbox.read')) return null;
      const row = fixtureNotice(actor, id(), { kind, category, resourceId, createdAt: stamp(),
        ...(category === 'CLINICAL' ? { acknowledgmentDueAt: due } : {}) });
      notices.push(row);
      bump(scope);
      return row.recipientId;
    },
    publishNotice(actor: CommActor, title = 'Synthetic invalidation notice') {
      const notice = fixtureNotice(actor, id(), { title, createdAt: stamp() });
      notices.push(notice);
      bump(scopeOf(actor));
      return notice.recipientId;
    },
    loseResponse(operation: CommunicationOperation) { faults.push({ operation, reply: 'lost' }); },
    failNext(operation: CommunicationOperation, status: number, code: string, retryAfter?: string) {
      faults.push({ operation, reply: { ...http(code, status), retryAfter } });
    },
    revokeMembership(actor: CommActor) { revoked.add(scopeOf(actor)); },
    verifyEndpoint(actor: CommActor, endpointId: string) {
      const endpoint = endpointLists.get(scopeOf(actor))?.find((row) => row.endpointId === endpointId);
      if (endpoint?.status !== 'PENDING' || revoked.has(scopeOf(actor))) return false;
      endpoint.status = 'VERIFIED';
      endpoint.verifiedAt = stamp();
      return true;
    },
  };
}
