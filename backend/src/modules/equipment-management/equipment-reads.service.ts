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
  equipmentPermissions as permissions,
  type assetDetailView,
  type assetHistoryPage,
  type assetHistoryView,
  type assetPage,
  type assetView,
  type categoryView,
  type checklistView,
  type equipmentPage,
  type maintenanceHistoryPage,
  type maintenanceHistoryView,
  type maintenancePage,
  type maintenanceView,
  type preventiveOccurrenceView,
  type preventiveView,
  type reservationView,
  type workerView,
} from './equipment-contracts.js';

type PageQuery = z.output<typeof equipmentPage>;
type PageOptions = {
  collection: string;
  permissions: OperationPermissions;
  filters?: CursorScope['filters'];
  order?: 'id.asc';
};
type KeysetRow<T> = { data: T; sort_at: string; sort_id: string };
type PageSql = (
  h: string,
  position: CursorPosition | null,
  take: number,
) => Prisma.Sql;

const keyset = (position: CursorPosition | null, take: number) => Prisma.sql`
  ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer`;

@Injectable()
export class EquipmentReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitalContext: HospitalContextService,
    @Inject(CursorCodec)
    private readonly cursors: CursorCodec,
  ) {}

  private page<T>(
    request: Request,
    query: PageQuery,
    options: PageOptions,
    statement: PageSql,
  ) {
    return this.operations.execute(
      request,
      options.permissions,
      async (tx, h) => {
        const { subject, membershipId } =
          this.hospitalContext.requireContext(request);
        const scope: CursorScope = {
          collection: options.collection,
          hospitalId: h,
          membershipId,
          subject,
          order: options.order ?? 'timestamp.desc,id.desc',
          filters: options.filters ?? [],
        };
        const position = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        const rows = await tx.$queryRaw<KeysetRow<T>[]>(
          statement(h, position, query.limit + 1),
        );
        const page = pageFromLookahead(rows, query.limit, (row) =>
          this.cursors.encode(
            { timestamp: row.sort_at, id: row.sort_id },
            scope,
          ),
        );
        return { ...page, items: page.items.map((row) => row.data) };
      },
    );
  }

  private resource<T>(
    request: Request,
    required: OperationPermissions,
    statement: (h: string) => Prisma.Sql,
  ) {
    return this.operations.execute(request, required, async (tx, h) => {
      const [row] = await tx.$queryRaw<{ data: T }[]>(statement(h));
      return requireResource(row?.data);
    });
  }

  categories(request: Request) {
    return this.operations.execute(
      request,
      permissions.read,
      async (tx, h) => ({
        categories: await tx.$queryRaw<z.output<typeof categoryView>[]>`
        SELECT category_id AS "categoryId",code,label,active,version,revision_id AS "revisionId"
        FROM hospitalflow_equipment.category_catalog(${h}::uuid)`,
      }),
    );
  }

  checklist(request: Request, categoryId: string) {
    return this.resource<z.output<typeof checklistView>>(
      request,
      permissions.read,
      (h) => Prisma.sql`
      SELECT jsonb_build_object('categoryId',c.category_id,'checklist',
        CASE WHEN c.revision_id IS NOT NULL THEN jsonb_build_object(
            'revisionId',c.revision_id,'revision',v.revision,'items',v.items)
        END
      ) AS data
      FROM hospitalflow_equipment.category_catalog(${h}::uuid) c
      LEFT JOIN LATERAL (
        SELECT max(i.revision) AS revision,
          jsonb_agg(jsonb_build_object('code',i.item_code,'label',i.label,'mandatory',i.mandatory) ORDER BY i.item_code) AS items
        FROM hospitalflow_equipment.checklist(${h}::uuid,c.category_id) i
      ) v ON c.revision_id IS NOT NULL
      WHERE c.category_id=${categoryId}::uuid`,
    );
  }

  assets(request: Request, query: z.output<typeof assetPage>) {
    const { category, departmentId, onlyAvailable = false } = query;
    return this.page<z.output<typeof assetView>>(
      request,
      query,
      {
        collection: 'equipment.assets',
        permissions: permissions.read,
        order: 'id.asc',
        filters: [category ?? null, departmentId ?? null, onlyAvailable],
      },
      (h, position, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_assets(
        ${h}::uuid,NULL,${category ?? null}::hospitalflow_equipment.category_code,${departmentId ?? null}::uuid,
        ${onlyAvailable}::boolean,${position?.id ?? null}::uuid,${take}::integer)`,
    );
  }

  asset(request: Request, assetId: string) {
    return this.resource<z.output<typeof assetDetailView>>(
      request,
      permissions.read,
      (h) => Prisma.sql`
      SELECT data FROM hospitalflow_equipment.read_management_assets(
        ${h}::uuid,${assetId}::uuid,NULL,NULL,false,NULL,1)`,
    );
  }

  reservations(request: Request, assetId: string, query: PageQuery) {
    return this.page<z.output<typeof reservationView>>(
      request,
      query,
      {
        collection: 'equipment.reservations',
        permissions: permissions.read,
        filters: [assetId],
      },
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_reservations(${h}::uuid,${assetId}::uuid,${keyset(cursor, take)})`,
    );
  }

  assetHistory(
    request: Request,
    assetId: string,
    query: z.output<typeof assetHistoryPage>,
  ) {
    return this.page<z.output<typeof assetHistoryView>>(
      request,
      query,
      {
        collection: 'equipment.history',
        permissions: permissions.history,
        filters: [assetId, query.kind],
      },
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_asset_history(
        ${h}::uuid,${assetId}::uuid,${query.kind}::text,${keyset(cursor, take)})`,
    );
  }

  workList(request: Request, query: z.output<typeof maintenancePage>) {
    const { assetId, departmentId } = query;
    return this.page<z.output<typeof maintenanceView>>(
      request,
      query,
      {
        collection: 'equipment.maintenance',
        permissions: permissions.history,
        filters: [assetId ?? null, departmentId ?? null],
      },
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_work(
        ${h}::uuid,NULL,${assetId ?? null}::uuid,${departmentId ?? null}::uuid,${keyset(cursor, take)})`,
    );
  }

  work(request: Request, requestId: string) {
    return this.resource<z.output<typeof maintenanceView>>(
      request,
      permissions.history,
      (h) => Prisma.sql`
      SELECT data FROM hospitalflow_equipment.read_management_work(${h}::uuid,${requestId}::uuid,NULL,NULL,NULL,NULL,1)`,
    );
  }

  workHistory(
    request: Request,
    requestId: string,
    query: z.output<typeof maintenanceHistoryPage>,
  ) {
    return this.page<z.output<typeof maintenanceHistoryView>>(
      request,
      query,
      {
        collection: 'equipment.maintenance.history',
        permissions: permissions.history,
        filters: [requestId, query.kind],
      },
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_work_history(
        ${h}::uuid,${requestId}::uuid,${query.kind}::text,${keyset(cursor, take)})`,
    );
  }

  workers(request: Request, departmentId: string, query: PageQuery) {
    return this.page<z.output<typeof workerView>>(
      request,
      query,
      {
        collection: 'equipment.maintenance.workers',
        permissions: permissions.assign,
        order: 'id.asc',
        filters: [departmentId],
      },
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_workers(
        ${h}::uuid,${departmentId}::uuid,${cursor?.id ?? null}::uuid,${take}::integer)`,
    );
  }

  preventiveSchedule(request: Request, assetId: string) {
    return this.resource<z.output<typeof preventiveView>>(
      request,
      permissions.preventive,
      (h) => Prisma.sql`
      SELECT data FROM hospitalflow_equipment.read_management_preventive(${h}::uuid,${assetId}::uuid,NULL,'current',NULL,NULL,1)`,
    );
  }

  preventiveRevisions(request: Request, scheduleId: string, query: PageQuery) {
    return this.page<z.output<typeof preventiveView>>(
      request,
      query,
      {
        collection: 'equipment.preventive.revisions',
        permissions: permissions.preventive,
        filters: [scheduleId],
      },
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_preventive(
        ${h}::uuid,NULL,${scheduleId}::uuid,'revision',${keyset(cursor, take)})`,
    );
  }

  preventiveOccurrences(
    request: Request,
    scheduleId: string,
    query: PageQuery,
  ) {
    return this.page<z.output<typeof preventiveOccurrenceView>>(
      request,
      query,
      {
        collection: 'equipment.preventive.occurrences',
        permissions: permissions.preventive,
        filters: [scheduleId],
      },
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_equipment.read_management_preventive(
        ${h}::uuid,NULL,${scheduleId}::uuid,'occurrence',${keyset(cursor, take)})`,
    );
  }
}
