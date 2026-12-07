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
  radiologyPermissions as permissions,
  type candidatePage,
  type candidateView,
  type catalogView,
  type departmentId,
  type executionId,
  type historyView,
  type itemId,
  type itemsView,
  type orderId,
  type orderPage,
  type orderView,
  type pageQuery,
  type preparationView,
  type releasePage,
  type releaseView,
  type revisionId,
  type revisionView,
  type scheduleId,
  type scheduleView,
  type studyView,
  type transportView,
  type versionView,
} from './radiology-contracts.js';
import { rethrowRadiologyFailure } from './radiology-errors.js';

type KeysetRow<View> = { data: View; sort_at: string; sort_id: string };

@Injectable()
export class RadiologyReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private page<View>(
    request: Request,
    query: z.output<typeof pageQuery>,
    required: OperationPermissions,
    collection: string,
    filters: CursorScope['filters'],
    order: string,
    statement: (
      hospitalId: string,
      position: CursorPosition | null,
      take: number,
    ) => Prisma.Sql,
    mode: PermissionMode = 'ALL',
  ) {
    return this.operations.execute(
      request,
      required,
      async (tx, h) => {
        const { subject, membershipId } =
          this.hospitals.requireContext(request);
        const scope: CursorScope = {
          collection: 'radiology.' + collection,
          hospitalId: h,
          subject,
          membershipId,
          order,
          filters,
        };
        const position = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        const rows = await tx
          .$queryRaw<KeysetRow<View>[]>(statement(h, position, query.limit + 1))
          .catch(rethrowRadiologyFailure);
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

  private resource<View>(
    request: Request,
    required: OperationPermissions,
    statement: (h: string) => Prisma.Sql,
  ) {
    return this.operations.execute(request, required, async (tx, h) => {
      const [row] = await tx.$queryRaw<{ data: View }[]>(statement(h));
      return requireResource(row?.data);
    });
  }

  catalog(
    request: Request,
    path: z.output<typeof departmentId>,
    query: z.output<typeof pageQuery>,
  ) {
    return this.page<z.output<typeof catalogView>>(
      request,
      query,
      permissions.catalog,
      'catalog',
      [path.departmentId],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_catalog(
          ${h}::uuid, ${path.departmentId}::uuid,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
    );
  }

  orders(request: Request, query: z.output<typeof orderPage>) {
    return this.page<z.output<typeof orderView>>(
      request,
      query,
      permissions.order,
      'orders',
      [query.departmentId ?? null, query.encounterId ?? null],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_orders(
          ${h}::uuid, ${null}::uuid, ${query.departmentId ?? null}::uuid, ${query.encounterId ?? null}::uuid,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
    );
  }

  candidates(
    request: Request,
    path: z.output<typeof itemId>,
    query: z.output<typeof candidatePage>,
  ) {
    return this.page<z.output<typeof candidateView>>(
      request,
      query,
      permissions.discover,
      'candidates',
      [path.itemId, query.roomId, query.startsAt],
      'id.asc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_candidates(
          ${h}::uuid, ${path.itemId}::uuid, ${query.roomId}::uuid, ${query.startsAt}::text,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
    );
  }

  schedules(
    request: Request,
    path: z.output<typeof itemId>,
    query: z.output<typeof pageQuery>,
  ) {
    return this.page<z.output<typeof scheduleView>>(
      request,
      query,
      permissions.history,
      'schedules',
      [path.itemId],
      'revision.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_schedules(
          ${h}::uuid, ${path.itemId}::uuid,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
    );
  }

  studies(
    request: Request,
    path: z.output<typeof executionId>,
    query: z.output<typeof pageQuery>,
  ) {
    return this.page<z.output<typeof studyView>>(
      request,
      query,
      permissions.study,
      'studies',
      [path.executionId],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_studies(
          ${h}::uuid, ${path.executionId}::uuid,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
    );
  }

  versions(
    request: Request,
    path: z.output<typeof itemId>,
    query: z.output<typeof pageQuery>,
  ) {
    return this.page<z.output<typeof versionView>>(
      request,
      query,
      permissions.reportVersions,
      'versions',
      [path.itemId],
      'number.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_versions(
          ${h}::uuid, ${path.itemId}::uuid,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
      'ANY',
    );
  }

  releases(
    request: Request,
    path: z.output<typeof orderId>,
    query: z.output<typeof releasePage>,
  ) {
    return this.page<z.output<typeof releaseView>>(
      request,
      query,
      permissions.released,
      'releases',
      [path.orderId, query.includeHistory ?? false],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_releases(
          ${h}::uuid, ${path.orderId}::uuid, ${query.includeHistory ?? false}::boolean,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
    );
  }

  history(
    request: Request,
    path: z.output<typeof orderId>,
    query: z.output<typeof pageQuery>,
  ) {
    return this.page<z.output<typeof historyView>>(
      request,
      query,
      permissions.history,
      'history',
      [path.orderId],
      'timestamp.desc,id.desc',
      (h, position, take) => Prisma.sql`
        SELECT * FROM hospitalflow_radiology.read_api_history(
          ${h}::uuid, ${path.orderId}::uuid,
          ${position?.timestamp ?? null}::timestamptz, ${position?.id ?? null}::uuid, ${take}::integer
        )`,
    );
  }

  revision(request: Request, path: z.output<typeof revisionId>) {
    return this.resource<z.output<typeof revisionView>>(
      request,
      permissions.catalog,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.read_api_revision(${h}::uuid,${path.revisionId}::uuid) AS data`,
    );
  }

  order(request: Request, path: z.output<typeof orderId>) {
    return this.resource<z.output<typeof orderView>>(
      request,
      permissions.order,
      (h) => Prisma.sql`
      SELECT data FROM hospitalflow_radiology.read_api_orders(
        ${h}::uuid,${path.orderId}::uuid,NULL::uuid,NULL::uuid,NULL::timestamptz,NULL::uuid,1
      )`,
    );
  }

  items(request: Request, path: z.output<typeof orderId>) {
    return this.operations.execute(
      request,
      permissions.order,
      async (tx, h) => ({
        items: await tx.$queryRaw<z.output<typeof itemsView>['items']>`
        SELECT item_id AS "itemId", code, exam_revision_id AS "examRevisionId", reviewed_at AS "reviewedAt",
          disposition, task_status AS "taskStatus", execution_id AS "executionId", execution_status AS "executionStatus",
          latest_schedule_id AS "latestScheduleId", reservation_phase AS "reservationPhase",
          arrival_id AS "arrivalId", effective_release_id AS "effectiveReleaseId"
        FROM hospitalflow_radiology.read_items(${h}::uuid,${path.orderId}::uuid)`,
      }),
    );
  }

  preparation(request: Request, path: z.output<typeof scheduleId>) {
    return this.resource<z.output<typeof preparationView>>(
      request,
      permissions.order,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.read_api_preparation(${h}::uuid,${path.scheduleId}::uuid) AS data`,
    );
  }

  transportLinks(request: Request, path: z.output<typeof scheduleId>) {
    return this.operations.execute(
      request,
      permissions.history,
      async (tx, h) => ({
        links: await tx.$queryRaw<z.output<typeof transportView>['links']>`
        SELECT transport_request_id AS "transportRequestId", leg, linked_revision AS "linkedRevision",
          effective_revision AS "effectiveRevision", phase
        FROM hospitalflow_radiology.read_transport(${h}::uuid,${path.scheduleId}::uuid)`,
      }),
    );
  }
}
