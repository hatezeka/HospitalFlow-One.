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
  assignPermissions,
  auditPermissions,
  checklistManagePermissions,
  inspectionReadPermissions,
  operationalIntakePermissions,
  ownRequestPermissions,
  schedulePermissions,
  taskScopePermissions,
  workerReadPermissions,
  type checklistQuery,
  type departmentTaskPage,
  type ownRequestPage,
  type requestScope,
  type taskScope,
  type taskScopePage,
  type cleaningAssignmentView,
  type cleaningAttemptView,
  type cleaningCategoryView,
  type cleaningChecklistRevisionView,
  type cleaningChecklistTemplateView,
  type cleaningChecklistView,
  type cleaningEventView,
  type cleaningLocationView,
  type cleaningOccurrenceView,
  type cleaningRequestView,
  type cleaningScheduleView,
  type cleaningSupervisorDepartmentView,
  type cleaningTaskView,
  type cleaningWorkerView,
} from './cleaning-contracts.js';
import { rethrowCleaningFailure } from './cleaning-errors.js';

type PageQuery = { limit: number; cursor?: string };
type PageScope = {
  name: string;
  permissions: OperationPermissions;
  filters?: CursorScope['filters'];
  order?: 'id';
};
type Row<T> = { data: T; sort_at: string; sort_id: string };
type PageSql = (
  h: string,
  position: CursorPosition | null,
  take: number,
) => Prisma.Sql;
type RequestPerspective = z.output<typeof requestScope>['perspective'];
type TaskPerspective = z.output<typeof taskScope>['perspective'];

const keyset = (cursor: CursorPosition | null, take: number) => Prisma.sql`
  ${cursor?.timestamp ?? null}::timestamptz,${cursor?.id ?? null}::uuid,${take}::integer`;

const requestRows = (
  h: string,
  perspective: RequestPerspective,
  requestId: string | null,
  status: z.output<typeof ownRequestPage>['status'],
  cursor: CursorPosition | null,
  take: number,
) => Prisma.sql`
  SELECT * FROM hospitalflow_cleaning.read_management_requests(
    ${h}::uuid,${perspective}::text,${requestId}::uuid,${status ?? null}::hospitalflow_workflow.request_status,
    ${keyset(cursor, take)})`;

const taskRows = (
  h: string,
  perspective: TaskPerspective | 'inspection',
  departmentId: string | null,
  taskId: string | null,
  status: z.output<typeof departmentTaskPage>['status'],
  cursor: CursorPosition | null,
  take: number,
) => Prisma.sql`
  SELECT * FROM hospitalflow_cleaning.read_management_tasks(
    ${h}::uuid,${perspective}::text,${departmentId}::uuid,${taskId}::uuid,${status ?? null}::hospitalflow_workflow.task_status,
    ${keyset(cursor, take)})`;

const scheduleRows = (
  h: string,
  departmentId: string | null,
  scheduleId: string | null,
  history: boolean,
  cursor: CursorPosition | null,
  take: number,
) => Prisma.sql`
  SELECT * FROM hospitalflow_cleaning.read_management_schedules(
    ${h}::uuid,${departmentId}::uuid,${scheduleId}::uuid,${history}::boolean,${keyset(cursor, take)})`;

@Injectable()
export class CleaningReadsService {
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
    options: PageScope,
    sql: PageSql,
  ) {
    return this.operations.execute(
      request,
      options.permissions,
      async (tx, h) => {
        const { subject, membershipId } =
          this.hospitals.requireContext(request);
        const scope: CursorScope = {
          collection: options.name,
          hospitalId: h,
          subject,
          membershipId,
          order: options.order === 'id' ? 'id.asc' : 'timestamp.desc,id.desc',
          filters: options.filters ?? [],
        };
        const cursor = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        const rows = await tx
          .$queryRaw<Row<T>[]>(sql(h, cursor, query.limit + 1))
          .catch(rethrowCleaningFailure);
        const result = pageFromLookahead(rows, query.limit, (row) =>
          this.cursors.encode(
            { timestamp: row.sort_at, id: row.sort_id },
            scope,
          ),
        );
        return { ...result, items: result.items.map((row) => row.data) };
      },
    );
  }

  private resource<T>(
    request: Request,
    permissions: OperationPermissions,
    sql: (h: string) => Prisma.Sql,
  ) {
    return this.operations.execute(request, permissions, async (tx, h) => {
      const [result] = await tx
        .$queryRaw<{ data: T | null }[]>(sql(h))
        .catch(rethrowCleaningFailure);
      return requireResource(result?.data ?? undefined);
    });
  }

  requests(request: Request, query: z.output<typeof ownRequestPage>) {
    return this.page<z.output<typeof cleaningRequestView>>(
      request,
      query,
      {
        name: 'cleaning.requests',
        permissions: ownRequestPermissions,
        filters: [query.perspective, query.status ?? null],
      },
      (h, cursor, take) =>
        requestRows(h, query.perspective, null, query.status, cursor, take),
    );
  }

  request(
    request: Request,
    requestId: string,
    perspective: RequestPerspective,
  ) {
    return this.resource<z.output<typeof cleaningRequestView>>(
      request,
      ownRequestPermissions,
      (h) => requestRows(h, perspective, requestId, undefined, null, 1),
    );
  }

  history(request: Request, requestId: string, query: PageQuery) {
    return this.page<z.output<typeof cleaningEventView>>(
      request,
      query,
      {
        name: 'cleaning.request.history',
        permissions: auditPermissions,
        filters: [requestId],
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_history(
      ${h}::uuid,${requestId}::uuid,${keyset(cursor, take)})`,
    );
  }

  workers(request: Request, departmentId: string | null, query: PageQuery) {
    return this.page<z.output<typeof cleaningWorkerView>>(
      request,
      query,
      {
        name: 'cleaning.workers',
        permissions: departmentId ? assignPermissions : workerReadPermissions,
        filters: [departmentId],
        order: 'id',
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_staff(
      ${h}::uuid,${departmentId}::uuid,${cursor?.id ?? null}::uuid,${take}::integer)`,
    );
  }

  supervisorDepartments(request: Request, query: PageQuery) {
    return this.page<z.output<typeof cleaningSupervisorDepartmentView>>(
      request,
      query,
      {
        name: 'cleaning.supervisor.departments',
        permissions: schedulePermissions,
        order: 'id',
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_supervisor_departments(
        ${h}::uuid,${cursor?.id ?? null}::uuid,${take}::integer)`,
    );
  }

  private catalog<T>(
    request: Request,
    departmentId: string,
    query: PageQuery,
    kind: 'locations' | 'categories',
  ) {
    return this.page<T>(
      request,
      query,
      {
        name: 'cleaning.catalog',
        permissions: operationalIntakePermissions,
        filters: [departmentId, kind],
        order: 'id',
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_catalog(
      ${h}::uuid,${departmentId}::uuid,${kind}::text,${cursor?.id ?? null}::uuid,${take}::integer)`,
    );
  }

  locations(request: Request, departmentId: string, query: PageQuery) {
    return this.catalog<z.output<typeof cleaningLocationView>>(
      request,
      departmentId,
      query,
      'locations',
    );
  }

  categories(request: Request, departmentId: string, query: PageQuery) {
    return this.catalog<z.output<typeof cleaningCategoryView>>(
      request,
      departmentId,
      query,
      'categories',
    );
  }

  tasks(
    request: Request,
    departmentId: string,
    query: z.output<typeof departmentTaskPage>,
  ) {
    return this.page<z.output<typeof cleaningTaskView>>(
      request,
      query,
      {
        name: 'cleaning.tasks',
        permissions: taskScopePermissions[query.perspective],
        filters: [departmentId, query.perspective, query.status ?? null],
      },
      (h, cursor, take) =>
        taskRows(
          h,
          query.perspective,
          departmentId,
          null,
          query.status,
          cursor,
          take,
        ),
    );
  }

  inspections(request: Request, departmentId: string, query: PageQuery) {
    return this.page<z.output<typeof cleaningTaskView>>(
      request,
      query,
      {
        name: 'cleaning.inspections',
        permissions: inspectionReadPermissions,
        filters: [departmentId],
      },
      (h, cursor, take) =>
        taskRows(h, 'inspection', departmentId, null, undefined, cursor, take),
    );
  }

  task(request: Request, taskId: string, perspective: TaskPerspective) {
    return this.resource<z.output<typeof cleaningTaskView>>(
      request,
      taskScopePermissions[perspective],
      (h) => taskRows(h, perspective, null, taskId, undefined, null, 1),
    );
  }

  checklist(
    request: Request,
    taskId: string,
    query: z.output<typeof checklistQuery>,
  ) {
    return this.resource<z.output<typeof cleaningChecklistView>>(
      request,
      taskScopePermissions[query.perspective],
      (h) => Prisma.sql`SELECT hospitalflow_cleaning.read_management_checklist(
        ${h}::uuid,${taskId}::uuid,${query.perspective}::text,${query.attemptId ?? null}::uuid) AS data`,
    );
  }

  attempts(
    request: Request,
    taskId: string,
    query: z.output<typeof taskScopePage>,
  ) {
    return this.page<z.output<typeof cleaningAttemptView>>(
      request,
      query,
      {
        name: 'cleaning.attempts',
        permissions: taskScopePermissions[query.perspective],
        filters: [taskId, query.perspective],
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_attempts(
      ${h}::uuid,${taskId}::uuid,${query.perspective}::text,${keyset(cursor, take)})`,
    );
  }

  assignments(
    request: Request,
    taskId: string,
    query: z.output<typeof taskScopePage>,
  ) {
    return this.page<z.output<typeof cleaningAssignmentView>>(
      request,
      query,
      {
        name: 'cleaning.assignments',
        permissions: taskScopePermissions[query.perspective],
        filters: [taskId, query.perspective],
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_assignments(
      ${h}::uuid,${taskId}::uuid,${query.perspective}::text,${keyset(cursor, take)})`,
    );
  }

  schedules(request: Request, departmentId: string, query: PageQuery) {
    return this.page<z.output<typeof cleaningScheduleView>>(
      request,
      query,
      {
        name: 'cleaning.schedules',
        permissions: schedulePermissions,
        filters: [departmentId],
      },
      (h, cursor, take) =>
        scheduleRows(h, departmentId, null, false, cursor, take),
    );
  }

  schedule(request: Request, scheduleId: string) {
    return this.resource<z.output<typeof cleaningScheduleView>>(
      request,
      schedulePermissions,
      (h) => scheduleRows(h, null, scheduleId, false, null, 1),
    );
  }

  scheduleRevisions(request: Request, scheduleId: string, query: PageQuery) {
    return this.page<z.output<typeof cleaningScheduleView>>(
      request,
      query,
      {
        name: 'cleaning.schedule.revisions',
        permissions: schedulePermissions,
        filters: [scheduleId],
      },
      (h, cursor, take) =>
        scheduleRows(h, null, scheduleId, true, cursor, take),
    );
  }

  occurrences(request: Request, scheduleId: string, query: PageQuery) {
    return this.page<z.output<typeof cleaningOccurrenceView>>(
      request,
      query,
      {
        name: 'cleaning.schedule.occurrences',
        permissions: schedulePermissions,
        filters: [scheduleId],
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_occurrences(
      ${h}::uuid,${scheduleId}::uuid,${keyset(cursor, take)})`,
    );
  }

  checklists(request: Request, query: PageQuery) {
    return this.page<z.output<typeof cleaningChecklistTemplateView>>(
      request,
      query,
      {
        name: 'cleaning.checklists',
        permissions: checklistManagePermissions,
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_checklist_catalog(
      ${h}::uuid,NULL::uuid,${keyset(cursor, take)})`,
    );
  }

  checklistRevisions(request: Request, templateId: string, query: PageQuery) {
    return this.page<z.output<typeof cleaningChecklistRevisionView>>(
      request,
      query,
      {
        name: 'cleaning.checklist.revisions',
        permissions: checklistManagePermissions,
        filters: [templateId],
      },
      (
        h,
        cursor,
        take,
      ) => Prisma.sql`SELECT * FROM hospitalflow_cleaning.read_management_checklist_catalog(
      ${h}::uuid,${templateId}::uuid,${keyset(cursor, take)})`,
    );
  }
}
