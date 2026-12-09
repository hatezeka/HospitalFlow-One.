import { isBackendUuid, isInstant, isObject } from '@/features/care/contract-guards';
import type { SuccessBody } from '@/services/api/client/api-client';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';

export const INBOX_STREAM = 'streamNotificationInvalidations';
export const CATEGORIES = ['WORKFLOW', 'CLINICAL', 'EMERGENCY', 'OPERATIONS'] as const;
export const CHANNELS = ['IN_APP', 'PUSH', 'EMAIL', 'SMS', 'REALTIME'] as const;
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'] as const;
export const PAGE_LIMIT = 99;
export const MAX_VERSION = 2_147_483_646;
export const MAX_MESSAGE_LENGTH = 1_000;

type Check = (value: unknown) => boolean;
type Fields = Readonly<Record<string, Check>>;

function object(required: Fields, optional: Fields = {}): Check {
  return (value) =>
    isObject(value) &&
    Object.entries(required).every(([key, check]) => Object.hasOwn(value, key) && check(value[key])) &&
    Object.entries(value).every(([key, field]) => Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](field)));
}

const anyOf = (values: readonly unknown[]): Check => (value) => values.includes(value);
const nullable = (check: Check): Check => (value) => value === null || check(value);
const array = (check: Check, maximum = 100): Check => (value) =>
  Array.isArray(value) && value.length <= maximum && value.every(check);
const text = (maximum: number): Check => (value) => typeof value === 'string' && value.length > 0 && value.length <= maximum;
const number = (minimum: number, maximum = Number.MAX_SAFE_INTEGER): Check => (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const bool: Check = (value) => typeof value === 'boolean';
const version = number(0, MAX_VERSION);
const count = number(0);
const instant: Check = (value) => isInstant(value) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value);
const uuid = isBackendUuid;
const category = anyOf(CATEGORIES);
const channel = anyOf(CHANNELS);
const empty = object({});
export const isMessageText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_MESSAGE_LENGTH && !/\p{Cc}/u.test(value);

const notificationFields = {
  recipientId: uuid,
  category,
  priority: anyOf(PRIORITIES),
  createdAt: instant,
  readAt: nullable(instant),
  acknowledgedAt: nullable(instant),
};
const notificationDetail = object(
  { ...notificationFields, title: text(100), body: text(200), escalation: bool },
  { resourceId: uuid, requestId: uuid, versionReference: uuid, acknowledgmentDueAt: instant, archivedAt: instant },
);
const endpoint = object({
  endpointId: uuid,
  channel: anyOf(CHANNELS.slice(1)),
  createdAt: instant,
  verifiedAt: nullable(instant),
  revokedAt: nullable(instant),
  status: anyOf(['PENDING', 'VERIFIED', 'REVOKED']),
});
const trace = object(
  { kind: text(120), recipientId: uuid },
  {
    eventId: uuid, outboxEventId: uuid, resourceId: uuid, requestId: uuid, taskId: uuid, version: count,
    resolution: text(120), projection: anyOf(['RECEIVING']), createdAt: instant,
    jobs: array(object({ jobId: uuid, channel, status: anyOf(['QUEUED', 'LEASED', 'RETRY_WAIT', 'ACCEPTED', 'CONFIRMED', 'FAILED', 'EXHAUSTED', 'UNKNOWN', 'BLOCKED']) })),
  },
);
const preferences = object({
  items: array(object({ category, channel, revision: number(1), enabled: bool })),
  defaultEnabledChannels: array(channel, CHANNELS.length),
});

const resource = (data: Check): Check => object({ data, meta: object({ requestId: uuid }) });
const page = (row: Check): Check => (value) => {
  if (!isObject(value) || !isObject(value.meta) || !isObject(value.meta.pagination)) return false;
  const { limit, hasMore, nextCursor } = value.meta.pagination;
  if (hasMore !== (nextCursor !== null) || (Array.isArray(value.data) && typeof limit === 'number' && value.data.length > limit)) return false;
  return object({
    data: array(row, PAGE_LIMIT),
    meta: object({ requestId: uuid, pagination: object({ limit: number(1, PAGE_LIMIT), hasMore: bool, nextCursor: nullable(text(300)) }) }),
  })(value);
};

const responses = {
  listNotificationCategories: resource(object({ items: array(category, CATEGORIES.length), preferenceChannels: array(channel, CHANNELS.length), registrationChannels: array(anyOf(['PUSH']), 1) })),
  listNotificationHistory: page(object({ ...notificationFields, archivedAt: nullable(instant) })),
  listNotificationInbox: page(object(notificationFields)),
  readPersonalNotification: resource(notificationDetail),
  countUnreadNotifications: resource(object({ count })),
  acknowledgeNotification: resource(notificationDetail),
  markNotificationRead: resource(notificationDetail),
  archiveNotification: resource(notificationDetail),
  traceOwnCommunicationNotification: resource(trace),
  listNotificationPreferences: resource(preferences),
  setNotificationPreference: resource(object({ preferenceId: uuid })),
  listMyNotificationEndpoints: page(endpoint),
  registerNotificationEndpoint: resource(object({ endpointId: uuid })),
  readMyNotificationEndpoint: resource(endpoint),
  revokeNotificationEndpoint: resource(object({ endpointId: uuid })),
  createContextualCommunicationThread: resource(object({ threadId: uuid })),
  readContextualCommunicationThread: resource(object({ threadId: uuid, requestId: uuid, version, participantId: uuid, joinedAt: instant, createdAt: instant })),
  listContextualCommunicationMessages: page(object({ messageId: uuid, senderMembershipId: uuid, body: isMessageText, createdAt: instant, receivedAt: nullable(instant) })),
  sendContextualCommunicationMessage: resource(object({ messageId: uuid })),
  confirmContextualMessageReceipt: resource(object({ receiptId: uuid })),
  addContextualCommunicationParticipant: resource(object({ participantId: uuid })),
  removeContextualCommunicationParticipant: resource(object({ participantId: uuid })),
  readCommunicationOperationalAudit: resource(object({ items: array(object({ eventId: uuid, source: text(120), eventType: text(160), resourceId: nullable(uuid), createdAt: instant }), 25) })),
  readNotificationRealtimeMetrics: resource(object({ activeConnections: count })),
} as const;

export type CommunicationJsonOperation = keyof typeof responses;
export type CommunicationOperation = CommunicationJsonOperation | typeof INBOX_STREAM;
export type CommunicationData<Id extends CommunicationJsonOperation> = SuccessBody<Id> extends { readonly data?: infer Data } ? NonNullable<Data> : never;
export type CommunicationResponse<Id extends CommunicationJsonOperation> = SuccessBody<Id> & { readonly data: CommunicationData<Id> };
export const COMMUNICATION_OPERATIONS: readonly CommunicationOperation[] = [...(Object.keys(responses) as CommunicationJsonOperation[]), INBOX_STREAM];

export function isCommunicationResponse<Id extends CommunicationJsonOperation>(id: Id, value: unknown): value is CommunicationResponse<Id> {
  return responses[id](value);
}

const bodies = {
  acknowledgeNotification: empty,
  markNotificationRead: empty,
  archiveNotification: empty,
  setNotificationPreference: object({ category, channel, enabled: bool, expectedVersion: version }),
  registerNotificationEndpoint: object({ channel: anyOf(['PUSH']), endpointReference: uuid }),
  revokeNotificationEndpoint: empty,
  createContextualCommunicationThread: object({ requestId: uuid }),
  sendContextualCommunicationMessage: object({ text: isMessageText }),
  confirmContextualMessageReceipt: empty,
  addContextualCommunicationParticipant: object({ membershipId: uuid, expectedVersion: version }),
  removeContextualCommunicationParticipant: object({ expectedVersion: version }),
} satisfies Partial<Record<CommunicationJsonOperation, Check>>;

export function isCommunicationBody(id: CommunicationJsonOperation, value: unknown): boolean {
  return Object.hasOwn(bodies, id) ? bodies[id as keyof typeof bodies](value) : value === undefined;
}

export function validCommunicationPath(id: CommunicationOperation, params?: Readonly<Record<string, unknown>>): boolean {
  const expected = [...OPERATIONS[id].path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
  return Object.keys(params ?? {}).length === expected.length && expected.every((key) => uuid(params?.[key]));
}
