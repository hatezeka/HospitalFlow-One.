# P16.05 — Contract provenance and Doctor boundary

## Contract used: P07 (unchanged since P16.03)

| Item | Value |
|---|---|
| Checkpoint | `974448236df38211f291b32618c1d18f4d2878e2` — `chore(checkpoint): capture validated HospitalFlow One P07 backend` (`feature/hospitalflow-one-architecture`) |
| `docs/architecture/openapi.json` | SHA-256 `ad2f634c5d5f983ad70a3d4f4990755c7f8b52d58fda821681a37c9a26b280e4` — 76 operations (same bytes in the working tree and in `git show 9744482:…`) |
| `docs/architecture/clinical-coordination.md` | SHA-256 `7af8f864fa541391a848a4735a7db083fa6f955ae6a60a5f44eef91093c3f2ea` (coordination rules used below; identical to 9744482) |
| `mobile/src/services/api/generated/openapi.generated.ts` | SHA-256 `2a6e71a79ff86b52cd38804659064f405b5c5424637d9b00cfde754a4a64d90e`; `npm run api:check` exit 0 |
| `mobile/src/access/permission-codes.generated.ts` | SHA-256 `3eef796a6c580ba04529cbf75cddbd3f94f4e138ede5cbe640dce72f236e3e6a`; 340 codes; `npm run contracts:check` exit 0 |
| `mobile/src/services/api/error-codes.generated.ts` | SHA-256 `a700f2988f164b471fc7ba23eec1f76a42277c3e7372380e91dfb1f4a4bda11e`; 46 codes |
| Local `docs/architecture` + `backend` vs P07 | `git diff --quiet 9744482 -- docs/architecture backend` → identical |

No generated file was regenerated or edited in P16.05.

## Synchronization check (read-only, 2026-12-06)

`git ls-remote origin` (read-only):

| Ref | Commit |
|---|---|
| `feature/hospitalflow-one-architecture` | `974448236df3…` (P07 — unchanged) |
| `feature/hospitalflow-one-frontend` | `c053695fac2a…` (P16.04 publication) |
| `feature/hospitalflow-one-independent-qa` | `a48d73fe6185…` |
| `feature/hospitalflow-one-rbac-laptop` | `91795baab44b…` |
| `master` / `HEAD` | `97a362a0b526…` |

The P11 checkpoint `bae1b57…` (which contains P08 Doctor Management) is **not published**. A fetch of the object fails with "not our ref", and the GitHub commits API answers 422. Neither the architecture nor the QA branch carries a different OpenAPI: `git show a48d73f:docs/architecture/openapi.json | sha256sum` gives `ad2f634c…`. **No synchronization was performed.** Nothing was merged, copied or modified outside `mobile/`.

## Operations used by the Nurse workspace (all P07, all verified in the generated client)

See [SCREEN_OPERATION_MAPPING.md](SCREEN_OPERATION_MAPPING.md) for the per-screen use. The keys are the ones in `NURSING_OPERATIONS` (`src/features/nursing/nursing-contracts.ts`).

| Key | Operation | Method | Path | Permission requirements (contract) |
|---|---|---|---|---|
| context | `readOwnNursingContext` | GET | `/api/v1/hospitals/nursing/me` | ALL(encounter.read.assigned) |
| departments | `listOwnNursingDepartmentAssignments` | GET | `/api/v1/hospitals/nursing/me/departments` | ALL(encounter.read.assigned) |
| patients | `listNursingAssignedPatients` | GET | `/api/v1/hospitals/nursing/patients` | ALL(patient.record.read.assigned, encounter.read.assigned) |
| patientEncounters | `listNursingAssignedEncounters` | GET | `/api/v1/hospitals/nursing/patients/{patientId}/encounters` | ALL(patient.record.read.assigned, encounter.read.assigned) |
| assignments | `listNursingAssistanceAssignments` | GET | `/api/v1/hospitals/nursing/assignments` | ALL(encounter.read.assigned, workflow.request.read.assigned, workflow.task.read.assigned, workflow.task.execute) |
| assistance | `readNursingAssignedPatientAssistance` | GET | `/api/v1/hospitals/nursing/requests/{requestId}/assistance` | same as assignments |
| careTeam | `listEncounterCareTeam` | GET | `/api/v1/hospitals/encounters/{encounterId}/care-team` | ALL(encounter.read.assigned) |
| tasks | `listAssignedWorkflowTasks` | GET | `/api/v1/hospitals/workflow/tasks` | ALL(workflow.task.read.assigned) |
| task | `readWorkflowTask` | GET | `/api/v1/hospitals/workflow/tasks/{taskId}` | ALL(workflow.task.read.assigned) |
| accept | `acceptWorkflowAssignment` | POST | `/api/v1/hospitals/workflow/assignments/{assignmentId}/accept` | ALL(workflow.task.accept, workflow.task.read.assigned) |
| reject | `rejectWorkflowAssignment` | POST | `/api/v1/hospitals/workflow/assignments/{assignmentId}/reject` | ALL(workflow.task.reject) |
| start | `startWorkflowTask` | POST | `/api/v1/hospitals/workflow/requests/{requestId}/tasks/{taskId}/start` | ALL(workflow.task.read.assigned, workflow.task.execute) |
| submit | `submitWorkflowTask` | POST | `/api/v1/hospitals/workflow/tasks/{taskId}/submit` | ALL(workflow.task.read.assigned, workflow.task.execute) |
| complete | `completeWorkflowTask` | POST | `/api/v1/hospitals/workflow/tasks/{taskId}/complete` | ALL(workflow.task.read.assigned, workflow.task.execute) |
| escalate | `escalateWorkflowTask` | POST | `/api/v1/hospitals/workflow/tasks/{taskId}/escalations` | ALL(workflow.task.escalate) |
| escalations | `listWorkflowTaskEscalations` | GET | `/api/v1/hospitals/workflow/tasks/{taskId}/escalations` | ANY(workflow.task.escalate, workflow.task.escalation.resolve) + ALL(workflow.task.read.assigned) |
| requestReview | `requestNursingDoctorReview` | POST | `/api/v1/hospitals/nursing/tasks/{taskId}/doctor-review` | ALL(encounter.read.assigned, nursing.review.escalate) |
| review | `readNursingDoctorReview` | GET | `/api/v1/hospitals/nursing/reviews/{reviewId}` | ALL(encounter.read.assigned, clinical.coordination.history.read) |
| acknowledge | `acknowledgeNursingDoctorResponse` | POST | `/api/v1/hospitals/nursing/responses/{responseId}/acknowledge` | ALL(encounter.read.assigned, nursing.response.acknowledge) |
| clarify | `clarifyNursingDoctorResponse` | POST | `/api/v1/hospitals/nursing/responses/{responseId}/clarify` | ALL(encounter.read.assigned, nursing.clarification.respond) |
| resolve | `resolveNursingDoctorReview` | POST | `/api/v1/hospitals/nursing/reviews/{reviewId}/resolve` | ALL(encounter.read.assigned, nursing.response.acknowledge) |

All POST operations declare `idempotencyKey: true` and a `version` body field in P07. The app sends both, and never sends anything else.

## Doctor boundary (MOB-CARE-09..13): BLOCKED

The only P07 operations whose identifiers mention a doctor are the five **nurse-side** `/nursing/*` operations above. The contract has no `/doctor*` path, and none of the following:

- a doctor profile, departments or specializations;
- doctor patient or encounter views;
- a review inbox or review detail for the doctor;
- an accept, start or complete action on a review;
- response submission, clarification request or amendment.

`src/features/doctor/doctor-boundary.ts`:

- lists the 14 capabilities that the Doctor workspace needs (`DOCTOR_CAPABILITIES`, mapped to MOB-CARE-09..13);
- derives `publishedDoctorOperations()` from the generated contract, which returns `[]` for P07;
- reports `doctorBoundaryStatus()` = `blocked / contractUnavailable`.

The status is never inferred from permission codes, even though P07's permission catalogue contains doctor-sounding codes.

The P16.01 registry keeps "doctor" as a deferred, non-navigable area. **No doctor endpoint, schema, permission or response was created.**

In the synthetic coordination test (scenario I), the doctor's steps are performed by the *mock* (`nursing.doctor.accept / respond / complete`) and are labelled SIMULATED.

## Values the contract does not publish

| Value | Consequence |
|---|---|
| Hospital IANA time zone | Instants are shown in **UTC, with an explicit "UTC" label**. The device time zone is never substituted. P16.04 had labelled device-zone times; this is corrected in P16.05 (`useInstantText`). |
| Staff, department, ward and patient names | Only staff codes, record codes and short identifier references (last 8 hex) are shown, with a caption that names are not yet published. |
| Clinical content of a doctor response | Not in P07. Only the structured outcome is shown; no diagnosis, order or treatment is shown. |
