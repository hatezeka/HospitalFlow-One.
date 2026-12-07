# P16.06 — Screen-to-operation inventory

The operation tables are **generated from the pinned INT-01 OpenAPI**, by `/home/claude/tools/docs/ops_tables.py` (method, path, `x-authorization`, Idempotency-Key). The screen column was derived from the call sites in `src/features/appointments` and `src/features/cleaning`. All **62/62** Appointment (26) and Cleaning (36) operations are used by at least one screen, and no screen calls an operation outside this list. The unit test *operation inventory › maps every published Appointment and Cleaning operation exactly once* fails if an operation is added, removed or left unmapped.

Every call goes through `ApiClient.call` with `X-Hospital-Id` from the session, and through `useHospitalApi`, which discards answers from an earlier hospital context. Every command carries a caller-held `Idempotency-Key` (`useIdempotentCommand`).

## Routes (20)

| Route | Screen | Perspective gate (presentation only; the server decides) |
|---|---|---|
| `/appointments` | `AppointmentsHomeScreen` | any appointment perspective |
| `/appointments/book` | `AppointmentBookScreen` | `canBookSelf` |
| `/appointments/mine` | `AppointmentMineScreen` | `self` |
| `/appointments/reception` | `AppointmentReceptionScreen` | `reception` |
| `/appointments/reception/book` | `AppointmentAssistedBookScreen` | `canBookAssisted` |
| `/appointments/doctor` | `AppointmentDoctorVisitsScreen` | `doctor` |
| `/appointments/[appointmentId]?perspective=` | `AppointmentDetailScreen` | the named perspective; unknown → denied without request |
| `/appointments/calendars` | `AppointmentCalendarsScreen` | `canManageOwnCalendar` |
| `/appointments/calendars/[providerId]/[departmentId]` | `AppointmentCalendarScreen` | `canManageOwnCalendar` |
| `/cleaning` | `CleaningHomeScreen` | any cleaning perspective |
| `/cleaning/request?encounterId=` | `CleaningNewRequestScreen` | self, assisted or operational create code |
| `/cleaning/requests?perspective=` | `CleaningRequestsScreen` | `patient` or `originator` |
| `/cleaning/requests/[requestId]` | `CleaningRequestDetailScreen` | same |
| `/cleaning/tasks?perspective=` | `CleaningTasksScreen` | `worker` or `supervisor` |
| `/cleaning/tasks/[taskId]` | `CleaningTaskScreen` | same |
| `/cleaning/inspections` | `CleaningInspectionsScreen` | supervisor context and inspection read |
| `/cleaning/schedules` | `CleaningSchedulesScreen` | supervisor context (`cleaning.schedule.manage`) |
| `/cleaning/schedules/[scheduleId]` | `CleaningScheduleScreen` | same |
| `/cleaning/checklists` | `CleaningChecklistsScreen` | `canChecklistAdministration` (never implied by supervisor context) |
| `/cleaning/checklists/[templateId]` | `CleaningChecklistScreen` | same; publishing additionally needs `canPublishChecklist` |

Entry points into these routes:

- the workspace catalog (`/workspace/appointments`, `/workspace/cleaning` → redirect);
- the patient home "services" list;
- nurse active-encounter rows (assisted cleaning request);
- the hospital metadata, which drives the header (`workspace-header-hospital`).

## Hospital context

| operationId | Method | Path | x-authorization | Used by |
|---|---|---|---|---|
| `getHospitalContextMetadata` | GET | `/hospitals/context/metadata` | boundary `hospital-context` | `SessionController.loadMetadata` → `HospitalZoneGate`, workspace header and account screen |

### Appointment (26)

| # | operationId | Method | Path | x-authorization | Idempotency-Key | Screen(s) |
|---|---|---|---|---|---|---|
| 1 | `searchAppointmentAvailability` | GET | `/api/v1/hospitals/appointments/availability` | ALL(appointment.availability.read) | — | SlotPicker in AppointmentBookScreen, AppointmentAssistedBookScreen, Reschedule (AppointmentDetailScreen) |
| 2 | `listAppointmentBookings` | GET | `/api/v1/hospitals/appointments/bookings` | ANY(appointment.booking.read.self, appointment.booking.read.assigned, appointment.booking.read.reception) | — | BookingList in AppointmentMineScreen, AppointmentReceptionScreen, AppointmentDoctorVisitsScreen |
| 3 | `bookAssistedAppointment` | POST | `/api/v1/hospitals/appointments/bookings/assisted` | ALL(appointment.booking.create.assisted) | required | AppointmentAssistedBookScreen |
| 4 | `bookOwnAppointment` | POST | `/api/v1/hospitals/appointments/bookings/self` | ALL(identity.membership.read.self, appointment.booking.create.self) | required | AppointmentBookScreen |
| 5 | `getAppointmentBooking` | GET | `/api/v1/hospitals/appointments/bookings/{appointmentId}` | ANY(appointment.booking.read.self, appointment.booking.read.assigned, appointment.booking.read.reception) | — | AppointmentDetailScreen |
| 6 | `cancelAppointmentBooking` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/cancel` | ANY(appointment.booking.cancel.self, appointment.booking.cancel.manage) | required | AppointmentDetailScreen (self or reception) |
| 7 | `checkInAppointment` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/check-in` | ALL(appointment.check.in) | required | AppointmentDetailScreen (reception) |
| 8 | `completeAppointmentVisit` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/complete` | ALL(appointment.execute) | required | AppointmentDetailScreen (doctor) |
| 9 | `confirmAppointmentBooking` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/confirm` | ALL(appointment.booking.confirm) | required | AppointmentDetailScreen (reception) |
| 10 | `listAppointmentBookingHistory` | GET | `/api/v1/hospitals/appointments/bookings/{appointmentId}/history` | ANY(appointment.booking.read.self, appointment.booking.read.assigned, appointment.booking.read.reception) | — | AppointmentDetailScreen (history) |
| 11 | `recordAppointmentNoShow` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/no-show` | ALL(appointment.no.show) | required | AppointmentDetailScreen (reception, after endsAt) |
| 12 | `rejectAppointmentBooking` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/reject` | ALL(appointment.booking.confirm) | required | AppointmentDetailScreen (reception) |
| 13 | `rescheduleAppointmentBooking` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/reschedule` | ANY(appointment.booking.reschedule.self, appointment.booking.reschedule.manage) | required | AppointmentDetailScreen (atomic Reschedule) |
| 14 | `startAppointmentVisit` | POST | `/api/v1/hospitals/appointments/bookings/{appointmentId}/start` | ALL(appointment.execute) | required | AppointmentDetailScreen (doctor) |
| 15 | `listOwnAppointmentCalendars` | GET | `/api/v1/hospitals/appointments/calendars` | ALL(encounter.read.assigned, appointment.schedule.manage.self) | — | AppointmentCalendarsScreen |
| 16 | `getAppointmentCalendar` | GET | `/api/v1/hospitals/appointments/calendars/{providerId}/departments/{departmentId}` | ANY(appointment.schedule.manage.self, appointment.schedule.manage) | — | AppointmentCalendarScreen |
| 17 | `listAppointmentExceptions` | GET | `/api/v1/hospitals/appointments/calendars/{providerId}/departments/{departmentId}/exceptions` | ANY(appointment.schedule.manage.self, appointment.schedule.manage) | — | AppointmentCalendarScreen |
| 18 | `createAppointmentException` | POST | `/api/v1/hospitals/appointments/calendars/{providerId}/departments/{departmentId}/exceptions` | ANY(appointment.schedule.manage.self, appointment.schedule.manage) | required | AppointmentCalendarScreen |
| 19 | `retireAppointmentException` | POST | `/api/v1/hospitals/appointments/calendars/{providerId}/departments/{departmentId}/exceptions/{exceptionId}/retire` | ANY(appointment.schedule.manage.self, appointment.schedule.manage) | required | AppointmentCalendarScreen |
| 20 | `listAppointmentSchedules` | GET | `/api/v1/hospitals/appointments/calendars/{providerId}/departments/{departmentId}/schedules` | ANY(appointment.schedule.manage.self, appointment.schedule.manage) | — | AppointmentCalendarScreen |
| 21 | `createAppointmentSchedule` | POST | `/api/v1/hospitals/appointments/calendars/{providerId}/departments/{departmentId}/schedules` | ANY(appointment.schedule.manage.self, appointment.schedule.manage) | required | AppointmentCalendarScreen |
| 22 | `retireAppointmentSchedule` | POST | `/api/v1/hospitals/appointments/calendars/{providerId}/departments/{departmentId}/schedules/{scheduleId}/retire` | ANY(appointment.schedule.manage.self, appointment.schedule.manage) | required | AppointmentCalendarScreen |
| 23 | `listAppointmentDepartments` | GET | `/api/v1/hospitals/appointments/departments` | ALL(appointment.directory.read) | — | DepartmentSelect (book, assisted book, reception) |
| 24 | `listAppointmentDoctors` | GET | `/api/v1/hospitals/appointments/departments/{departmentId}/doctors` | ALL(appointment.directory.read) | — | DoctorSelect (book, assisted book) |
| 25 | `listAppointmentTypes` | GET | `/api/v1/hospitals/appointments/departments/{departmentId}/types` | ALL(appointment.directory.read) | — | TypeSelect (book, assisted book) |
| 26 | `lookupAppointmentPatient` | GET | `/api/v1/hospitals/appointments/reception/departments/{departmentId}/patients` | ALL(appointment.booking.create.assisted) | — | PatientLookup in AppointmentAssistedBookScreen |

### Cleaning (36)

| # | operationId | Method | Path | x-authorization | Idempotency-Key | Screen(s) |
|---|---|---|---|---|---|---|
| 1 | `respondToCleaningAssignment` | POST | `/api/v1/hospitals/cleaning/assignments/{assignmentId}/respond` | ALL(cleaning.task.accept) | required | CleaningTaskScreen (worker accept or decline) |
| 2 | `listCleaningChecklistTemplates` | GET | `/api/v1/hospitals/cleaning/checklists` | ALL(cleaning.checklist.manage) | — | CleaningChecklistsScreen |
| 3 | `createCleaningChecklistTemplate` | POST | `/api/v1/hospitals/cleaning/checklists` | ALL(cleaning.checklist.manage) | required | CleaningChecklistsScreen |
| 4 | `listCleaningChecklistRevisions` | GET | `/api/v1/hospitals/cleaning/checklists/{templateId}/revisions` | ALL(cleaning.checklist.manage) | — | CleaningChecklistScreen |
| 5 | `publishCleaningChecklistRevision` | POST | `/api/v1/hospitals/cleaning/checklists/{templateId}/revisions` | ALL(cleaning.checklist.manage) | required | CleaningChecklistScreen (administrator) |
| 6 | `listCleaningCategories` | GET | `/api/v1/hospitals/cleaning/departments/{departmentId}/categories` | ALL(cleaning.request.create.operational) | — | CleaningNewRequestScreen, CleaningSchedulesScreen |
| 7 | `listPendingCleaningInspections` | GET | `/api/v1/hospitals/cleaning/departments/{departmentId}/inspections` | ALL(cleaning.task.read.department, cleaning.task.verify) | — | CleaningInspectionsScreen |
| 8 | `listCleaningLocations` | GET | `/api/v1/hospitals/cleaning/departments/{departmentId}/locations` | ALL(cleaning.request.create.operational) | — | CleaningNewRequestScreen (operational), CleaningSchedulesScreen |
| 9 | `listCleaningSchedules` | GET | `/api/v1/hospitals/cleaning/departments/{departmentId}/schedules` | ALL(cleaning.schedule.manage) | — | CleaningSchedulesScreen |
| 10 | `listCleaningTasks` | GET | `/api/v1/hospitals/cleaning/departments/{departmentId}/tasks` | ANY(cleaning.task.read.assigned, cleaning.task.read.department) | — | CleaningTasksScreen (worker or supervisor) |
| 11 | `listEligibleCleaningWorkers` | GET | `/api/v1/hospitals/cleaning/departments/{departmentId}/workers` | ALL(cleaning.task.assign) | — | CleaningTaskScreen (supervisor assign) |
| 12 | `listCleaningRequests` | GET | `/api/v1/hospitals/cleaning/requests` | ALL(cleaning.request.read.self) | — | CleaningRequestsScreen (patient or originator) |
| 13 | `createNurseAssistedCleaningRequest` | POST | `/api/v1/hospitals/cleaning/requests/assisted` | ALL(cleaning.request.create.assisted, encounter.read.assigned) | required | CleaningNewRequestScreen (from a nurse encounter row) |
| 14 | `createOperationalCleaningRequest` | POST | `/api/v1/hospitals/cleaning/requests/operational` | ALL(cleaning.request.create.operational) | required | CleaningNewRequestScreen (operational) |
| 15 | `createOwnCleaningRequest` | POST | `/api/v1/hospitals/cleaning/requests/self` | ALL(cleaning.request.create.self) | required | CleaningNewRequestScreen (patient) |
| 16 | `getCleaningRequest` | GET | `/api/v1/hospitals/cleaning/requests/{requestId}` | ALL(cleaning.request.read.self) | — | CleaningRequestDetailScreen |
| 17 | `finishCleaningRequest` | POST | `/api/v1/hospitals/cleaning/requests/{requestId}/finish` | ALL(cleaning.task.assign) | required | CleaningTaskScreen (supervisor close or cancel) |
| 18 | `listCleaningRequestHistory` | GET | `/api/v1/hospitals/cleaning/requests/{requestId}/history` | ALL(cleaning.audit.read) | — | CleaningRequestDetailScreen (RequestHistory) |
| 19 | `createCleaningSchedule` | POST | `/api/v1/hospitals/cleaning/schedules` | ALL(cleaning.schedule.manage) | required | CleaningSchedulesScreen |
| 20 | `getCleaningSchedule` | GET | `/api/v1/hospitals/cleaning/schedules/{scheduleId}` | ALL(cleaning.schedule.manage) | — | CleaningScheduleScreen |
| 21 | `reviseCleaningSchedule` | POST | `/api/v1/hospitals/cleaning/schedules/{scheduleId}` | ALL(cleaning.schedule.manage) | required | CleaningScheduleScreen |
| 22 | `listCleaningOccurrences` | GET | `/api/v1/hospitals/cleaning/schedules/{scheduleId}/occurrences` | ALL(cleaning.schedule.manage) | — | CleaningScheduleScreen |
| 23 | `generateCleaningOccurrence` | POST | `/api/v1/hospitals/cleaning/schedules/{scheduleId}/occurrences` | ALL(cleaning.schedule.manage) | required | CleaningScheduleScreen (manual) |
| 24 | `listCleaningScheduleRevisions` | GET | `/api/v1/hospitals/cleaning/schedules/{scheduleId}/revisions` | ALL(cleaning.schedule.manage) | — | CleaningScheduleScreen |
| 25 | `listOwnCleaningSupervisorDepartments` | GET | `/api/v1/hospitals/cleaning/supervisors/me/departments` | ALL(cleaning.schedule.manage) | — | CleaningDepartmentPicker (useSupervisorDepartments): tasks, inspections, schedules |
| 26 | `getCleaningTask` | GET | `/api/v1/hospitals/cleaning/tasks/{taskId}` | ANY(cleaning.task.read.assigned, cleaning.task.read.department) | — | CleaningTaskScreen |
| 27 | `listCleaningAssignments` | GET | `/api/v1/hospitals/cleaning/tasks/{taskId}/assignments` | ANY(cleaning.task.read.assigned, cleaning.task.read.department) | — | CleaningTaskScreen |
| 28 | `assignCleaningWorker` | POST | `/api/v1/hospitals/cleaning/tasks/{taskId}/assignments` | ALL(cleaning.task.assign) | required | CleaningTaskScreen (supervisor) |
| 29 | `listCleaningAttempts` | GET | `/api/v1/hospitals/cleaning/tasks/{taskId}/attempts` | ANY(cleaning.task.read.assigned, cleaning.task.read.department) | — | CleaningTaskScreen (attempts) |
| 30 | `recordCleaningChecklistItem` | POST | `/api/v1/hospitals/cleaning/tasks/{taskId}/attempts/{attemptId}/items/{itemId}` | ALL(cleaning.checklist.record) | required | CleaningTaskScreen (worker checklist) |
| 31 | `getCleaningTaskChecklist` | GET | `/api/v1/hospitals/cleaning/tasks/{taskId}/checklist` | ANY(cleaning.task.read.assigned, cleaning.task.read.department) | — | CleaningTaskScreen |
| 32 | `decideCleaningInspection` | POST | `/api/v1/hospitals/cleaning/tasks/{taskId}/inspection` | ALL(cleaning.task.verify) | required | CleaningTaskScreen (supervisor approve or reject) |
| 33 | `changeCleaningPriority` | POST | `/api/v1/hospitals/cleaning/tasks/{taskId}/priority` | ALL(cleaning.priority.manage, workflow.request.priority.manage, workflow.task.priority.manage) | required | CleaningTaskScreen (only with ALL three codes) |
| 34 | `startCleaningTask` | POST | `/api/v1/hospitals/cleaning/tasks/{taskId}/start` | ALL(cleaning.task.execute) | required | CleaningTaskScreen (worker) |
| 35 | `submitCleaningForInspection` | POST | `/api/v1/hospitals/cleaning/tasks/{taskId}/submit` | ALL(cleaning.task.completion.submit) | required | CleaningTaskScreen (worker) |
| 36 | `listOwnCleaningWorkerContext` | GET | `/api/v1/hospitals/cleaning/workers/me` | ALL(cleaning.task.read.assigned) | — | useWorkerContext: CleaningHomeScreen, CleaningTasksScreen (worker) |
