import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import {
  CursorCodec,
  type CursorPosition,
  type CursorScope,
} from '../../http/cursor-codec.js';
import { pageFromLookahead } from '../../http/pagination.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import {
  auditRead,
  type availabilityView,
  type availableQuery,
  type caseKey,
  type caseMissionKey,
  type casePage,
  caseRead,
  type caseView,
  communicate,
  type dispatchEventView,
  dispatchLocationRead,
  type dispatchMissionView,
  type dispatchPage,
  type grantView,
  type locationView,
  type messagesQuery,
  type messagesView,
  missionRead,
  resourceRead,
  sharingRead,
} from './dispatch-contracts.js';
import {
  type positionView,
  type trajectoryQuery,
  type trajectorySampleView,
  type transportView,
} from '../ambulance-transport/transport-contracts.js';

type PageRow<T> = { data: T; sort_at: string; sort_id: string };

const keyset = (cursor: CursorPosition | null, take: number) => Prisma.sql`
  ${cursor?.timestamp ?? null}::timestamptz, ${cursor?.id ?? null}::uuid, ${take}::integer`;

@Injectable()
export class EmergencyDispatchReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private dispatchMission(
    hospitalId: string,
    path: z.output<typeof caseMissionKey>,
  ) {
    return Prisma.sql`hospitalflow_emergency.dispatch_read_mission(
      ${hospitalId}::uuid, ${path.caseId}::uuid, ${path.missionId}::uuid
    )`;
  }

  private page<T>(
    request: Request,
    query: z.output<typeof dispatchPage>,
    collection: string,
    filters: CursorScope['filters'],
    permissions: OperationPermissions,
    sql: (h: string, cursor: CursorPosition | null, take: number) => Prisma.Sql,
    order = 'timestamp.desc,id.desc',
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const { subject, membershipId } = this.hospitals.requireContext(request);
      const scope: CursorScope = {
        collection: 'emergency-dispatch.' + collection,
        hospitalId: h,
        subject,
        membershipId,
        order,
        filters,
      };
      const cursor = query.cursor
        ? this.cursors.decode(query.cursor, scope)
        : null;
      const rows = await tx.$queryRaw<PageRow<T>[]>(
        sql(h, cursor, query.limit + 1),
      );
      const page = pageFromLookahead(
        rows,
        query.limit,
        ({ sort_at, sort_id }) =>
          this.cursors.encode({ timestamp: sort_at, id: sort_id }, scope),
      );
      return { ...page, items: page.items.map(({ data }) => data) };
    });
  }

  private resource<T>(
    request: Request,
    permissions: OperationPermissions,
    sql: (h: string) => Prisma.Sql,
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const [row] = await tx.$queryRaw<{ data: T }[]>(sql(h));
      return requireResource(row).data;
    });
  }

  cases(request: Request, query: z.output<typeof casePage>) {
    return this.page<z.input<typeof caseView>>(
      request,
      query,
      'cases',
      [query.state],
      caseRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_dispatch_cases(
        ${h}::uuid, ${query.state === 'OPEN'}::boolean, ${keyset(cursor, take)}
      )`,
    );
  }

  caseDetails(request: Request, path: z.output<typeof caseKey>) {
    return this.resource<z.input<typeof caseView>>(
      request,
      caseRead,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.read_dispatch_case(
        ${h}::uuid, ${path.caseId}::uuid
      ) AS data`,
    );
  }

  locations(
    request: Request,
    path: z.output<typeof caseKey>,
    query: z.output<typeof dispatchPage>,
  ) {
    return this.page<z.input<typeof locationView>>(
      request,
      query,
      'locations',
      [path.caseId],
      caseRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_dispatch_locations(
        ${h}::uuid, ${path.caseId}::uuid, ${keyset(cursor, take)}
      )`,
      'revision.desc',
    );
  }

  missions(
    request: Request,
    path: z.output<typeof caseKey>,
    query: z.output<typeof dispatchPage>,
  ) {
    return this.page<z.input<typeof dispatchMissionView>>(
      request,
      query,
      'missions',
      [path.caseId],
      missionRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_dispatch_missions(
        ${h}::uuid, ${path.caseId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  history(
    request: Request,
    path: z.output<typeof caseKey>,
    query: z.output<typeof dispatchPage>,
  ) {
    return this.page<z.input<typeof dispatchEventView>>(
      request,
      query,
      'history',
      [path.caseId],
      auditRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_dispatch_events(
        ${h}::uuid, ${path.caseId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  availability(request: Request, query: z.output<typeof availableQuery>) {
    return this.resource<z.input<typeof availabilityView>>(
      request,
      resourceRead,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.available_dispatch_resources(
        ${h}::uuid, ${query.capabilityId ?? null}::uuid, ${query.limit}::integer
      ) AS data`,
    );
  }

  mission(request: Request, path: z.output<typeof caseMissionKey>) {
    return this.resource<z.input<typeof transportView>>(
      request,
      missionRead,
      (h) => Prisma.sql`
      SELECT * FROM hospitalflow_ambulance.read_transport_summary(
        ${h}::uuid, ${this.dispatchMission(h, path)}
      )`,
    );
  }

  position(request: Request, path: z.output<typeof caseMissionKey>) {
    return this.resource<z.input<typeof positionView>>(
      request,
      dispatchLocationRead,
      (h) => Prisma.sql`
      SELECT * FROM hospitalflow_ambulance.read_transport_position(
        ${h}::uuid, ${this.dispatchMission(h, path)}
      )`,
    );
  }

  trajectory(
    request: Request,
    path: z.output<typeof caseMissionKey>,
    query: z.output<typeof trajectoryQuery>,
  ) {
    return this.page<z.input<typeof trajectorySampleView>>(
      request,
      query,
      'trajectory',
      [path.caseId, path.missionId, query.from, query.to],
      dispatchLocationRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_ambulance.read_transport_trajectory(
        ${h}::uuid, ${this.dispatchMission(h, path)}, ${query.from}::timestamptz, ${query.to}::timestamptz, ${keyset(cursor, take)}
      )`,
      'measured.desc,received.desc,id.desc',
    );
  }

  grant(request: Request, path: z.output<typeof caseMissionKey>) {
    return this.resource<z.input<typeof grantView>>(
      request,
      sharingRead,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.read_dispatch_grant(
        ${h}::uuid, ${path.caseId}::uuid, ${path.missionId}::uuid
      ) AS data`,
    );
  }

  messages(
    request: Request,
    path: z.output<typeof caseMissionKey>,
    query: z.output<typeof messagesQuery>,
  ) {
    return this.resource<z.input<typeof messagesView>>(
      request,
      communicate,
      (h) => Prisma.sql`
      SELECT jsonb_build_object('items',COALESCE(jsonb_agg(
        jsonb_build_object('messageId',m.message_id,'origin',m.origin,'audience',m.audience,
          'kind',m.kind,'recordedAt',m.recorded_at,'acknowledgedAt',m.acknowledged_at)
        ORDER BY m.recorded_at DESC,m.message_id DESC),'[]'::jsonb)) AS data
      FROM hospitalflow_emergency.read_messages(
        ${h}::uuid, ${path.caseId}::uuid, ${path.missionId}::uuid, NULL::uuid, ${query.context}::hospitalflow_emergency.message_audience, ${query.limit}::integer
      ) m`,
    );
  }
}
