import { Inject, Param, Query, Req, Get } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { HospitalApiController } from '../../http/api-routes.js';
import { DocumentHttpOperation } from '../../http/openapi-operation.js';
import { MAX_PAGE_LIMIT } from '../../http/pagination.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../authorization/permission-requirements.js';
import {
  appointmentDepartment,
  appointmentDepartmentView,
  appointmentEventView,
  appointmentHistoryPage,
  appointmentId,
  appointmentPage,
  appointmentReadErrors,
  appointmentSlotView,
  appointmentTypeView,
  assistedBookingPermissions,
  availabilityPage,
  availabilityPermissions,
  bookingPage,
  bookingScope,
  bookingView,
  calendarPermissions,
  calendarView,
  directoryPermissions,
  doctorDirectoryPage,
  emptyAppointmentQuery,
  exceptionView,
  ownCalendarPermissions,
  providerCalendar,
  providerDirectoryView,
  readBookingPermissions,
  receptionPatientView,
  receptionSearch,
  scheduleView,
} from './appointment-contracts.js';
import { AppointmentReadsService } from './appointment-reads.service.js';

@HospitalApiController('appointments')
export class AppointmentReadsController {
  constructor(
    @Inject(AppointmentReadsService)
    private readonly reads: AppointmentReadsService,
  ) {}

  @Get('departments')
  @RequireAllPermissions(...directoryPermissions)
  @DocumentHttpOperation({
    operationId: 'listAppointmentDepartments',
    summary: 'List departments visible to the appointment caller',
    success: {
      kind: 'page',
      schema: appointmentDepartmentView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: appointmentReadErrors,
  })
  async departments(
    @Req() request: Request,
    @Query({ schema: appointmentPage }) query: z.output<typeof appointmentPage>,
  ) {
    const result = await this.reads.departments(request, query);
    return pageResponse(request, appointmentDepartmentView, result);
  }

  @Get('departments/:departmentId/doctors')
  @RequireAllPermissions(...directoryPermissions)
  @DocumentHttpOperation({
    operationId: 'listAppointmentDoctors',
    summary: 'List eligible doctors and their public specializations',
    success: {
      kind: 'page',
      schema: providerDirectoryView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: appointmentReadErrors,
  })
  async doctors(
    @Req() request: Request,
    @Param({ schema: appointmentDepartment })
    path: z.output<typeof appointmentDepartment>,
    @Query({ schema: doctorDirectoryPage })
    query: z.output<typeof doctorDirectoryPage>,
  ) {
    const result = await this.reads.doctors(request, path.departmentId, query);
    return pageResponse(request, providerDirectoryView, result);
  }

  @Get('departments/:departmentId/types')
  @RequireAllPermissions(...directoryPermissions)
  @DocumentHttpOperation({
    operationId: 'listAppointmentTypes',
    summary: "List the department's active appointment types",
    success: {
      kind: 'page',
      schema: appointmentTypeView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: appointmentReadErrors,
  })
  async types(
    @Req() request: Request,
    @Param({ schema: appointmentDepartment })
    path: z.output<typeof appointmentDepartment>,
    @Query({ schema: appointmentPage }) query: z.output<typeof appointmentPage>,
  ) {
    const result = await this.reads.types(request, path.departmentId, query);
    return pageResponse(request, appointmentTypeView, result);
  }

  @Get('availability')
  @RequireAllPermissions(...availabilityPermissions)
  @DocumentHttpOperation({
    operationId: 'searchAppointmentAvailability',
    summary: 'Search available slots using the hospital calendar',
    description:
      'The result is a read of the current calendar. Booking rechecks the interval in PostgreSQL.',
    success: {
      kind: 'page',
      schema: appointmentSlotView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: appointmentReadErrors,
  })
  async availability(
    @Req() request: Request,
    @Query({ schema: availabilityPage })
    query: z.output<typeof availabilityPage>,
  ) {
    const result = await this.reads.availability(request, query);
    return pageResponse(request, appointmentSlotView, result);
  }

  @Get('calendars')
  @RequireAllPermissions(...ownCalendarPermissions)
  @DocumentHttpOperation({
    operationId: 'listOwnAppointmentCalendars',
    summary: "List the doctor's department calendars and current revision",
    success: { kind: 'page', schema: calendarView, maximum: MAX_PAGE_LIMIT },
    errors: appointmentReadErrors,
  })
  async ownCalendars(
    @Req() request: Request,
    @Query({ schema: appointmentPage }) query: z.output<typeof appointmentPage>,
  ) {
    const result = await this.reads.ownCalendars(request, query);
    return pageResponse(request, calendarView, result);
  }

  @Get('calendars/:providerId/departments/:departmentId')
  @RequireAnyPermission(...calendarPermissions)
  @DocumentHttpOperation({
    operationId: 'getAppointmentCalendar',
    summary: 'Read the authorized department calendar and current revision',
    success: { kind: 'resource', schema: calendarView },
    errors: appointmentReadErrors,
  })
  async calendar(
    @Req() request: Request,
    @Param({ schema: providerCalendar })
    path: z.output<typeof providerCalendar>,
    @Query({ schema: emptyAppointmentQuery })
    _query: z.output<typeof emptyAppointmentQuery>,
  ) {
    const result = await this.reads.calendar(request, path);
    return successResponse(request, calendarView, result);
  }

  @Get('calendars/:providerId/departments/:departmentId/schedules')
  @RequireAnyPermission(...calendarPermissions)
  @DocumentHttpOperation({
    operationId: 'listAppointmentSchedules',
    summary: 'List authorized calendar rules including retired rules',
    success: { kind: 'page', schema: scheduleView, maximum: MAX_PAGE_LIMIT },
    errors: appointmentReadErrors,
  })
  async schedules(
    @Req() request: Request,
    @Param({ schema: providerCalendar })
    path: z.output<typeof providerCalendar>,
    @Query({ schema: appointmentPage }) query: z.output<typeof appointmentPage>,
  ) {
    const result = await this.reads.schedules(request, path, query);
    return pageResponse(request, scheduleView, result);
  }

  @Get('calendars/:providerId/departments/:departmentId/exceptions')
  @RequireAnyPermission(...calendarPermissions)
  @DocumentHttpOperation({
    operationId: 'listAppointmentExceptions',
    summary: 'List authorized calendar exceptions',
    success: { kind: 'page', schema: exceptionView, maximum: MAX_PAGE_LIMIT },
    errors: appointmentReadErrors,
  })
  async exceptions(
    @Req() request: Request,
    @Param({ schema: providerCalendar })
    path: z.output<typeof providerCalendar>,
    @Query({ schema: appointmentPage }) query: z.output<typeof appointmentPage>,
  ) {
    const result = await this.reads.exceptions(request, path, query);
    return pageResponse(request, exceptionView, result);
  }

  @Get('reception/departments/:departmentId/patients')
  @RequireAllPermissions(...assistedBookingPermissions)
  @DocumentHttpOperation({
    operationId: 'lookupAppointmentPatient',
    summary: 'Find an active patient by exact record code for assisted booking',
    success: { kind: 'resource', schema: receptionPatientView },
    errors: appointmentReadErrors,
  })
  async receptionPatient(
    @Req() request: Request,
    @Param({ schema: appointmentDepartment })
    path: z.output<typeof appointmentDepartment>,
    @Query({ schema: receptionSearch }) query: z.output<typeof receptionSearch>,
  ) {
    const result = await this.reads.receptionPatient(
      request,
      path.departmentId,
      query.recordCode,
    );
    return successResponse(request, receptionPatientView, result);
  }

  @Get('bookings')
  @RequireAnyPermission(...readBookingPermissions)
  @DocumentHttpOperation({
    operationId: 'listAppointmentBookings',
    summary: 'List appointments in the selected authorized perspective',
    description:
      'The selected patient, doctor or reception perspective is reauthorized on each page.',
    success: { kind: 'page', schema: bookingView, maximum: MAX_PAGE_LIMIT },
    errors: appointmentReadErrors,
  })
  async bookings(
    @Req() request: Request,
    @Query({ schema: bookingPage }) query: z.output<typeof bookingPage>,
  ) {
    const result = await this.reads.bookings(request, query);
    return pageResponse(request, bookingView, result);
  }

  @Get('bookings/:appointmentId')
  @RequireAnyPermission(...readBookingPermissions)
  @DocumentHttpOperation({
    operationId: 'getAppointmentBooking',
    summary: 'Read an appointment in the selected authorized perspective',
    success: { kind: 'resource', schema: bookingView },
    errors: appointmentReadErrors,
  })
  async booking(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Query({ schema: bookingScope }) query: z.output<typeof bookingScope>,
  ) {
    const result = await this.reads.booking(request, path.appointmentId, query);
    return successResponse(request, bookingView, result);
  }

  @Get('bookings/:appointmentId/history')
  @RequireAnyPermission(...readBookingPermissions)
  @DocumentHttpOperation({
    operationId: 'listAppointmentBookingHistory',
    summary: 'List projected booking events for an authorized appointment',
    success: {
      kind: 'page',
      schema: appointmentEventView,
      maximum: MAX_PAGE_LIMIT,
    },
    errors: appointmentReadErrors,
  })
  async history(
    @Req() request: Request,
    @Param({ schema: appointmentId }) path: z.output<typeof appointmentId>,
    @Query({ schema: appointmentHistoryPage })
    query: z.output<typeof appointmentHistoryPage>,
  ) {
    const result = await this.reads.history(request, path.appointmentId, query);
    return pageResponse(request, appointmentEventView, result);
  }
}
