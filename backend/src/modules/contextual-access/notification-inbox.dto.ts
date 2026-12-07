import * as z from 'zod';
import { paginationQuery } from '../../http/pagination.js';
import { booleanQuery, uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';

export const noticeCategory = z.enum(['WORKFLOW', 'CLINICAL', 'EMERGENCY', 'OPERATIONS']);
const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']);

// list_inbox accepts at most 100 rows. Keep one row for the continuation check.
export const INBOX_MAX_PAGE_LIMIT = 99;
export const notificationInboxQuery = paginationQuery(INBOX_MAX_PAGE_LIMIT).extend({
  category: noticeCategory.optional(),
  priority: priority.optional(),
  includeArchived: booleanQuery.default(false).meta({ 'x-wire-default': 'false' }),
  sort: z.literal('createdAt').default('createdAt'),
  direction: z.literal('desc').default('desc'),
});

export const notificationInboxItem = z.object({
  recipientId: uuidInput,
  category: noticeCategory,
  priority,
  createdAt: utcTimestampText,
  readAt: utcTimestampText.nullable(),
  acknowledgedAt: utcTimestampText.nullable(),
});

export type NotificationInboxQuery = z.output<typeof notificationInboxQuery>;
export type NotificationInboxItem = z.output<typeof notificationInboxItem>;
