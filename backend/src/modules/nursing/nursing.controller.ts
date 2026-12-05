import { Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import {
  emptyQuery,
  encounterPage,
  encounterView,
  patientPage,
  patientPath,
  patientView,
} from '../patient-management/patient-contracts.js';
import { requestPath } from '../workflow/workflow-contracts.js';
import {
  assignedAssistance,
  departmentAssignment,
  departmentPage,
  nursingAssignment,
  nursingAssignmentPermissions,
  nursingAssignmentsPage,
  nursingContextPermissions,
  nursingPatientPermissions,
  nursingProfile,
} from './nursing-contracts.js';
import { NursingReadsService } from './nursing-reads.service.js';

@HospitalApiController('nursing')
export class NursingController {
  constructor(
    @Inject(NursingReadsService) private readonly reads: NursingReadsService,
  ) {}

  @Get('me')
  @RequireAllPermissions(...nursingContextPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnNursingContext',
    summary: 'Read the caller’s active professional nursing context',
    success: { kind: 'resource', schema: nursingProfile },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async profile(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      nursingProfile,
      await this.reads.profile(request),
    );
  }

  @Get('me/departments')
  @RequireAllPermissions(...nursingContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnNursingDepartmentAssignments',
    summary: 'List the caller’s active nursing department relationships',
    success: {
      kind: 'page',
      schema: departmentAssignment,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async departments(
    @Req() request: Request,
    @Query({ schema: departmentPage }) query: z.output<typeof departmentPage>,
  ) {
    return pageResponse(
      request,
      departmentAssignment,
      await this.reads.departments(request, query),
    );
  }

  @Get('patients')
  @RequireAllPermissions(...nursingPatientPermissions)
  @DocumentHttpOperation({
    operationId: 'listNursingAssignedPatients',
    summary: 'List patients on the caller’s current nursing Care team',
    success: { kind: 'page', schema: patientView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async patients(
    @Req() request: Request,
    @Query({ schema: patientPage }) query: z.output<typeof patientPage>,
  ) {
    return pageResponse(
      request,
      patientView,
      await this.reads.patients(request, query),
    );
  }

  @Get('patients/:patientId/encounters')
  @RequireAllPermissions(...nursingPatientPermissions)
  @DocumentHttpOperation({
    operationId: 'listNursingAssignedEncounters',
    summary:
      'List a patient’s open encounters with a current assignment to the caller as nurse',
    success: { kind: 'page', schema: encounterView, maximum: MAX_PAGE_LIMIT },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async encounters(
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

  @Get('assignments')
  @RequireAllPermissions(...nursingAssignmentPermissions)
  @DocumentHttpOperation({
    operationId: 'listNursingAssistanceAssignments',
    summary:
      'List own patient-assistance responsibilities or authorized assignment history',
    description:
      'Current scope includes offered and accepted assignments. History includes finished and personally rejected assignments while the nursing Care relationship is current.',
    success: {
      kind: 'page',
      schema: nursingAssignment,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'],
  })
  async assignments(
    @Req() request: Request,
    @Query({ schema: nursingAssignmentsPage })
    query: z.output<typeof nursingAssignmentsPage>,
  ) {
    return pageResponse(
      request,
      nursingAssignment,
      await this.reads.assignments(request, query),
    );
  }

  @Get('requests/:requestId/assistance')
  @RequireAllPermissions(...nursingAssignmentPermissions)
  @DocumentHttpOperation({
    operationId: 'readNursingAssignedPatientAssistance',
    summary:
      'Read the protected description for a currently assigned patient assistance request',
    success: { kind: 'resource', schema: assignedAssistance },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async assistance(
    @Req() request: Request,
    @Param({ schema: requestPath }) path: z.output<typeof requestPath>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      assignedAssistance,
      await this.reads.assistance(request, path.requestId),
    );
  }
}
