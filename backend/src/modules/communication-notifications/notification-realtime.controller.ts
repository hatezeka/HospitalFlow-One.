import { Get, Inject, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { notificationContextPermissions } from '../contextual-access/communication-context.service.js';
import { ContextualOperationService } from '../contextual-access/contextual-operation.service.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import { documentRead } from './notification-contracts.js';
import { NotificationRealtimeService } from './notification-realtime.service.js';

const metricsPermission = ['notification.worker.manage'] as const;
const metrics = z.strictObject({ activeConnections: z.int().nonnegative() });

@HospitalApiController('communication/notifications')
export class NotificationRealtimeController {
  constructor(
    @Inject(NotificationRealtimeService)
    private readonly realtime: NotificationRealtimeService,
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  @Get('realtime')
  @RequireAllPermissions(...notificationContextPermissions)
  @DocumentHttpOperation({
    operationId: 'streamNotificationInvalidations',
    summary: 'Stream scoped notification inbox invalidations',
    description:
      'Use Bearer and X-Hospital-Id headers. On inbox.invalidate refetch the protected inbox and unread count. Resume with Last-Event-ID for the same membership. Snapshot changes can be coalesced.',
    lastEventId: true,
    success: {
      kind: 'plain',
      schema: z.string(),
      mediaType: 'text/event-stream',
    },
    errors: [
      'CURSOR_INVALID',
      'REALTIME_CAPACITY_REACHED',
      'REALTIME_UNAVAILABLE',
    ],
  })
  stream(
    @Req() request: Request,
    @Res() response: Response,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return this.realtime.open(request, response);
  }

  @Get('realtime/metrics')
  @RequireAllPermissions(...metricsPermission)
  @documentRead(
    'readNotificationRealtimeMetrics',
    'Read active stream count for the current hospital on this instance',
    metrics,
  )
  async counts(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const activeConnections = await this.operations.execute(
      request,
      metricsPermission,
      async (_tx, hospitalId) => this.realtime.connectionsAt(hospitalId),
    );
    return successResponse(request, metrics, { activeConnections });
  }
}
