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
  type handoverEvidenceView,
  handoverReview,
  type handoverReviewView,
  type handoverSummaryView,
  handoverTransferRead,
  type receivingRevisionView,
  type receivingTransferView,
} from './handover-contracts.js';
import {
  type alertsView,
  type assignmentPath,
  type assignmentView,
  communicate,
  type historyView,
  incomingAcknowledge,
  type incomingPath,
  incomingRead,
  type incomingView,
  type memberView,
  type messageQuery,
  type messagesView,
  type personnelView,
  type receivingCaseView,
  type reservationView,
  type resourcePage,
  type resourceView,
  teamAssign,
  type teamPage,
  type trackingView,
} from './team-contracts.js';

type PageRow<T> = { data: T; sort_at: string; sort_id: string };

const keyset = (cursor: CursorPosition | null, take: number) => Prisma.sql`
  ${cursor?.timestamp ?? null}::timestamptz, ${cursor?.id ?? null}::uuid, ${take}::integer`;

@Injectable()
export class EmergencyTeamReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private page<T>(
    request: Request,
    query: z.output<typeof teamPage>,
    collection: string,
    filters: CursorScope['filters'],
    permissions: OperationPermissions,
    sql: (h: string, cursor: CursorPosition | null, take: number) => Prisma.Sql,
    order = 'timestamp.desc,id.desc',
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const { subject, membershipId } = this.hospitals.requireContext(request);
      const scope: CursorScope = {
        collection: 'emergency-team.' + collection,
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

  cases(request: Request, query: z.output<typeof teamPage>) {
    return this.page<z.input<typeof incomingView>>(
      request,
      query,
      'cases',
      [],
      incomingRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_cases(
        ${h}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  caseDetails(request: Request, path: z.output<typeof incomingPath>) {
    return this.resource<z.input<typeof receivingCaseView>>(
      request,
      incomingRead,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.read_receiving_case(
        ${h}::uuid, ${path.incomingId}::uuid
      ) AS data`,
    );
  }

  tracking(request: Request, path: z.output<typeof incomingPath>) {
    return this.resource<z.input<typeof trackingView>>(
      request,
      incomingAcknowledge,
      (h) => Prisma.sql`
      SELECT jsonb_build_object(
        'position',CASE WHEN p.measured_at IS NOT NULL THEN jsonb_build_object(
          'latitude',p.latitude,'longitude',p.longitude,'accuracyMeters',p.accuracy_m,
          'source',p.signal_source,'measuredAt',p.measured_at,'stale',p.stale) END,
        'eta',CASE WHEN p.estimated_arrival IS NOT NULL THEN jsonb_build_object(
          'estimatedArrival',p.estimated_arrival,'source',p.estimate_source,'uncertaintySeconds',p.uncertainty_seconds) END
      ) AS data FROM hospitalflow_emergency.track_incoming(
        ${h}::uuid, ${path.incomingId}::uuid
      ) p`,
    );
  }

  personnel(request: Request, query: z.output<typeof teamPage>) {
    return this.page<z.input<typeof personnelView>>(
      request,
      query,
      'personnel',
      [],
      teamAssign,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_personnel(
        ${h}::uuid, ${keyset(cursor, take)}
      )`,
      'availableUntil.desc,id.desc',
    );
  }

  resources(
    request: Request,
    path: z.output<typeof incomingPath>,
    query: z.output<typeof resourcePage>,
  ) {
    return this.page<z.input<typeof resourceView>>(
      request,
      query,
      'resources',
      [path.incomingId, query.kind],
      teamAssign,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_resources(
        ${h}::uuid, ${path.incomingId}::uuid, ${query.kind}::text, ${keyset(cursor, take)}
      )`,
    );
  }

  assignments(
    request: Request,
    path: z.output<typeof incomingPath>,
    query: z.output<typeof teamPage>,
  ) {
    return this.page<z.input<typeof assignmentView>>(
      request,
      query,
      'assignments',
      [path.incomingId],
      incomingRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_assignments(
        ${h}::uuid, ${path.incomingId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  members(
    request: Request,
    path: z.output<typeof assignmentPath>,
    query: z.output<typeof teamPage>,
  ) {
    return this.page<z.input<typeof memberView>>(
      request,
      query,
      'members',
      [path.incomingId, path.assignmentId],
      incomingRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_members(
        ${h}::uuid, ${path.incomingId}::uuid, ${path.assignmentId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  rooms(
    request: Request,
    path: z.output<typeof incomingPath>,
    query: z.output<typeof teamPage>,
  ) {
    return this.page<z.input<typeof reservationView>>(
      request,
      query,
      'rooms',
      [path.incomingId],
      incomingRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_reservations(
        ${h}::uuid, ${path.incomingId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  history(
    request: Request,
    path: z.output<typeof incomingPath>,
    query: z.output<typeof teamPage>,
  ) {
    return this.page<z.input<typeof historyView>>(
      request,
      query,
      'history',
      [path.incomingId],
      incomingRead,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_history(
        ${h}::uuid, ${path.incomingId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  alerts(request: Request, path: z.output<typeof incomingPath>) {
    return this.resource<z.input<typeof alertsView>>(
      request,
      incomingAcknowledge,
      (h) => Prisma.sql`
      SELECT jsonb_build_object('items',COALESCE(jsonb_agg(jsonb_build_object(
        'reportId',a.report_id,'kind',a.kind,'recordedAt',a.recorded_at,'receivedAt',a.received_at,
        'acknowledgedAt',a.acknowledged_at) ORDER BY a.recorded_at,a.report_id),'[]'::jsonb)) AS data
      FROM hospitalflow_emergency.incoming_alerts(
        ${h}::uuid, ${path.incomingId}::uuid
      ) a`,
    );
  }

  handoverInbox(request: Request, query: z.output<typeof teamPage>) {
    return this.page<z.input<typeof handoverSummaryView>>(
      request,
      query,
      'handover-inbox',
      [],
      handoverReview,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_handovers(
        ${h}::uuid, ${keyset(cursor, take)}
      )`,
      'submittedAt.desc,id.desc',
    );
  }

  handoverEvidence(request: Request, path: z.output<typeof incomingPath>) {
    return this.resource<z.input<typeof handoverEvidenceView>>(
      request,
      handoverReview,
      (h) => Prisma.sql`
      SELECT hospitalflow_emergency.read_receiving_handover(
        ${h}::uuid, ${path.incomingId}::uuid
      ) AS data`,
    );
  }

  handoverRevisions(
    request: Request,
    path: z.output<typeof incomingPath>,
    query: z.output<typeof teamPage>,
  ) {
    return this.page<z.input<typeof receivingRevisionView>>(
      request,
      query,
      'handover-revisions',
      [path.incomingId],
      handoverReview,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_handover_revisions(
        ${h}::uuid, ${path.incomingId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  handoverReviews(
    request: Request,
    path: z.output<typeof incomingPath>,
    query: z.output<typeof teamPage>,
  ) {
    return this.page<z.input<typeof handoverReviewView>>(
      request,
      query,
      'handover-reviews',
      [path.incomingId],
      handoverReview,
      (h, cursor, take) => Prisma.sql`
      SELECT * FROM hospitalflow_emergency.list_receiving_handover_reviews(
        ${h}::uuid, ${path.incomingId}::uuid, ${keyset(cursor, take)}
      )`,
    );
  }

  handoverTransfer(request: Request, path: z.output<typeof incomingPath>) {
    return this.resource<z.input<typeof receivingTransferView>>(
      request,
      handoverTransferRead,
      (h) => Prisma.sql`
      SELECT jsonb_build_object(
        'transferId',t.transfer_id,'patientId',t.patient_id,'encounterId',t.encounter_id,
        'transferredAt',t.transferred_at
      ) AS data
      FROM hospitalflow_emergency.receiving_transfer(${h}::uuid, ${path.incomingId}::uuid) t`,
    );
  }

  messages(
    request: Request,
    path: z.output<typeof incomingPath>,
    query: z.output<typeof messageQuery>,
  ) {
    return this.resource<z.input<typeof messagesView>>(
      request,
      communicate,
      (h) => Prisma.sql`
      SELECT jsonb_build_object('items',COALESCE(jsonb_agg(jsonb_build_object(
        'messageId',m.message_id,'origin',m.origin,'audience',m.audience,'kind',m.kind,
        'recordedAt',m.recorded_at,'acknowledgedAt',m.acknowledged_at)
        ORDER BY m.recorded_at DESC,m.message_id DESC),'[]'::jsonb)) AS data
      FROM hospitalflow_emergency.read_messages(
        ${h}::uuid, ${query.caseId}::uuid, ${query.missionId}::uuid, ${path.incomingId}::uuid,
        'RECEIVING'::hospitalflow_emergency.message_audience, ${query.limit}::integer
      ) m`,
    );
  }
}
