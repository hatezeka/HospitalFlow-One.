import * as z from 'zod';
import type { ApplicationErrorCode } from '../../http/application-errors.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { paginationQuery } from '../../http/pagination.js';
import { boundedInteger, uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import {
  INBOX_MAX_PAGE_LIMIT,
  noticeCategory,
  notificationInboxItem,
  notificationInboxQuery,
} from '../contextual-access/notification-inbox.dto.js';

export const noticeChannel = z.enum([
  'IN_APP',
  'PUSH',
  'EMAIL',
  'SMS',
  'REALTIME',
]);
const endpointChannel = noticeChannel.exclude(['IN_APP']);
export const notificationHistoryQuery = notificationInboxQuery.omit({
  includeArchived: true,
});
export const notificationPath = z.strictObject({ recipientId: uuidInput });
export const endpointPath = z.strictObject({ endpointId: uuidInput });
export const endpointsQuery = paginationQuery(INBOX_MAX_PAGE_LIMIT);
export const emptyBody = z.strictObject({}).default({});
export const inboxCount = z.strictObject({ count: z.int().nonnegative() });
export const categories = z.strictObject({
  items: z.array(noticeCategory),
  preferenceChannels: z.array(noticeChannel),
  registrationChannels: z.array(z.literal('PUSH')),
});

export const notificationHistoryItem = notificationInboxItem.extend({
  archivedAt: utcTimestampText.nullable(),
});

export const notificationDetail = notificationInboxItem.extend({
  readAt: utcTimestampText.nullable().default(null),
  acknowledgedAt: utcTimestampText.nullable().default(null),
  title: z.string().min(1).max(100),
  body: z.string().min(1).max(200),
  resourceId: uuidInput.optional(),
  requestId: uuidInput.optional(),
  versionReference: uuidInput.optional(),
  acknowledgmentDueAt: utcTimestampText.optional(),
  archivedAt: utcTimestampText.optional(),
  escalation: z.boolean(),
});

const preferenceScope = {
  category: noticeCategory,
  channel: noticeChannel,
};
export const preferenceBody = z.strictObject({
  ...preferenceScope,
  expectedVersion: boundedInteger(0, 2_147_483_646),
  enabled: z.boolean(),
});
export const preferenceList = z.strictObject({
  items: z.array(
    z.strictObject({
      ...preferenceScope,
      revision: z.int().positive(),
      enabled: z.boolean(),
    }),
  ),
  defaultEnabledChannels: z.array(noticeChannel),
});
export const preferenceId = z.strictObject({ preferenceId: uuidInput });
export const registerEndpointBody = z.strictObject({
  channel: z.literal('PUSH'),
  endpointReference: uuidInput,
});
export const endpointId = z.strictObject({ endpointId: uuidInput });
export const endpoint = endpointId.extend({
  channel: endpointChannel,
  createdAt: utcTimestampText,
  verifiedAt: utcTimestampText.nullable(),
  revokedAt: utcTimestampText.nullable(),
  status: z.enum(['PENDING', 'VERIFIED', 'REVOKED']),
});

export function documentRead(
  operationId: string,
  summary: string,
  schema: z.ZodType,
  options: { page?: true; resource?: true } = {},
) {
  const errors: ApplicationErrorCode[] = [];
  if (options.page) errors.push('CURSOR_INVALID');
  if (options.resource) errors.push('RESOURCE_NOT_FOUND');
  return DocumentHttpOperation({
    operationId,
    summary,
    success: options.page
      ? { kind: 'page', schema, maximum: INBOX_MAX_PAGE_LIMIT }
      : { kind: 'resource', schema },
    errors,
  });
}

export function documentCommand(
  operationId: string,
  summary: string,
  schema: z.ZodType,
  idempotencyKey = false,
) {
  return DocumentHttpOperation({
    operationId,
    summary,
    success: { kind: 'resource', schema },
    ...(idempotencyKey && { idempotencyKey }),
    errors: [
      'BUSINESS_STATE_CONFLICT',
      'RESOURCE_NOT_FOUND',
      'TRANSACTION_OUTCOME_UNKNOWN',
      ...(idempotencyKey
        ? (['IDEMPOTENCY_CONFLICT', 'EXPECTED_VERSION_CONFLICT'] as const)
        : []),
    ],
  });
}
