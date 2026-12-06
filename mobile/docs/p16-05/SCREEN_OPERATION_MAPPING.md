# P16.05 — Screen inventory and screen-to-operation mapping

Nurse screens live in `src/features/nursing/screens/` (routes under `src/app/(app)/nursing/`). Doctor screens live in `src/features/doctor/screens/` (routes under `src/app/(app)/doctor/`).

Every screen is wrapped in `NursingScreen` or `DoctorScreen`. When the screen's required operation cannot be presented for the current permissions, that frame renders `AccessDenied` and mounts **no data hook**, so no request is started.

Each section inside a screen is gated on its own operation (`useNursingAccess().can(key)` / `useDoctorAccess().can(key)`). Gating is not done per role.

## Nurse workspace (implemented in the partial checkpoint; unchanged)

| # | Route | Screen (testID) | Gate | Operations (read) | Actions (write) |
|---|---|---|---|---|---|
| N1 | `/nursing` | `NursingHomeScreen` (`screen-nursing-home`) | context | `readOwnNursingContext`, `listOwnNursingDepartmentAssignments`, `listNursingAssistanceAssignments` (scope=current) | — |
| N2 | `/nursing/tasks` | `NursingTasksScreen` (`screen-nursing-tasks`) | tasks | `listAssignedWorkflowTasks` (cursor, server `status` filter) | — |
| N3 | `/nursing/tasks/[taskId]` | `NursingTaskScreen` (`screen-nursing-task`) | task | `readWorkflowTask`, `listNursingAssistanceAssignments` (requestId), `readNursingAssignedPatientAssistance`, `listWorkflowTaskEscalations`, `listEncounterCareTeam`, `listOwnNursingDepartmentAssignments` | `acceptWorkflowAssignment`, `rejectWorkflowAssignment`, `startWorkflowTask`, `submitWorkflowTask` / `completeWorkflowTask`, `escalateWorkflowTask`, `requestNursingDoctorReview` |
| N4 | `/nursing/patients` | `NursingPatientsScreen` (`screen-nursing-patients`) | patients | `listNursingAssignedPatients` (cursor) | — |
| N5 | `/nursing/patients/[patientId]` | `NursingPatientEncountersScreen` (`screen-nursing-encounters`) | patientEncounters | `listNursingAssignedEncounters` (cursor, server `status` filter) | — |
| N6 | `/nursing/reviews/[reviewId]` | `NursingReviewScreen` (`screen-nursing-review`) | review | `readNursingDoctorReview` | `clarifyNursingDoctorResponse`, `acknowledgeNursingDoctorResponse`, `resolveNursingDoctorReview` |
| N7 | `/nursing/history` | `NursingHistoryScreen` (`screen-nursing-history`) | assignments | `listNursingAssistanceAssignments` (scope=history, cursor) | — |

### Shared entry points (changed)

| Route | Change |
|---|---|
| `/` (chooser) | Nursing tile → `/nursing`; Doctor tile → `/doctor`. A member whose only workspace is the patient workspace is `<Redirect>`ed to `/patient` (F-01). |
| `/workspace/nursing`, `/workspace/doctor` | Redirect to `/nursing` and `/doctor`; the P16.03 shell is replaced for both. Other areas keep the shell. |
| `/patient` | Unchanged screens. The "home" target is now `/patient` whenever the patient workspace can be entered. |

### Navigation

- N1 has a **Home** button (`workspace-home`), shown only when more than one workspace is visible. It replaces the route with `/`, as the P16.03 shell's button did.
- N2, N4, N6 and N7 return to N1.
- Account and sign-out stay in the shared header.
- `isResumablePath` accepts:
  - the fixed nursing and doctor paths (`/doctor`, `/doctor/patients`, `/doctor/reviews`, `/doctor/reviews/history`);
  - a single canonical UUID segment for nursing tasks, patients and reviews, for `/doctor/patients/{id}` and `/doctor/reviews/{id}`, and `/doctor/reviews/{id}/responses`.
  
  It rejects any other shape, so a forged deep link is not replayed after sign-in.

## Which action each task state offers

From `taskActions(task, permissions)` in `nursing-presentation.ts`. It only presents actions; the server authorizes every one.

| Task state | Offered (if permitted) | Confirmation |
|---|---|---|
| ASSIGNED, with the nurse's own OFFERED assignment | Accept, Decline | Decline only |
| ACCEPTED | Start; escalation form | — |
| IN_PROGRESS, `requiresVerification=false` | Complete; escalation and doctor-review forms | Complete, Escalate, Doctor review |
| IN_PROGRESS, `requiresVerification=true` | Submit for verification (never Complete) | Submit |
| SUBMITTED / COMPLETED / VERIFIED / REJECTED / CANCELLED / unknown | none | — |

## Review stages (N6)

`reviewStage(review)` → one banner (`nursing-stage-*`) and only the actions valid in that stage:

| Stage | Meaning (server data) | Nurse action |
|---|---|---|
| awaitingResponse | no effective response yet | none (reading never acknowledges) |
| clarificationRequired | effective outcome ADDITIONAL_INFORMATION_REQUIRED, not yet answered | Clarify (answer enum) |
| awaitingAmendment | clarification answered; the doctor must issue a new version | none |
| acknowledgementRequired | final effective version not yet acknowledged | Acknowledge **that exact `responseId`** |
| followUpPending | NURSING_FOLLOW_UP_REQUIRED acknowledged; follow-up task open | open the follow-up task (N3) |
| awaitingDoctorCompletion | acknowledged; doctor task not COMPLETED | none |
| readyToResolve | doctor task COMPLETED, acknowledged, follow-up COMPLETED/VERIFIED or none | Resolve |
| resolved | server status RESOLVED | none |
| unknown | any value outside the published enums | none; shown as "unknown", never as resolved |

## Doctor workspace (implemented on P11)

| # | Route | Screen (testID) | Gate | Operations (read) | Actions (write) |
|---|---|---|---|---|---|
| D1 | `/doctor` | `DoctorHomeScreen` (`screen-doctor-home`) | context | `readOwnDoctorContext`; sections `listOwnDoctorDepartmentAssignments`, `listOwnDoctorSpecializations` (each gated on its own operation) | — |
| D2 | `/doctor/patients` | `DoctorPatientsScreen` (`screen-doctor-patients`) | patients | `listDoctorAssignedPatients` (cursor; server `recordCode` filter after an exact local format check; server `identityStatus` filter) | — |
| D3 | `/doctor/patients/[patientId]` | `DoctorPatientEncountersScreen` (`screen-doctor-encounters`) | patientEncounters | `listDoctorAssignedPatientEncounters` (cursor; server `status` and `type` filters) | — |
| D4 | `/doctor/reviews` | `DoctorInboxScreen` (`screen-doctor-inbox`) | inbox | `listOwnDoctorReviewInbox` (cursor) | — |
| D5 | `/doctor/reviews/history` | `DoctorHistoryScreen` (`screen-doctor-history`) | history | `listOwnDoctorReviewHistory` (cursor) | — |
| D6 | `/doctor/reviews/[reviewId]` | `DoctorReviewScreen` (`screen-doctor-review`) | review | `readOwnDoctorReview` | `acceptOwnDoctorReview`, `startOwnDoctorReview`, `submitOwnDoctorReviewResponse`, `requestOwnDoctorReviewClarification`, `amendOwnDoctorReviewResponse`, `completeOwnDoctorReview` |
| D7 | `/doctor/reviews/[reviewId]/responses` | `DoctorResponsesScreen` (`screen-doctor-responses`) | responses | `listOwnDoctorReviewResponses` (every version; the effective one is marked "current") | — |

- D1 shows the staff code and the published role, and links to D2, D4 and D5 only if their operations can be presented. It has the `workspace-home` button when more than one workspace is visible.
- D4 rows open D6 only if `readOwnDoctorReview` can be presented.
- D6 links to D7 only if `listOwnDoctorReviewResponses` can be presented.
- The doctor never sees the patient's private description: P11 does not publish it to the doctor, and the screens do not request it.

### Review stages (D6)

`doctorStage(review)` in `doctor-presentation.ts` reads **only** the authoritative review detail. `doctorOffers(review, permissions)` presents actions; the server authorizes every one.

| Stage | Meaning (server data) | Offered (if permitted) | Confirmation |
|---|---|---|---|
| offered | assignment OFFERED, task ASSIGNED | Accept | — |
| accepted | assignment ACCEPTED, task ACCEPTED | Start | — |
| respond | task IN_PROGRESS, no response yet | Submit a final outcome (an explicit choice; no default) or request clarification (`effectiveResponseId: null`) | yes |
| awaitingClarification | effective outcome ADDITIONAL_INFORMATION_REQUIRED, not yet answered by the nurse | **none** (no amendment, no completion) | — |
| clarificationAnswered | the nurse answered | Amend the effective `responseId` with a final outcome, or ask again | yes |
| awaitingAcknowledgement | final version not yet acknowledged by the nurse | Amend (new version), or clarify; **not** Complete | yes |
| readyToComplete | the effective final version is acknowledged | Complete; Amend only while no follow-up exists | yes |
| completed | task COMPLETED / VERIFIED / PENDING_VERIFICATION | none | — |
| resolved | review RESOLVED | none | — |
| unknown | any value outside the published enums, or an inconsistent combination | none; shown as "unknown", never as success | — |

There is no reject action (none is published). Clarifying while a response exists is an amendment of that version, so it also requires `doctor.response.amend` (P08).
