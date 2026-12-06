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
import type { PermissionMode } from '../authorization/permission-requirements.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import {
  assign,
  assignmentView,
  destinationReservationView,
  destinationView,
  equipmentRead,
  equipmentView,
  eventView,
  history,
  modeRead,
  modesView,
  planView,
  read,
  requestPath,
  requestQuery,
  requestView,
  transportPage,
  workerView,
} from './internal-transport-contracts.js';

type PageRow<T> = { data: T; sort_at: string; sort_id: string };

const keyset = (cursor: CursorPosition | null, take: number) => Prisma.sql`
  ${cursor?.timestamp ?? null}::timestamptz, ${cursor?.id ?? null}::uuid, ${take}::integer`;

@Injectable()
export class InternalTransportReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private page<T>(
    request: Request,
    query: z.output<typeof transportPage>,
    collection: string,
    filters: CursorScope['filters'],
    permissions: OperationPermissions,
    sql: (h: string, cursor: CursorPosition | null, take: number) => Prisma.Sql,
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const { subject, membershipId } = this.hospitals.requireContext(request);
      const scope: CursorScope = {
        collection: 'internal-transport.' + collection,
        hospitalId: h,
        subject,
        membershipId,
        order: 'createdAt.desc,id.desc',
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
    mode: PermissionMode = 'ALL',
  ) {
    return this.operations.execute(
      request,
      permissions,
      async (tx, h) => {
        const [row] = await tx.$queryRaw<{ data: T }[]>(sql(h));
        return requireResource(row?.data);
      },
      mode,
    );
  }

  requests(request: Request, query: z.output<typeof requestQuery>) {
    return this.page<z.input<typeof requestView>>(
      request,
      query,
      'requests',
      [query.view],
      read,
      (h, cursor, take) => Prisma.sql`
        SELECT * FROM hospitalflow_transport.list_transport_requests(${h}::uuid, ${query.view === 'ASSIGNED'}::boolean, ${keyset(cursor, take)})`,
    );
  }

  request(request: Request, path: z.output<typeof requestPath>) {
    return this.resource<z.input<typeof requestView>>(
      request,
      read,
      (h) => Prisma.sql`
      SELECT hospitalflow_transport.read_transport_request(${h}::uuid, ${path.requestId}::uuid) AS data`,
    );
  }

  destinationReservation(request: Request, path: z.output<typeof requestPath>) {
    return this.resource<z.input<typeof destinationReservationView>>(
      request,
      read,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.read_destination_reservation(
          ${h}::uuid, ${path.requestId}::uuid
        ) AS data`,
    );
  }

  destination(request: Request, path: z.output<typeof requestPath>) {
    return this.resource<z.input<typeof destinationView>>(
      request,
      read,
      (h) => Prisma.sql`
      SELECT hospitalflow_transport.read_transport_destination(${h}::uuid, ${path.requestId}::uuid) AS data`,
    );
  }

  workers(
    request: Request,
    path: z.output<typeof requestPath>,
    query: z.output<typeof transportPage>,
  ) {
    return this.page<z.input<typeof workerView>>(
      request,
      query,
      'workers',
      [path.requestId],
      assign,
      (h, cursor, take) => Prisma.sql`
        SELECT * FROM hospitalflow_transport.list_transport_workers(${h}::uuid, ${path.requestId}::uuid, ${keyset(cursor, take)})`,
    );
  }

  equipment(request: Request, query: z.output<typeof transportPage>) {
    return this.page<z.input<typeof equipmentView>>(
      request,
      query,
      'equipment',
      [],
      equipmentRead,
      (h, cursor, take) => Prisma.sql`
        SELECT * FROM hospitalflow_transport.list_transport_equipment(${h}::uuid, ${keyset(cursor, take)})`,
    );
  }

  modes(request: Request) {
    return this.resource<z.input<typeof modesView>>(
      request,
      modeRead,
      (h) => Prisma.sql`
      SELECT jsonb_build_object('items',COALESCE(jsonb_agg(jsonb_build_object(
        'modeId',m.mode_id,'code',m.code,'equipmentKind',m.equipment_kind,
        'active',m.active,'version',m.version) ORDER BY m.code),'[]'::jsonb)) AS data
      FROM hospitalflow_transport.mode_catalog(${h}::uuid) m`,
      'ANY',
    );
  }

  history(
    request: Request,
    path: z.output<typeof requestPath>,
    query: z.output<typeof transportPage>,
  ) {
    return this.page<z.input<typeof eventView>>(
      request,
      query,
      'history',
      [path.requestId],
      history,
      (h, cursor, take) => Prisma.sql`
        SELECT * FROM hospitalflow_transport.list_transport_events(${h}::uuid, ${path.requestId}::uuid, ${keyset(cursor, take)})`,
    );
  }

  plans(
    request: Request,
    path: z.output<typeof requestPath>,
    query: z.output<typeof transportPage>,
  ) {
    return this.page<z.input<typeof planView>>(
      request,
      query,
      'plans',
      [path.requestId],
      history,
      (h, cursor, take) => Prisma.sql`
        SELECT * FROM hospitalflow_transport.list_transport_plans(${h}::uuid, ${path.requestId}::uuid, ${keyset(cursor, take)})`,
    );
  }

  assignments(
    request: Request,
    path: z.output<typeof requestPath>,
    query: z.output<typeof transportPage>,
  ) {
    return this.page<z.input<typeof assignmentView>>(
      request,
      query,
      'assignments',
      [path.requestId],
      history,
      (h, cursor, take) => Prisma.sql`
        SELECT * FROM hospitalflow_transport.list_transport_assignments(${h}::uuid, ${path.requestId}::uuid, ${keyset(cursor, take)})`,
    );
  }
}
