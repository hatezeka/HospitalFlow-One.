import {
  Body,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { patientContextPermissions } from '../contextual-access/care-context.service.js';
import {
  assistanceBody,
  assistanceErrors,
  contactCommandErrors,
  emptyQuery,
  encounterPath,
  ownCareTeamPage,
  ownCareTeamView,
  ownContactPermissions,
  ownContactView,
  ownEncounterHistoryPage,
  ownEncounterHistoryPermissions,
  ownEncounterHistoryView,
  ownEncounterPage,
  ownEncounterView,
  ownLocationView,
  ownPatientView,
  ownRequestCreatePermissions,
  ownRequestPage,
  ownRequestProgressView,
  ownRequestReadPermissions,
  ownRequestView,
  patientsPath,
  serviceRequestPath,
  updateOwnContactBody,
} from './patient-contracts.js';
import { PatientReadsService } from './patient-reads.service.js';
import { PatientService } from './patient.service.js';

@HospitalApiController('patients/me')
export class PatientSelfController {
  constructor(
    @Inject(PatientReadsService) private readonly reads: PatientReadsService,
    @Inject(PatientService) private readonly patients: PatientService,
  ) {}

  @Get()
  @RequireAllPermissions(...patientContextPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnPatientProfile',
    summary: 'Read the patient profile linked to the current identity',
    success: { kind: 'resource', schema: ownPatientView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async profile(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      ownPatientView,
      await this.reads.ownProfile(request),
    );
  }

  @Get('contact')
  @RequireAllPermissions(...ownContactPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnPatientContact',
    summary: 'Read the linked patient’s own contact information',
    description: 'Patient-provided values are unverified. Missing contact information is returned as null with version zero.',
    success: { kind: 'resource', schema: ownContactView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async contact(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(request, ownContactView, await this.reads.ownContact(request));
  }

  @Patch('contact')
  @RequireAllPermissions(...ownContactPermissions)
  @DocumentHttpOperation({
    operationId: 'updateOwnPatientContact',
    summary: 'Update the linked patient’s own contact information',
    description: 'Applies a version-checked change to telephone and/or contact email. Does not update authentication or verified identity.',
    success: { kind: 'resource', schema: ownContactView },
    errors: contactCommandErrors,
  })
  async updateContact(
    @Req() request: Request,
    @Body({ schema: updateOwnContactBody }) body: z.output<typeof updateOwnContactBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(request, ownContactView, await this.patients.updateOwnContact(request, body));
  }

  @Get('encounters/history')
  @RequireAllPermissions(...ownEncounterHistoryPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnPatientEncounterHistory',
    summary: 'List the linked patient’s own administrative encounter history',
    description: 'Includes registered, active, completed and cancelled encounters. Filter by status or use the next cursor under the same active account link.',
    success: { kind: 'page', schema: ownEncounterHistoryView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async encounterHistory(
    @Req() request: Request,
    @Query({ schema: ownEncounterHistoryPage }) query: z.output<typeof ownEncounterHistoryPage>,
  ) {
    return pageResponse(request, ownEncounterHistoryView, await this.reads.ownEncounterHistory(request, query));
  }

  @Get('encounters')
  @RequireAllPermissions(...patientContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnPatientEncounters',
    summary: 'List the linked patient’s registered and active encounters',
    description:
      'Returns administrative encounter metadata. Filter by ACTIVE for current encounters.',
    success: {
      kind: 'page',
      schema: ownEncounterView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async encounters(
    @Req() request: Request,
    @Query({ schema: ownEncounterPage })
    query: z.output<typeof ownEncounterPage>,
  ) {
    return pageResponse(
      request,
      ownEncounterView,
      await this.reads.ownEncounters(request, query),
    );
  }

  @Get('encounters/:encounterId/location')
  @RequireAllPermissions(...patientContextPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnPatientEncounterLocation',
    summary:
      'Read the current administrative room and bed allocation of an eligible encounter',
    success: { kind: 'resource', schema: ownLocationView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async location(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      ownLocationView,
      await this.reads.ownEncounterLocation(request, path.encounterId),
    );
  }

  @Get('encounters/:encounterId/care-team')
  @RequireAllPermissions(...patientContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnPatientEncounterCareTeam',
    summary: 'List active Care responsibilities for an eligible encounter',
    success: { kind: 'page', schema: ownCareTeamView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async careTeam(
    @Req() request: Request,
    @Param({ schema: encounterPath }) path: z.output<typeof encounterPath>,
    @Query({ schema: ownCareTeamPage }) query: z.output<typeof ownCareTeamPage>,
  ) {
    return pageResponse(
      request,
      ownCareTeamView,
      await this.reads.ownCareTeam(request, path.encounterId, query),
    );
  }

  @Post('requests')
  @RequireAllPermissions(...ownRequestCreatePermissions)
  @DocumentHttpOperation({
    operationId: 'createOwnPatientAssistance',
    summary:
      'Request assistance for an eligible encounter belonging to the linked patient',
    description:
      'The PATIENT_ASSISTANCE category and patient identity are set by the server.',
    success: { kind: 'created', schema: serviceRequestPath },
    idempotencyKey: true,
    errors: assistanceErrors,
  })
  async createAssistance(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body({ schema: assistanceBody }) body: z.output<typeof assistanceBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const created = successResponse(
      request,
      serviceRequestPath,
      await this.patients.requestAssistance(
        request,
        body.encounterId,
        requireIdempotencyKey(request),
        body.description,
      ),
    );
    response.location(patientsPath + '/me/requests/' + created.data.requestId);
    return created;
  }

  @Get('requests')
  @RequireAllPermissions(...ownRequestReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnPatientRequests',
    summary:
      'List requests started by the current membership for its linked patient',
    success: { kind: 'page', schema: ownRequestView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async requests(
    @Req() request: Request,
    @Query({ schema: ownRequestPage }) query: z.output<typeof ownRequestPage>,
  ) {
    return pageResponse(
      request,
      ownRequestView,
      await this.reads.ownRequests(request, query),
    );
  }

  @Get('requests/:requestId/progress')
  @RequireAllPermissions(...ownRequestReadPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnPatientAssistanceProgress',
    summary:
      'Read the submitted description and operational progress of an owned Patient Assistance request',
    success: { kind: 'resource', schema: ownRequestProgressView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async requestProgress(
    @Req() request: Request,
    @Param({ schema: serviceRequestPath })
    path: z.output<typeof serviceRequestPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      ownRequestProgressView,
      await this.reads.ownRequestProgress(request, path.requestId),
    );
  }

  @Get('requests/:requestId')
  @RequireAllPermissions(...ownRequestReadPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnPatientRequest',
    summary:
      'Read the current state of a request started by the current membership for its linked patient',
    success: { kind: 'resource', schema: ownRequestView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async readRequest(
    @Req() request: Request,
    @Param({ schema: serviceRequestPath })
    path: z.output<typeof serviceRequestPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      ownRequestView,
      await this.reads.ownRequest(request, path.requestId),
    );
  }
}
