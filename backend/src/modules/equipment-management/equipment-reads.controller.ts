import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  documentEquipmentRead,
  equipmentPermissions as permissions,
  assetDetailView,
  assetHistoryPage,
  assetHistoryView,
  assetId,
  assetPage,
  assetView,
  categoriesView,
  categoryId,
  checklistView,
  departmentId,
  equipmentPage,
  maintenanceHistoryPage,
  maintenanceHistoryView,
  maintenancePage,
  maintenanceView,
  noEquipmentQuery,
  preventiveOccurrenceView,
  preventiveView,
  requestId,
  reservationView,
  scheduleId,
  workerView,
} from './equipment-contracts.js';
import { EquipmentReadsService } from './equipment-reads.service.js';

@HospitalApiController('equipment')
export class EquipmentReadsController {
  constructor(
    @Inject(EquipmentReadsService)
    private readonly reads: EquipmentReadsService,
  ) {}

  @Get('categories')
  @RequireAllPermissions(...permissions.read)
  @documentEquipmentRead(
    'listEquipmentCategories',
    'List the equipment categories and current checklist revisions',
    categoriesView,
    'resource',
  )
  async categories(
    @Req() request: Request,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const result = await this.reads.categories(request);
    return successResponse(request, categoriesView, result);
  }

  @Get('categories/:categoryId/checklist')
  @RequireAllPermissions(...permissions.read)
  @documentEquipmentRead(
    'getEquipmentChecklist',
    'Read the current authorized inspection checklist',
    checklistView,
    'resource',
  )
  async checklist(
    @Req() request: Request,
    @Param({ schema: categoryId }) path: z.output<typeof categoryId>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const result = await this.reads.checklist(request, path.categoryId);
    return successResponse(request, checklistView, result);
  }

  @Get('assets')
  @RequireAllPermissions(...permissions.read)
  @documentEquipmentRead(
    'listEquipmentAssets',
    'List canonical equipment and current availability',
    assetView,
    'page',
  )
  async assets(
    @Req() request: Request,
    @Query({ schema: assetPage }) query: z.output<typeof assetPage>,
  ) {
    const result = await this.reads.assets(request, query);
    return pageResponse(request, assetView, result);
  }

  @Get('assets/:assetId')
  @RequireAllPermissions(...permissions.read)
  @documentEquipmentRead(
    'getEquipmentAsset',
    'Read equipment details and canonical eligibility',
    assetDetailView,
    'resource',
  )
  async asset(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const result = await this.reads.asset(request, path.assetId);
    return successResponse(request, assetDetailView, result);
  }

  @Get('assets/:assetId/reservations')
  @RequireAllPermissions(...permissions.read)
  @documentEquipmentRead(
    'listEquipmentReservations',
    'List current and historical canonical equipment reservations',
    reservationView,
    'page',
  )
  async reservations(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Query({ schema: equipmentPage }) query: z.output<typeof equipmentPage>,
  ) {
    const result = await this.reads.reservations(request, path.assetId, query);
    return pageResponse(request, reservationView, result);
  }

  @Get('assets/:assetId/history')
  @RequireAllPermissions(...permissions.history)
  @documentEquipmentRead(
    'listEquipmentAssetHistory',
    'Read equipment events, defects or inspections',
    assetHistoryView,
    'page',
  )
  async assetHistory(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Query({ schema: assetHistoryPage })
    query: z.output<typeof assetHistoryPage>,
  ) {
    const result = await this.reads.assetHistory(request, path.assetId, query);
    return pageResponse(request, assetHistoryView, result);
  }

  @Get('maintenance')
  @RequireAllPermissions(...permissions.history)
  @documentEquipmentRead(
    'listEquipmentMaintenanceRequests',
    'List authorized maintenance requests',
    maintenanceView,
    'page',
  )
  async workList(
    @Req() request: Request,
    @Query({ schema: maintenancePage }) query: z.output<typeof maintenancePage>,
  ) {
    const result = await this.reads.workList(request, query);
    return pageResponse(request, maintenanceView, result);
  }

  @Get('maintenance/:requestId')
  @RequireAllPermissions(...permissions.history)
  @documentEquipmentRead(
    'getEquipmentMaintenanceRequest',
    'Read maintenance status, assignment and evidence references',
    maintenanceView,
    'resource',
  )
  async work(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const result = await this.reads.work(request, path.requestId);
    return successResponse(request, maintenanceView, result);
  }

  @Get('maintenance/:requestId/history')
  @RequireAllPermissions(...permissions.history)
  @documentEquipmentRead(
    'listEquipmentMaintenanceHistory',
    'List recorded work or verification decisions',
    maintenanceHistoryView,
    'page',
  )
  async workHistory(
    @Req() request: Request,
    @Param({ schema: requestId }) path: z.output<typeof requestId>,
    @Query({ schema: maintenanceHistoryPage })
    query: z.output<typeof maintenanceHistoryPage>,
  ) {
    const result = await this.reads.workHistory(request, path.requestId, query);
    return pageResponse(request, maintenanceHistoryView, result);
  }

  @Get('departments/:departmentId/workers')
  @RequireAllPermissions(...permissions.assign)
  @documentEquipmentRead(
    'listEquipmentMaintenanceWorkers',
    'List eligible maintenance technicians for the department',
    workerView,
    'page',
  )
  async workers(
    @Req() request: Request,
    @Param({ schema: departmentId }) path: z.output<typeof departmentId>,
    @Query({ schema: equipmentPage }) query: z.output<typeof equipmentPage>,
  ) {
    const result = await this.reads.workers(request, path.departmentId, query);
    return pageResponse(request, workerView, result);
  }

  @Get('assets/:assetId/preventive-schedule')
  @RequireAllPermissions(...permissions.preventive)
  @documentEquipmentRead(
    'getEquipmentPreventiveSchedule',
    'Read the current preventive maintenance schedule',
    preventiveView,
    'resource',
  )
  async preventiveSchedule(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const result = await this.reads.preventiveSchedule(request, path.assetId);
    return successResponse(request, preventiveView, result);
  }

  @Get('preventive-schedules/:scheduleId/revisions')
  @RequireAllPermissions(...permissions.preventive)
  @documentEquipmentRead(
    'listEquipmentPreventiveScheduleRevisions',
    'List authorized preventive schedule revisions',
    preventiveView,
    'page',
  )
  async preventiveRevisions(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Query({ schema: equipmentPage }) query: z.output<typeof equipmentPage>,
  ) {
    const result = await this.reads.preventiveRevisions(
      request,
      path.scheduleId,
      query,
    );
    return pageResponse(request, preventiveView, result);
  }

  @Get('preventive-schedules/:scheduleId/occurrences')
  @RequireAllPermissions(...permissions.preventive)
  @documentEquipmentRead(
    'listEquipmentPreventiveOccurrences',
    'List generated preventive maintenance occurrences',
    preventiveOccurrenceView,
    'page',
  )
  async preventiveOccurrences(
    @Req() request: Request,
    @Param({ schema: scheduleId }) path: z.output<typeof scheduleId>,
    @Query({ schema: equipmentPage }) query: z.output<typeof equipmentPage>,
  ) {
    const result = await this.reads.preventiveOccurrences(
      request,
      path.scheduleId,
      query,
    );
    return pageResponse(request, preventiveOccurrenceView, result);
  }
}
