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
import { CursorCodec, type CursorScope } from '../../http/cursor-codec.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { pageFromLookahead } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import * as dto from './notification-contracts.js';
import { documentCommand, documentRead } from './notification-contracts.js';
import { NotificationOperationsService } from './notification-operations.service.js';

const preferencePermissions = ['notification.preference.manage'] as const;
const endpointPermissions = ['notification.channel.manage'] as const;
type Endpoint = z.input<typeof dto.endpoint>;

@HospitalApiController('communication/notifications')
export class NotificationPreferencesController {
  constructor(
    @Inject(NotificationOperationsService)
    private readonly operations: NotificationOperationsService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  @Get('preferences')
  @RequireAllPermissions(...preferencePermissions)
  @documentRead(
    'listNotificationPreferences',
    'Read latest personal preference revisions and defaults',
    dto.preferenceList,
  )
  async preferences(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const items = await this.operations.read<
      z.input<typeof dto.preferenceList>['items'][number]
    >(
      request,
      preferencePermissions,
      (h) => Prisma.sql`
        SELECT category, channel, revision, enabled
        FROM hospitalflow_communication.read_preferences(${h}::uuid)
      `,
    );
    return successResponse(request, dto.preferenceList, {
      items,
      defaultEnabledChannels: ['IN_APP'],
    });
  }

  @Post('preferences')
  @HttpCode(200)
  @RequireAllPermissions(...preferencePermissions)
  @documentCommand(
    'setNotificationPreference',
    'Set one personal channel preference revision',
    dto.preferenceId,
    true,
  )
  async setPreference(
    @Req() request: Request,
    @Body({ schema: dto.preferenceBody })
    body: z.output<typeof dto.preferenceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const preferenceId = await this.operations.command<string>(
      request,
      preferencePermissions,
      (h) => Prisma.sql`
        SELECT hospitalflow_communication.configure_preference(
          ${h}::uuid,
          ${body.category}::hospitalflow_communication.notice_category,
          ${body.channel}::hospitalflow_communication.notice_channel,
          ${body.enabled}::boolean, ${body.expectedVersion}::integer, ${key}::uuid
        ) AS item
      `,
    );
    return successResponse(request, dto.preferenceId, { preferenceId });
  }

  @Get('endpoints')
  @RequireAllPermissions(...endpointPermissions)
  @documentRead(
    'listMyNotificationEndpoints',
    'List personal notification endpoints and their verification states',
    dto.endpoint,
    { page: true },
  )
  async endpoints(
    @Req() request: Request,
    @Query({ schema: dto.endpointsQuery })
    query: z.output<typeof dto.endpointsQuery>,
  ) {
    const { subject, hospitalId, membershipId } =
      this.hospitals.requireContext(request);
    const scope: CursorScope = {
      collection: 'communication.notification.endpoints',
      hospitalId,
      subject,
      membershipId,
      order: 'endpointId:asc',
      filters: [],
    };
    const rows = await this.operations.read<Endpoint>(
      request,
      endpointPermissions,
      (h) => {
        const after = query.cursor
          ? this.cursors.decode(query.cursor, scope).id
          : null;
        return Prisma.sql`
          SELECT endpoint_id AS "endpointId", channel, created_at AS "createdAt",
            verified_at AS "verifiedAt", revoked_at AS "revokedAt", status
          FROM hospitalflow_communication.read_own_endpoints(${h}::uuid, NULL, ${after}::uuid, ${query.limit + 1}::integer)
          ORDER BY endpoint_id
        `;
      },
    );
    const page = pageFromLookahead(rows, query.limit, (last) =>
      this.cursors.encode(
        { id: last.endpointId, timestamp: last.createdAt },
        scope,
      ),
    );
    return pageResponse(request, dto.endpoint, page);
  }

  @Get('endpoints/:endpointId')
  @RequireAllPermissions(...endpointPermissions)
  @documentRead(
    'readMyNotificationEndpoint',
    'Read the verification state of one personal endpoint',
    dto.endpoint,
    { resource: true },
  )
  async endpoint(
    @Req() request: Request,
    @Param({ schema: dto.endpointPath })
    { endpointId }: z.output<typeof dto.endpointPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const [row] = await this.operations.read<Endpoint>(
      request,
      endpointPermissions,
      (h) => Prisma.sql`
        SELECT endpoint_id AS "endpointId", channel, created_at AS "createdAt",
          verified_at AS "verifiedAt", revoked_at AS "revokedAt", status
        FROM hospitalflow_communication.read_own_endpoints(${h}::uuid, ${endpointId}::uuid, NULL, 1)
      `,
    );
    return successResponse(request, dto.endpoint, requireResource(row));
  }

  @Post('endpoints')
  @HttpCode(200)
  @RequireAllPermissions(...endpointPermissions)
  @documentCommand(
    'registerNotificationEndpoint',
    'Register an opaque push endpoint pending trusted verification',
    dto.endpointId,
    true,
  )
  async register(
    @Req() request: Request,
    @Body({ schema: dto.registerEndpointBody })
    body: z.output<typeof dto.registerEndpointBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const endpointId = await this.operations.command<string>(
      request,
      endpointPermissions,
      (h) => Prisma.sql`
        SELECT hospitalflow_communication.register_endpoint(
          ${h}::uuid, ${body.channel}::hospitalflow_communication.notice_channel, ${body.endpointReference}::uuid, ${key}::uuid
        ) AS item
      `,
    );
    return successResponse(request, dto.endpointId, { endpointId });
  }

  @Post('endpoints/:endpointId/revoke')
  @HttpCode(200)
  @RequireAllPermissions(...endpointPermissions)
  @documentCommand(
    'revokeNotificationEndpoint',
    'Revoke a personal endpoint and its eligibility for delivery',
    dto.endpointId,
    true,
  )
  async revoke(
    @Req() request: Request,
    @Param({ schema: dto.endpointPath })
    path: z.output<typeof dto.endpointPath>,
    @Body({ schema: dto.emptyBody }) _body: z.output<typeof dto.emptyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const endpointId = await this.operations.command<string>(
      request,
      endpointPermissions,
      (h) => Prisma.sql`
        SELECT hospitalflow_communication.revoke_endpoint(${h}::uuid, ${path.endpointId}::uuid, ${key}::uuid) AS item
      `,
    );
    return successResponse(request, dto.endpointId, { endpointId });
  }
}
