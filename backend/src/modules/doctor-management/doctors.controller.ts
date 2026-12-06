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
import {
  departmentAssignment,
  doctorContextPermissions,
  doctorHistoryPermissions,
  doctorInboxPermissions,
  doctorPage,
  doctorPatientPermissions,
  doctorProfile,
  doctorResponseHistory,
  doctorReview,
  doctorReviewAssignment,
  reviewIdentity,
  specializationAssignment,
} from './doctor-contracts.js';
import { DoctorReadsService } from './doctor-reads.service.js';

const pageErrors = ['CURSOR_INVALID', 'RESOURCE_NOT_FOUND'] as const;

@HospitalApiController('doctors')
export class DoctorsController {
  constructor(
    @Inject(DoctorReadsService) private readonly reads: DoctorReadsService,
  ) {}

  @Get('me')
  @RequireAllPermissions(...doctorContextPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnDoctorContext',
    summary: 'Read the caller’s active doctor profile',
    success: { kind: 'resource', schema: doctorProfile },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async profile(
    @Req() request: Request,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      doctorProfile,
      await this.reads.profile(request),
    );
  }

  @Get('me/departments')
  @RequireAllPermissions(...doctorContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnDoctorDepartmentAssignments',
    summary: 'List the caller’s active doctor department assignments',
    success: {
      kind: 'page',
      schema: departmentAssignment,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: pageErrors,
  })
  async departments(
    @Req() request: Request,
    @Query({ schema: doctorPage }) query: z.output<typeof doctorPage>,
  ) {
    return pageResponse(
      request,
      departmentAssignment,
      await this.reads.departments(request, query),
    );
  }

  @Get('me/specializations')
  @RequireAllPermissions(...doctorContextPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnDoctorSpecializations',
    summary: 'List the caller’s active professional specialization assignments',
    success: {
      kind: 'page',
      schema: specializationAssignment,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: pageErrors,
  })
  async specializations(
    @Req() request: Request,
    @Query({ schema: doctorPage }) query: z.output<typeof doctorPage>,
  ) {
    return pageResponse(
      request,
      specializationAssignment,
      await this.reads.specializations(request, query),
    );
  }

  @Get('patients')
  @RequireAllPermissions(...doctorPatientPermissions)
  @DocumentHttpOperation({
    operationId: 'listDoctorAssignedPatients',
    summary: 'List patients on the caller’s current physician Care team',
    success: { kind: 'page', schema: patientView, maximum: MAX_PAGE_LIMIT },
    errors: pageErrors,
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
  @RequireAllPermissions(...doctorPatientPermissions)
  @DocumentHttpOperation({
    operationId: 'listDoctorAssignedPatientEncounters',
    summary:
      'List the patient’s open encounters assigned to the caller as physician',
    success: { kind: 'page', schema: encounterView, maximum: MAX_PAGE_LIMIT },
    errors: pageErrors,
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

  @Get('reviews')
  @RequireAllPermissions(...doctorInboxPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnDoctorReviewInbox',
    summary:
      'List offered and accepted doctor review assignments in the current Care context',
    success: {
      kind: 'page',
      schema: doctorReviewAssignment,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: pageErrors,
  })
  async inbox(
    @Req() request: Request,
    @Query({ schema: doctorPage }) query: z.output<typeof doctorPage>,
  ) {
    return pageResponse(
      request,
      doctorReviewAssignment,
      await this.reads.assignments(request, query, false),
    );
  }

  @Get('reviews/history')
  @RequireAllPermissions(...doctorHistoryPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnDoctorReviewHistory',
    summary:
      'List personally finished review assignments while the physician Care relationship is active',
    success: {
      kind: 'page',
      schema: doctorReviewAssignment,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: pageErrors,
  })
  async history(
    @Req() request: Request,
    @Query({ schema: doctorPage }) query: z.output<typeof doctorPage>,
  ) {
    return pageResponse(
      request,
      doctorReviewAssignment,
      await this.reads.assignments(request, query, true),
    );
  }

  @Get('reviews/:reviewId')
  @RequireAllPermissions(...doctorHistoryPermissions)
  @DocumentHttpOperation({
    operationId: 'readOwnDoctorReview',
    summary:
      'Read the assigned review, effective response, nurse acknowledgment and follow-up',
    success: { kind: 'resource', schema: doctorReview },
    errors: ['RESOURCE_NOT_FOUND'],
  })
  async review(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    return successResponse(
      request,
      doctorReview,
      await this.reads.review(request, path.reviewId),
    );
  }

  @Get('reviews/:reviewId/responses')
  @RequireAllPermissions(...doctorHistoryPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnDoctorReviewResponses',
    summary:
      'Read immutable response versions for an accepted or finished doctor review',
    success: {
      kind: 'page',
      schema: doctorResponseHistory,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: pageErrors,
  })
  async responses(
    @Req() request: Request,
    @Param({ schema: reviewIdentity }) path: z.output<typeof reviewIdentity>,
    @Query({ schema: doctorPage }) query: z.output<typeof doctorPage>,
  ) {
    return pageResponse(
      request,
      doctorResponseHistory,
      await this.reads.responses(request, path.reviewId, query),
    );
  }
}
