# HOSPITALFLOW ONE

**Doctor & Nurse Management System**

- **Project:** HospitalFlow One
- **Modules:** Nursing Management & Doctor Management
- **Architecture:** Mobile First – One Click
- **Document:** Functional and Technical Specification

---

## 1. PROJECT OVERVIEW

The Doctor and Nurse Management System represents the central clinical coordination component of HospitalFlow One.

The objective is to establish a unified digital environment where doctors and nurses can coordinate patient assistance, manage operational responsibilities, organize appointments, communicate securely, monitor requests, and collaborate with other hospital departments.

The system must eliminate disconnected workflows and unnecessary administrative processes.

Every authorized activity must be persistent, traceable, secure, and connected to the relevant patient and hospital context.

The application supports healthcare professionals without replacing their clinical judgment.

## 2. CORE OBJECTIVES

- Improve doctor–nurse collaboration.
- Simplify patient assistance.
- Digitize nursing responsibilities.
- Organize doctor responsibilities.
- Manage appointments and availability.
- Coordinate patient care activities.
- Enable real-time communication.
- Manage patient requests.
- Coordinate hospital departments.
- Reduce operational delays.
- Prevent duplicated responsibilities.
- Protect sensitive patient information.
- Maintain complete activity history.
- Provide measurable operational analytics.
- Support multiple hospitals and departments.

## 3. SYSTEM ACTORS

**Doctor** — Responsible for authorized medical reviews, consultations, appointments, patient coordination, clinical responses and referrals.

**Nurse** — Responsible for patient assistance, nursing tasks, operational coordination, request management and authorized escalation.

**Head Nurse** — Responsible for nursing team coordination, task assignment, workload monitoring and authorized supervision.

**Department Coordinator** — Responsible for authorized department-level operational coordination.

**Patient** — Creates service requests, manages appointments and monitors authorized information.

**Hospital Administrator** — Manages organizational configuration, staff memberships and approved permissions.

Administrative privileges must not automatically provide access to confidential clinical information.

## 4. MODULE 03 — NURSING MANAGEMENT

### 4.1 Nursing Dashboard

Create a personalized dashboard containing:

- Nurse profile.
- Hospital.
- Department.
- Ward.
- Current shift.
- Assigned patients.
- Incoming requests.
- Pending tasks.
- Active tasks.
- Completed tasks.
- Escalated requests.
- Doctor responses.
- Upcoming responsibilities.
- Unread notifications.
- Operational workload.

**Quick actions**

- View patients.
- Accept request.
- Start assistance.
- Request doctor review.
- Request cleaning.
- Request transport.
- Request laboratory coordination.
- Request pharmacy coordination.
- Complete task.

All dashboard statistics must be calculated from persistent authorized records.

### 4.2 Patient Management for Nurses

Nurses must be able to access authorized information about assigned patients.

**Patient information**

- Patient identity.
- Patient identifier.
- Hospital.
- Department.
- Room.
- Bed.
- Assigned doctor.
- Assigned nursing team.
- Current operational requests.
- Approved care instructions.
- Authorized patient notes.
- Relevant allergies and restrictions where permitted.
- Upcoming appointments.
- Linked hospital services.

**Functionalities**

- View assigned patients.
- Search patients.
- Filter patients by department.
- Filter patients by room.
- View patient operational history.
- View active assistance requests.
- Review authorized doctor instructions.
- Coordinate follow-up tasks.
- Report patient concerns.
- Request additional professional assistance.

Nurses must not access unrelated patients without explicit authorization.

### 4.3 Nursing Assistance Requests

Patients must be able to request nursing assistance through a simplified One Click interface.

**Request categories**

- General assistance.
- Mobility assistance.
- Personal care assistance.
- Patient discomfort concern.
- Equipment concern.
- Assistance with hospital services.
- Medical assistance coordination.
- Other approved categories.

**Request information**

- Unique request ID.
- Patient ID.
- Hospital ID.
- Department ID.
- Room.
- Bed.
- Request category.
- Description.
- Approved priority.
- Creation timestamp.
- Assigned nurse.
- Current status.

**Workflow**

1. Patient submits request.
2. System validates the request.
3. Eligible nurses receive the request.
4. Nurse accepts the request.
5. Patient receives confirmation.
6. Nurse starts assistance.
7. Nurse resolves or escalates the request.
8. Nurse completes the request.
9. Patient receives the final status.

### 4.4 Nursing Task Management

Implement complete nursing task management.

**Functionalities**

- View incoming tasks.
- Accept eligible tasks.
- View assigned tasks.
- Start tasks.
- Record operational progress.
- Add authorized notes.
- Request additional assistance.
- Escalate tasks.
- Reassign tasks through authorized supervision.
- Complete tasks.
- Request verification.
- Review historical tasks.

**Task statuses**

`PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `ESCALATED`, `WAITING_FOR_DEPENDENCY`, `DOCTOR_RESPONDED`, `FOLLOW_UP`, `PENDING_VERIFICATION`, `COMPLETED`, `CANCELLED`

All state transitions must be validated by trusted backend operations.

### 4.5 Nursing Shift Management

**Functionalities**

- View assigned shifts.
- View weekly schedule.
- View monthly schedule.
- View department assignments.
- Record authorized shift check-in.
- Record authorized shift check-out.
- Review upcoming responsibilities.
- Request shift changes.
- Receive shift notifications.
- Review previous shifts.
- Perform shift handover.

**Head Nurse functionalities**

- Create nursing schedules.
- Assign nurses to shifts.
- Assign nurses to departments.
- Assign patients to nurses.
- Review staffing availability.
- Review operational workload.
- Approve authorized schedule changes.
- Reassign responsibilities.

Prevent conflicting assignments according to approved scheduling rules.

### 4.6 Nursing Care Coordination

Implement operational coordination of approved care activities.

**Functionalities**

- View authorized care activities.
- Review doctor instructions.
- Create nursing follow-up tasks.
- Record completion of approved activities.
- Record authorized observations.
- Report concerns to doctors.
- Coordinate patient mobility.
- Coordinate hygiene assistance.
- Coordinate nutrition assistance.
- Coordinate patient transport.
- Coordinate laboratory appointments.
- Coordinate radiology appointments.
- Coordinate pharmacy-related requests.

The system must not independently generate medical treatment plans.

### 4.7 Nursing Observations

Allow authorized nurses to record structured patient observations according to approved hospital procedures.

**Proposed observation categories**

- Temperature.
- Blood pressure.
- Heart rate.
- Respiratory rate.
- Oxygen saturation.
- Patient-reported discomfort.
- Mobility observations.
- General authorized observations.

**Requirements**

- Record the responsible nurse.
- Record measurement units.
- Record measurement timestamp.
- Record data source.
- Preserve historical observations.
- Validate input format.
- Prevent unauthorized modification.
- Support authorized correction history.
- Allow authorized doctors to review relevant observations.
- Do not generate diagnoses or autonomous treatment recommendations.

### 4.8 Escalation to Doctor

When a patient requires additional professional review, the nurse must be able to create an authorized doctor escalation.

**Escalation information**

- Original request ID.
- Patient ID.
- Requesting nurse.
- Target doctor or department.
- Escalation category.
- Escalation reason.
- Authorized observations.
- Relevant supporting information.
- Approved priority.
- Creation timestamp.

**Escalation workflow**

1. Nurse opens the patient request.
2. Nurse selects Escalate to Doctor.
3. Nurse enters the required reason.
4. Nurse selects an authorized doctor or department.
5. Backend validates the escalation.
6. Doctor receives the request.
7. Original nursing request becomes ESCALATED.
8. Doctor reviews the request.
9. Doctor submits an authorized response.
10. Nurse receives the response.
11. Nurse acknowledges the response.
12. Nurse performs authorized follow-up activities.
13. Original request is completed when eligible.

All activities must remain connected to the original request.

### 4.9 Doctor Response Management

Nurses must receive authorized responses from doctors.

**Functionalities**

- View new responses.
- View doctor identity.
- View original request.
- View response details.
- View authorized instructions.
- Acknowledge receipt.
- Request clarification.
- Continue the nursing workflow.
- Create required follow-up tasks.
- Monitor unresolved dependencies.
- Complete eligible requests.

Acknowledging a response must not automatically mark the requested activity as performed.

### 4.10 Nursing Shift Handover

Enable structured handover between authorized nursing staff.

**Handover information**

- Outgoing nurse.
- Incoming nurse.
- Department.
- Assigned patients.
- Active requests.
- Pending responsibilities.
- Unresolved escalations.
- Approved care instructions.
- Outstanding service dependencies.
- Handover timestamp.
- Acceptance confirmation.

Historical responsibilities must remain traceable to their original actors.

### 4.11 Nursing History and Analytics

**History**

- Completed requests.
- Active requests.
- Cancelled requests.
- Previous assignments.
- Escalation history.
- Doctor responses.
- Shift history.
- Handover history.
- Service coordination history.

**Operational metrics**

- Total assigned tasks.
- Completed tasks.
- Pending tasks.
- Average acceptance time.
- Average execution time.
- Median resolution time.
- Number of escalations.
- Tasks awaiting doctor response.
- Tasks awaiting verification.
- Department workload.

Operational metrics must not be presented as clinical quality assessments.

## 5. NURSING USER STORIES

| ID | User Story |
|---|---|
| NU-01 | Personalized Nursing Dashboard |
| NU-02 | Receive Patient Assistance Requests |
| NU-03 | Accept Nursing Request |
| NU-04 | Nursing Request Prioritization |
| NU-05 | Start Nursing Assistance |
| NU-06 | Resolve and Complete Nursing Request |
| NU-07 | Escalate Patient Request to Doctor |
| NU-08 | Receive and Review Doctor Response |
| NU-09 | Continue Nursing Workflow |
| NU-10 | Nursing Activity History and Reporting |
| NU-11 | View Assigned Patients |
| NU-12 | Manage Patient Assistance Activities |
| NU-13 | Record Authorized Patient Observations |
| NU-14 | View Nursing Shift Schedule |
| NU-15 | Nursing Shift Check-in and Check-out |
| NU-16 | Request Shift Modification |
| NU-17 | Perform Nursing Shift Handover |
| NU-18 | Coordinate Internal Patient Transport |
| NU-19 | Coordinate Cleaning and Hygiene |
| NU-20 | Coordinate Laboratory Services |
| NU-21 | Coordinate Radiology Services |
| NU-22 | Coordinate Pharmacy Services |
| NU-23 | Coordinate Nutrition Services |
| NU-24 | Receive Nursing Notifications |
| NU-25 | Nursing Team and Workload Supervision |

NU-11 through NU-25 are proposed extensions requiring approval.

## 6. MODULE 04 — DOCTOR MANAGEMENT

### 6.1 Doctor Dashboard

Create a personalized operational dashboard for doctors.

**Dashboard information**

- Doctor name.
- Professional profile.
- Specialization.
- Hospital.
- Department.
- Current availability.
- Current shift.
- Assigned patients.
- Today's appointments.
- Upcoming appointments.
- Pending consultations.
- Nursing escalations.
- Active medical reviews.
- Pending follow-ups.
- Laboratory result notifications.
- Radiology report notifications.
- Unread messages.

**Quick actions**

- View patients.
- View appointments.
- Manage schedule.
- Review nursing requests.
- Respond to nurse.
- Create authorized referral.
- Request laboratory service.
- Request radiology service.
- Review authorized results.

### 6.2 Doctor Professional Profile

**Profile information**

- Full name.
- Professional identifier.
- Specialization.
- Department.
- Hospital membership.
- Professional qualifications.
- Authorized services.
- Working hours.
- Consultation availability.
- Profile photograph.
- Approved contact information.
- Account status.

Professional credentials must be verified through an authorized administrative process.

Doctors cannot assign themselves additional privileges.

### 6.3 Doctor Patient Management

Doctors must be able to access patients within their authorized care context.

**Functionalities**

- View assigned patients.
- Search authorized patients.
- Filter patients.
- View patient overview.
- View authorized patient history.
- Review nursing observations.
- Review active requests.
- Review previous consultations.
- Review authorized laboratory results.
- Review authorized radiology reports.
- View relevant medication information where permitted.
- View approved care instructions.
- Create follow-up activities.
- Coordinate with nurses.

**Patient overview**

- Patient identification.
- Room and bed.
- Assigned nursing team.
- Current appointments.
- Active medical reviews.
- Authorized observations.
- Linked laboratory services.
- Linked radiology services.
- Outstanding referrals.
- Relevant authorized historical information.

### 6.4 Doctor Schedule Management

Doctors must be able to manage their availability according to hospital policies.

**Functionalities**

- Create weekly availability.
- Configure working hours.
- Configure consultation duration.
- Configure appointment capacity.
- Configure breaks.
- Manage unavailable periods.
- Manage schedule exceptions.
- View daily calendar.
- View weekly calendar.
- View monthly calendar.
- Request leave.
- Block authorized time slots.
- Receive schedule updates.

**Business rules**

- Prevent overlapping schedules.
- Prevent double booking.
- Protect existing confirmed appointments.
- Validate schedule changes.
- Notify affected authorized users.
- Preserve schedule history.
- Use consistent timezone handling.

### 6.5 Appointment Management

Doctors must be able to manage authorized patient appointments.

**Functionalities**

- View appointment calendar.
- View appointment requests.
- Confirm appointments.
- Reject appointments with approved reasons.
- Reschedule appointments.
- Cancel appointments.
- View patient arrival status.
- Start consultation.
- Complete consultation.
- Record no-show.
- Request follow-up appointment.
- Review appointment history.

**Appointment statuses**

`REQUESTED`, `CONFIRMED`, `CHECKED_IN`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `REJECTED`, `RESCHEDULED`, `NO_SHOW`

**Workflow**

1. Patient selects doctor.
2. Patient selects available appointment slot.
3. System validates availability.
4. Appointment is created.
5. Appointment is confirmed according to policy.
6. Patient receives confirmation.
7. Patient checks in.
8. Doctor starts consultation.
9. Doctor completes consultation.
10. Follow-up is scheduled when required.

### 6.6 Nursing Escalation Management

Doctors must receive requests escalated by authorized nurses.

**Functionalities**

- View incoming escalations.
- Filter by approved priority.
- Filter by department.
- View patient context.
- View requesting nurse.
- View escalation reason.
- Review authorized nursing observations.
- Accept review responsibility.
- Request additional information.
- Record professional response.
- Coordinate patient attendance.
- Request authorized follow-up.
- Refer to another authorized specialist.
- Complete the doctor review.

**Escalation statuses**

`PENDING_REVIEW`, `ASSIGNED`, `ACCEPTED`, `UNDER_REVIEW`, `CLARIFICATION_REQUIRED`, `RESPONDED`, `ACKNOWLEDGED`, `RESOLVED`

### 6.7 Doctor Response to Nurse

Doctors must be able to respond to nursing escalations.

**Response information**

- Response ID.
- Original request ID.
- Escalation ID.
- Patient ID.
- Responsible doctor.
- Requesting nurse.
- Response category.
- Authorized professional response.
- Follow-up requirements.
- Required acknowledgment.
- Creation timestamp.
- Response version.

**Response categories**

- Review completed.
- Additional information required.
- Nursing follow-up required.
- Doctor attendance required.
- Specialist referral required.
- Authorized service coordination required.
- Other approved response.

**Workflow**

1. Doctor receives escalation.
2. Doctor accepts responsibility.
3. Doctor reviews authorized information.
4. Doctor creates professional response.
5. System validates authorization.
6. Response is saved.
7. Nurse receives notification.
8. Nurse acknowledges the response.
9. Nurse continues the original workflow.

Response and acknowledgment remain historically traceable.

### 6.8 Consultation Management

**Functionalities**

- Start authorized consultation.
- View patient context.
- Record consultation information.
- Record authorized professional notes.
- Review previous authorized information.
- Coordinate required examinations.
- Create authorized referrals.
- Record follow-up requirements.
- Complete consultation.
- Review consultation history.

Clinical documentation must support appropriate versioning, access control and professional accountability.

The application must not generate autonomous diagnoses.

### 6.9 Laboratory Coordination

Doctors must be able to initiate authorized laboratory requests.

**Functionalities**

- View approved laboratory test catalog.
- Create authorized laboratory order.
- Select patient.
- Select requested tests.
- Provide relevant authorized information.
- Monitor request status.
- Review sample status.
- Receive verified result notifications.
- Review authorized results.
- Request additional tests when appropriate.
- Record professional acknowledgment.

**Workflow**

Doctor Order → Sample Collection → Laboratory Processing → Professional Verification → Authorized Result Release → Doctor Review.

### 6.10 Radiology Coordination

**Functionalities**

- View examination catalog.
- Create authorized examination request.
- Select patient.
- Select examination type.
- Provide required professional context.
- Coordinate scheduling.
- Monitor examination status.
- Coordinate patient transport.
- Receive verified report notifications.
- Review authorized reports.
- Request follow-up where appropriate.

Future integrations may include PACS and DICOM.

### 6.11 Pharmacy Coordination

**Functionalities**

- Create authorized medication-related requests.
- View authorized medication information.
- Coordinate with pharmacists.
- Monitor availability.
- Monitor preparation status.
- Monitor authorized handover.
- Receive pharmacy notifications.
- Review historical requests.

Any prescribing functionality requires separate clinical, regulatory and security validation before production use.

The system must never independently prescribe or change medication doses.

### 6.12 Specialist Referrals

Doctors must be able to coordinate authorized referrals.

**Functionalities**

- Select patient.
- Select destination department.
- Select specialization.
- Select authorized specialist.
- Enter referral reason.
- Provide approved supporting information.
- Submit referral.
- Monitor acceptance.
- Monitor consultation status.
- Receive professional response.
- Coordinate follow-up.
- Review referral history.

**Workflow**

Referral Created → Department Review → Specialist Assignment → Consultation → Response → Follow-up.

### 6.13 Doctor Follow-up Management

**Functionalities**

- Create follow-up tasks.
- Assign authorized nursing activities.
- Schedule follow-up appointments.
- Monitor outstanding laboratory requests.
- Monitor outstanding radiology requests.
- Monitor unresolved referrals.
- Review pending nursing acknowledgments.
- Review completed activities.
- Receive overdue operational reminders.
- Close eligible follow-up tasks.

Mandatory unresolved dependencies must prevent premature workflow completion.

### 6.14 Doctor Shift and Handover Management

**Functionalities**

- View current shift.
- View upcoming shifts.
- Manage authorized availability.
- Record shift check-in.
- Record shift check-out.
- Review active patient responsibilities.
- Transfer responsibilities through authorized handover.
- Review outstanding escalations.
- Review unresolved follow-up activities.
- Confirm handover acceptance.

Every handover must preserve historical responsibility.

### 6.15 Doctor History and Analytics

**History**

- Appointments.
- Consultations.
- Medical reviews.
- Nursing escalations.
- Doctor responses.
- Laboratory requests.
- Radiology requests.
- Pharmacy requests.
- Referrals.
- Follow-up activities.
- Shift history.

**Operational analytics**

- Total appointments.
- Completed appointments.
- Cancelled appointments.
- No-show appointments.
- Pending reviews.
- Completed reviews.
- Average review response time.
- Outstanding escalations.
- Pending follow-ups.
- Consultation workload.
- Department-level statistics where authorized.

Metrics must be derived from real persisted records.

## 7. DOCTOR USER STORIES

| ID | User Story |
|---|---|
| DOC-01 | Personalized Doctor Dashboard |
| DOC-02 | Manage Professional Profile |
| DOC-03 | View Assigned Patients |
| DOC-04 | Review Authorized Patient History |
| DOC-05 | Manage Doctor Availability |
| DOC-06 | Manage Doctor Schedule |
| DOC-07 | View Appointment Calendar |
| DOC-08 | Confirm Patient Appointment |
| DOC-09 | Reschedule Patient Appointment |
| DOC-10 | Cancel Patient Appointment |
| DOC-11 | Start Patient Consultation |
| DOC-12 | Complete Patient Consultation |
| DOC-13 | Receive Nursing Escalation |
| DOC-14 | Accept Medical Review Request |
| DOC-15 | Review Nursing Observations |
| DOC-16 | Respond to Nursing Escalation |
| DOC-17 | Request Additional Information |
| DOC-18 | Create Authorized Laboratory Request |
| DOC-19 | Review Verified Laboratory Results |
| DOC-20 | Create Authorized Radiology Request |
| DOC-21 | Review Authorized Radiology Reports |
| DOC-22 | Coordinate Pharmacy Services |
| DOC-23 | Create Specialist Referral |
| DOC-24 | Manage Patient Follow-up |
| DOC-25 | Coordinate Nursing Responsibilities |
| DOC-26 | Manage Doctor Shift |
| DOC-27 | Perform Doctor Handover |
| DOC-28 | Receive Doctor Notifications |
| DOC-29 | View Professional Activity History |
| DOC-30 | View Operational Analytics |

These Doctor User Stories constitute a proposed requirements catalog.

Each story requires individual acceptance criteria and test evidence.

## 8. DOCTOR–NURSE COMMUNICATION

Create a secure communication system integrated with patient requests.

**Functionalities**

- Direct authorized communication.
- Request-based conversations.
- Patient-context communication.
- Doctor-to-nurse instructions.
- Nurse-to-doctor escalations.
- Clarification requests.
- Response acknowledgment.
- Read status.
- Authorized attachments.
- Conversation history.
- Real-time notifications.

**Security requirements**

- Only authorized participants can access conversations.
- Patient context must be validated.
- Sensitive information must not appear in public notifications.
- Attachments must be stored securely.
- Historical clinical responses must not be silently overwritten.
- Access must be revoked when authorization expires.
- Communication must remain auditable according to approved policies.

Do not create unrestricted hospital-wide access to private clinical conversations.

## 9. INTEGRATED PATIENT CARE WORKFLOW

**Workflow A — Standard Nursing Assistance**
Patient → Nursing Request → Nurse Acceptance → Assistance Started → Assistance Completed → Patient Notification.

**Workflow B — Doctor Escalation**
Patient → Nursing Request → Nurse Acceptance → Nursing Review → Doctor Escalation → Doctor Review → Doctor Response → Nurse Acknowledgment → Nursing Follow-up → Completion.

**Workflow C — Doctor-Initiated Nursing Task**
Doctor → Authorized Nursing Activity → Nursing Assignment → Nurse Acceptance → Execution → Completion → Doctor Notification.

**Workflow D — Laboratory Coordination**
Doctor → Laboratory Order → Nurse Coordination → Sample Collection → Laboratory Processing → Result Verification → Doctor Review.

**Workflow E — Radiology Coordination**
Doctor → Radiology Request → Scheduling → Nurse Coordination → Internal Transport → Examination → Report Verification → Doctor Review.

**Workflow F — Pharmacy Coordination**
Authorized Doctor Request → Pharmacist Review → Preparation → Authorized Handover → Nursing Coordination → Confirmation.

**Workflow G — Appointment**
Patient → Appointment Booking → Doctor Availability Validation → Confirmation → Patient Check-in → Doctor Consultation → Follow-up.

**Workflow H — Patient Transfer**
Doctor or Authorized Nurse → Transfer Request → Department Approval → Internal Transport → Patient Handover → Assignment Update.

**Workflow I — Shift Handover**
Outgoing Professional → Active Responsibility Review → Handover Record → Incoming Professional Acceptance → Responsibility Update.

**Workflow J — Emergency Coordination**
Authorized Professional → Emergency Concern → Approved Hospital Emergency Procedure → Authorized Emergency Team → Operational Coordination.

The application must not replace established emergency response systems.

## 10. SHARED REQUEST & TASK ENGINE

Doctors and nurses must use the same Shared Request Engine.

Do not implement separate incompatible request systems.

**Core capabilities**

- Request creation.
- Request validation.
- Department routing.
- Assignment.
- Acceptance.
- Priority management.
- Status management.
- Escalation.
- Doctor response.
- Follow-up.
- Dependency management.
- Verification.
- Completion.
- Cancellation.
- Reassignment.
- History.
- Audit.
- Notifications.

**Standard state machine**

CREATED → PENDING → ASSIGNED → ACCEPTED → IN_PROGRESS → COMPLETED.

**Escalation state machine**

IN_PROGRESS → ESCALATED → DOCTOR_REVIEW → DOCTOR_RESPONDED → FOLLOW_UP → IN_PROGRESS → COMPLETED.

**Technical requirements**

- Transactional assignment.
- Idempotent operations.
- Concurrency protection.
- Server-side validation.
- Explicit state transition rules.
- Trusted timestamps.
- Persistent status history.
- Authorization checks.
- Dependency validation.
- Reliable event generation.

Two nurses or doctors must not acquire conflicting exclusive responsibility for the same task.

## 11. ROLE-BASED AUTHORIZATION MATRIX

| Operation | Doctor | Nurse | Head Nurse |
|---|---|---|---|
| View authorized patients | Yes | Yes | Scoped |
| View unrelated patients | No | No | No by default |
| Accept nursing task | No by default | Yes | Scoped |
| Complete nursing task | No by default | Yes | Scoped |
| Create doctor escalation | According to policy | Yes | Yes |
| Review doctor escalation | Yes | No | No |
| Create professional doctor response | Yes | No | No |
| Acknowledge doctor response | According to policy | Yes | Scoped |
| Record nursing observations | Permission required | Yes | Yes |
| Create authorized clinical order | Permission required | No by default | No by default |
| Coordinate hospital services | Yes | Yes | Yes |
| Manage own availability | Yes | Yes, if permitted | Yes |
| Assign nursing personnel | No by default | No | Scoped |
| Manage nursing schedules | No by default | No | Scoped |
| Manage own appointments | Yes | No by default | No by default |
| Review own activity history | Yes | Yes | Yes |
| Review department analytics | Permission required | Permission required | Scoped |
| Modify audit records | No | No | No |

Every operation requires backend authorization and appropriate resource-level access.

## 12. DATABASE ARCHITECTURE

Review and reuse existing HospitalFlow One entities.

The following entities represent a proposed conceptual model.

**Identity and Organization**
profiles, user_roles, roles, permissions, role_permissions, hospitals, departments, hospital_memberships, department_memberships, staff_profiles, rooms, beds

**Doctor Domain**
doctor_profiles, doctor_specializations, doctor_schedules, doctor_availability, doctor_schedule_exceptions, doctor_patient_assignments, doctor_review_tasks, doctor_responses, doctor_response_versions, consultations, consultation_notes, specialist_referrals, doctor_follow_ups

**Nursing Domain**
nurse_profiles, nursing_shifts, nursing_patient_assignments, nursing_request_details, nursing_observations, nursing_operational_notes, nursing_follow_ups, nursing_handovers, response_acknowledgments

**Patient Domain**
patient_profiles, patient_assignments, patient_assignment_history, care_team_assignments, patient_observations

**Appointment Domain**
appointments, appointment_types, appointment_status_history, appointment_checkins, appointment_waiting_lists

**Shared Request Domain**
service_requests, request_categories, task_assignments, task_status_history, task_escalations, task_dependencies, task_verifications, request_priority_history

**Communication**
conversations, conversation_participants, messages, message_attachments, message_read_receipts

**Infrastructure**
notifications, notification_preferences, event_outbox, audit_events, security_events

Do not create duplicate tables for equivalent existing functionality.

Normalize the final schema after reviewing all approved requirements.

## 13. DATABASE CONSTRAINTS

Implement:

- Primary keys.
- Foreign keys.
- Unique constraints.
- Valid status constraints.
- Valid timestamp constraints.
- Referential integrity.
- Hospital consistency.
- Department consistency.
- Assignment ownership.
- Appointment conflict prevention.
- Exclusive task assignment protection.
- Observation unit validation.
- Response versioning.
- Idempotency protection.
- Row Level Security.
- Appropriate indexes.
- Transactional operations.

Sensitive clinical records must follow approved retention and correction policies.

## 14. API AND BACKEND CONTRACTS

**Doctor Operations**

- `GET /api/v1/doctors/dashboard`
- `GET /api/v1/doctors/profile`
- `GET /api/v1/doctors/patients`
- `GET /api/v1/doctors/schedule`
- `GET /api/v1/doctors/appointments`
- `GET /api/v1/doctors/escalations`
- `POST /api/v1/doctors/escalations/{id}/accept`
- `POST /api/v1/doctors/escalations/{id}/respond`
- `POST /api/v1/doctors/escalations/{id}/clarify`
- `POST /api/v1/doctors/consultations`
- `POST /api/v1/doctors/referrals`
- `POST /api/v1/doctors/follow-ups`
- `GET /api/v1/doctors/history`
- `GET /api/v1/doctors/analytics`

**Nursing Operations**

- `GET /api/v1/nursing/dashboard`
- `GET /api/v1/nursing/patients`
- `GET /api/v1/nursing/requests`
- `GET /api/v1/nursing/tasks`
- `POST /api/v1/nursing/requests/{id}/accept`
- `POST /api/v1/nursing/requests/{id}/start`
- `POST /api/v1/nursing/requests/{id}/complete`
- `POST /api/v1/nursing/requests/{id}/escalate`
- `GET /api/v1/nursing/doctor-responses`
- `POST /api/v1/nursing/responses/{id}/acknowledge`
- `POST /api/v1/nursing/observations`
- `GET /api/v1/nursing/shifts`
- `POST /api/v1/nursing/handovers`
- `GET /api/v1/nursing/history`
- `GET /api/v1/nursing/analytics`

These are proposed logical contracts.

Lovable may implement equivalent secure Supabase RPCs and Edge Functions.

Do not create unnecessary duplicate implementations.

## 15. REALTIME AND NOTIFICATIONS

**Nurse notifications**

- New patient request.
- New task assignment.
- Task reassignment.
- Doctor response.
- Doctor clarification request.
- New follow-up activity.
- Shift modification.
- Handover request.
- Task cancellation.

**Doctor notifications**

- New nursing escalation.
- New appointment.
- Appointment cancellation.
- Patient check-in.
- New authorized observation.
- Verified laboratory result.
- Verified radiology report.
- Specialist referral response.
- Nursing task completion.
- Pending follow-up.

**Patient notifications**

- Request accepted.
- Assistance started.
- Doctor review requested.
- Appointment confirmed.
- Appointment rescheduled.
- Assistance completed.

Notifications must be scoped to authorized recipients.

Sensitive clinical information must not appear in lock-screen notifications.

## 16. MOBILE UI/UX

**Doctor navigation**

Home, Patients, Appointments, Requests, Profile

Additional sections: Calendar, Consultations, Nursing escalations, Laboratory, Radiology, Pharmacy, Referrals, Follow-ups, Messages, Notifications, History.

**Nurse navigation**

Home, Patients, Requests, My Tasks, Profile

Additional sections: Doctor responses, Observations, Shifts, Handovers, Service coordination, Messages, Notifications, History.

**Design requirements**

- Mobile-first.
- Responsive layouts.
- Professional healthcare design.
- Clear navigation.
- Accessible typography.
- Large touch targets.
- Consistent status indicators.
- Minimal unnecessary interactions.
- Loading states.
- Empty states.
- Error states.
- Offline indicators.
- Secure confirmation dialogs.
- Albanian and English localization.

Use the existing HospitalFlow One design system.

## 17. SECURITY AND PRIVACY

Implement:

- Supabase Authentication.
- Role-Based Access Control.
- Granular permissions.
- Context-Based Authorization.
- Row Level Security.
- Patient-level access control.
- Department isolation.
- Hospital isolation.
- Secure session management.
- Input validation.
- Secure attachment storage.
- Audit logging.
- Data minimization.
- IDOR prevention.
- Privilege escalation prevention.
- Secure communication.
- Rate limiting.
- Encryption in transit.
- Protected clinical information.

Never expose service-role credentials in frontend applications.

Use synthetic patient information during development and demonstrations.

Do not declare regulatory compliance without independent validation.

## 18. CLINICAL SAFETY

HospitalFlow One must not:

- Diagnose patients autonomously.
- Prescribe medication autonomously.
- Change medication doses autonomously.
- Generate fabricated patient observations.
- Perform autonomous clinical triage.
- Replace doctors.
- Replace nurses.
- Replace emergency response procedures.
- Automatically mark clinical activities as performed.
- Present unverified clinical information as confirmed.

All consequential clinical decisions remain under authorized professional control.

## 19. ACCEPTANCE CRITERIA

- **AC-01 — Authentication:** Doctors and nurses can access only their authorized dashboards.
- **AC-02 — Patient Authorization:** Users cannot access unrelated patient records without explicit authorization.
- **AC-03 — Nursing Request:** A valid patient assistance request becomes available to eligible nurses.
- **AC-04 — Task Acceptance:** An eligible nurse can accept a request, and conflicting exclusive assignments are prevented.
- **AC-05 — Nursing Execution:** An assigned nurse can start and complete an eligible task.
- **AC-06 — Escalation:** An authorized nurse can escalate a request to an eligible doctor.
- **AC-07 — Doctor Review:** An authorized doctor can receive and review the escalation.
- **AC-08 — Doctor Response:** The doctor response is persisted and delivered to the authorized nurse.
- **AC-09 — Nursing Follow-up:** The nurse can acknowledge the response and continue the original workflow.
- **AC-10 — Workflow Integrity:** The original request, escalation, response and follow-up remain connected.
- **AC-11 — Appointment Booking:** Conflicting appointments cannot be confirmed for the same exclusive time slot.
- **AC-12 — Schedule Management:** Authorized schedule changes preserve relevant confirmed appointment constraints.
- **AC-13 — Observations:** Authorized observations preserve actor, value, unit, timestamp and correction history.
- **AC-14 — Laboratory Integration:** Authorized laboratory requests remain traceable from creation to verified result release.
- **AC-15 — Radiology Integration:** Authorized examination requests remain traceable throughout their lifecycle.
- **AC-16 — Communication:** Unauthorized users cannot access protected conversations.
- **AC-17 — Realtime:** Authorized status changes are reflected through realtime events or authoritative refresh.
- **AC-18 — Handover:** Responsibility transfers preserve historical ownership and acceptance records.
- **AC-19 — Audit:** Important operations generate protected audit events.
- **AC-20 — Data Isolation:** Cross-hospital and unauthorized cross-department access is prevented.
- **AC-21 — Reliability:** Network failures do not generate false success confirmations.
- **AC-22 — Reporting:** All operational statistics are calculated from actual persisted records.
- **AC-23 — Clinical Safety:** No autonomous clinical decision is represented as an authorized professional decision.
- **AC-24 — Mobile Experience:** Core workflows are functional and accessible on mobile devices.

These module-level criteria must be expanded into individual acceptance criteria for every approved User Story.

## 20. TESTING REQUIREMENTS

**Unit Tests**

- Authorization rules.
- Assignment rules.
- State transitions.
- Schedule validation.
- Appointment conflict detection.
- Observation validation.
- Escalation validation.
- Response validation.
- Follow-up dependencies.
- Operational metric calculations.

**Integration Tests**

- Patient-to-nurse request.
- Nurse-to-doctor escalation.
- Doctor-to-nurse response.
- Nursing follow-up.
- Appointment lifecycle.
- Shift handover.
- Service coordination.
- Notification delivery.
- Audit persistence.

**Security Tests**

- Anonymous access.
- Unauthorized patient access.
- Cross-hospital access.
- Cross-department access.
- Unauthorized clinical response.
- Unauthorized task completion.
- Privilege escalation.
- Direct database access attempts.
- Unauthorized communication access.

**Concurrency Tests**

- Simultaneous nursing task acceptance.
- Simultaneous doctor review acceptance.
- Concurrent appointment booking.
- Duplicate escalation.
- Duplicate response.
- Concurrent status changes.
- Reassignment conflicts.

**End-to-End Tests**

Test complete workflows with synthetic accounts representing: Patient, Nurse, Doctor, Head Nurse, Hospital Administrator, relevant service personnel.

Every test must define its expected result and actual result.

## 21. TECHNOLOGY STACK

**Lovable Web Application:** React, TypeScript, Tailwind CSS, responsive components, Supabase Client.

**Mobile Application:** React Native, Expo, TypeScript, Expo Router.

**Backend:** Node.js, NestJS where applicable, secure Supabase RPC, Supabase Edge Functions where justified, REST API contracts.

**Database:** PostgreSQL, Supabase, Row Level Security, SQL migrations, database transactions.

**Realtime:** Supabase Realtime, authorized subscriptions, reliable notification processing.

Preserve the existing project architecture.

Do not overwrite the separate React Native application from Lovable.

## 22. IMPLEMENTATION ROADMAP

| Phase | Name | Scope |
|---|---|---|
| 01 | Existing System Audit | Review authentication, database, roles, patient module and shared infrastructure. |
| 02 | Requirements Engineering | Review and approve Doctor and Nurse User Stories. |
| 03 | Database Architecture | Define entities, relationships, constraints and migrations. |
| 04 | Authorization | Implement and validate role and resource permissions. |
| 05 | Nursing Dashboard | Implement personalized nursing navigation and dashboard. |
| 06 | Nursing Patient Management | Implement authorized patient assignments and views. |
| 07 | Nursing Request Engine | Implement request acceptance, execution and completion. |
| 08 | Doctor Dashboard | Implement personalized doctor navigation and dashboard. |
| 09 | Doctor Patient Management | Implement authorized patient views and responsibilities. |
| 10 | Doctor Scheduling | Implement availability and calendar management. |
| 11 | Appointment Management | Implement the complete appointment lifecycle. |
| 12 | Doctor–Nurse Escalation | Implement connected escalation workflows. |
| 13 | Doctor Responses | Implement professional responses and acknowledgment. |
| 14 | Nursing Follow-up | Implement continuation of the original request. |
| 15 | Authorized Observations | Implement structured observation records. |
| 16 | Communication | Implement secure request-based communication. |
| 17 | Shifts and Handovers | Implement authorized scheduling and responsibility transfers. |
| 18 | Hospital Service Integrations | Integrate laboratory, radiology, pharmacy, transport, cleaning and nutrition according to available module contracts. |
| 19 | Notifications and Realtime | Implement authorized event delivery. |
| 20 | History and Analytics | Implement operational reporting. |
| 21 | Security Hardening | Validate authorization, RLS and patient privacy. |
| 22 | Automated Testing | Execute unit, integration, security and concurrency tests. |
| 23 | End-to-End Validation | Verify complete Doctor–Nurse–Patient workflows. |
| 24 | Mobile UX Optimization | Validate accessibility and One Click workflows. |
| 25 | Final Documentation and Acceptance | Produce the implementation report, traceability matrix and test evidence. |

## 23. DEFINITION OF DONE

Doctor and Nurse modules are complete only when:

- Approved User Stories are implemented.
- Acceptance Criteria are individually verified.
- Dashboards use persistent authorized data.
- Patient assignments function correctly.
- Nursing requests function correctly.
- Doctor reviews function correctly.
- Escalations function end-to-end.
- Doctor responses are traceable.
- Nursing follow-ups function correctly.
- Appointment conflicts are prevented.
- Schedule management is functional.
- Authorized observations are protected.
- Communication is secure.
- Notifications are reliable.
- RLS policies are verified.
- Security tests pass.
- Concurrency tests pass.
- Applicable integration tests pass.
- Mobile responsiveness is verified.
- Existing modules remain functional.
- Known limitations are documented.

A visually completed interface does not constitute a completed functional module.

## 24. INSTRUCTIONS FOR LOVABLE

Act as a senior healthcare software architect, full-stack engineer, database engineer, cybersecurity engineer, requirements engineer and mobile UX/UI designer.

Implement Doctor and Nurse Management as two integrated modules of HospitalFlow One.

**Before implementation:**

- Inspect the existing application.
- Inspect the existing database.
- Review authentication and authorization.
- Review the existing Patient Management module.
- Review the Shared Request Engine.
- Identify implemented functionality.
- Identify missing functionality.
- Identify duplicate or conflicting architecture.
- Produce a dependency-aware implementation plan.
- Identify requirements requiring approval.

**During implementation:**

- Preserve existing working functionality.
- Reuse shared components.
- Reuse the existing database where appropriate.
- Do not create disconnected dashboards.
- Do not use hardcoded operational statistics.
- Do not fabricate clinical information.
- Do not disable security policies.
- Do not introduce unauthorized clinical privileges.
- Do not modify production databases.
- Do not overwrite the separate mobile repository.
- Implement real persistent workflows.
- Test every approved User Story.
- Document every database migration.
- Maintain a requirements traceability matrix.

If another hospital module is unavailable, define its integration contract and clearly identify the pending dependency.

Do not fabricate successful integrations.

**After implementation, produce:**

- Architecture report.
- Implemented User Stories.
- Missing User Stories.
- Acceptance Criteria results.
- Database schema changes.
- API contracts.
- Permission matrix.
- RLS policies.
- State transition matrix.
- Functional test results.
- Security test results.
- Concurrency test results.
- End-to-end test results.
- Known limitations.
- Remaining dependencies.

The final objective is a complete, integrated, secure, persistent and objectively testable Doctor–Nurse coordination system.

---

*HospitalFlow One — One application. One click. Connected hospital services.*
