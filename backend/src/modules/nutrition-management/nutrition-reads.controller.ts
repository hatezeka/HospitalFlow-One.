import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { HospitalApiController } from '../../http/api-routes.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import * as dto from './nutrition-contracts.js';
import { documentNutritionRead } from './nutrition-contracts.js';
import { NutritionOperationsService } from './nutrition-operations.service.js';

@HospitalApiController('nutrition')
export class NutritionReadsController {
  constructor(
    @Inject(NutritionOperationsService)
    private readonly operations: NutritionOperationsService,
  ) {}

  @Get('departments/:departmentId/catalog/:serviceDate')
  @RequireAllPermissions('nutrition.catalog.read')
  @documentNutritionRead(
    'readNutritionCatalog',
    'Read Nutrition catalog',
    dto.catalogCollection,
    'resource',
  )
  async catalog(
    @Req() request: Request,
    @Param({ schema: dto.catalogReadPath })
    path: z.output<typeof dto.catalogReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_catalogView>
    >(
      request,
      ['nutrition.catalog.read'],
      (h) => Prisma.sql`
      SELECT offer_id AS "offerId", service_id AS "serviceId", meal_revision_id AS "mealRevisionId", meal_code AS "mealCode", display_name AS "displayName", period_code AS "periodCode", opens_at AS "opensAt", closes_at AS "closesAt", declared_capacity AS "declaredCapacity", available_portions AS "availablePortions", offer_version AS "offerVersion"
      FROM hospitalflow_nutrition.read_catalog(${h}::uuid, ${path.departmentId}::uuid, ${path.serviceDate}::date, 100::integer)
    `,
      'ALL',
    );
    return successResponse(request, dto.catalogCollection, { items: rows });
  }

  @Get('meal-revisions/:mealRevisionId')
  @RequireAllPermissions('nutrition.catalog.read')
  @documentNutritionRead(
    'readNutritionMeal',
    'Read Nutrition meal',
    dto.read_mealView,
    'resource',
  )
  async meal(
    @Req() request: Request,
    @Param({ schema: dto.mealReadPath })
    path: z.output<typeof dto.mealReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<z.input<typeof dto.read_mealView>>(
      request,
      ['nutrition.catalog.read'],
      (h) => Prisma.sql`
      SELECT meal_revision_id AS "mealRevisionId", meal_id AS "mealId", revision AS "revision", display_name AS "displayName", category_code AS "categoryCode", texture_code AS "textureCode", composition_complete AS "compositionComplete", declarations_complete AS "declarationsComplete", ingredients AS "ingredients", allergens AS "allergens"
      FROM hospitalflow_nutrition.read_meal(${h}::uuid, ${path.mealRevisionId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_mealView,
      requireResource(rows[0]),
    );
  }

  @Get('patients/:patientId/encounters/:encounterId/context')
  @RequireAllPermissions('nutrition.context.read')
  @documentNutritionRead(
    'readNutritionContext',
    'Read Nutrition context',
    dto.read_api_contextView,
    'resource',
  )
  async context(
    @Req() request: Request,
    @Param({ schema: dto.contextReadPath })
    path: z.output<typeof dto.contextReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_api_contextView>
    >(
      request,
      ['nutrition.context.read'],
      (h) => Prisma.sql`
      SELECT context_version AS "contextVersion"
      FROM hospitalflow_nutrition.read_api_context(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_api_contextView,
      requireResource(rows[0]),
    );
  }

  @Get('patients/:patientId/encounters/:encounterId/diet-authorizations')
  @RequireAllPermissions('nutrition.context.read')
  @documentNutritionRead(
    'readNutritionDiets',
    'Read Nutrition diets',
    dto.dietsCollection,
    'resource',
  )
  async diets(
    @Req() request: Request,
    @Param({ schema: dto.dietsReadPath })
    path: z.output<typeof dto.dietsReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<z.input<typeof dto.read_dietsView>>(
      request,
      ['nutrition.context.read'],
      (h) => Prisma.sql`
      SELECT authorization_id AS "authorizationId", diet_id AS "dietId", revision AS "revision", valid_from AS "validFrom", valid_until AS "validUntil", superseded_at AS "supersededAt", prior_id AS "priorId"
      FROM hospitalflow_nutrition.read_diets(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, 100::integer)
    `,
      'ALL',
    );
    return successResponse(request, dto.dietsCollection, { items: rows });
  }

  @Get('patients/:patientId/encounters/:encounterId/sensitivities')
  @RequireAllPermissions('nutrition.context.read')
  @documentNutritionRead(
    'readNutritionSensitivities',
    'Read Nutrition sensitivities',
    dto.sensitivitiesCollection,
    'resource',
  )
  async sensitivities(
    @Req() request: Request,
    @Param({ schema: dto.sensitivitiesReadPath })
    path: z.output<typeof dto.sensitivitiesReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_sensitivitiesView>
    >(
      request,
      ['nutrition.context.read'],
      (h) => Prisma.sql`
      SELECT sensitivity_id AS "sensitivityId", evidence_id AS "evidenceId", allergen_id AS "allergenId", kind AS "kind", evidence_status AS "evidenceStatus", current_status AS "currentStatus", source AS "source", revision AS "revision", prior_id AS "priorId", recorded_at AS "recordedAt"
      FROM hospitalflow_nutrition.read_sensitivities(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, 100::integer)
    `,
      'ALL',
    );
    return successResponse(request, dto.sensitivitiesCollection, {
      items: rows,
    });
  }

  @Get('patients/:patientId/encounters/:encounterId/restrictions')
  @RequireAllPermissions('nutrition.context.read')
  @documentNutritionRead(
    'readNutritionRestrictions',
    'Read Nutrition restrictions',
    dto.restrictionsCollection,
    'resource',
  )
  async restrictions(
    @Req() request: Request,
    @Param({ schema: dto.restrictionsReadPath })
    path: z.output<typeof dto.restrictionsReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_restrictionsView>
    >(
      request,
      ['nutrition.context.read'],
      (h) => Prisma.sql`
      SELECT restriction_id AS "restrictionId", kind AS "kind", ingredient_id AS "ingredientId", allergen_id AS "allergenId", policy_code AS "policyCode", valid_from AS "validFrom", valid_until AS "validUntil", revoked_at AS "revokedAt", prior_id AS "priorId"
      FROM hospitalflow_nutrition.read_restrictions(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, 100::integer)
    `,
      'ALL',
    );
    return successResponse(request, dto.restrictionsCollection, {
      items: rows,
    });
  }

  @Get('periods/:serviceId')
  @RequireAllPermissions('nutrition.capacity.read')
  @documentNutritionRead(
    'readNutritionService',
    'Read Nutrition service',
    dto.read_api_serviceView,
    'resource',
  )
  async service(
    @Req() request: Request,
    @Param({ schema: dto.serviceReadPath })
    path: z.output<typeof dto.serviceReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_api_serviceView>
    >(
      request,
      ['nutrition.capacity.read'],
      (h) => Prisma.sql`
      SELECT service_id AS "serviceId", service_date AS "serviceDate", time_zone AS "timeZone", period_code AS "periodCode", starts_at AS "startsAt", ends_at AS "endsAt", version AS "version"
      FROM hospitalflow_nutrition.read_api_service(${h}::uuid, ${path.serviceId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_api_serviceView,
      requireResource(rows[0]),
    );
  }

  @Get('offers/:offerId/capacity')
  @RequireAllPermissions('nutrition.capacity.read')
  @documentNutritionRead(
    'readNutritionCapacity',
    'Read Nutrition capacity',
    dto.read_capacityView,
    'resource',
  )
  async capacity(
    @Req() request: Request,
    @Param({ schema: dto.capacityReadPath })
    path: z.output<typeof dto.capacityReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_capacityView>
    >(
      request,
      ['nutrition.capacity.read'],
      (h) => Prisma.sql`
      SELECT offer_id AS "offerId", capacity AS "capacity", committed AS "committed", historical_commitments::text AS "historicalCommitments", consistent AS "consistent", version AS "version"
      FROM hospitalflow_nutrition.read_capacity(${h}::uuid, ${path.offerId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_capacityView,
      requireResource(rows[0]),
    );
  }

  @Get(
    'patients/:patientId/encounters/:encounterId/offers/:offerId/eligibility',
  )
  @RequireAllPermissions('nutrition.request.read')
  @documentNutritionRead(
    'readNutritionEligibility',
    'Read Nutrition eligibility',
    dto.evaluate_offerView,
    'resource',
  )
  async eligibility(
    @Req() request: Request,
    @Param({ schema: dto.eligibilityReadPath })
    path: z.output<typeof dto.eligibilityReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.evaluate_offerView>
    >(
      request,
      ['nutrition.request.read'],
      (h) => Prisma.sql`
      SELECT eligibility AS "eligibility"
      FROM hospitalflow_nutrition.evaluate_offer(${h}::uuid, ${path.patientId}::uuid, ${path.encounterId}::uuid, ${path.offerId}::uuid) AS eligibility
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.evaluate_offerView,
      requireResource(rows[0]),
    );
  }

  @Get('requests')
  @RequireAllPermissions('nutrition.request.read')
  @documentNutritionRead(
    'readNutritionRequests',
    'Read Nutrition requests',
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
      ['nutrition.request.read'],
      'requests',
      [query.departmentId ?? null, query.encounterId ?? null],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT request_id AS "requestId", service_date AS "serviceDate", period_code AS "periodCode", requester_source AS "requesterSource", version AS "version", request_status AS "requestStatus"
      FROM hospitalflow_nutrition.read_api_requests(${h}::uuid, ${query.departmentId ?? null}::uuid, ${query.encounterId ?? null}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_api_requestsView, page);
  }

  @Get('requests/:requestId')
  @RequireAllPermissions('nutrition.request.read')
  @documentNutritionRead(
    'readNutritionRequest',
    'Read Nutrition request',
    dto.read_requestView,
    'resource',
  )
  async request(
    @Req() request: Request,
    @Param({ schema: dto.requestReadPath })
    path: z.output<typeof dto.requestReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_requestView>
    >(
      request,
      ['nutrition.request.read'],
      (h) => Prisma.sql`
      SELECT request_id AS "requestId", request_status AS "requestStatus", task_status AS "taskStatus", version AS "version", selection_id AS "selectionId", selection_revision AS "selectionRevision", meal_revision_id AS "mealRevisionId", display_name AS "displayName", portions AS "portions", eligibility AS "eligibility", review_approved AS "reviewApproved", reservation_id AS "reservationId", portion_status AS "portionStatus", preparation_id AS "preparationId", preparation_approved AS "preparationApproved", verification_current AS "verificationCurrent", issue_id AS "issueId", delivery_id AS "deliveryId", receipt_accepted AS "receiptAccepted", room_id AS "roomId", open_exception_id AS "openExceptionId"
      FROM hospitalflow_nutrition.read_request(${h}::uuid, ${path.requestId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_requestView,
      requireResource(rows[0]),
    );
  }

  @Get('requests/:requestId/preparations')
  @RequireAllPermissions('nutrition.history.read')
  @documentNutritionRead(
    'readNutritionPreparations',
    'Read Nutrition preparations',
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
      ['nutrition.history.read'],
      'preparations',
      [path.requestId],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT preparation_id AS "preparationId", selection_id AS "selectionId", reservation_id AS "reservationId", revision AS "revision", portions AS "portions", context_version AS "contextVersion", prepared_by_staff_id AS "preparedByStaffId", prepared_at AS "preparedAt", approved AS "approved", rejection_reason AS "rejectionReason", verified_by_staff_id AS "verifiedByStaffId", verified_at AS "verifiedAt"
      FROM hospitalflow_nutrition.read_api_preparations(${h}::uuid, ${path.requestId}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_api_preparationsView, page);
  }

  @Get('requests/:requestId/custody')
  @RequireAllPermissions('nutrition.history.read')
  @documentNutritionRead(
    'readNutritionCustody',
    'Read Nutrition custody',
    dto.read_api_custodyView,
    'resource',
  )
  async custody(
    @Req() request: Request,
    @Param({ schema: dto.custodyReadPath })
    path: z.output<typeof dto.custodyReadPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const rows = await this.operations.read<
      z.input<typeof dto.read_api_custodyView>
    >(
      request,
      ['nutrition.history.read'],
      (h) => Prisma.sql`
      SELECT issue_id AS "issueId", preparation_id AS "preparationId", issued_by_staff_id AS "issuedByStaffId", issued_at AS "issuedAt", delivery_id AS "deliveryId", delivered_by_staff_id AS "deliveredByStaffId", delivered_at AS "deliveredAt", accepted AS "accepted", reported_portions AS "reportedPortions", received_at AS "receivedAt", received_by_staff_id AS "receivedByStaffId", receipt_source AS "receiptSource"
      FROM hospitalflow_nutrition.read_api_custody(${h}::uuid, ${path.requestId}::uuid)
    `,
      'ALL',
    );
    return successResponse(
      request,
      dto.read_api_custodyView,
      requireResource(rows[0]),
    );
  }

  @Get('requests/:requestId/history')
  @RequireAllPermissions('nutrition.history.read')
  @documentNutritionRead(
    'readNutritionHistory',
    'Read Nutrition history',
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
      ['nutrition.history.read'],
      'history',
      [path.requestId],
      query,
      (h, take, offset) => Prisma.sql`
      SELECT event_type AS "eventType", resource_id AS "resourceId", recorded_at AS "recordedAt"
      FROM hospitalflow_nutrition.read_history(${h}::uuid, ${path.requestId}::uuid, ${take}::integer, ${offset}::integer)
    `,
    );
    return pageResponse(request, dto.read_historyView, page);
  }
}
