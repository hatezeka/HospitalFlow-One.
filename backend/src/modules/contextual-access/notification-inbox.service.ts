import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { CursorCodec, type CursorScope } from '../../http/cursor-codec.js';
import { pageFromLookahead } from '../../http/pagination.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import { notificationContextPermissions } from './communication-context.service.js';
import { ContextualOperationService } from './contextual-operation.service.js';
import type {
  NotificationInboxItem,
  NotificationInboxQuery,
} from './notification-inbox.dto.js';

@Injectable()
export class NotificationInboxService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  list(request: Request, query: NotificationInboxQuery) {
    const context = this.hospitals.requireContext(request);
    const scope: CursorScope = {
      collection: 'communication.inbox',
      hospitalId: context.hospitalId,
      subject: context.subject,
      membershipId: context.membershipId,
      order: query.sort + ':' + query.direction + ',recipientId:desc',
      filters: [
        query.category ?? null,
        query.priority ?? null,
        query.includeArchived,
      ],
    };

    return this.operations.execute(
      request,
      notificationContextPermissions,
      async (tx, hospitalId) => {
        const before = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        const rows = await tx.$queryRaw<(NotificationInboxItem & { archivedAt: string | null })[]>`
        SELECT n.item->>'recipientId' AS "recipientId", n.item->>'category' AS category,
          n.item->>'priority' AS priority, n.item->>'createdAt' AS "createdAt",
          n.item->>'readAt' AS "readAt", n.item->>'acknowledgedAt' AS "acknowledgedAt", n.item->>'archivedAt' AS "archivedAt"
        FROM hospitalflow_communication.list_inbox(
          ${hospitalId}::uuid,
          ${query.category ?? null}::hospitalflow_communication.notice_category,
          ${query.priority ?? null}::hospitalflow_communication.notice_priority,
          ${query.includeArchived}::boolean,
          ${before?.timestamp ?? null}::timestamptz,
          ${before?.id ?? null}::uuid,
          ${query.limit + 1}::integer
        ) WITH ORDINALITY AS n(item, position)
        ORDER BY n.position
      `;

        return pageFromLookahead(rows, query.limit, (last) =>
          this.cursors.encode(
            { timestamp: last.createdAt, id: last.recipientId },
            scope,
          ),
        );
      },
    );
  }
}
