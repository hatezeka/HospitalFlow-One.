import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import {
  assignPermissions,
  auditPermissions,
  checklistQuery,
  cleaningAssignmentView,
  cleaningAttemptView,
  cleaningCategoryView,
  cleaningChecklistView,
  cleaningEventView,
  cleaningLocationView,
  cleaningPage,
  cleaningReadErrors,
  cleaningRequestView,
  cleaningSupervisorDepartmentView,
  cleaningTaskView,
  cleaningWorkerView,
  departmentKey,
  departmentTaskPage,
  inspectionReadPermissions,
  operationalIntakePermissions,
  ownRequestPage,
  ownRequestPermissions,
  requestKey,
  requestScope,
  schedulePermissions,
  taskKey,
  taskReadPermissions,
  taskScope,
  taskScopePage,
  workerReadPermissions,
} from './cleaning-contracts.js';
import { CleaningReadsService } from './cleaning-reads.service.js';

@HospitalApiController('cleaning')
export class CleaningReadsController {
  constructor(
    @Inject(CleaningReadsService) private readonly reads: CleaningReadsService,
  ) {}

  @Get('requests')
  @RequireAllPermissions(...ownRequestPermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningRequests',
    summary: 'List authorized Cleaning request progress',
    success: {
      kind: 'page',
      schema: cleaningRequestView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async requests(
    @Req() request: Request,
    @Query({ schema: ownRequestPage }) query: z.output<typeof ownRequestPage>,
  ) {
    const result = await this.reads.requests(request, query);
    return pageResponse(request, cleaningRequestView, result);
  }

  @Get('requests/:requestId')
  @RequireAllPermissions(...ownRequestPermissions)
  @DocumentHttpOperation({
    operationId: 'getCleaningRequest',
    summary: 'Read authorized Cleaning request progress',
    success: { kind: 'resource', schema: cleaningRequestView },
    errors: cleaningReadErrors,
  })
  async request(
    @Req() request: Request,
    @Param({ schema: requestKey }) path: z.output<typeof requestKey>,
    @Query({ schema: requestScope }) query: z.output<typeof requestScope>,
  ) {
    const result = await this.reads.request(
      request,
      path.requestId,
      query.perspective,
    );
    return successResponse(request, cleaningRequestView, result);
  }

  @Get('requests/:requestId/history')
  @RequireAllPermissions(...auditPermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningRequestHistory',
    summary: 'List the operational audit trail for a Cleaning request',
    success: {
      kind: 'page',
      schema: cleaningEventView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async history(
    @Req() request: Request,
    @Param({ schema: requestKey }) path: z.output<typeof requestKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.history(request, path.requestId, query);
    return pageResponse(request, cleaningEventView, result);
  }

  @Get('workers/me')
  @RequireAllPermissions(...workerReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnCleaningWorkerContext',
    summary: 'List current operational departments for the active cleaner',
    success: {
      kind: 'page',
      schema: cleaningWorkerView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async ownWorker(
    @Req() request: Request,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.workers(request, null, query);
    return pageResponse(request, cleaningWorkerView, result);
  }

  @Get('supervisors/me/departments')
  @RequireAllPermissions(...schedulePermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnCleaningSupervisorDepartments',
    summary: 'List the active departments of the current Cleaning supervisor',
    success: {
      kind: 'page',
      schema: cleaningSupervisorDepartmentView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async supervisorDepartments(
    @Req() request: Request,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.supervisorDepartments(request, query);
    return pageResponse(request, cleaningSupervisorDepartmentView, result);
  }

  @Get('departments/:departmentId/workers')
  @RequireAllPermissions(...assignPermissions)
  @DocumentHttpOperation({
    operationId: 'listEligibleCleaningWorkers',
    summary: 'List eligible workers for assignment in this department',
    success: {
      kind: 'page',
      schema: cleaningWorkerView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async workers(
    @Req() request: Request,
    @Param({ schema: departmentKey }) path: z.output<typeof departmentKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.workers(request, path.departmentId, query);
    return pageResponse(request, cleaningWorkerView, result);
  }

  @Get('departments/:departmentId/locations')
  @RequireAllPermissions(...operationalIntakePermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningLocations',
    summary: 'List active authorized Cleaning locations',
    success: {
      kind: 'page',
      schema: cleaningLocationView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async locations(
    @Req() request: Request,
    @Param({ schema: departmentKey }) path: z.output<typeof departmentKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.locations(
      request,
      path.departmentId,
      query,
    );
    return pageResponse(request, cleaningLocationView, result);
  }

  @Get('departments/:departmentId/categories')
  @RequireAllPermissions(...operationalIntakePermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningCategories',
    summary:
      'List active categories with a published checklist in this department',
    success: {
      kind: 'page',
      schema: cleaningCategoryView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async categories(
    @Req() request: Request,
    @Param({ schema: departmentKey }) path: z.output<typeof departmentKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.categories(
      request,
      path.departmentId,
      query,
    );
    return pageResponse(request, cleaningCategoryView, result);
  }

  @Get('departments/:departmentId/tasks')
  @RequireAnyPermission(...taskReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningTasks',
    summary: 'List authorized Cleaning tasks with current assignment and state',
    success: {
      kind: 'page',
      schema: cleaningTaskView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async tasks(
    @Req() request: Request,
    @Param({ schema: departmentKey }) path: z.output<typeof departmentKey>,
    @Query({ schema: departmentTaskPage })
    query: z.output<typeof departmentTaskPage>,
  ) {
    const result = await this.reads.tasks(request, path.departmentId, query);
    return pageResponse(request, cleaningTaskView, result);
  }

  @Get('departments/:departmentId/inspections')
  @RequireAllPermissions(...inspectionReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listPendingCleaningInspections',
    summary: 'List submitted Cleaning tasks pending independent inspection',
    success: {
      kind: 'page',
      schema: cleaningTaskView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async inspections(
    @Req() request: Request,
    @Param({ schema: departmentKey }) path: z.output<typeof departmentKey>,
    @Query({ schema: cleaningPage }) query: z.output<typeof cleaningPage>,
  ) {
    const result = await this.reads.inspections(
      request,
      path.departmentId,
      query,
    );
    return pageResponse(request, cleaningTaskView, result);
  }

  @Get('tasks/:taskId')
  @RequireAnyPermission(...taskReadPermissions)
  @DocumentHttpOperation({
    operationId: 'getCleaningTask',
    summary: 'Read the authorized operational details of a Cleaning task',
    success: { kind: 'resource', schema: cleaningTaskView },
    errors: cleaningReadErrors,
  })
  async task(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Query({ schema: taskScope }) query: z.output<typeof taskScope>,
  ) {
    const result = await this.reads.task(
      request,
      path.taskId,
      query.perspective,
    );
    return successResponse(request, cleaningTaskView, result);
  }

  @Get('tasks/:taskId/checklist')
  @RequireAnyPermission(...taskReadPermissions)
  @DocumentHttpOperation({
    operationId: 'getCleaningTaskChecklist',
    summary: 'Read the pinned checklist and evidence for an authorized attempt',
    success: { kind: 'resource', schema: cleaningChecklistView },
    errors: cleaningReadErrors,
  })
  async checklist(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Query({ schema: checklistQuery }) query: z.output<typeof checklistQuery>,
  ) {
    const result = await this.reads.checklist(request, path.taskId, query);
    return successResponse(request, cleaningChecklistView, result);
  }

  @Get('tasks/:taskId/attempts')
  @RequireAnyPermission(...taskReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningAttempts',
    summary:
      'List authorized execution attempts and their inspection decisions',
    success: {
      kind: 'page',
      schema: cleaningAttemptView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async attempts(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Query({ schema: taskScopePage }) query: z.output<typeof taskScopePage>,
  ) {
    const result = await this.reads.attempts(request, path.taskId, query);
    return pageResponse(request, cleaningAttemptView, result);
  }

  @Get('tasks/:taskId/assignments')
  @RequireAnyPermission(...taskReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listCleaningAssignments',
    summary: 'List current and authorized historical responsibility',
    success: {
      kind: 'page',
      schema: cleaningAssignmentView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: cleaningReadErrors,
  })
  async assignments(
    @Req() request: Request,
    @Param({ schema: taskKey }) path: z.output<typeof taskKey>,
    @Query({ schema: taskScopePage }) query: z.output<typeof taskScopePage>,
  ) {
    const result = await this.reads.assignments(request, path.taskId, query);
    return pageResponse(request, cleaningAssignmentView, result);
  }
}
