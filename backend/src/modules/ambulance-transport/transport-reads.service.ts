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
  type ambulancePage,
  equipmentInspect,
  missionHistory,
  type missionKey,
  missionRead,
  type shiftKey,
} from '../ambulance-management/ambulance-contracts.js';
import {
  type clinicalEvidenceView,
  clinicalRead,
  type encounterView,
  type handoverRevisionView,
  type handoverView,
  locationRead,
  type positionView,
  type recoveryView,
  type sceneView,
  type trajectoryQuery,
  type trajectorySampleView,
  type transportEventView,
  type transportView,
} from './transport-contracts.js';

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
export class AmbulanceTransportReadsService {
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
    filters: CursorScope['filters'],
    permissions: OperationPermissions,
    sql: PageSql,
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const { subject, membershipId } = this.hospitals.requireContext(request);
      const scope: CursorScope = {
        collection: 'ambulances.transport.' + collection,
        hospitalId: h,
        subject,
        membershipId,
        order:
          collection === 'trajectory'
            ? 'measured.desc,received.desc,id.desc'
            : 'timestamp.desc,id.desc',
        filters,
      };
      const cursor = query.cursor
        ? this.cursors.decode(query.cursor, scope)
        : null;
      const rows = await tx.$queryRaw<PageRow<T>[]>(
        sql(h, cursor, query.limit + 1),
      );
      const page = pageFromLookahead(rows, query.limit, (row) =>
        this.cursors.encode({ timestamp: row.sort_at, id: row.sort_id }, scope),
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
        return requireResource(row).data;
      },
      mode,
    );
  }

  position(request: Request, path: z.output<typeof missionKey>) {
    return this.resource<z.input<typeof positionView>>(
      request,
      locationRead,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_position(
          ${h}::uuid, ${path.missionId}::uuid
        )`,
    );
  }

  trajectory(
    request: Request,
    path: z.output<typeof missionKey>,
    query: z.output<typeof trajectoryQuery>,
  ) {
    return this.page<z.input<typeof trajectorySampleView>>(
      request,
      query,
      'trajectory',
      [path.missionId, query.from, query.to],
      locationRead,
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_trajectory(
          ${h}::uuid, ${path.missionId}::uuid, ${query.from}::timestamptz, ${query.to}::timestamptz, ${keyset(cursor, take)}
        )`,
    );
  }

  scene(request: Request, path: z.output<typeof missionKey>) {
    return this.resource<z.input<typeof sceneView>>(
      request,
      locationRead,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_scene(
          ${h}::uuid, ${path.missionId}::uuid
        )`,
    );
  }

  summary(request: Request, path: z.output<typeof missionKey>) {
    return this.resource<z.input<typeof transportView>>(
      request,
      missionRead,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_summary(
          ${h}::uuid, ${path.missionId}::uuid
        )`,
      'ANY',
    );
  }

  events(
    request: Request,
    path: z.output<typeof missionKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof transportEventView>>(
      request,
      query,
      'events',
      [path.missionId],
      missionHistory,
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_events(
          ${h}::uuid, ${path.missionId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }

  encounter(request: Request, path: z.output<typeof missionKey>) {
    return this.resource<z.input<typeof encounterView>>(
      request,
      clinicalRead,
      (
        h,
      ) => Prisma.sql`SELECT jsonb_build_object('missionId',${path.missionId}::uuid,'encounter',(
          SELECT jsonb_build_object('encounterId',e.encounter_id,'patientId',e.patient_id,'recordedAt',e.recorded_at)
          FROM hospitalflow_ambulance.read_encounter(${h}::uuid, ${path.missionId}::uuid) e
        )) AS data`,
    );
  }

  evidence(
    request: Request,
    path: z.output<typeof missionKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof clinicalEvidenceView>>(
      request,
      query,
      'evidence',
      [path.missionId],
      clinicalRead,
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_evidence(
          ${h}::uuid, ${path.missionId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }

  handover(request: Request, path: z.output<typeof missionKey>) {
    return this.resource<z.input<typeof handoverView>>(
      request,
      clinicalRead,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_handover(
          ${h}::uuid, ${path.missionId}::uuid
        )`,
    );
  }

  handoverRevisions(
    request: Request,
    path: z.output<typeof missionKey>,
    query: z.output<typeof ambulancePage>,
  ) {
    return this.page<z.input<typeof handoverRevisionView>>(
      request,
      query,
      'handoverRevisions',
      [path.missionId],
      clinicalRead,
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_handover_revisions(
          ${h}::uuid, ${path.missionId}::uuid, ${keyset(cursor, take)}
        )`,
    );
  }

  recovery(request: Request, path: z.output<typeof shiftKey>) {
    return this.resource<z.input<typeof recoveryView>>(
      request,
      equipmentInspect,
      (
        h,
      ) => Prisma.sql`SELECT * FROM hospitalflow_ambulance.read_transport_recovery(
          ${h}::uuid, ${path.shiftId}::uuid
        )`,
    );
  }
}
