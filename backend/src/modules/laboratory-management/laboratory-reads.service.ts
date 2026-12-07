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
  laboratoryPermissions as permissions,
  type catalogView,
  type componentsView,
  type custodyView,
  type departmentId,
  type historyView,
  type itemId,
  type itemsView,
  type labPage,
  type orderId,
  type orderPage,
  type orderView,
  type processingView,
  type releasePage,
  type releasedView,
  type specimenId,
  type specimenView,
  type testRevisionId,
  type versionView,
} from './laboratory-contracts.js';

type KeysetRow<View> = { data: View; sort_at: string; sort_id: string };

@Injectable()
export class LaboratoryReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private page<View>(
    request: Request,
    query: z.output<typeof labPage>,
    permissions: OperationPermissions,
    collection: string,
    filters: CursorScope['filters'],
    order: string,
    statement: (
      hospitalId: string,
      position: CursorPosition | null,
      take: number,
    ) => Prisma.Sql,
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const { subject, membershipId } = this.hospitals.requireContext(request);
      const scope: CursorScope = {
        collection: 'laboratory.' + collection,
        hospitalId: h,
        membershipId,
        subject,
        order,
        filters,
      };
      const position = query.cursor
        ? this.cursors.decode(query.cursor, scope)
        : null;
      const rows = await tx.$queryRaw<KeysetRow<View>[]>(
        statement(h, position, query.limit + 1),
      );
      const page = pageFromLookahead(rows, query.limit, (row) =>
        this.cursors.encode({ timestamp: row.sort_at, id: row.sort_id }, scope),
      );
      return { ...page, items: page.items.map((row) => row.data) };
    });
  }

  catalog(
    request: Request,
    path: z.output<typeof departmentId>,
    query: z.output<typeof labPage>,
  ) {
    return this.page<z.output<typeof catalogView>>(
      request,
      query,
      permissions.catalog,
      'catalog',
      [path.departmentId],
      'id.asc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_catalog(
          ${h}::uuid,${path.departmentId}::uuid,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }

  components(request: Request, path: z.output<typeof testRevisionId>) {
    return this.operations.execute(
      request,
      permissions.catalog,
      async (tx, h) => ({
        components: await tx.$queryRaw<
          z.output<typeof componentsView>['components']
        >`
        SELECT component_id AS "componentId", code, label, kind, required, unit, choices
        FROM hospitalflow_laboratory.read_components(${h}::uuid,${path.testRevisionId}::uuid)`,
      }),
    );
  }

  orders(request: Request, query: z.output<typeof orderPage>) {
    return this.page<z.output<typeof orderView>>(
      request,
      query,
      permissions.read,
      'orders',
      [query.departmentId ?? null, query.encounterId ?? null],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_orders(
          ${h}::uuid,${null}::uuid,${query.departmentId ?? null}::uuid,${query.encounterId ?? null}::uuid,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }

  order(request: Request, path: z.output<typeof orderId>) {
    return this.operations.execute(request, permissions.read, async (tx, h) => {
      const [row] = await tx.$queryRaw<{ data: z.output<typeof orderView> }[]>`
        SELECT data FROM hospitalflow_laboratory.read_api_orders(
          ${h}::uuid,${path.orderId}::uuid,NULL::uuid,NULL::uuid,NULL::timestamptz,NULL::uuid,1
        )`;
      return requireResource(row?.data);
    });
  }

  items(request: Request, path: z.output<typeof orderId>) {
    return this.operations.execute(
      request,
      permissions.read,
      async (tx, h) => ({
        items: await tx.$queryRaw<z.output<typeof itemsView>['items']>`
        SELECT item_id AS "itemId", test_code AS "testCode", test_revision_id AS "testRevisionId",
          task_status AS "taskStatus", assignment_id AS "assignmentId", specimen_id AS "specimenId",
          processing_id AS "processingId", processing_status AS "processingStatus",
          effective_release_id AS "effectiveReleaseId"
        FROM hospitalflow_laboratory.read_items(${h}::uuid,${path.orderId}::uuid)`,
      }),
    );
  }

  specimens(
    request: Request,
    path: z.output<typeof orderId>,
    query: z.output<typeof labPage>,
  ) {
    return this.page<z.output<typeof specimenView>>(
      request,
      query,
      permissions.read,
      'specimens',
      [path.orderId],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_specimens(
          ${h}::uuid,${path.orderId}::uuid,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }

  custody(
    request: Request,
    path: z.output<typeof specimenId>,
    query: z.output<typeof labPage>,
  ) {
    return this.page<z.output<typeof custodyView>>(
      request,
      query,
      permissions.history,
      'custody',
      [path.specimenId],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_custody(
          ${h}::uuid,${path.specimenId}::uuid,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }

  processing(
    request: Request,
    path: z.output<typeof itemId>,
    query: z.output<typeof labPage>,
  ) {
    return this.page<z.output<typeof processingView>>(
      request,
      query,
      permissions.read,
      'processing',
      [path.itemId],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_processing(
          ${h}::uuid,${path.itemId}::uuid,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }

  versions(
    request: Request,
    path: z.output<typeof itemId>,
    query: z.output<typeof labPage>,
  ) {
    return this.page<z.output<typeof versionView>>(
      request,
      query,
      permissions.record,
      'versions',
      [path.itemId],
      'number.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_versions(
          ${h}::uuid,${path.itemId}::uuid,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }

  releases(
    request: Request,
    path: z.output<typeof orderId>,
    query: z.output<typeof releasePage>,
  ) {
    return this.page<z.output<typeof releasedView>>(
      request,
      query,
      permissions.released,
      'releases',
      [path.orderId, query.includeHistory ?? false],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_releases(
          ${h}::uuid,${path.orderId}::uuid,${query.includeHistory ?? false}::boolean,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }

  history(
    request: Request,
    path: z.output<typeof orderId>,
    query: z.output<typeof labPage>,
  ) {
    return this.page<z.output<typeof historyView>>(
      request,
      query,
      permissions.history,
      'history',
      [path.orderId],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_laboratory.read_api_history(
          ${h}::uuid,${path.orderId}::uuid,
          ${position?.timestamp ?? null}::timestamptz,${position?.id ?? null}::uuid,${take}::integer
        )`,
    );
  }
}
