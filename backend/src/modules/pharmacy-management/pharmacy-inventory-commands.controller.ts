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
export class PharmacyInventoryCommandsController {
  constructor(
    @Inject(PharmacyOperationsService)
    private readonly operations: PharmacyOperationsService,
  ) {}

  @Post('units')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.catalog.manage')
  @documentPharmacyCommand(
    'configureUnitPharmacy',
    'Configure unit',
    dto.unitIdResult,
  )
  async configureUnit(
    @Req() request: Request,

    @Body({ schema: dto.configureUnitBody })
    body: z.output<typeof dto.configureUnitBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.catalog.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.configure_unit(${h}::uuid, ${body.code}::text, ${body.label}::text, ${body.decimalPlaces}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.unitIdResult, { unitId: id });
  }

  @Post('products')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.catalog.manage')
  @documentPharmacyCommand(
    'configureProductPharmacy',
    'Configure product',
    dto.productIdResult,
  )
  async configureProduct(
    @Req() request: Request,

    @Body({ schema: dto.configureProductBody })
    body: z.output<typeof dto.configureProductBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.catalog.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.configure_product(${h}::uuid, ${body.code}::text, ${body.baseUnitId}::uuid, ${body.active}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.productIdResult, { productId: id });
  }

  @Post('products/:productId/revisions')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.catalog.manage')
  @documentPharmacyCommand(
    'publishProductPharmacy',
    'Publish product',
    dto.revisionIdResult,
  )
  async publishProduct(
    @Req() request: Request,
    @Param({ schema: dto.publishProductPath })
    path: z.output<typeof dto.publishProductPath>,
    @Body({ schema: dto.publishProductBody })
    body: z.output<typeof dto.publishProductBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.catalog.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.publish_product(${h}::uuid, ${path.productId}::uuid, ${body.displayName}::text, ${body.formCode}::text, ${body.strengthLabel}::text, ${body.ingredientReference ?? null}::text, ${body.sourceCode}::text, ${body.sourceReference ?? null}::text, ${body.specializationId}::uuid, ${JSON.stringify(body.conversions)}::jsonb, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.revisionIdResult, { revisionId: id });
  }

  @Post('departments/:departmentId/locations')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.stock.location.manage')
  @documentPharmacyCommand(
    'configureLocationPharmacy',
    'Configure location',
    dto.locationIdResult,
  )
  async configureLocation(
    @Req() request: Request,
    @Param({ schema: dto.configureLocationPath })
    path: z.output<typeof dto.configureLocationPath>,
    @Body({ schema: dto.configureLocationBody })
    body: z.output<typeof dto.configureLocationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.stock.location.manage'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.configure_location(${h}::uuid, ${path.departmentId}::uuid, ${body.roomId ?? null}::uuid, ${body.code}::text, ${body.label}::text, ${body.kind}::hospitalflow_pharmacy.location_kind, ${body.active}::boolean, ${body.version}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.locationIdResult, { locationId: id });
  }

  @Post('departments/:departmentId/lots')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.batch.register')
  @documentPharmacyCommand(
    'registerBatchPharmacy',
    'Register batch',
    dto.batchIdResult,
  )
  async registerBatch(
    @Req() request: Request,
    @Param({ schema: dto.registerBatchPath })
    path: z.output<typeof dto.registerBatchPath>,
    @Body({ schema: dto.registerBatchBody })
    body: z.output<typeof dto.registerBatchBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.batch.register'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.register_batch(${h}::uuid, ${path.departmentId}::uuid, ${body.revisionId}::uuid, ${body.lotCode}::text, ${body.expiresOn ?? null}::date, ${body.provenanceReference ?? null}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.batchIdResult, { batchId: id });
  }

  @Post('lots/:batchId/receipts')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.inventory.receive')
  @documentPharmacyCommand(
    'receiveStockPharmacy',
    'Receive stock',
    dto.transactionIdResult,
  )
  async receiveStock(
    @Req() request: Request,
    @Param({ schema: dto.receiveStockPath })
    path: z.output<typeof dto.receiveStockPath>,
    @Body({ schema: dto.receiveStockBody })
    body: z.output<typeof dto.receiveStockBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.inventory.receive'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.receive_stock(${h}::uuid, ${path.batchId}::uuid, ${body.locationId}::uuid, ${body.unitId}::uuid, ${body.quantity}::text, ${body.reference ?? null}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.transactionIdResult, {
      transactionId: id,
    });
  }

  @Post('lots/:batchId/transfers')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.inventory.transfer')
  @documentPharmacyCommand(
    'transferStockPharmacy',
    'Transfer stock',
    dto.transactionIdResult,
  )
  async transferStock(
    @Req() request: Request,
    @Param({ schema: dto.transferStockPath })
    path: z.output<typeof dto.transferStockPath>,
    @Body({ schema: dto.transferStockBody })
    body: z.output<typeof dto.transferStockBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.inventory.transfer'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.transfer_stock(${h}::uuid, ${path.batchId}::uuid, ${body.sourceLocationId}::uuid, ${body.destinationLocationId}::uuid, ${body.unitId}::uuid, ${body.quantity}::text, ${body.reference ?? null}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.transactionIdResult, {
      transactionId: id,
    });
  }

  @Post('lots/:batchId/disposals')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.inventory.dispose')
  @documentPharmacyCommand(
    'recordDisposalPharmacy',
    'Record disposal',
    dto.transactionIdResult,
  )
  async recordDisposal(
    @Req() request: Request,
    @Param({ schema: dto.recordDisposalPath })
    path: z.output<typeof dto.recordDisposalPath>,
    @Body({ schema: dto.recordDisposalBody })
    body: z.output<typeof dto.recordDisposalBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.inventory.dispose'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.record_disposal(${h}::uuid, ${path.batchId}::uuid, ${body.locationId}::uuid, ${body.unitId}::uuid, ${body.quantity}::text, ${body.reference}::text, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.transactionIdResult, {
      transactionId: id,
    });
  }

  @Post('lots/:batchId/restrictions')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.batch.restrict')
  @documentPharmacyCommand(
    'restrictBatchPharmacy',
    'Restrict batch',
    dto.restrictionIdResult,
  )
  async restrictBatch(
    @Req() request: Request,
    @Param({ schema: dto.restrictBatchPath })
    path: z.output<typeof dto.restrictBatchPath>,
    @Body({ schema: dto.restrictBatchBody })
    body: z.output<typeof dto.restrictBatchBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.batch.restrict'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.restrict_batch(${h}::uuid, ${path.batchId}::uuid, ${body.reason}::hospitalflow_pharmacy.restriction_reason, ${body.evidenceReference}::text, ${body.safetyGeneration}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.restrictionIdResult, {
      restrictionId: id,
    });
  }

  @Post('restrictions/:restrictionId/clearance')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.batch.restriction.clear')
  @documentPharmacyCommand(
    'clearRestrictionPharmacy',
    'Clear restriction',
    dto.restrictionIdResult,
  )
  async clearRestriction(
    @Req() request: Request,
    @Param({ schema: dto.clearRestrictionPath })
    path: z.output<typeof dto.clearRestrictionPath>,
    @Body({ schema: dto.clearRestrictionBody })
    body: z.output<typeof dto.clearRestrictionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.batch.restriction.clear'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.clear_restriction(${h}::uuid, ${path.restrictionId}::uuid, ${body.clearanceReference}::text, ${body.safetyGeneration}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.restrictionIdResult, {
      restrictionId: id,
    });
  }

  @Post('lots/:batchId/counts')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.inventory.reconcile')
  @documentPharmacyCommand(
    'recordCountPharmacy',
    'Record count',
    dto.countIdResult,
  )
  async recordCount(
    @Req() request: Request,
    @Param({ schema: dto.recordCountPath })
    path: z.output<typeof dto.recordCountPath>,
    @Body({ schema: dto.recordCountBody })
    body: z.output<typeof dto.recordCountBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.inventory.reconcile'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.record_count(${h}::uuid, ${path.batchId}::uuid, ${body.locationId}::uuid, ${body.quantity}::text, ${body.reason}::hospitalflow_pharmacy.count_reason, ${body.replacesId ?? null}::uuid, ${body.balanceVersion}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.countIdResult, { countId: id });
  }

  @Post('counts/:countId/approval')
  @HttpCode(200)
  @RequireAllPermissions('pharmacy.inventory.adjust')
  @documentPharmacyCommand(
    'approveCountPharmacy',
    'Approve count',
    dto.countIdResult,
  )
  async approveCount(
    @Req() request: Request,
    @Param({ schema: dto.approveCountPath })
    path: z.output<typeof dto.approveCountPath>,
    @Body({ schema: dto.approveCountBody })
    body: z.output<typeof dto.approveCountBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command(
      request,
      ['pharmacy.inventory.adjust'],
      (h) => Prisma.sql`
      SELECT hospitalflow_pharmacy.approve_count(${h}::uuid, ${path.countId}::uuid, ${body.balanceVersion}::integer, ${key}::uuid) AS id
    `,
    );
    return successResponse(request, dto.countIdResult, {
      countId: id,
    });
  }
}
