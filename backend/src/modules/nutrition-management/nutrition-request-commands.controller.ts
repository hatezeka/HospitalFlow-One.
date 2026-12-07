import {
  Body,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { HospitalApiController } from '../../http/api-routes.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { successResponse } from '../../http/response-dto.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import * as dto from './nutrition-contracts.js';
import { documentNutritionCommand } from './nutrition-contracts.js';
import { NutritionOperationsService } from './nutrition-operations.service.js';

@HospitalApiController('nutrition')
export class NutritionRequestCommandsController {
  constructor(
    @Inject(NutritionOperationsService)
    private readonly operations: NutritionOperationsService,
  ) {}

  @Post('requests')
  @HttpCode(200)
  @RequireAnyPermission(
    'nutrition.request.create.self',
    'nutrition.request.create.assisted',
  )
  @documentNutritionCommand(
    'createRequestNutrition',
    'Create request',
    dto.requestIdResult,
  )
  async createRequest(
    @Req() request: Request,

    @Body({ schema: dto.createRequestBody })
    body: z.output<typeof dto.createRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.request.create.self', 'nutrition.request.create.assisted'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.create_request(${h}::uuid, ${body.patientId}::uuid, ${body.encounterId}::uuid, ${body.offerId}::uuid, ${body.portions}::integer, ${body.preferenceId ?? null}::uuid, ${body.source}::hospitalflow_nutrition.actor_source, ${key}::uuid) AS id
    `,
      'ANY',
    );
    return successResponse(request, dto.requestIdResult, { requestId: id });
  }

  @Post('requests/:requestId/review')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.request.review')
  @documentNutritionCommand(
    'reviewRequestNutrition',
    'Review request',
    dto.selectionIdResult,
  )
  async reviewRequest(
    @Req() request: Request,
    @Param({ schema: dto.reviewRequestPath })
    path: z.output<typeof dto.reviewRequestPath>,
    @Body({ schema: dto.reviewRequestBody })
    body: z.output<typeof dto.reviewRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.request.review'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.review_request(${h}::uuid, ${path.requestId}::uuid, ${body.approved}::boolean, ${body.reason ?? null}::hospitalflow_nutrition.eligibility_status, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.selectionIdResult, { selectionId: id });
  }

  @Post('requests/:requestId/selections')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.request.modify')
  @documentNutritionCommand(
    'modifyRequestNutrition',
    'Modify request',
    dto.selectionIdResult,
  )
  async modifyRequest(
    @Req() request: Request,
    @Param({ schema: dto.modifyRequestPath })
    path: z.output<typeof dto.modifyRequestPath>,
    @Body({ schema: dto.modifyRequestBody })
    body: z.output<typeof dto.modifyRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.request.modify'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.modify_request(${h}::uuid, ${path.requestId}::uuid, ${body.offerId}::uuid, ${body.portions}::integer, ${body.preferenceId ?? null}::uuid, ${body.source}::hospitalflow_nutrition.actor_source, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.selectionIdResult, { selectionId: id });
  }

  @Post('requests/:requestId/assignments')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.task.assign')
  @documentNutritionCommand(
    'assignTaskNutrition',
    'Assign task',
    dto.assignmentIdResult,
  )
  async assignTask(
    @Req() request: Request,
    @Param({ schema: dto.assignTaskPath })
    path: z.output<typeof dto.assignTaskPath>,
    @Body({ schema: dto.assignTaskBody })
    body: z.output<typeof dto.assignTaskBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.task.assign'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.assign_task(${h}::uuid, ${path.requestId}::uuid, ${body.staffId}::uuid, ${body.replaceActive}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.assignmentIdResult, {
      assignmentId: id,
    });
  }

  @Post('requests/:requestId/assignments/:assignmentId/response')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.task.accept')
  @documentNutritionCommand(
    'respondAssignmentNutrition',
    'Respond assignment',
    dto.assignmentIdResult,
  )
  async respondAssignment(
    @Req() request: Request,
    @Param({ schema: dto.respondAssignmentPath })
    path: z.output<typeof dto.respondAssignmentPath>,
    @Body({ schema: dto.respondAssignmentBody })
    body: z.output<typeof dto.respondAssignmentBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.task.accept'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.respond_assignment(${h}::uuid, ${path.requestId}::uuid, ${path.assignmentId}::uuid, ${body.accepted}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.assignmentIdResult, {
      assignmentId: id,
    });
  }

  @Post('requests/:requestId/reservation')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.allocation.reserve')
  @documentNutritionCommand(
    'reservePortionsNutrition',
    'Reserve portions',
    dto.reservationIdResult,
  )
  async reservePortions(
    @Req() request: Request,
    @Param({ schema: dto.reservePortionsPath })
    path: z.output<typeof dto.reservePortionsPath>,
    @Body({ schema: dto.reservePortionsBody })
    body: z.output<typeof dto.reservePortionsBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.allocation.reserve'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.reserve_portions(${h}::uuid, ${path.requestId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.reservationIdResult, {
      reservationId: id,
    });
  }

  @Post('requests/:requestId/reservation-release')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.allocation.release')
  @documentNutritionCommand(
    'releasePortionsNutrition',
    'Release portions',
    dto.reservationIdResult,
  )
  async releasePortions(
    @Req() request: Request,
    @Param({ schema: dto.releasePortionsPath })
    path: z.output<typeof dto.releasePortionsPath>,
    @Body({ schema: dto.releasePortionsBody })
    body: z.output<typeof dto.releasePortionsBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.allocation.release'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.release_portions(${h}::uuid, ${path.requestId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.reservationIdResult, {
      reservationId: id,
    });
  }

  @Post('requests/:requestId/preparations')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.preparation.record')
  @documentNutritionCommand(
    'prepareMealNutrition',
    'Prepare meal',
    dto.preparationIdResult,
  )
  async prepareMeal(
    @Req() request: Request,
    @Param({ schema: dto.prepareMealPath })
    path: z.output<typeof dto.prepareMealPath>,
    @Body({ schema: dto.prepareMealBody })
    body: z.output<typeof dto.prepareMealBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.preparation.record'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.prepare_meal(${h}::uuid, ${path.requestId}::uuid, ${body.mealRevisionId}::uuid, ${body.portions}::integer, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.preparationIdResult, {
      preparationId: id,
    });
  }

  @Post('requests/:requestId/preparations/:preparationId/verification')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.preparation.verify')
  @documentNutritionCommand(
    'verifyPreparationNutrition',
    'Verify preparation',
    dto.preparationIdResult,
  )
  async verifyPreparation(
    @Req() request: Request,
    @Param({ schema: dto.verifyPreparationPath })
    path: z.output<typeof dto.verifyPreparationPath>,
    @Body({ schema: dto.verifyPreparationBody })
    body: z.output<typeof dto.verifyPreparationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.preparation.verify'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.verify_preparation(${h}::uuid, ${path.requestId}::uuid, ${path.preparationId}::uuid, ${body.approved}::boolean, ${body.reason ?? null}::hospitalflow_nutrition.exception_reason, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.preparationIdResult, {
      preparationId: id,
    });
  }

  @Post('requests/:requestId/issues')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.delivery.issue')
  @documentNutritionCommand(
    'issueMealNutrition',
    'Issue meal',
    dto.issueIdResult,
  )
  async issueMeal(
    @Req() request: Request,
    @Param({ schema: dto.issueMealPath })
    path: z.output<typeof dto.issueMealPath>,
    @Body({ schema: dto.issueMealBody })
    body: z.output<typeof dto.issueMealBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.delivery.issue'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.issue_meal(${h}::uuid, ${path.requestId}::uuid, ${body.preparationId}::uuid, ${body.portions}::integer, ${body.roomId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.issueIdResult, { issueId: id });
  }

  @Post('requests/:requestId/deliveries')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.delivery.record')
  @documentNutritionCommand(
    'recordDeliveryNutrition',
    'Record delivery',
    dto.deliveryIdResult,
  )
  async recordDelivery(
    @Req() request: Request,
    @Param({ schema: dto.recordDeliveryPath })
    path: z.output<typeof dto.recordDeliveryPath>,
    @Body({ schema: dto.recordDeliveryBody })
    body: z.output<typeof dto.recordDeliveryBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.delivery.record'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.record_delivery(${h}::uuid, ${path.requestId}::uuid, ${body.issueId}::uuid, ${body.roomId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.deliveryIdResult, { deliveryId: id });
  }

  @Post('requests/:requestId/deliveries/:deliveryId/receipt')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.delivery.confirm')
  @documentNutritionCommand(
    'confirmDeliveryNutrition',
    'Confirm delivery',
    dto.deliveryIdResult,
  )
  async confirmDelivery(
    @Req() request: Request,
    @Param({ schema: dto.confirmDeliveryPath })
    path: z.output<typeof dto.confirmDeliveryPath>,
    @Body({ schema: dto.confirmDeliveryBody })
    body: z.output<typeof dto.confirmDeliveryBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.delivery.confirm'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.confirm_delivery(${h}::uuid, ${path.requestId}::uuid, ${path.deliveryId}::uuid, ${body.accepted}::boolean, ${body.reportedPortions}::integer, ${body.source}::hospitalflow_nutrition.actor_source, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.deliveryIdResult, { deliveryId: id });
  }

  @Post('requests/:requestId/exceptions')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.exception.report')
  @documentNutritionCommand(
    'reportExceptionNutrition',
    'Report exception',
    dto.exceptionIdResult,
  )
  async reportException(
    @Req() request: Request,
    @Param({ schema: dto.reportExceptionPath })
    path: z.output<typeof dto.reportExceptionPath>,
    @Body({ schema: dto.reportExceptionBody })
    body: z.output<typeof dto.reportExceptionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.exception.report'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.report_exception(${h}::uuid, ${path.requestId}::uuid, ${body.reason}::hospitalflow_nutrition.exception_reason, ${body.asPatient}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.exceptionIdResult, { exceptionId: id });
  }

  @Post('requests/:requestId/exceptions/:exceptionId/resolution')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.exception.resolve')
  @documentNutritionCommand(
    'resolveExceptionNutrition',
    'Resolve exception',
    dto.exceptionIdResult,
  )
  async resolveException(
    @Req() request: Request,
    @Param({ schema: dto.resolveExceptionPath })
    path: z.output<typeof dto.resolveExceptionPath>,
    @Body({ schema: dto.resolveExceptionBody })
    body: z.output<typeof dto.resolveExceptionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.exception.resolve'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.resolve_exception(${h}::uuid, ${path.requestId}::uuid, ${path.exceptionId}::uuid, ${body.outcome}::hospitalflow_nutrition.exception_outcome, ${body.reference}::text, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.exceptionIdResult, { exceptionId: id });
  }

  @Post('requests/:requestId/cancellation')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.request.cancel')
  @documentNutritionCommand(
    'cancelRequestNutrition',
    'Cancel request',
    dto.requestIdResult,
  )
  async cancelRequest(
    @Req() request: Request,
    @Param({ schema: dto.cancelRequestPath })
    path: z.output<typeof dto.cancelRequestPath>,
    @Body({ schema: dto.cancelRequestBody })
    body: z.output<typeof dto.cancelRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.request.cancel'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.cancel_request(${h}::uuid, ${path.requestId}::uuid, ${body.source}::hospitalflow_nutrition.actor_source, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.requestIdResult, { requestId: id });
  }

  @Post('requests/:requestId/completion')
  @HttpCode(200)
  @RequireAllPermissions('nutrition.request.complete')
  @documentNutritionCommand(
    'completeRequestNutrition',
    'Complete request',
    dto.requestIdResult,
  )
  async completeRequest(
    @Req() request: Request,
    @Param({ schema: dto.completeRequestPath })
    path: z.output<typeof dto.completeRequestPath>,
    @Body({ schema: dto.completeRequestBody })
    body: z.output<typeof dto.completeRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['nutrition.request.complete'],
      (h) => Prisma.sql`
      SELECT hospitalflow_nutrition.complete_request(${h}::uuid, ${path.requestId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.requestIdResult, { requestId: id });
  }
}
