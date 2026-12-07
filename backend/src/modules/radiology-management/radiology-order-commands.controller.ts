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
import { HospitalApiController } from '../../http/api-routes.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { emptyQuery, versionBody } from '../workflow/workflow-contracts.js';
import {
  documentRadiologyCommand,
  radiologyPermissions as permissions,
  cancelBody,
  configureBody,
  createOrderBody,
  departmentId,
  itemId,
  orderId,
  publishBody,
  reviewBody,
  revisionId,
  typeId,
} from './radiology-contracts.js';
import { RadiologyCommandsService } from './radiology-commands.service.js';

@HospitalApiController('radiology')
export class RadiologyOrderCommandsController {
  constructor(
    @Inject(RadiologyCommandsService)
    private readonly commands: RadiologyCommandsService,
  ) {}

  @Post('departments/:departmentId/catalog')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.manageCatalog)
  @documentRadiologyCommand(
    'configureExaminationRadiology',
    'Configure an examination catalog identity',
    typeId,
  )
  async configureExamination(
    @Req() request: Request,
    @Param({ schema: departmentId }) path: z.output<typeof departmentId>,
    @Body({ schema: configureBody }) body: z.output<typeof configureBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.configureExamination(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, typeId, { typeId: id });
  }

  @Post('catalog/types/:typeId/revisions')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.manageCatalog)
  @documentRadiologyCommand(
    'publishExaminationRadiology',
    'Publish an examination catalog revision',
    revisionId,
  )
  async publishExamination(
    @Req() request: Request,
    @Param({ schema: typeId }) path: z.output<typeof typeId>,
    @Body({ schema: publishBody }) body: z.output<typeof publishBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.publishExamination(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, revisionId, { revisionId: id });
  }

  @Post('orders')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.create)
  @documentRadiologyCommand(
    'createOrderRadiology',
    'Create a Radiology order for an assigned encounter',
    orderId,
  )
  async createOrder(
    @Req() request: Request,
    @Body({ schema: createOrderBody }) body: z.output<typeof createOrderBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.createOrder(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, orderId, { orderId: id });
  }

  @Post('items/:itemId/review')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.review)
  @documentRadiologyCommand(
    'reviewItemRadiology',
    'Record the review decision for an ordered examination',
    itemId,
  )
  async reviewItem(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: reviewBody }) body: z.output<typeof reviewBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.reviewItem(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, itemId, { itemId: id });
  }

  @Post('items/:itemId/cancellation')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.cancel)
  @documentRadiologyCommand(
    'cancelItemRadiology',
    'Cancel an unstarted examination item',
    itemId,
  )
  async cancelItem(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: cancelBody }) body: z.output<typeof cancelBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.cancelItem(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, itemId, { itemId: id });
  }

  @Post('orders/:orderId/completion')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.close)
  @documentRadiologyCommand(
    'closeOrderRadiology',
    'Close a resolved Radiology order',
    orderId,
  )
  async closeOrder(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.commands.closeOrder(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, orderId, { orderId: id });
  }
}
