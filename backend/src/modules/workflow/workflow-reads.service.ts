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
import { taskContextPermissions } from '../contextual-access/workflow-context.service.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import {
  assignmentReadPermissions,
  pendingVerificationPermissions,
  requestReadPermissions,
  type dependencyPage,
  type dependencyView,
  type escalationPage,
  type escalationView,
  type verificationHistoryPage,
  type verificationView,
  type pendingVerificationPage,
  type pendingVerificationView,
  type assignmentPage,
  type assignmentView,
  type requestPage,
  type requestView,
  type taskPage,
  type taskView,
} from './workflow-contracts.js';

type RequestView = z.input<typeof requestView>;
type TaskView = z.input<typeof taskView>;
type AssignmentView = z.input<typeof assignmentView>;
type RequestQuery = z.output<typeof requestPage>;
type TaskQuery = z.output<typeof taskPage>;
type PageQuery = z.output<typeof assignmentPage>;
type PendingVerificationView = z.input<typeof pendingVerificationView>;
type VerificationView = z.input<typeof verificationView>;
type EscalationView = z.input<typeof escalationView>;
type DependencyView = z.input<typeof dependencyView>;
type HistorySelector =
  | { taskId: string; recordId?: never }
  | { taskId?: never; recordId: string };

function verificationRows(
  tx: Prisma.TransactionClient,
  hospitalId: string,
  selector: HistorySelector,
  maxRows: number,
  status: VerificationView['status'] | null = null,
  before: CursorPosition | null = null,
) {
  return tx.$queryRaw<VerificationView[]>`
    SELECT verification_id AS "verificationId", task_id AS "taskId", request_id AS "requestId",
      status, submitted_task_version AS "submittedTaskVersion",
      decided_by_membership_id AS "decidedByMembershipId", created_at_utc AS "createdAt",
      decided_at_utc AS "decidedAt"
    FROM hospitalflow_workflow.read_verifications(
      ${hospitalId}::uuid, ${selector.taskId ?? null}::uuid, ${selector.recordId ?? null}::uuid,
      ${status}::text, ${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${maxRows}::integer
    )
    ORDER BY created_at_utc DESC, verification_id DESC
  `;
}

function escalationRows(
  tx: Prisma.TransactionClient,
  hospitalId: string,
  selector: HistorySelector,
  maxRows: number,
  resolved: boolean | null = null,
  before: CursorPosition | null = null,
) {
  return tx.$queryRaw<EscalationView[]>`
    SELECT escalation_id AS "escalationId", task_id AS "taskId", request_id AS "requestId",
      status, reason, destination_department_id AS "destinationDepartmentId",
      opened_by_membership_id AS "openedByMembershipId", resolved_by_membership_id AS "resolvedByMembershipId",
      created_at_utc AS "createdAt", resolved_at_utc AS "resolvedAt"
    FROM hospitalflow_workflow.read_escalations(
      ${hospitalId}::uuid, ${selector.taskId ?? null}::uuid, ${selector.recordId ?? null}::uuid,
      ${resolved}::boolean, ${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${maxRows}::integer
    )
    ORDER BY created_at_utc DESC, escalation_id DESC
  `;
}

const requestSelect = Prisma.sql`
  SELECT r.id AS "requestId", r.category_id AS "categoryId", r.room_id AS "roomId",
    r.status::text AS status, r.priority::text AS priority, r.version,
    to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
    to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
  FROM hospitalflow_workflow.service_requests r
`;
const taskSelect = Prisma.sql`
  SELECT t.id AS "taskId", t.request_id AS "requestId", t.code AS "taskCode",
    t.department_id AS "departmentId", t.required, t.requires_verification AS "requiresVerification",
    t.status::text AS status, t.priority::text AS priority, t.version,
    a.id AS "ownAssignmentId",
    to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
    to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
  FROM hospitalflow_workflow.tasks t
  LEFT JOIN hospitalflow_workflow.task_assignments a
    ON a.hospital_id = t.hospital_id AND a.task_id = t.id AND a.ended_at IS NULL
    AND a.staff_id = hospitalflow_care.current_staff(t.hospital_id)
`;
const assignmentSelect = Prisma.sql`
  SELECT a.id AS "assignmentId", a.task_id AS "taskId", a.staff_id AS "staffId",
    a.status::text AS status,
    to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
    to_char(a.ended_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "endedAt"
  FROM hospitalflow_workflow.task_assignments a
`;

type PageBinding<Row> = {
  collection: string;
  filters?: CursorScope['filters'];
  permissions: OperationPermissions;
  mode?: 'ALL' | 'ANY';
  rowId: (row: Row) => string;
};

@Injectable()
export class WorkflowReadsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  private cursorScope(
    request: Request,
    collection: string,
    filters: CursorScope['filters'] = [],
  ): CursorScope {
    const context = this.hospitals.requireContext(request);
    return {
      collection,
      hospitalId: context.hospitalId,
      subject: context.subject,
      membershipId: context.membershipId,
      order: 'createdAt:desc,id:desc',
      filters,
    };
  }

  private paginate<Row extends { createdAt: string }>(
    request: Request,
    query: PageQuery,
    binding: PageBinding<Row>,
    rows: (
      tx: Prisma.TransactionClient,
      hospitalId: string,
      before: CursorPosition | null,
    ) => Promise<Row[]>,
  ) {
    const scope = this.cursorScope(request, binding.collection, binding.filters);
    return this.operations.execute(
      request,
      binding.permissions,
      async (tx, hospitalId) => {
        const before = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        const result = await rows(tx, hospitalId, before);
        return pageFromLookahead(result, query.limit, (last) =>
          this.cursors.encode(
            {
              timestamp: last.createdAt,
              id: binding.rowId(last),
            },
            scope,
          ),
        );
      },
      binding.mode,
    );
  }

  readRequest(request: Request, requestId: string) {
    return this.operations.execute(
      request,
      requestReadPermissions,
      async (tx, h) => {
        const [result] = await tx.$queryRaw<RequestView[]>`
        ${requestSelect}
        WHERE r.hospital_id = ${h}::uuid AND r.id = ${requestId}::uuid
      `;
        return requireResource(result);
      },
      'ANY',
    );
  }

  listRequests(request: Request, query: RequestQuery) {
    const origin =
      query.scope === 'mine'
        ? this.hospitals.requireContext(request).membershipId
        : null;
    const status = query.status ?? null;
    return this.paginate<RequestView>(
      request,
      query,
      {
        collection: 'workflow.requests',
        filters: [query.scope, status],
        permissions: requestReadPermissions,
        mode: 'ANY',
        rowId: (row) => row.requestId,
      },
      (tx, h, before) => tx.$queryRaw<RequestView[]>`
      ${requestSelect}
      WHERE r.hospital_id = ${h}::uuid
        AND (${origin}::uuid IS NULL OR r.originator_membership_id = ${origin}::uuid)
        AND (${status}::hospitalflow_workflow.request_status IS NULL OR r.status = ${status}::hospitalflow_workflow.request_status)
        AND (${before?.timestamp ?? null}::timestamptz IS NULL
          OR (r.created_at, r.id) < (${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid))
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT ${query.limit + 1}::integer
    `,
    );
  }

  readTask(request: Request, taskId: string) {
    return this.operations.execute(
      request,
      taskContextPermissions,
      async (tx, h) => {
        const [result] = await tx.$queryRaw<TaskView[]>`
        ${taskSelect}
        WHERE t.hospital_id = ${h}::uuid AND t.id = ${taskId}::uuid
      `;
        return requireResource(result);
      },
    );
  }

  listTasks(request: Request, query: TaskQuery, requestId?: string) {
    const status = query.status ?? null;
    return this.paginate<TaskView>(
      request,
      query,
      {
        collection:
          requestId === undefined
            ? 'workflow.assigned-tasks'
            : 'workflow.request-tasks',
        filters: [requestId ?? null, status],
        permissions: taskContextPermissions,
        rowId: (row) => row.taskId,
      },
      async (tx, h, before) => {
        if (requestId !== undefined) {
          const [parent] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM hospitalflow_workflow.service_requests
          WHERE hospital_id = ${h}::uuid AND id = ${requestId}::uuid
        `;
          requireResource(parent);
        }
        const scope =
          requestId === undefined
            ? Prisma.sql`a.id IS NOT NULL`
            : Prisma.sql`t.request_id = ${requestId}::uuid`;
        return tx.$queryRaw<TaskView[]>`
        ${taskSelect}
        WHERE t.hospital_id = ${h}::uuid AND ${scope}
          AND (${status}::hospitalflow_workflow.task_status IS NULL OR t.status = ${status}::hospitalflow_workflow.task_status)
          AND (${before?.timestamp ?? null}::timestamptz IS NULL
            OR (t.created_at, t.id) < (${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid))
        ORDER BY t.created_at DESC, t.id DESC
        LIMIT ${query.limit + 1}::integer
      `;
      },
    );
  }

  listPendingVerifications(
    request: Request,
    query: z.output<typeof pendingVerificationPage>,
  ) {
    const requestId = query.requestId ?? null;
    return this.paginate<PendingVerificationView>(
      request,
      query,
      {
        collection: 'workflow.pending-verification-tasks',
        filters: [requestId],
        permissions: pendingVerificationPermissions,
        rowId: (row) => row.taskId,
      },
      (tx, h, before) => tx.$queryRaw<PendingVerificationView[]>`
        SELECT t.id AS "taskId", t.request_id AS "requestId", t.code AS "taskCode",
          t.version, t.status::text AS status,
          to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
          to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
        FROM hospitalflow_workflow.tasks t
        WHERE t.hospital_id = ${h}::uuid AND t.status = 'PENDING_VERIFICATION'
          AND (${requestId}::uuid IS NULL OR t.request_id = ${requestId}::uuid)
          AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_workflow.task_assignments a
            WHERE a.hospital_id = t.hospital_id AND a.task_id = t.id AND a.ended_at IS NULL
              AND a.staff_id = hospitalflow_care.current_staff(t.hospital_id)
          )
          AND (${before?.timestamp ?? null}::timestamptz IS NULL
            OR (t.created_at, t.id) < (${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid))
        ORDER BY t.created_at DESC, t.id DESC
        LIMIT ${query.limit + 1}::integer
      `,
    );
  }

  listVerifications(
    request: Request,
    taskId: string,
    query: z.output<typeof verificationHistoryPage>,
  ) {
    return this.paginate<VerificationView>(
      request,
      query,
      {
        collection: 'workflow.verification-history',
        filters: [taskId, query.status ?? null],
        permissions: pendingVerificationPermissions,
        rowId: (row) => row.verificationId,
      },
      (tx, h, before) => verificationRows(tx, h, { taskId }, query.limit + 1, query.status, before),
    );
  }

  readVerification(request: Request, verificationId: string) {
    return this.operations.execute(request, pendingVerificationPermissions, async (tx, h) => {
      const [row] = await verificationRows(tx, h, { recordId: verificationId }, 1);
      return requireResource(row);
    });
  }

  listDependencies(
    request: Request,
    taskId: string,
    query: z.output<typeof dependencyPage>,
  ) {
    const scope = this.cursorScope(request, 'workflow.dependencies', [taskId, query.direction]);
    return this.operations.execute(request, taskContextPermissions, async (tx, h) => {
      const before = query.cursor ? this.cursors.decode(query.cursor, scope) : null;
      const [projection] = await tx.$queryRaw<
        {
          requestId: string;
          blockedForStart: boolean;
          blockedForFinish: boolean;
          edges: DependencyView[];
        }[]
      >`
        SELECT request_id AS "requestId", blocked_for_start AS "blockedForStart",
          blocked_for_finish AS "blockedForFinish", edges
        FROM hospitalflow_workflow.read_dependencies(
          ${h}::uuid, ${taskId}::uuid, ${query.direction}::text,
          ${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid, ${query.limit + 1}::integer
        )
      `;
      const { edges, ...state } = requireResource(projection);
      const page = pageFromLookahead(edges, query.limit, (last) =>
        this.cursors.encode({ timestamp: last.createdAt, id: last.dependencyId }, scope),
      );
      return {
        ...state,
        taskId,
        edges: [...page.items],
        pagination: {
          limit: page.limit,
          nextCursor: page.nextCursor,
          hasMore: page.nextCursor !== null,
        },
      };
    });
  }

  listEscalations(
    request: Request,
    taskId: string,
    query: z.output<typeof escalationPage>,
  ) {
    const resolved = query.status ? query.status === 'RESOLVED' : null;
    return this.paginate<EscalationView>(
      request,
      query,
      {
        collection: 'workflow.escalations',
        filters: [taskId, query.status ?? null],
        permissions: taskContextPermissions,
        rowId: (row) => row.escalationId,
      },
      (tx, h, before) => escalationRows(tx, h, { taskId }, query.limit + 1, resolved, before),
    );
  }

  readEscalation(request: Request, escalationId: string) {
    return this.operations.execute(request, taskContextPermissions, async (tx, h) => {
      const [row] = await escalationRows(tx, h, { recordId: escalationId }, 1);
      return requireResource(row);
    });
  }

  readAssignment(request: Request, taskId: string, assignmentId: string) {
    return this.operations.execute(
      request,
      assignmentReadPermissions,
      async (tx, h) => {
        const [result] = await tx.$queryRaw<AssignmentView[]>`
        ${assignmentSelect}
        WHERE a.hospital_id = ${h}::uuid AND a.task_id = ${taskId}::uuid AND a.id = ${assignmentId}::uuid
      `;
        return requireResource(result);
      },
    );
  }

  listAssignments(request: Request, taskId: string, query: PageQuery) {
    return this.paginate<AssignmentView>(
      request,
      query,
      {
        collection: 'workflow.assignment-history',
        filters: [taskId],
        permissions: assignmentReadPermissions,
        rowId: (row) => row.assignmentId,
      },
      async (tx, h, before) => {
        const [task] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM hospitalflow_workflow.tasks
        WHERE hospital_id = ${h}::uuid AND id = ${taskId}::uuid
      `;
        requireResource(task);
        return tx.$queryRaw<AssignmentView[]>`
        ${assignmentSelect}
        WHERE a.hospital_id = ${h}::uuid AND a.task_id = ${taskId}::uuid
          AND (${before?.timestamp ?? null}::timestamptz IS NULL
            OR (a.created_at, a.id) < (${before?.timestamp ?? null}::timestamptz, ${before?.id ?? null}::uuid))
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT ${query.limit + 1}::integer
      `;
      },
    );
  }
}
