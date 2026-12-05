import {
  Body,
  Get,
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
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { encounterContextPermissions } from '../contextual-access/care-context.service.js';
import { EncounterService } from './encounter.service.js';
import {
  activatedEncounter,
  assignLocationBody,
  cancelledEncounter,
  careCommandErrors,
  careTeamBody,
  careTeamChange,
  careTeamPermissions,
  careTeamView,
  completedEncounter,
  emptyCommand,
  emptyQuery,
  encounterPath,
  encounterView,
  lifecyclePermissions,
  locationChange,
  locationCommandErrors,
  locationPermissions,
  locationView,
  relatedCarePage,
  releaseLocationBody,
  releasedLocation,
  transferBody,
} from './patient-contracts.js';
import { PatientReadsService } from './patient-reads.service.js';

@HospitalApiController('encounters')
export class EncounterController {
  constructor(
    @Inject(PatientReadsService) private readonly reads: PatientReadsService,
    @Inject(EncounterService) private readonly encounters: EncounterService,
  ) {}

  @Get(':encounterId')
  @RequireAllPermissions(...encounterContextPermissions)
  @DocumentHttpOperation({
    operationId: 'readAssignedEncounter',
    summary: 'Read an encounter in the current professional care context',
    success: { kind: 'resource', schema: encounterView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async read(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      encounterView,
      await this.reads.encounter(request, path.encounterId),
    );
  }

  @Post(':encounterId/activate')
  @HttpCode(200)
  @RequireAllPermissions(...lifecyclePermissions)
  @DocumentHttpOperation({
    operationId: 'activateEncounter',
    summary: 'Activate a registered encounter',
    success: { kind: 'resource', schema: activatedEncounter },
    errors: careCommandErrors,
  })
  async activate(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: emptyCommand }) _body: z.output<typeof emptyCommand>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      activatedEncounter,
      await this.encounters.transition(request, path.encounterId, 'ACTIVE'),
    );
  }

  @Post(':encounterId/complete')
  @HttpCode(200)
  @RequireAllPermissions(...lifecyclePermissions)
  @DocumentHttpOperation({
    operationId: 'completeEncounter',
    summary:
      'Complete an encounter after its obligations and location are resolved',
    success: { kind: 'resource', schema: completedEncounter },
    errors: careCommandErrors,
  })
  async complete(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: emptyCommand }) _body: z.output<typeof emptyCommand>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      completedEncounter,
      await this.encounters.transition(request, path.encounterId, 'COMPLETED'),
    );
  }

  @Post(':encounterId/cancel')
  @HttpCode(200)
  @RequireAllPermissions(...lifecyclePermissions)
  @DocumentHttpOperation({
    operationId: 'cancelEncounter',
    summary: 'Cancel an encounter within the authorized lifecycle',
    success: { kind: 'resource', schema: cancelledEncounter },
    errors: careCommandErrors,
  })
  async cancel(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: emptyCommand }) _body: z.output<typeof emptyCommand>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      cancelledEncounter,
      await this.encounters.transition(request, path.encounterId, 'CANCELLED'),
    );
  }

  @Post(':encounterId/location')
  @HttpCode(200)
  @RequireAllPermissions(...locationPermissions)
  @DocumentHttpOperation({
    operationId: 'assignEncounterLocation',
    summary: 'Assign the initial permanent location',
    description:
      'PostgreSQL also requires bed.assignment.manage when allocating or releasing a bed.',
    success: { kind: 'resource', schema: locationChange },
    errors: locationCommandErrors,
  })
  async assignLocation(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: assignLocationBody })
    body: z.output<typeof assignLocationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      locationChange,
      await this.encounters.allocate(request, path.encounterId, body, null),
    );
  }

  @Post(':encounterId/transfer')
  @HttpCode(200)
  @RequireAllPermissions(...locationPermissions)
  @DocumentHttpOperation({
    operationId: 'transferEncounterLocation',
    summary: 'Transfer the encounter to a different permanent location',
    description:
      'PostgreSQL also requires bed.assignment.manage when allocating or releasing a bed.',
    success: { kind: 'resource', schema: locationChange },
    errors: locationCommandErrors,
  })
  async transfer(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: transferBody }) body: z.output<typeof transferBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      locationChange,
      await this.encounters.allocate(
        request,
        path.encounterId,
        body,
        body.expectedLocationId,
      ),
    );
  }

  @Post(':encounterId/location/release')
  @HttpCode(200)
  @RequireAllPermissions(...locationPermissions)
  @DocumentHttpOperation({
    operationId: 'releaseEncounterLocation',
    summary: 'Release the permanent location and any assigned bed',
    description:
      'PostgreSQL also requires bed.assignment.manage when allocating or releasing a bed.',
    success: { kind: 'resource', schema: releasedLocation },
    errors: locationCommandErrors,
  })
  async release(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: releaseLocationBody })
    body: z.output<typeof releaseLocationBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      releasedLocation,
      await this.encounters.release(
        request,
        path.encounterId,
        body.expectedLocationId,
      ),
    );
  }

  @Get(':encounterId/locations')
  @RequireAllPermissions(...encounterContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listEncounterLocations',
    summary:
      'List the current or historical permanent locations of an assigned encounter',
    success: { kind: 'page', schema: locationView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async locations(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Query({ schema: relatedCarePage }) query: z.output<typeof relatedCarePage>,
  ) {
    return pageResponse(
      request,
      locationView,
      await this.reads.locations(request, path.encounterId, query),
    );
  }

  @Get(':encounterId/care-team')
  @RequireAllPermissions(...encounterContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listEncounterCareTeam',
    summary:
      'List current or historical care assignments for an assigned encounter',
    success: { kind: 'page', schema: careTeamView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async careTeam(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Query({ schema: relatedCarePage }) query: z.output<typeof relatedCarePage>,
  ) {
    return pageResponse(
      request,
      careTeamView,
      await this.reads.careTeam(request, path.encounterId, query),
    );
  }

  @Post(':encounterId/care-team')
  @HttpCode(200)
  @RequireAllPermissions(...careTeamPermissions)
  @DocumentHttpOperation({
    operationId: 'assignEncounterCareTeam',
    summary: 'Assign eligible staff to the encounter',
    success: { kind: 'resource', schema: careTeamChange },
    errors: careCommandErrors,
  })
  async assignCareTeam(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: careTeamBody }) body: z.output<typeof careTeamBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      careTeamChange,
      await this.encounters.setCareTeam(request, path.encounterId, body, true),
    );
  }

  @Post(':encounterId/care-team/end')
  @HttpCode(200)
  @RequireAllPermissions(...careTeamPermissions)
  @DocumentHttpOperation({
    operationId: 'endEncounterCareTeam',
    summary: 'End the selected assignment and preserve its history',
    success: { kind: 'resource', schema: careTeamChange },
    errors: careCommandErrors,
  })
  async endCareTeam(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Body({ schema: careTeamBody }) body: z.output<typeof careTeamBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      careTeamChange,
      await this.encounters.setCareTeam(request, path.encounterId, body, false),
    );
  }
}
