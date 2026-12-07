import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { HospitalApiController } from '../../http/api-routes.js';
import { uuidInput } from '../../http/request-fields.js';
import { successResponse } from '../../http/response-dto.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  CommunicationContextService,
  operationalAuditPermissions,
} from '../contextual-access/communication-context.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import {
  documentRead,
  noticeChannel,
  notificationPath,
} from './notification-contracts.js';
import { NotificationOperationsService } from './notification-operations.service.js';

const tracePermissions = [
  'notification.inbox.read',
  'audit.trace.read',
] as const;
const auditPath = z.strictObject({ requestId: uuidInput });
const auditEvents = z.strictObject({
  items: z
    .array(
      z.strictObject({
        eventId: uuidInput,
        source: z.string(),
        eventType: z.string(),
        resourceId: uuidInput.nullable(),
        createdAt: utcTimestampText,
      }),
    )
    .max(25),
});
const trace = z.object({
  kind: z.string(),
  recipientId: uuidInput,
  eventId: uuidInput.optional(),
  outboxEventId: uuidInput.optional(),
  resourceId: uuidInput.optional(),
  requestId: uuidInput.optional(),
  taskId: uuidInput.optional(),
  version: z.int().positive().optional(),
  resolution: z.string().optional(),
  projection: z.literal('RECEIVING').optional(),
  createdAt: utcTimestampText.optional(),
  jobs: z
    .array(
      z.object({
        jobId: uuidInput,
        channel: noticeChannel,
        status: z.enum([
          'QUEUED',
          'LEASED',
          'RETRY_WAIT',
          'ACCEPTED',
          'CONFIRMED',
          'FAILED',
          'EXHAUSTED',
          'UNKNOWN',
          'BLOCKED',
        ]),
      }),
    )
    .optional(),
});

@HospitalApiController('communication')
export class CommunicationAuditController {
  constructor(
    @Inject(CommunicationContextService)
    private readonly communication: CommunicationContextService,
    @Inject(NotificationOperationsService)
    private readonly operations: NotificationOperationsService,
  ) {}

  @Get('audit/requests/:requestId')
  @RequireAllPermissions(...operationalAuditPermissions)
  @documentRead(
    'readCommunicationOperationalAudit',
    'Read delegated operational audit for a non-clinical request',
    auditEvents,
    { resource: true },
  )
  async audit(
    @Req() request: Request,
    @Param({ schema: auditPath }) { requestId }: z.output<typeof auditPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(request, auditEvents, {
      items: await this.communication.readOperationalAudit(request, requestId),
    });
  }

  @Get('notifications/inbox/:recipientId/trace')
  @RequireAllPermissions(...tracePermissions)
  @documentRead(
    'traceOwnCommunicationNotification',
    'Read the safe operational trace of a visible notification',
    trace,
    { resource: true },
  )
  async trace(
    @Req() request: Request,
    @Param({ schema: notificationPath })
    { recipientId }: z.output<typeof notificationPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const [row] = await this.operations.read<{ item: z.input<typeof trace> }>(
      request,
      tracePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_communication.trace_inbox(${h}::uuid, ${recipientId}::uuid) AS item
    `,
    );
    return successResponse(request, trace, requireResource(row?.item));
  }
}
