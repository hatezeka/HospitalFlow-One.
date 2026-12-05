import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import {
  ContextualOperationService,
  type OperationPermissions,
} from './contextual-operation.service.js';
import { requireResource, resourceId } from './resource-input.js';

export const notificationContextPermissions = [
  'notification.inbox.read',
] as const satisfies OperationPermissions;
export const threadContextPermissions = [
  'communication.thread.read',
] as const satisfies OperationPermissions;
export const operationalAuditPermissions = [
  'audit.history.read',
] as const satisfies OperationPermissions;

export interface NotificationContext {
  recipientId: string;
  category: string;
  priority: string;
  readAt: string | null;
  acknowledgedAt: string | null;
}

export interface ThreadContext {
  threadId: string;
  requestId: string;
  version: number;
}

export interface OperationalAuditEvent {
  eventId: string;
  source: string;
  eventType: string;
  resourceId: string | null;
  createdAt: string;
}

@Injectable()
export class CommunicationContextService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  readNotification(
    request: Request,
    input: unknown,
  ): Promise<NotificationContext> {
    const recipientId = resourceId(input);
    return this.operations.execute(
      request,
      notificationContextPermissions,
      async (tx, h) => {
        const [recipient] = await tx.$queryRaw<NotificationContext[]>`
        SELECT n.item->>'recipientId' AS "recipientId", n.item->>'category' AS category,
          n.item->>'priority' AS priority, n.item->>'readAt' AS "readAt",
          n.item->>'acknowledgedAt' AS "acknowledgedAt"
        FROM hospitalflow_communication.read_notification(${h}::uuid, ${recipientId}::uuid) n(item)
        WHERE n.item IS NOT NULL
      `;
        return requireResource(recipient);
      },
    );
  }

  readThread(request: Request, input: unknown): Promise<ThreadContext> {
    const threadId = resourceId(input);
    return this.operations.execute(
      request,
      threadContextPermissions,
      async (tx, h) => {
        const [thread] = await tx.$queryRaw<ThreadContext[]>`
        SELECT t.item->>'threadId' AS "threadId", t.item->>'requestId' AS "requestId",
          (t.item->>'version')::integer AS version
        FROM hospitalflow_communication.read_thread(${h}::uuid, ${threadId}::uuid) t(item)
        WHERE t.item IS NOT NULL
      `;
        return requireResource(thread);
      },
    );
  }

  readOperationalAudit(
    request: Request,
    input: unknown,
  ): Promise<OperationalAuditEvent[]> {
    const requestId = resourceId(input);
    return this.operations.execute(
      request,
      operationalAuditPermissions,
      (tx, h) =>
        tx.$queryRaw<OperationalAuditEvent[]>`
        SELECT a.event_id AS "eventId", a.source, a.event_type AS "eventType",
          a.resource_id AS "resourceId", a.created_at AS "createdAt"
        FROM hospitalflow_communication.read_audit(
          ${h}::uuid, 'OPERATIONAL'::hospitalflow_communication.audit_scope, ${requestId}::uuid,
          NULL::timestamptz, NULL::uuid, 25
        ) a
      `,
    );
  }
}
