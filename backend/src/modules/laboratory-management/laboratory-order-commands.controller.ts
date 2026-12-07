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
import { versionBody } from '../workflow/workflow-contracts.js';
import {
  documentLaboratoryCommand,
  laboratoryPermissions as permissions,
  noQuery,
  addItemBody,
  assignBody,
  assignmentId,
  cancelBody,
  createOrderBody,
  custodyBody,
  dependencyBody,
  dependencyId,
  evaluateBody,
  eventId,
  itemAssignment,
  itemId,
  offerBody,
  orderId,
  receiptBody,
  registerBody,
  replacementBody,
  specimenId,
} from './laboratory-contracts.js';
import { LaboratoryCommandsService } from './laboratory-commands.service.js';

@HospitalApiController('laboratory')
export class LaboratoryOrderCommandsController {
  constructor(
    @Inject(LaboratoryCommandsService)
    private readonly commands: LaboratoryCommandsService,
  ) {}

  @Post('orders')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.create)
  @documentLaboratoryCommand(
    'createOrderLaboratory',
    'Create a Laboratory order for an assigned encounter',
    orderId,
  )
  async createOrder(
    @Req() request: Request,
    @Body({ schema: createOrderBody }) body: z.output<typeof createOrderBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.createOrder(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, orderId, { orderId: id });
  }

  @Post('orders/:orderId/items')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.create)
  @documentLaboratoryCommand(
    'addItemLaboratory',
    'Add an item before Laboratory review',
    itemId,
  )
  async addItem(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Body({ schema: addItemBody }) body: z.output<typeof addItemBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.addItem(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, itemId, { itemId: id });
  }

  @Post('orders/:orderId/review')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.review)
  @documentLaboratoryCommand(
    'reviewOrderLaboratory',
    'Review the Laboratory order',
    orderId,
  )
  async reviewOrder(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.reviewOrder(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, orderId, { orderId: id });
  }

  @Post('items/:itemId/dependencies')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.review)
  @documentLaboratoryCommand(
    'addDependencyLaboratory',
    'Add a same-order item dependency',
    dependencyId,
  )
  async addDependency(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: dependencyBody }) body: z.output<typeof dependencyBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.addDependency(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, dependencyId, { dependencyId: id });
  }

  @Post('items/:itemId/assignments')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.assign)
  @documentLaboratoryCommand(
    'assignProcessingLaboratory',
    'Offer processing to an eligible Laboratory worker',
    assignmentId,
  )
  async assignProcessing(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: assignBody }) body: z.output<typeof assignBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.assignProcessing(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assignmentId, { assignmentId: id });
  }

  @Post('items/:itemId/assignments/:assignmentId/response')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.accept)
  @documentLaboratoryCommand(
    'respondAssignmentLaboratory',
    'Respond to a Laboratory assignment',
    assignmentId,
  )
  async respondAssignment(
    @Req() request: Request,
    @Param({ schema: itemAssignment }) path: z.output<typeof itemAssignment>,
    @Body({ schema: offerBody }) body: z.output<typeof offerBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.respondAssignment(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assignmentId, { assignmentId: id });
  }

  @Post('orders/:orderId/specimens')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.register)
  @documentLaboratoryCommand(
    'registerSpecimenLaboratory',
    'Register a specimen for items in an authorized order',
    specimenId,
  )
  async registerSpecimen(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Body({ schema: registerBody }) body: z.output<typeof registerBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.registerSpecimen(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, specimenId, { specimenId: id });
  }

  @Post('specimens/:specimenId/replacement')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.replace)
  @documentLaboratoryCommand(
    'replaceSpecimenLaboratory',
    'Register a replacement for a rejected specimen',
    specimenId,
  )
  async replaceSpecimen(
    @Req() request: Request,
    @Param({ schema: specimenId }) path: z.output<typeof specimenId>,
    @Body({ schema: replacementBody }) body: z.output<typeof replacementBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.replaceSpecimen(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, specimenId, { specimenId: id });
  }

  @Post('specimens/:specimenId/collection')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.collect)
  @documentLaboratoryCommand(
    'collectSpecimenLaboratory',
    'Record specimen collection',
    eventId,
  )
  async collectSpecimen(
    @Req() request: Request,
    @Param({ schema: specimenId }) path: z.output<typeof specimenId>,
    @Body({ schema: custodyBody }) body: z.output<typeof custodyBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.collectSpecimen(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, eventId, { eventId: id });
  }

  @Post('specimens/:specimenId/handover')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.handover)
  @documentLaboratoryCommand(
    'handoverSpecimenLaboratory',
    'Record specimen handover',
    eventId,
  )
  async handoverSpecimen(
    @Req() request: Request,
    @Param({ schema: specimenId }) path: z.output<typeof specimenId>,
    @Body({ schema: custodyBody }) body: z.output<typeof custodyBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.handoverSpecimen(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, eventId, { eventId: id });
  }

  @Post('specimens/:specimenId/transfer')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.handover)
  @documentLaboratoryCommand(
    'transferSpecimenLaboratory',
    'Record a specimen in transit',
    eventId,
  )
  async transferSpecimen(
    @Req() request: Request,
    @Param({ schema: specimenId }) path: z.output<typeof specimenId>,
    @Body({ schema: custodyBody }) body: z.output<typeof custodyBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.transferSpecimen(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, eventId, { eventId: id });
  }

  @Post('specimens/:specimenId/receipt')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.receive)
  @documentLaboratoryCommand(
    'receiveSpecimenLaboratory',
    'Receive a specimen with its accession',
    eventId,
  )
  async receiveSpecimen(
    @Req() request: Request,
    @Param({ schema: specimenId }) path: z.output<typeof specimenId>,
    @Body({ schema: receiptBody }) body: z.output<typeof receiptBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.receiveSpecimen(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, eventId, { eventId: id });
  }

  @Post('specimens/:specimenId/evaluation')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.evaluate)
  @documentLaboratoryCommand(
    'evaluateSpecimenLaboratory',
    'Accept or reject a received specimen',
    eventId,
  )
  async evaluateSpecimen(
    @Req() request: Request,
    @Param({ schema: specimenId }) path: z.output<typeof specimenId>,
    @Body({ schema: evaluateBody }) body: z.output<typeof evaluateBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.evaluateSpecimen(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, eventId, { eventId: id });
  }

  @Post('orders/:orderId/completion')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.complete)
  @documentLaboratoryCommand(
    'completeOrderLaboratory',
    'Close a Laboratory order with all items resolved',
    orderId,
  )
  async completeOrder(
    @Req() request: Request,
    @Param({ schema: orderId }) path: z.output<typeof orderId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.completeOrder(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, orderId, { orderId: id });
  }

  @Post('items/:itemId/cancellation')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.cancel)
  @documentLaboratoryCommand(
    'cancelItemLaboratory',
    'Cancel item work with no unresolved specimen custody',
    itemId,
  )
  async cancelItem(
    @Req() request: Request,
    @Param({ schema: itemId }) path: z.output<typeof itemId>,
    @Body({ schema: cancelBody }) body: z.output<typeof cancelBody>,
    @Query({ schema: noQuery }) _query: z.output<typeof noQuery>,
  ) {
    const id = await this.commands.cancelItem(
      request,
      path,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, itemId, { itemId: id });
  }
}
