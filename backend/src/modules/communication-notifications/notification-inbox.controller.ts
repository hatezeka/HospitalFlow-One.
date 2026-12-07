import {
  Body,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { HospitalApiController } from '../../http/api-routes.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { notificationContextPermissions } from '../contextual-access/communication-context.service.js';
import {
  noticeCategory,
  notificationInboxItem,
  notificationInboxQuery,
} from '../contextual-access/notification-inbox.dto.js';
import { NotificationInboxService } from '../contextual-access/notification-inbox.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import * as dto from './notification-contracts.js';
import { documentCommand, documentRead } from './notification-contracts.js';
import { NotificationOperationsService } from './notification-operations.service.js';

type Detail = z.input<typeof dto.notificationDetail>;
const updatePermissions = ['notification.inbox.update'] as const;
const acknowledgePermissions = ['notification.acknowledge'] as const;

@HospitalApiController('communication/notifications')
export class NotificationInboxController {
  constructor(
    @Inject(NotificationInboxService)
    private readonly inbox: NotificationInboxService,
    @Inject(NotificationOperationsService)
    private readonly operations: NotificationOperationsService,
  ) {}

  @Get('inbox')
  @RequireAllPermissions(...notificationContextPermissions)
  @documentRead(
    'listNotificationInbox',
    'List personal notifications',
    notificationInboxItem,
    { page: true },
  )
  async list(
    @Req() request: Request,
    @Query({ schema: notificationInboxQuery })
    query: z.output<typeof notificationInboxQuery>,
  ) {
    const page = await this.inbox.list(request, query);
    return pageResponse(request, notificationInboxItem, page);
  }

  @Get('history')
  @RequireAllPermissions(...notificationContextPermissions)
  @documentRead(
    'listNotificationHistory',
    'List personal notifications including archived notices',
    dto.notificationHistoryItem,
    { page: true },
  )
  async history(
    @Req() request: Request,
    @Query({ schema: dto.notificationHistoryQuery })
    query: z.output<typeof dto.notificationHistoryQuery>,
  ) {
    const page = await this.inbox.list(request, {
      ...query,
      includeArchived: true,
    });
    return pageResponse(request, dto.notificationHistoryItem, page);
  }

  @Get('unread')
  @RequireAllPermissions(...notificationContextPermissions)
  @documentRead(
    'countUnreadNotifications',
    'Count currently visible unread notices',
    dto.inboxCount,
  )
  async unread(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const [row] = await this.operations.read<{ count: bigint }>(
      request,
      notificationContextPermissions,
      (h) => Prisma.sql`
        SELECT hospitalflow_communication.unread_count(${h}::uuid) AS count
      `,
    );
    return successResponse(request, dto.inboxCount, {
      count: Number(requireResource(row).count),
    });
  }

  @Get('categories')
  @RequireAllPermissions(...notificationContextPermissions)
  @documentRead(
    'listNotificationCategories',
    'List supported notification category and channel codes',
    dto.categories,
  )
  categories(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(request, dto.categories, {
      items: noticeCategory.options,
      preferenceChannels: dto.noticeChannel.options,
      registrationChannels: ['PUSH'],
    });
  }

  @Get('inbox/:recipientId')
  @RequireAllPermissions(...notificationContextPermissions)
  @documentRead(
    'readPersonalNotification',
    'Read one authorized notification without changing its state',
    dto.notificationDetail,
    { resource: true },
  )
  async detail(
    @Req() request: Request,
    @Param({ schema: dto.notificationPath })
    { recipientId }: z.output<typeof dto.notificationPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const [row] = await this.operations.read<{ item: Detail }>(
      request,
      notificationContextPermissions,
      (h) => Prisma.sql`
        SELECT item.value AS item
        FROM hospitalflow_communication.read_notification(${h}::uuid, ${recipientId}::uuid) item(value)
      `,
    );
    return successResponse(
      request,
      dto.notificationDetail,
      requireResource(row?.item),
    );
  }

  @Post('inbox/:recipientId/read')
  @HttpCode(200)
  @RequireAllPermissions(...updatePermissions)
  @documentCommand(
    'markNotificationRead',
    'Set the personal read timestamp',
    dto.notificationDetail,
  )
  async markRead(
    @Req() request: Request,
    @Param({ schema: dto.notificationPath })
    { recipientId }: z.output<typeof dto.notificationPath>,
    @Body({ schema: dto.emptyBody }) _body: z.output<typeof dto.emptyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const item = await this.operations.command<Detail>(
      request,
      updatePermissions,
      (h) => Prisma.sql`
      SELECT item.value AS item
      FROM hospitalflow_communication.mark_read(${h}::uuid, ${recipientId}::uuid) item(value)
    `,
    );
    return successResponse(request, dto.notificationDetail, item);
  }

  @Post('inbox/:recipientId/acknowledge')
  @HttpCode(200)
  @RequireAllPermissions(...acknowledgePermissions)
  @documentCommand(
    'acknowledgeNotification',
    'Explicitly acknowledge the notification obligation',
    dto.notificationDetail,
  )
  async acknowledge(
    @Req() request: Request,
    @Param({ schema: dto.notificationPath })
    { recipientId }: z.output<typeof dto.notificationPath>,
    @Body({ schema: dto.emptyBody }) _body: z.output<typeof dto.emptyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const item = await this.operations.command<Detail>(
      request,
      acknowledgePermissions,
      (h) => Prisma.sql`
      SELECT item.value AS item
      FROM hospitalflow_communication.acknowledge(${h}::uuid, ${recipientId}::uuid) item(value)
    `,
    );
    return successResponse(request, dto.notificationDetail, item);
  }

  @Post('inbox/:recipientId/archive')
  @HttpCode(200)
  @RequireAllPermissions(...updatePermissions)
  @documentCommand(
    'archiveNotification',
    'Archive a personal notification with resolved obligations',
    dto.notificationDetail,
  )
  async archive(
    @Req() request: Request,
    @Param({ schema: dto.notificationPath })
    { recipientId }: z.output<typeof dto.notificationPath>,
    @Body({ schema: dto.emptyBody }) _body: z.output<typeof dto.emptyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const item = await this.operations.command<Detail>(
      request,
      updatePermissions,
      (h) => Prisma.sql`
      SELECT item.value AS item
      FROM hospitalflow_communication.archive_notice(${h}::uuid, ${recipientId}::uuid) item(value)
    `,
    );
    return successResponse(request, dto.notificationDetail, item);
  }
}
