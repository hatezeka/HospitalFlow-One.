import { Get, Inject, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { HospitalApiController } from '../../src/http/api-routes.js';
import { DocumentHttpOperation } from '../../src/http/openapi-operation.js';
import { pageResponse } from '../../src/http/response-dto.js';
import { RequireAllPermissions } from '../../src/modules/authorization/permission-requirements.js';
import { notificationContextPermissions } from '../../src/modules/contextual-access/communication-context.service.js';
import {
  INBOX_MAX_PAGE_LIMIT,
  notificationInboxItem,
  notificationInboxQuery,
  type NotificationInboxQuery,
} from '../../src/modules/contextual-access/notification-inbox.dto.js';
import { NotificationInboxService } from '../../src/modules/contextual-access/notification-inbox.service.js';

export const inboxProbePath =
  '/api/v1/hospitals/communication/contract-probe/inbox';

@HospitalApiController('communication')
export class InboxApiProbeController {
  constructor(
    @Inject(NotificationInboxService)
    private readonly inbox: NotificationInboxService,
  ) {}

  @Get('contract-probe/inbox')
  @RequireAllPermissions(...notificationContextPermissions)
  @DocumentHttpOperation({
    operationId: 'probeListNotificationInbox',
    summary: 'Test the authorized notification inbox page',
    success: { kind: 'page', schema: notificationInboxItem, maximum: INBOX_MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND', 'DATABASE_UNAVAILABLE'],
  })
  async get(
    @Req() request: Request,
    @Query({ schema: notificationInboxQuery }) query: NotificationInboxQuery,
  ) {
    return pageResponse(
      request,
      notificationInboxItem,
      await this.inbox.list(request, query),
    );
  }
}
