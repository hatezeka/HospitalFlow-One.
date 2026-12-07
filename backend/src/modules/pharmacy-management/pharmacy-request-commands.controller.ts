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
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import * as dto from './pharmacy-contracts.js';
import { documentPharmacyCommand } from './pharmacy-contracts.js';
import { PharmacyOperationsService } from './pharmacy-operations.service.js';

@HospitalApiController('pharmacy')
export class PharmacyRequestCommandsController {
  constructor(
    @Inject(PharmacyOperationsService)
    private readonly operations: PharmacyOperationsService,
  ) {}

  @Post('requests')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.create')
  @documentPharmacyCommand(
    'createRequestPharmacy',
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
      ['pharmacy.request.create'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.create_request(${h}::uuid, ${body.patientId}::uuid, ${body.encounterId}::uuid, ${body.sourceDepartmentId}::uuid, ${body.departmentId}::uuid, ${JSON.stringify(body.items)}::jsonb, ${body.priority}::hospitalflow_workflow.priority, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.requestIdResult, { requestId: id });
  }

  @Post('items/:itemId/review')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.review')
  @documentPharmacyCommand(
    'reviewItemPharmacy',
    'Review item',
    dto.reviewIdResult,
  )
  async reviewItem(
    @Req() request: Request,
    @Param({ schema: dto.reviewItemPath })
    path: z.output<typeof dto.reviewItemPath>,
    @Body({ schema: dto.reviewItemBody })
    body: z.output<typeof dto.reviewItemBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.request.review'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.review_item(${h}::uuid, ${path.itemId}::uuid, ${body.decision}::hospitalflow_pharmacy.review_decision, ${body.reason ?? null}::hospitalflow_pharmacy.item_reason, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.reviewIdResult, { reviewId: id });
  }

  @Post('items/:itemId/correction')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.create', 'pharmacy.request.cancel')
  @documentPharmacyCommand(
    'correctItemPharmacy',
    'Correct item',
    dto.itemIdResult,
  )
  async correctItem(
    @Req() request: Request,
    @Param({ schema: dto.correctItemPath })
    path: z.output<typeof dto.correctItemPath>,
    @Body({ schema: dto.correctItemBody })
    body: z.output<typeof dto.correctItemBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.request.create', 'pharmacy.request.cancel'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.correct_item(${h}::uuid, ${path.itemId}::uuid, ${body.unitId}::uuid, ${body.quantity}::text, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.itemIdResult, { itemId: id });
  }

  @Post('items/:itemId/cancellation')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.cancel')
  @documentPharmacyCommand(
    'cancelItemPharmacy',
    'Cancel item',
    dto.itemIdResult,
  )
  async cancelItem(
    @Req() request: Request,
    @Param({ schema: dto.cancelItemPath })
    path: z.output<typeof dto.cancelItemPath>,
    @Body({ schema: dto.cancelItemBody })
    body: z.output<typeof dto.cancelItemBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.request.cancel'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.cancel_item(${h}::uuid, ${path.itemId}::uuid, ${body.reason}::hospitalflow_pharmacy.item_reason, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.itemIdResult, { itemId: id });
  }

  @Post('items/:itemId/dependencies')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.review')
  @documentPharmacyCommand(
    'addDependencyPharmacy',
    'Add dependency',
    dto.dependencyIdResult,
  )
  async addDependency(
    @Req() request: Request,
    @Param({ schema: dto.addDependencyPath })
    path: z.output<typeof dto.addDependencyPath>,
    @Body({ schema: dto.addDependencyBody })
    body: z.output<typeof dto.addDependencyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.request.review'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.add_dependency(${h}::uuid, ${path.itemId}::uuid, ${body.predecessorId}::uuid, ${body.rule}::hospitalflow_workflow.dependency_kind, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.dependencyIdResult, {
      dependencyId: id,
    });
  }

  @Post('items/:itemId/assignments')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.assign')
  @documentPharmacyCommand(
    'assignItemPharmacy',
    'Assign item',
    dto.assignmentIdResult,
  )
  async assignItem(
    @Req() request: Request,
    @Param({ schema: dto.assignItemPath })
    path: z.output<typeof dto.assignItemPath>,
    @Body({ schema: dto.assignItemBody })
    body: z.output<typeof dto.assignItemBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.request.assign'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.assign_item(${h}::uuid, ${path.itemId}::uuid, ${body.staffId}::uuid, ${body.replaceActive}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.assignmentIdResult, {
      assignmentId: id,
    });
  }

  @Post('items/:itemId/assignments/:assignmentId/response')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.accept')
  @documentPharmacyCommand(
    'respondAssignmentPharmacy',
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
      ['pharmacy.request.accept'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.respond_assignment(${h}::uuid, ${path.itemId}::uuid, ${path.assignmentId}::uuid, ${body.accepted}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.assignmentIdResult, {
      assignmentId: id,
    });
  }

  @Post('items/:itemId/reservations')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.stock.reserve')
  @documentPharmacyCommand(
    'reserveStockPharmacy',
    'Reserve stock',
    dto.itemIdResult,
  )
  async reserveStock(
    @Req() request: Request,
    @Param({ schema: dto.reserveStockPath })
    path: z.output<typeof dto.reserveStockPath>,
    @Body({ schema: dto.reserveStockBody })
    body: z.output<typeof dto.reserveStockBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.stock.reserve'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.reserve_stock(${h}::uuid, ${path.itemId}::uuid, ${body.locationId}::uuid, ${body.allowPartial}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.itemIdResult, { itemId: id });
  }

  @Post('items/:itemId/reservation-release')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.stock.release')
  @documentPharmacyCommand(
    'releaseStockPharmacy',
    'Release stock',
    dto.itemIdResult,
  )
  async releaseStock(
    @Req() request: Request,
    @Param({ schema: dto.releaseStockPath })
    path: z.output<typeof dto.releaseStockPath>,
    @Body({ schema: dto.releaseStockBody })
    body: z.output<typeof dto.releaseStockBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.stock.release'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.release_stock(${h}::uuid, ${path.itemId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.itemIdResult, { itemId: id });
  }

  @Post('items/:itemId/preparations')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.preparation.record')
  @documentPharmacyCommand(
    'prepareItemPharmacy',
    'Prepare item',
    dto.preparationIdResult,
  )
  async prepareItem(
    @Req() request: Request,
    @Param({ schema: dto.prepareItemPath })
    path: z.output<typeof dto.prepareItemPath>,
    @Body({ schema: dto.prepareItemBody })
    body: z.output<typeof dto.prepareItemBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.preparation.record'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.prepare_item(${h}::uuid, ${path.itemId}::uuid, ARRAY[${Prisma.join(body.reservationIds)}]::uuid[], ${body.quantity}::text, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.preparationIdResult, {
      preparationId: id,
    });
  }

  @Post('preparations/:preparationId/verification')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.preparation.verify')
  @documentPharmacyCommand(
    'verifyPreparationPharmacy',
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
      ['pharmacy.preparation.verify'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.verify_preparation(${h}::uuid, ${path.preparationId}::uuid, ${body.approved}::boolean, ${body.reason ?? null}::hospitalflow_pharmacy.verification_reason, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.preparationIdResult, {
      preparationId: id,
    });
  }

  @Post('preparations/:preparationId/issue')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.handover.issue')
  @documentPharmacyCommand(
    'issueItemPharmacy',
    'Issue item',
    dto.handoverIdResult,
  )
  async issueItem(
    @Req() request: Request,
    @Param({ schema: dto.issueItemPath })
    path: z.output<typeof dto.issueItemPath>,
    @Body({ schema: dto.issueItemBody })
    body: z.output<typeof dto.issueItemBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.handover.issue'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.issue_item(${h}::uuid, ${path.preparationId}::uuid, ${body.receiverStaffId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.handoverIdResult, { handoverId: id });
  }

  @Post('handovers/:handoverId/receipt')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.handover.receive')
  @documentPharmacyCommand(
    'confirmHandoverPharmacy',
    'Confirm handover',
    dto.handoverIdResult,
  )
  async confirmHandover(
    @Req() request: Request,
    @Param({ schema: dto.confirmHandoverPath })
    path: z.output<typeof dto.confirmHandoverPath>,
    @Body({ schema: dto.confirmHandoverBody })
    body: z.output<typeof dto.confirmHandoverBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.handover.receive'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.confirm_handover(${h}::uuid, ${path.handoverId}::uuid, ${body.accepted}::boolean, ${body.quantity}::text, ${body.discrepancy ?? null}::hospitalflow_pharmacy.custody_discrepancy, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.handoverIdResult, { handoverId: id });
  }

  @Post('handover-lines/:lineId/returns')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.return.record')
  @documentPharmacyCommand(
    'recordReturnPharmacy',
    'Record return',
    dto.returnIdResult,
  )
  async recordReturn(
    @Req() request: Request,
    @Param({ schema: dto.recordReturnPath })
    path: z.output<typeof dto.recordReturnPath>,
    @Body({ schema: dto.recordReturnBody })
    body: z.output<typeof dto.recordReturnBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.return.record'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.record_return(${h}::uuid, ${path.lineId}::uuid, ${body.productId}::uuid, ${body.batchId}::uuid, ${body.quarantineLocationId}::uuid, ${body.unitId}::uuid, ${body.quantity}::text, ${body.condition}::hospitalflow_pharmacy.return_condition, ${body.reference}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.returnIdResult, { returnId: id });
  }

  @Post('requests/:requestId/completion')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.request.complete')
  @documentPharmacyCommand(
    'closeRequestPharmacy',
    'Close request',
    dto.requestIdResult,
  )
  async closeRequest(
    @Req() request: Request,
    @Param({ schema: dto.closeRequestPath })
    path: z.output<typeof dto.closeRequestPath>,
    @Body({ schema: dto.closeRequestBody })
    body: z.output<typeof dto.closeRequestBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.request.complete'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.close_request(${h}::uuid, ${path.requestId}::uuid, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.requestIdResult, { requestId: id });
  }
}
