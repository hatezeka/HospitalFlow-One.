# P16.05 — Screen inventory and screen-to-operation mapping

All screens live in `src/features/nursing/screens/`. The routes are under `src/app/(app)/nursing/`.

Every screen is wrapped in `NursingScreen`. When the screen's required operation cannot be presented for the current permissions, that frame renders `AccessDenied` and mounts **no data hook**, so no request is started.

Each section inside a screen is gated on its own operation (`useNursingAccess().can(key)`). Gating is not done per role.

## Nurse workspace (implemented)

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
| `/` (chooser) | Nursing tile → `/nursing`. A member whose only workspace is the patient workspace is `<Redirect>`ed to `/patient` (F-01). |
| `/workspace/nursing` | Redirects to `/nursing`; the P16.03 shell is replaced. Other areas keep the shell. |
| `/patient` | Unchanged screens. The "home" target is now `/patient` whenever the patient workspace can be entered. |

### Navigation

- N1 has a **Home** button (`workspace-home`), shown only when more than one workspace is visible. It replaces the route with `/`, as the P16.03 shell's button did.
- N2, N4, N6 and N7 return to N1.
- Account and sign-out stay in the shared header.
- `isResumablePath` accepts:
  - the fixed nursing paths;
  - a single canonical UUID segment for tasks, patients and reviews.
  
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

## Doctor workspace

Not implemented. It is BLOCKED by the missing contract; see [CONTRACT_SOURCE.md](CONTRACT_SOURCE.md#doctor-boundary-mob-care-0913-blocked). No route, screen or tile exists, and the P16.01 registry lists "doctor" as deferred.
