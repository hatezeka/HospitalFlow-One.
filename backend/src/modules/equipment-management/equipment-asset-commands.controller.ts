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
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import { versionBody } from '../workflow/workflow-contracts.js';
import {
  documentEquipmentCommand,
  equipmentPermissions as permissions,
  noEquipmentQuery,
  activationBody,
  assetId,
  assetLocationResult,
  assetReservation,
  categoryId,
  checklistBody,
  defectId,
  equipmentCategoryBody,
  inspectionBody,
  inspectionId,
  registrationBody,
  releaseId,
  relocateBody,
  reportDefectBody,
  reservationBody,
  reservationId,
  restrictionBody,
  revisionId,
  stewardBody,
  submissionBody,
} from './equipment-contracts.js';
import { EquipmentCommandsService } from './equipment-commands.service.js';

@HospitalApiController('equipment')
export class EquipmentAssetCommandsController {
  constructor(
    @Inject(EquipmentCommandsService)
    private readonly commands: EquipmentCommandsService,
  ) {}

  @Post('categories')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.catalog)
  @documentEquipmentCommand(
    'configureEquipmentCategory',
    'Configure an equipment category',
    categoryId,
  )
  async configureCategory(
    @Req() request: Request,
    @Body({ schema: equipmentCategoryBody })
    body: z.output<typeof equipmentCategoryBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.configureCategory(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, categoryId, { categoryId: id });
  }

  @Post('assets')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.register)
  @documentEquipmentCommand(
    'registerEquipmentAsset',
    'Register a canonical equipment asset',
    assetId,
  )
  async register(
    @Req() request: Request,
    @Body({ schema: registrationBody }) body: z.output<typeof registrationBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.register(
      request,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assetId, { assetId: id });
  }

  @Post('assets/:assetId/steward')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.manage)
  @documentEquipmentCommand(
    'assignEquipmentSteward',
    'Assign the department responsible for an asset',
    assetId,
  )
  async assignSteward(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: stewardBody }) body: z.output<typeof stewardBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.assignSteward(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assetId, { assetId: id });
  }

  @Post('assets/:assetId/location')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.location)
  @documentEquipmentCommand(
    'relocateEquipmentAsset',
    'Change or clear the authorized equipment location',
    assetLocationResult,
  )
  async relocate(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: relocateBody }) body: z.output<typeof relocateBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.relocate(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assetLocationResult, {
      assetId: path.assetId,
      locationId: body.location === null ? null : id,
    });
  }

  @Post('assets/:assetId/activation')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.manage)
  @documentEquipmentCommand(
    'setEquipmentActivation',
    'Set the equipment lifecycle activation flag',
    assetId,
  )
  async activate(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: activationBody }) body: z.output<typeof activationBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.activate(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assetId, { assetId: id });
  }

  @Post('assets/:assetId/retire')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.retire)
  @documentEquipmentCommand(
    'retireEquipmentAsset',
    'Retire equipment with no unresolved obligations',
    assetId,
  )
  async retire(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.retire(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assetId, { assetId: id });
  }

  @Post('assets/:assetId/reservations')
  @HttpCode(200)
  @RequireAnyPermission(...permissions.reservation)
  @documentEquipmentCommand(
    'reserveEquipmentAsset',
    'Acquire an exclusive operations or inspection reservation',
    reservationId,
  )
  async reserve(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: reservationBody }) body: z.output<typeof reservationBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.reserve(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, reservationId, { reservationId: id });
  }

  @Post('assets/:assetId/reservations/:reservationId/release')
  @HttpCode(200)
  @RequireAnyPermission(...permissions.reservation)
  @documentEquipmentCommand(
    'releaseEquipmentReservation',
    'Release an operations or inspection reservation held by the caller',
    reservationId,
  )
  async release(
    @Req() request: Request,
    @Param({ schema: assetReservation })
    path: z.output<typeof assetReservation>,
    @Body({ schema: versionBody }) body: z.output<typeof versionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.release(
      request,
      path.assetId,
      path.reservationId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, reservationId, { reservationId: id });
  }

  @Post('assets/:assetId/defects')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.report)
  @documentEquipmentCommand(
    'reportEquipmentDefect',
    'Record an observed equipment fault',
    defectId,
  )
  async report(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: reportDefectBody }) body: z.output<typeof reportDefectBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.report(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, defectId, { defectId: id });
  }

  @Post('assets/:assetId/restrictions')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.restrict)
  @documentEquipmentCommand(
    'restrictEquipmentAsset',
    'Record an operational restriction while preserving active use',
    assetId,
  )
  async restrict(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: restrictionBody }) body: z.output<typeof restrictionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.restrict(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, assetId, { assetId: id });
  }

  @Post('categories/:categoryId/checklist-revisions')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.catalog)
  @documentEquipmentCommand(
    'publishEquipmentChecklist',
    'Publish a new equipment inspection checklist revision',
    revisionId,
  )
  async publishChecklist(
    @Req() request: Request,
    @Param({ schema: categoryId }) path: z.output<typeof categoryId>,
    @Body({ schema: checklistBody }) body: z.output<typeof checklistBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.publishChecklist(
      request,
      path.categoryId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, revisionId, { revisionId: id });
  }

  @Post('assets/:assetId/inspections')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.inspect)
  @documentEquipmentCommand(
    'recordEquipmentInspection',
    'Record inspection evidence under the active equipment reservation',
    inspectionId,
  )
  async inspect(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: inspectionBody }) body: z.output<typeof inspectionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.inspect(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, inspectionId, { inspectionId: id });
  }

  @Post('assets/:assetId/return-to-service')
  @HttpCode(200)
  @RequireAllPermissions(...permissions.restore)
  @documentEquipmentCommand(
    'restoreEquipmentService',
    'Authorize return to service using current independent evidence',
    releaseId,
  )
  async restore(
    @Req() request: Request,
    @Param({ schema: assetId }) path: z.output<typeof assetId>,
    @Body({ schema: submissionBody }) body: z.output<typeof submissionBody>,
    @Query({ schema: noEquipmentQuery })
    _query: z.output<typeof noEquipmentQuery>,
  ) {
    const id = await this.commands.restore(
      request,
      path.assetId,
      body,
      requireIdempotencyKey(request),
    );
    return successResponse(request, releaseId, { releaseId: id });
  }
}
