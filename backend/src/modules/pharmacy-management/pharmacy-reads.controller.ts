import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { HospitalApiController } from '../../http/api-routes.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import * as dto from './pharmacy-contracts.js';
import { documentPharmacyRead } from './pharmacy-contracts.js';
import { PharmacyOperationsService } from './pharmacy-operations.service.js';

@HospitalApiController('pharmacy')
export class PharmacyReadsController {
  constructor(
    @Inject(PharmacyOperationsService)
    private readonly operations: PharmacyOperationsService,
  ) {}

  @Get('units')
  @RequireAllPermissions('pharmacy.catalog.read')
  @documentPharmacyRead(
    'readPharmacyUnits',
    'Read Pharmacy units',
    dto.unitsCollection,
    'resource',
  )
  async units(
    @Req() request: Request,

    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<z.input<typeof dto.read_unitsView>>(
      request,
      ['pharmacy.catalog.read'],
      (h) => Prisma.sql`
      SELECT unit_id AS "unitId", code AS "code", label AS "label", decimal_places AS "decimalPlaces"
      FROM hospitalflow_pharmacy.read_units(${h}::uuid)
    `,
      'ALL',
    );
    return successResponse(request, dto.unitsCollection, { items: rows });
  }

  @Get('products')
  @RequireAllPermissions('pharmacy.catalog.read')
  @documentPharmacyRead(
    'readPharmacyCatalog',
    'Read Pharmacy catalog',
    dto.read_catalogView,
    'page',
  )
  async catalog(
    @Req() request: Request,

    @Query({ schema: dto.pageQuery }) query: z.output<typeof dto.pageQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_catalogView>
    >(
      request,
      ['pharmacy.catalog.read'],
      'catalog',
      [],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT product_id AS "productId", code AS "code", revision_id AS "revisionId", revision AS "revision", display_name AS "displayName", form_code AS "formCode", strength_label AS "strengthLabel", base_unit_id AS "baseUnitId"
      FROM hospitalflow_pharmacy.read_catalog(${h}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_catalogView, page);
  }

  @Get('revisions/:revisionId')
  @RequireAllPermissions('pharmacy.catalog.read')
  @documentPharmacyRead(
    'readPharmacyRevision',
    'Read Pharmacy revision',
    dto.read_api_revisionView,
    'resource',
  )
  async revision(
    @Req() request: Request,
    @Param({ schema: dto.revisionReadPath })
    path: z.output<typeof dto.revisionReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_api_revisionView>
    >(
      request,
      ['pharmacy.catalog.read'],
      (h) => Prisma.sql`
      SELECT revision_id AS "revisionId", product_id AS "productId", base_unit_id AS "baseUnitId", revision AS "revision", display_name AS "displayName", form_code AS "formCode", strength_label AS "strengthLabel", active AS "active", product_version AS "productVersion"
      FROM hospitalflow_pharmacy.read_api_revision(${h}::uuid, ${path.revisionId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_api_revisionView,
      requireResource(rows[0]),
    );
  }

  @Get('revisions/:revisionId/conversions')
  @RequireAllPermissions('pharmacy.catalog.read')
  @documentPharmacyRead(
    'readPharmacyConversions',
    'Read Pharmacy conversions',
    dto.conversionsCollection,
    'resource',
  )
  async conversions(
    @Req() request: Request,
    @Param({ schema: dto.conversionsReadPath })
    path: z.output<typeof dto.conversionsReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_conversionsView>
    >(
      request,
      ['pharmacy.catalog.read'],
      (h) => Prisma.sql`
      SELECT conversion_id AS "conversionId", input_unit_id AS "inputUnitId", kind AS "kind", factor AS "factor"
      FROM hospitalflow_pharmacy.read_conversions(${h}::uuid, ${path.revisionId}::uuid)
    `,
      'ALL',
    );
    return successResponse(request, dto.conversionsCollection, { items: rows });
  }

  @Get('departments/:departmentId/locations')
  @RequireAnyPermission(
    'pharmacy.inventory.read',
    'pharmacy.stock.location.manage',
  )
  @documentPharmacyRead(
    'readPharmacyLocations',
    'Read Pharmacy locations',
    dto.locationsCollection,
    'resource',
  )
  async locations(
    @Req() request: Request,
    @Param({ schema: dto.locationsReadPath })
    path: z.output<typeof dto.locationsReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_locationsView>
    >(
      request,
      ['pharmacy.inventory.read', 'pharmacy.stock.location.manage'],
      (h) => Prisma.sql`
      SELECT location_id AS "locationId", code AS "code", label AS "label", kind AS "kind", active AS "active", version AS "version"
      FROM hospitalflow_pharmacy.read_locations(${h}::uuid, ${path.departmentId}::uuid)
    `,
      'ANY',
    );
    return successResponse(request, dto.locationsCollection, { items: rows });
  }

  @Get('locations/:locationId/availability')
  @RequireAllPermissions('pharmacy.inventory.read')
  @documentPharmacyRead(
    'readPharmacyAvailability',
    'Read Pharmacy availability',
    dto.read_availabilityView,
    'page',
  )
  async availability(
    @Req() request: Request,
    @Param({ schema: dto.availabilityReadPath })
    path: z.output<typeof dto.availabilityReadPath>,
    @Query({ schema: dto.availabilityReadQuery })
    query: z.output<typeof dto.availabilityReadQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_availabilityView>
    >(
      request,
      ['pharmacy.inventory.read'],
      'availability',
      [path.locationId, query.productId ?? null],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT batch_id AS "batchId", lot_code AS "lotCode", product_id AS "productId", revision_id AS "revisionId", base_unit_id AS "baseUnitId", expires_on AS "expiresOn", classification AS "classification", physical_quantity AS "physicalQuantity", eligible_quantity AS "eligibleQuantity", reserved_quantity AS "reservedQuantity", available_quantity AS "availableQuantity", balance_version AS "balanceVersion", safety_generation AS "safetyGeneration"
      FROM hospitalflow_pharmacy.read_availability(${h}::uuid, ${path.locationId}::uuid, ${query.productId ?? null}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_availabilityView, page);
  }

  @Get('locations/:locationId/ledger')
  @RequireAllPermissions('pharmacy.inventory.read')
  @documentPharmacyRead(
    'readPharmacyLedger',
    'Read Pharmacy ledger',
    dto.read_ledgerView,
    'page',
  )
  async ledger(
    @Req() request: Request,
    @Param({ schema: dto.ledgerReadPath })
    path: z.output<typeof dto.ledgerReadPath>,
    @Query({ schema: dto.ledgerReadQuery })
    query: z.output<typeof dto.ledgerReadQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_ledgerView>
    >(
      request,
      ['pharmacy.inventory.read'],
      'ledger',
      [path.locationId, query.batchId ?? null],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT entry_id AS "entryId", transaction_id AS "transactionId", kind AS "kind", batch_id AS "batchId", base_unit_id AS "baseUnitId", input_unit_id AS "inputUnitId", conversion_id AS "conversionId", input_quantity AS "inputQuantity", signed_quantity AS "signedQuantity", recorded_at AS "recordedAt"
      FROM hospitalflow_pharmacy.read_ledger(${h}::uuid, ${path.locationId}::uuid, ${query.batchId ?? null}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_ledgerView, page);
  }

  @Get('locations/:locationId/reconciliation')
  @RequireAllPermissions('pharmacy.inventory.read')
  @documentPharmacyRead(
    'readPharmacyReconciliation',
    'Read Pharmacy reconciliation',
    dto.verify_inventoryView,
    'page',
  )
  async reconciliation(
    @Req() request: Request,
    @Param({ schema: dto.reconciliationReadPath })
    path: z.output<typeof dto.reconciliationReadPath>,
    @Query({ schema: dto.reconciliationReadQuery })
    query: z.output<typeof dto.reconciliationReadQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.verify_inventoryView>
    >(
      request,
      ['pharmacy.inventory.read'],
      'reconciliation',
      [path.locationId, query.batchId ?? null],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT batch_id AS "batchId", recorded_quantity AS "recordedQuantity", ledger_quantity AS "ledgerQuantity", recorded_reserved_quantity AS "recordedReservedQuantity", allocation_quantity AS "allocationQuantity", consistent AS "consistent"
      FROM hospitalflow_pharmacy.verify_inventory(${h}::uuid, ${path.locationId}::uuid, ${query.batchId ?? null}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.verify_inventoryView, page);
  }

  @Get('locations/:locationId/counts')
  @RequireAllPermissions('pharmacy.inventory.read')
  @documentPharmacyRead(
    'readPharmacyCounts',
    'Read Pharmacy counts',
    dto.read_countsView,
    'page',
  )
  async counts(
    @Req() request: Request,
    @Param({ schema: dto.countsReadPath })
    path: z.output<typeof dto.countsReadPath>,
    @Query({ schema: dto.countsReadQuery })
    query: z.output<typeof dto.countsReadQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_countsView>
    >(
      request,
      ['pharmacy.inventory.read'],
      'counts',
      [path.locationId, query.batchId ?? null],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT count_id AS "countId", batch_id AS "batchId", recorded_quantity AS "recordedQuantity", counted_quantity AS "countedQuantity", reserved_at_count AS "reservedAtCount", disposition AS "disposition", prior_id AS "priorId", transaction_id AS "transactionId"
      FROM hospitalflow_pharmacy.read_counts(${h}::uuid, ${path.locationId}::uuid, ${query.batchId ?? null}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_countsView, page);
  }

  @Get('lots/:batchId/restrictions')
  @RequireAllPermissions('pharmacy.inventory.read')
  @documentPharmacyRead(
    'readPharmacyRestrictions',
    'Read Pharmacy restrictions',
    dto.read_restrictionsView,
    'page',
  )
  async restrictions(
    @Req() request: Request,
    @Param({ schema: dto.restrictionsReadPath })
    path: z.output<typeof dto.restrictionsReadPath>,
    @Query({ schema: dto.pageQuery }) query: z.output<typeof dto.pageQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_restrictionsView>
    >(
      request,
      ['pharmacy.inventory.read'],
      'restrictions',
      [path.batchId],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT restriction_id AS "restrictionId", reason AS "reason", recorded_at AS "recordedAt", cleared_at AS "clearedAt"
      FROM hospitalflow_pharmacy.read_restrictions(${h}::uuid, ${path.batchId}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_restrictionsView, page);
  }

  @Get('requests')
  @RequireAllPermissions('pharmacy.request.read')
  @documentPharmacyRead(
    'readPharmacyRequests',
    'Read Pharmacy requests',
    dto.read_api_requestsView,
    'page',
  )
  async requests(
    @Req() request: Request,

    @Query({ schema: dto.requestsReadQuery })
    query: z.output<typeof dto.requestsReadQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_api_requestsView>
    >(
      request,
      ['pharmacy.request.read'],
      'requests',
      [query.departmentId ?? null, query.encounterId ?? null],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT request_id AS "requestId", patient_id AS "patientId", encounter_id AS "encounterId", department_id AS "departmentId", source_department_id AS "sourceDepartmentId", ordered_by_staff_id AS "orderedByStaffId", ordered_at AS "orderedAt", version AS "version", status AS "status", priority AS "priority"
      FROM hospitalflow_pharmacy.read_api_requests(${h}::uuid, NULL::uuid, ${query.departmentId ?? null}::uuid, ${query.encounterId ?? null}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_api_requestsView, page);
  }

  @Get('requests/:requestId')
  @RequireAllPermissions('pharmacy.request.read')
  @documentPharmacyRead(
    'readPharmacyRequest',
    'Read Pharmacy request',
    dto.read_api_requestsView,
    'resource',
  )
  async request(
    @Req() request: Request,
    @Param({ schema: dto.requestReadPath })
    path: z.output<typeof dto.requestReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_api_requestsView>
    >(
      request,
      ['pharmacy.request.read'],
      (h) => Prisma.sql`
      SELECT request_id AS "requestId", patient_id AS "patientId", encounter_id AS "encounterId", department_id AS "departmentId", source_department_id AS "sourceDepartmentId", ordered_by_staff_id AS "orderedByStaffId", ordered_at AS "orderedAt", version AS "version", status AS "status", priority AS "priority"
      FROM hospitalflow_pharmacy.read_api_requests(${h}::uuid, ${path.requestId}::uuid, NULL::uuid, NULL::uuid, 1::integer, 0::integer)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_api_requestsView,
      requireResource(rows[0]),
    );
  }

  @Get('requests/:requestId/items')
  @RequireAllPermissions('pharmacy.request.read')
  @documentPharmacyRead(
    'readPharmacyItems',
    'Read Pharmacy items',
    dto.itemsCollection,
    'resource',
  )
  async items(
    @Req() request: Request,
    @Param({ schema: dto.itemsReadPath })
    path: z.output<typeof dto.itemsReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<z.input<typeof dto.read_itemsView>>(
      request,
      ['pharmacy.request.read'],
      (h) => Prisma.sql`
      SELECT item_id AS "itemId", item_position AS "itemPosition", product_id AS "productId", revision_id AS "revisionId", display_name AS "displayName", ordered_unit_id AS "orderedUnitId", ordered_quantity AS "orderedQuantity", base_unit_id AS "baseUnitId", base_quantity AS "baseQuantity", reserved_quantity AS "reservedQuantity", review_decision AS "reviewDecision", task_status AS "taskStatus", allocation_status AS "allocationStatus", preparation_id AS "preparationId", verified AS "verified", handover_id AS "handoverId", custody_status AS "custodyStatus", replaces_id AS "replacesId", disposition_reason AS "dispositionReason"
      FROM hospitalflow_pharmacy.read_items(${h}::uuid, ${path.requestId}::uuid)
    `,
      'ALL',
    );
    return successResponse(request, dto.itemsCollection, { items: rows });
  }

  @Get('items/:itemId/allocations')
  @RequireAllPermissions('pharmacy.request.read')
  @documentPharmacyRead(
    'readPharmacyAllocations',
    'Read Pharmacy allocations',
    dto.read_allocationsView,
    'page',
  )
  async allocations(
    @Req() request: Request,
    @Param({ schema: dto.allocationsReadPath })
    path: z.output<typeof dto.allocationsReadPath>,
    @Query({ schema: dto.pageQuery }) query: z.output<typeof dto.pageQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_allocationsView>
    >(
      request,
      ['pharmacy.request.read'],
      'allocations',
      [path.itemId],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT reservation_id AS "reservationId", batch_id AS "batchId", location_id AS "locationId", lot_code AS "lotCode", quantity AS "quantity", base_unit_id AS "baseUnitId", status AS "status", end_reason AS "endReason"
      FROM hospitalflow_pharmacy.read_allocations(${h}::uuid, ${path.itemId}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_allocationsView, page);
  }

  @Get('items/:itemId/preparations')
  @RequireAllPermissions('pharmacy.history.read')
  @documentPharmacyRead(
    'readPharmacyPreparations',
    'Read Pharmacy preparations',
    dto.read_api_preparationsView,
    'page',
  )
  async preparations(
    @Req() request: Request,
    @Param({ schema: dto.preparationsReadPath })
    path: z.output<typeof dto.preparationsReadPath>,
    @Query({ schema: dto.pageQuery }) query: z.output<typeof dto.pageQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_api_preparationsView>
    >(
      request,
      ['pharmacy.history.read'],
      'preparations',
      [path.itemId],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT preparation_id AS "preparationId", revision AS "revision", quantity AS "quantity", prepared_by_staff_id AS "preparedByStaffId", prepared_at AS "preparedAt", approved AS "approved", rejection_reason AS "rejectionReason", verified_by_staff_id AS "verifiedByStaffId", verified_at AS "verifiedAt"
      FROM hospitalflow_pharmacy.read_api_preparations(${h}::uuid, ${path.itemId}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_api_preparationsView, page);
  }

  @Get('handovers/:handoverId')
  @RequireAllPermissions('pharmacy.history.read')
  @documentPharmacyRead(
    'readPharmacyHandover',
    'Read Pharmacy handover',
    dto.read_api_custodyView,
    'resource',
  )
  async handover(
    @Req() request: Request,
    @Param({ schema: dto.handoverReadPath })
    path: z.output<typeof dto.handoverReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_api_custodyView>
    >(
      request,
      ['pharmacy.history.read'],
      (h) => Prisma.sql`
      SELECT handover_id AS "handoverId", preparation_id AS "preparationId", issued_quantity AS "issuedQuantity", issued_by_staff_id AS "issuedByStaffId", receiver_staff_id AS "receiverStaffId", issued_at AS "issuedAt", accepted AS "accepted", received_quantity AS "receivedQuantity", received_at AS "receivedAt", received_by_staff_id AS "receivedByStaffId"
      FROM hospitalflow_pharmacy.read_api_custody(${h}::uuid, ${path.handoverId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_api_custodyView,
      requireResource(rows[0]),
    );
  }

  @Get('handovers/:handoverId/lines')
  @RequireAllPermissions('pharmacy.history.read')
  @documentPharmacyRead(
    'readPharmacyHandoverLines',
    'Read Pharmacy handover lines',
    dto.read_handoverView,
    'page',
  )
  async handoverLines(
    @Req() request: Request,
    @Param({ schema: dto.handoverLinesReadPath })
    path: z.output<typeof dto.handoverLinesReadPath>,
    @Query({ schema: dto.pageQuery }) query: z.output<typeof dto.pageQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_handoverView>
    >(
      request,
      ['pharmacy.history.read'],
      'handoverLines',
      [path.handoverId],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT line_id AS "lineId", batch_id AS "batchId", product_id AS "productId", base_unit_id AS "baseUnitId", lot_code AS "lotCode", issued_quantity AS "issuedQuantity", returned_quantity AS "returnedQuantity", issued_at AS "issuedAt", receipt_status AS "receiptStatus", discrepancy AS "discrepancy"
      FROM hospitalflow_pharmacy.read_handover(${h}::uuid, ${path.handoverId}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_handoverView, page);
  }

  @Get('requests/:requestId/history')
  @RequireAllPermissions('pharmacy.history.read')
  @documentPharmacyRead(
    'readPharmacyHistory',
    'Read Pharmacy history',
    dto.read_historyView,
    'page',
  )
  async history(
    @Req() request: Request,
    @Param({ schema: dto.historyReadPath })
    path: z.output<typeof dto.historyReadPath>,
    @Query({ schema: dto.pageQuery }) query: z.output<typeof dto.pageQuery>,
  ) {
    const page = await this.operations.page<
      z.input<typeof dto.read_historyView>
    >(
      request,
      ['pharmacy.history.read'],
      'history',
      [path.requestId],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT event_type AS "eventType", resource_id AS "resourceId", recorded_at AS "recordedAt"
      FROM hospitalflow_pharmacy.read_history(${h}::uuid, ${path.requestId}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_historyView, page);
  }
}
