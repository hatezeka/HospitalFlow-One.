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
  crewManage,
  crewOperate,
  crewRead,
  equipmentInspect,
  fleetRead,
  missionHistory,
  missionRead,
  type ambulancePage,
  type checklistView,
  type crewKey,
  type crewMemberView,
  type crewMembersPage,
  type crewView,
  type eventView,
  type fleetTypeView,
  type inspectionItemView,
  type inspectionKey,
  type inspectionView,
  type missionKey,
  type missionView,
  type missionsPage,
  type personnelPage,
  type personnelView,
  type shiftKey,
  type shiftView,
  type shiftsPage,
  type typesPage,
  type vehicleKey,
  type vehicleView,
  type vehiclesPage,
} from './ambulance-contracts.js';

type PageQuery = { limit: number; cursor?: string };
type PageRow<T> = { data: T; sort_at: string; sort_id: string };
type PageSql = (
  h: string,
  cursor: CursorPosition | null,
  take: number,
) => Prisma.Sql;

const keyset = (cursor: CursorPosition | null, take: number) => Prisma.sql`
  ${cursor?.timestamp ?? null}::timestamptz, ${cursor?.id ?? null}::uuid, ${take}::integer`;

@Injectable()
export class AmbulanceReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private page<T>(
    request: Request,
    query: PageQuery,
    collection: string,
    permissions: OperationPermissions,
    filters: CursorScope['filters'],
    sql: PageSql,
    mode: PermissionMode = 'ALL',
  ) {
    return this.operations.execute(
      request,
      permissions,
      async (tx, h) => {
        const { subject, membershipId } =
          this.hospitals.requireContext(request);
        const scope: CursorScope = {
          collection: 'ambulances.' + collection,
          hospitalId: h,
          subject,
          membershipId,
          order: 'timestamp.desc,id.desc',
          filters,
        };
        const cursor = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        const rows = await tx.$queryRaw<PageRow<T>[]>(
          sql(h, cursor, query.limit + 1),
        );
        const page = pageFromLookahead(rows, query.limit, (row) =>
          this.cursors.encode(
            { timestamp: row.sort_at, id: row.sort_id },
            scope,
          ),
        );
        return { ...page, items: page.items.map((row) => row.data) };
      },
      mode,
    );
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
        return requireResource(row).data;
      },
      mode,
    );
  }

  fleetTypes(request: Request, query: z.output<typeof typesPage>) {
    return this.page<z.input<typeof fleetTypeView>>(
      request,
      query,
      'fleetTypes',
      fleetRead,
      [query.state],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_types(
          ${h}::uuid, ${query.state}::text, ${keyset(cursor, take)}
        )`,
    );
  }

  vehicles(request: Request, query: z.output<typeof vehiclesPage>) {
    return this.page<z.input<typeof vehicleView>>(
      request,
      query,
      'vehicles',
      fleetRead,
      [query.typeId ?? null, query.state, query.availability ?? null],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_vehicles(
          ${h}::uuid, NULL::uuid, ${query.typeId ?? null}::uuid, ${query.state}::text, ${query.availability ?? null}::hospitalflow_ambulance.availability, ${keyset(cursor, take)}
        )`,
    );
  }

  vehicle(request: Request, path: z.output<typeof vehicleKey>) {
    return this.resource<z.input<typeof vehicleView>>(
      request,
      fleetRead,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_vehicles(
          ${h}::uuid, ${path.vehicleId}::uuid, NULL::uuid, 'ALL'::text, NULL::hospitalflow_ambulance.availability, NULL::timestamptz, NULL::uuid, 1
        )`,
    );
  }

  vehicleHistory(
    request: Request,
    path: z.output<typeof vehicleKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof eventView>>(
      request,
      query,
      'vehicleHistory',
      fleetRead,
      [path.vehicleId],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_history(
          ${h}::uuid, 'VEHICLE'::text, ${path.vehicleId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }

  ownPersonnel(request: Request) {
    return this.resource<z.input<typeof personnelView>>(
      request,
      crewOperate,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_own_personnel(
          ${h}::uuid
        )`,
    );
  }

  personnel(request: Request, query: z.output<typeof personnelPage>) {
    return this.page<z.input<typeof personnelView>>(
      request,
      query,
      'personnel',
      crewManage,
      [query.duty ?? null],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_personnel(
          ${h}::uuid, ${query.duty ?? null}::hospitalflow_ambulance.crew_duty, ${keyset(cursor, take)}
        )`,
    );
  }

  crews(request: Request, query: z.output<typeof typesPage>) {
    return this.page<z.input<typeof crewView>>(
      request,
      query,
      'crews',
      crewRead,
      [query.state],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_crews(
          ${h}::uuid, ${query.state}::text, ${keyset(cursor, take)}
        )`,
      'ANY',
    );
  }

  crewMembers(
    request: Request,
    path: z.output<typeof crewKey>,
    query: z.output<typeof crewMembersPage>,
  ) {
    return this.page<z.input<typeof crewMemberView>>(
      request,
      query,
      'crewMembers',
      crewRead,
      [path.crewId, query.state],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_members(
          ${h}::uuid, ${path.crewId}::uuid, ${query.state === 'HISTORY'}::boolean, ${keyset(cursor, take)}
        )`,
      'ANY',
    );
  }

  shifts(request: Request, query: z.output<typeof shiftsPage>) {
    return this.page<z.input<typeof shiftView>>(
      request,
      query,
      'shifts',
      fleetRead,
      [query.vehicleId ?? null, query.crewId ?? null, query.state],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_shifts(
          ${h}::uuid, NULL::uuid, ${query.vehicleId ?? null}::uuid, ${query.crewId ?? null}::uuid, ${query.state}::text, ${keyset(cursor, take)}
        )`,
    );
  }

  shift(request: Request, path: z.output<typeof shiftKey>) {
    return this.resource<z.input<typeof shiftView>>(
      request,
      fleetRead,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_shifts(
          ${h}::uuid, ${path.shiftId}::uuid, NULL::uuid, NULL::uuid, 'ALL'::text, NULL::timestamptz, NULL::uuid, 1
        )`,
    );
  }

  checklist(
    request: Request,
    path: z.output<typeof shiftKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof checklistView>>(
      request,
      query,
      'checklist',
      equipmentInspect,
      [path.shiftId],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_checklist(
          ${h}::uuid, ${path.shiftId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }

  inspections(
    request: Request,
    path: z.output<typeof shiftKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof inspectionView>>(
      request,
      query,
      'inspections',
      equipmentInspect,
      [path.shiftId],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_inspections(
          ${h}::uuid, ${path.shiftId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }

  inspectionItems(
    request: Request,
    path: z.output<typeof inspectionKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof inspectionItemView>>(
      request,
      query,
      'inspectionItems',
      equipmentInspect,
      [path.shiftId, path.inspectionId],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_inspection_items(
          ${h}::uuid, ${path.shiftId}::uuid, ${path.inspectionId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }

  missions(request: Request, query: z.output<typeof missionsPage>) {
    return this.page<z.input<typeof missionView>>(
      request,
      query,
      'missions',
      missionRead,
      [query.status ?? null, query.current],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_missions(
          ${h}::uuid, NULL::uuid, ${query.current === 'true'}::boolean, ${query.status ?? null}::hospitalflow_ambulance.mission_status, ${keyset(cursor, take)}
        )`,
      'ANY',
    );
  }

  mission(request: Request, path: z.output<typeof missionKey>) {
    return this.resource<z.input<typeof missionView>>(
      request,
      missionRead,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_missions(
          ${h}::uuid, ${path.missionId}::uuid, false, NULL::hospitalflow_ambulance.mission_status, NULL::timestamptz, NULL::uuid, 1
        )`,
      'ANY',
    );
  }

  missionHistory(
    request: Request,
    path: z.output<typeof missionKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof eventView>>(
      request,
      query,
      'missionHistory',
      missionHistory,
      [path.missionId],
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_management_history(
          ${h}::uuid, 'MISSION'::text, ${path.missionId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }
}
