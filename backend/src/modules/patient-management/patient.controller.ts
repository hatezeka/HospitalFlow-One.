import {
  Body,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { EncounterService } from './encounter.service.js';
import {
  careCommandErrors,
  emptyQuery,
  encounterPage,
  encountersPath,
  encounterView,
  newEncounterBody,
  newPatientBody,
  patientIdentity,
  patientPage,
  patientPath,
  patientsPath,
  patientView,
  registeredEncounter,
  registerEncounterPermissions,
  registerPatientPermissions,
  staffPatientReadPermissions,
} from './patient-contracts.js';
import { PatientReadsService } from './patient-reads.service.js';
import { PatientService } from './patient.service.js';

@HospitalApiController('patients')
export class PatientController {
  constructor(
    @Inject(PatientReadsService) private readonly reads: PatientReadsService,
    @Inject(PatientService) private readonly patients: PatientService,
    @Inject(EncounterService) private readonly encounters: EncounterService,
  ) {}

  @Post()
  @RequireAllPermissions(...registerPatientPermissions)
  @DocumentHttpOperation({
    operationId: 'registerPatient',
    summary: 'Register a temporary patient in the selected hospital',
    description:
      'Registration uses the hospital record code and does not verify or link an account.',
    success: { kind: 'created', schema: patientIdentity },
    errors: careCommandErrors,
  })
  async register(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body({ schema: newPatientBody }) body: z.output<typeof newPatientBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const created = successResponse(
      request,
      patientIdentity,
      await this.patients.register(request, body.recordCode),
    );
    response.location(patientsPath + '/' + created.data.patientId);
    return created;
  }

  @Get()
  @RequireAllPermissions(...staffPatientReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listAssignedPatients',
    summary: 'Search patients in the current professional care context',
    success: { kind: 'page', schema: patientView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID'],
  })
  async list(
    @Req() request: Request,
    @Query({ schema: patientPage }) query: z.output<typeof patientPage>,
  ) {
    return pageResponse(
      request,
      patientView,
      await this.reads.patients(request, query),
    );
  }

  @Get(':patientId')
  @RequireAllPermissions(...staffPatientReadPermissions)
  @DocumentHttpOperation({
    operationId: 'readAssignedPatient',
    summary: 'Read one patient in the current professional care context',
    success: { kind: 'resource', schema: patientView },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async read(
    @Req() request: Request,
    @Param({ schema: patientPath }) path: z.output<typeof patientPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      patientView,
      await this.reads.patient(request, path.patientId),
    );
  }

  @Post(':patientId/encounters')
  @RequireAllPermissions(...registerEncounterPermissions)
  @DocumentHttpOperation({
    operationId: 'registerPatientEncounter',
    summary:
      'Register an encounter for an active patient in the selected hospital',
    success: { kind: 'created', schema: registeredEncounter },
    errors: careCommandErrors,
  })
  async registerEncounter(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: patientPath }) path: z.output<typeof patientPath>,
    @Body({ schema: newEncounterBody }) body: z.output<typeof newEncounterBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const created = successResponse(
      request,
      registeredEncounter,
      await this.encounters.register(request, path.patientId, body),
    );
    response.location(encountersPath + '/' + created.data.encounterId);
    return created;
  }

  @Get(':patientId/encounters')
  @RequireAllPermissions(...staffPatientReadPermissions)
  @DocumentHttpOperation({
    operationId: 'listAssignedPatientEncounters',
    summary:
      'List registered and active encounters visible within the patient’s current care context',
    description:
      'Use status=ACTIVE to return all currently visible active encounters.',
    success: { kind: 'page', schema: encounterView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async listEncounters(
    @Req() request: Request,
    @Param({ schema: patientPath }) path: z.output<typeof patientPath>,
    @Query({ schema: encounterPage }) query: z.output<typeof encounterPage>,
  ) {
    return pageResponse(
      request,
      encounterView,
      await this.reads.encounters(request, path.patientId, query),
    );
  }
}
