# P16.06 + P16.06.01 — Acceptance criteria (MOB-OPS-01..20)

The catalog below is the **original, previously approved P16.06 catalog**. Identifiers and formulations are reproduced exactly; none is renamed, merged or weakened. P16.06.01 (INT-01 synchronization) adds no new identifiers. Its three specification deviations (SD-P16.06-01/02/03) are resolved *under* MOB-OPS-04, MOB-OPS-16 and MOB-OPS-11..16 (see `INT01_INTEGRATION_AND_SD_RESOLUTION.md`).

**MOB-OPS-02** keeps its original wording ("Verified P11 contract integration and operation traceability"). The verified INT-01 snapshot (`ea0aa30c`, archive SHA-256 `84e52a91…374a`) **supersedes and extends** P11 (`bae1b57`): every P11 operation is preserved, 95 are added, and exactly one authorization requirement changed intentionally (`changeCleaningPriority`). The criterion is evaluated against INT-01. Evidence is in `CONTRACT_SOURCE.md`.

## Status vocabulary (no status is inferred)

| Status | Meaning |
|---|---|
| **PASS** | Every piece of evidence the criterion requires was actually executed in this session, with the recorded exit codes. |
| **PARTIAL** | The implementation is complete and its logic was executed: pure tests ran through the harness, and source-level checks were run. Part of the mandatory evidence could not run. That part is the real Jest gate, rendered-UI tests, web verification, screenshots or exports. It is listed as **PENDING** in `TEST_EVIDENCE.md`. |
| **PENDING** | The criterion is essentially a validation gate that could not run in this environment. |

**P16.06.02 update (2026-12-07):** the official gate was run with real registry access. Every status below was re-evaluated against that evidence only; see `P16_06_02_VALIDATION.md`. The next paragraph is kept as the historical P16.06.01 record.

Historical (P16.06.01): the environment cause was the same for every non-PASS status: the npm registry is unreachable from the workspace (`getent hosts registry.npmjs.org` exit 2; `npm ping` exit 1; the account has network access disabled). As a result there is no `node_modules`, Jest, Expo, ESLint plugin set or audit. Nothing was installed from an untrusted source, TLS verification was never disabled, and no dependency changed (`git diff ae7304a -- mobile/package.json mobile/package-lock.json` is empty).

## Catalog

| ID | Criterion (exact formulation) |
|---|---|
| MOB-OPS-01 | Canonical Appointment and Cleaning interfaces and checkpoint preservation. |
| MOB-OPS-02 | Verified P11 contract integration and operation traceability. |
| MOB-OPS-03 | Authorized doctor, department and appointment-type discovery. |
| MOB-OPS-04 | Authoritative availability and calendar-time presentation. |
| MOB-OPS-05 | Patient appointment booking and self-service. |
| MOB-OPS-06 | Authorized reception appointment management. |
| MOB-OPS-07 | Doctor calendar and appointment management. |
| MOB-OPS-08 | Appointment confirmation, cancellation and rescheduling. |
| MOB-OPS-09 | Check-in, visit execution and appointment history. |
| MOB-OPS-10 | Appointment conflict, version and mutation-outcome safety. |
| MOB-OPS-11 | Patient and nurse Cleaning request integration. |
| MOB-OPS-12 | Authorized Cleaning worker workspace. |
| MOB-OPS-13 | Cleaning assignment and execution presentation. |
| MOB-OPS-14 | Checklist revision and execution-evidence integrity. |
| MOB-OPS-15 | Independent inspection and corrective-cleaning integration. |
| MOB-OPS-16 | Authorized Cleaning administration, schedules and occurrences. |
| MOB-OPS-17 | Professional authorization, privacy and cross-domain safeguards. |
| MOB-OPS-18 | Albanian and English localization, accessibility and One Click interaction. |
| MOB-OPS-19 | Complete regression, dependency security and release validation. |
| MOB-OPS-20 | Repository isolation, documentation and P16.07 handoff. |

## Matrix

Abbreviations used in the evidence column:

| Abbreviation | Meaning |
|---|---|
| `S-x` | scenario `x` in `src/features/ops/ops-scenarios.test.ts` |
| `U` | `src/features/ops/ops-units.test.ts` |
| `T` | `src/features/ops/hospital-time.test.ts` |
| `P` | `src/services/pagination/collect-pages.test.ts` |
| `H` | `src/session/hospital-metadata.test.ts` |
| `UI` | `src/features/ops/ops-ui.test.tsx`. Not executed in P16.06.01; **executed in P16.06.02**: 16 / 16 |
| `W..` | browser check in `web-verification-results.json` (P16.06.02, actual Chrome, synthetic backend) |

| ID | Implementation | Operations | Positive evidence (executed) | Negative evidence (executed) | Status | Remaining limitation |
|---|---|---|---|---|---|---|
| 01 | Two canonical workspaces, `appointments` and `cleaning` (audience `shared`), with 20 routes (9 + 11). Entry points come from the workspace catalog, the patient home (services list) and the nurse encounter rows. Checkpoints A–C were published and remote-verified; D is published after this commit | all 62 domain operations | `workspace-catalog.test.ts` 22/22; `U` "the Appointment workspace is shared"; remote SHA = local SHA for A, B and C | `U`: administrators without codes do not enter; the deferred areas stay unavailable (catalog test) | **PASS** | P16.06.02: real Jest 840/840 (render tests included); rendered navigation (navigation.test.tsx, ops-ui O); browser W01, W19, W20. Checkpoints A–D published and remote-verified |
| 02 | INT-01 import through the established scripts; generator fix for INT-01 `oneOf` arrays; client regenerated deterministically; operation-to-criterion map `APPOINTMENT_OPERATION_CRITERIA` / `CLEANING_*` | 313 (62 in scope) | `contracts:check` 0, `api:check` 0, generation 0 and byte-identical twice; `api-client.test.ts` contract test (313 ops, INT-01 hash, priority requirement); `U` "maps every published Appointment and Cleaning operation exactly once" | unknown or extra operations fail the inventory test; projections reject malformed shapes (`U` projections) | **PASS** | GitHub publication of the INT-01 source commit is not independently verified (the manifest says `PENDING_NETWORK`); see `CONTRACT_SOURCE.md` |
| 03 | `DepartmentSelect`, `TypeSelect`, `DoctorSelect` (complete bounded traversal); perspectives derived from `x-authorization` plus the backend perspective table | `listAppointmentDepartments`, `listAppointmentTypes`, `listAppointmentDoctors` | `S-A` discovery; `U` perspectives | `U` "a label never grants a perspective"; `S-M` refusal without codes | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W02–W04 (department, type and doctor discovery) |
| 04 | `GET /hospitals/context/metadata` in the session (`hospital: HospitalMetadata`), stale-answer discard, retry, fail-closed zone; `hospital-time.ts` (LocalDate, LocalTime, instant and offset kept apart; repeated and nonexistent times); `HospitalZoneGate`; availability day windows in the hospital zone | `getHospitalContextMetadata`, `searchAppointmentAvailability`, calendar operations | `H` 7/7; `T` 16/16; `S-E` (2) | `H`: invalid zone, foreign hospital id, failure → unavailable and **never** the device zone; `T`: nonexistent time is reported and never moved; `UI` E (PENDING) | **PASS** (SD-P16.06-03 resolved in implementation) | P16.06.02: real Jest 840/840 (render tests included); ops-ui E (3); browser W02, W10, W22 (device Asia/Tokyo never replaces Europe/Berlin) |
| 05 | Book (self), own bookings, detail, self cancel and reschedule, history; availability is shown as **non-guaranteed** until the server answers | `bookOwnAppointment`, `listAppointmentBookings`, `getAppointmentBooking`, `cancel…`, `reschedule…`, `listAppointmentBookingHistory` | `S-A` (2) | `S-A` "never sends a patient identity on self-booking"; `S-D` slot taken | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W03–W06 (one POST, no patient identity, atomic reschedule) |
| 06 | Reception queue per department, exact record-code lookup, assisted booking, confirm, reject, cancel, reschedule, check-in, no-show (offered only after `endsAt`) | `lookupAppointmentPatient`, `bookAssistedAppointment`, `confirm…`, `reject…`, `cancel…`, `reschedule…`, `checkInAppointment`, `recordAppointmentNoShow` | `S-B` (2); `U` commands per status | `S-B` foreign department not visible; `U` no-show not offered before the end | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W07, W08. Assisted booking and record-code lookup are covered by S-B in the real run, not driven in the browser |
| 07 | Own calendars, calendar detail with schedules and exceptions under `calendarRevision`, doctor visits list | `listOwnAppointmentCalendars`, `getAppointmentCalendar`, `list/create/retire` schedules and exceptions | `S-C`; `S-D` calendar revision; `S-E` exception offset | `S-D` stale revision refused | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W09, W10 (calendar zone and revision) |
| 08 | Per-perspective commands; atomic Reschedule (one server command, never cancel + book) | `confirm…`, `reject…`, `cancel…`, `rescheduleAppointmentBooking` | `S-B`; `U` P09 lifecycle | `S-D` failed reschedule keeps the original booking | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W06–W08 |
| 09 | Check-in, start, complete, no-show; booking history | `checkInAppointment`, `startAppointmentVisit`, `completeAppointmentVisit`, `recordAppointmentNoShow`, `listAppointmentBookingHistory` | `S-B`, `S-C` | `S-C` only the assigned doctor's checked-in visit can be started | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W08, W09 (history events) |
| 10 | `useIdempotentCommand` with the same key for the same unresolved action (`sameAppointmentAction`); expected versions and calendar revisions; unknown outcome reconciled by reading; no automatic retry | all appointment commands | `S-N` (2); `S-D` (2) | `S-N` lost response → one booking; reads carry no key | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W38 (all 17 writes keyed, no read keyed). Real PostgreSQL concurrency is **not** claimed |
| 11 | Patient self request (current encounter), nurse-assisted request from active encounter rows, operational request, request detail, progress and history; no legacy table access | `createOwnCleaningRequest`, `createNurseAssistedCleaningRequest`, `createOperationalCleaningRequest`, `listCleaningRequests`, `getCleaningRequest`, `listCleaningRequestHistory`, `listCleaningLocations`, `listCleaningCategories` | `S-F` | `S-F` no room substitution; grep: `kerkesat_pastrimit` appears only in comments stating it is not used | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W11, W15. The nurse-assisted request is covered by S-F in the real run, not driven in the browser |
| 12 | Worker context (`/workers/me`), assigned inbox, task detail, respond, start, checklist, submit | `listOwnCleaningWorkerContext`, `listCleaningTasks`, `getCleaningTask`, `respondToCleaningAssignment`, `startCleaningTask` | `S-G`; `U` worker | `U` respond only to an own offer | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W13 |
| 13 | Assignment list, eligible workers, assign and reassign, attempts, current assignment | `listCleaningAssignments`, `listEligibleCleaningWorkers`, `assignCleaningWorker`, `listCleaningAttempts` | `S-G`, `S-H` | `U` closed or cancelled work offers nothing | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W12, W13 |
| 14 | Checklist bound to the task's revision; immutable item evidence; submit only when the mandatory steps are recorded; administrator revisions never change existing work | `getCleaningTaskChecklist`, `recordCleaningChecklistItem`, `submitCleaningForInspection`, checklist template and revision operations | `S-G`; `S-I` "existing work keeps its revision"; `U` revision drafts | `S-G` submit refused while mandatory steps are missing | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W13 (submit blocked while a mandatory step is missing) |
| 15 | Inspection inbox, independent decision, rejection into a corrective attempt that preserves failed evidence, closure | `listPendingCleaningInspections`, `decideCleaningInspection`, `finishCleaningRequest` | `S-H` (2) | `S-H` and `U`: no self-approval | **PASS** | P16.06.02: real Jest 840/840 (render tests included); browser W13, W14 (no self-approval; independent inspection and closure) |
| 16 | Supervisor departments (INT-01) without a worker identity; department picker (auto-select when single); schedules, revisions, occurrences (manual generation); checklist administration only with its own operation codes | `listOwnCleaningSupervisorDepartments`, schedule and occurrence operations, checklist operations | `S-I` (3); `S-J`; `U` cleaning perspectives | `S-I` revocation removes the context; checklist catalogue denied from supervisor context; `S-J` DST gap, wrong weekday and duplicates refused | **PASS** (SD-P16.06-02 resolved in implementation) | P16.06.02: real Jest 840/840 (render tests included); ops-ui I (2); browser W12 (department auto-selected, no worker record read). Schedule, occurrence and checklist-administration screens are covered by S-I, S-J and U in the real run, not driven in the browser |
| 17 | Visibility from `x-authorization` only; perspective tables; F-01/F-02 preserved; zero requests on denied screens; hospital isolation; priority requires all three codes | all | `S-K` 8 masks; `U` priority combinations 8; `S-M` (2) | `S-M` foreign hospital refused; `UI` M (PENDING) | **PASS** (SD-P16.06-01 resolved in implementation) | P16.06.02: real Jest 840/840 (render tests included); ops-ui M (8) and K (2); browser W16–W18, W35–W41 |
| 18 | 441 `ops.*` keys in Albanian and English (exact key parity, no empty values); existing design system; `CommandRunner` confirmations; accessible labels | — | parity check (diff exit 0, 0 empty values) | — | **PASS** | P16.06.02: browser W23–W34 (sq/en × light/dark × 390/320 px, no overflow, touch targets ≥ 44 px, `<html lang>`); F-WEB-01/02/03 corrected. VoiceOver and TalkBack on physical devices: not performed, not claimed |
| 19 | — | — | Harness: 0 regressions against the `ae7304a` baseline; stubbed `tsc` with 0 new non-artifact errors | — | **PASS** | P16.06.02 gate: `npm ci`, typecheck, lint, Jest 840/840 with coverage, inventory 0 regressions, both audits 0, Android/iOS/web exports, bundle isolation (see `P16_06_02_VALIDATION.md`). The online `expo install --check` lists three newer patch releases (not applied; this needs approval) |
| 20 | All changes are under `mobile/` (`git diff --name-only ae7304a` outside `mobile/`: none); docs in `docs/p16-06/`; `P16_07_HANDOFF.md` (130 operations generated from the pinned OpenAPI) | — | isolation diff; handoff table counts 66 + 25 + 39 = 130 | no backend, QA, migration, root or branch change | **PASS** | P16.06.02 changes are confined to `mobile/`; no workflow, setting, backend or other branch changed |

## Consolidated result

### P16.06.02 (current)

| Status | Count | IDs |
|---|---|---|
| PASS | **20** | 01–20 |
| PARTIAL | 0 | — |
| PENDING | 0 | — |

**20 / 20 engineering acceptance** is met on the evidence in `P16_06_02_VALIDATION.md`:

- the official gate, with exit codes;
- Jest 840 / 840;
- 0 regressions;
- 0 vulnerabilities;
- three exports;
- bundle isolation;
- browser verification 41 PASS, 0 FAIL, 1 NOT TESTED.

The browser NOT TESTED item is W21, the P16.05 Doctor workspace. Its regression is covered by the real Jest run, so no criterion depends on it.

This is engineering acceptance against synthetic, contract-enforcing doubles. It does not claim:

- real backend integration;
- PostgreSQL concurrency;
- physical devices;
- VoiceOver or TalkBack;
- independent GitHub verification of the INT-01 source commit.

University criteria are checked separately (AGENTS.md §14).

### P16.06.01 (historical)

| Status | Count | IDs |
|---|---|---|
| PASS | 2 | 02, 20 |
| PARTIAL | 17 | 01, 03–18 |
| PENDING | 1 | 19 |
