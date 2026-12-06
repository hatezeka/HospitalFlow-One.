# P16.05 engineering report — Nurse and Doctor interfaces

**Overall status: NOT PASS — PARTIAL / BLOCKED.**

- The Nurse workspace is implemented on the published P07 contract and verified with synthetic, contract-shaped evidence.
- The mandatory Doctor capabilities (MOB-CARE-09..13) are **BLOCKED**: the Doctor Management contract (P08, in local P11 `bae1b57…`) is not published.
- Per the rule fixed before implementation, P16.05 is not declared PASS.

## What was done

| Area | Result |
|---|---|
| P16.04 publication | `c053695fac2ac587d24958f68f63fa021d3685d5` pushed to `feature/hospitalflow-one-frontend` (authorized) |
| Contract availability | Remote architecture branch is still P07 `9744482`; P11 is not published. No sync was performed ([CONTRACT_SOURCE.md](CONTRACT_SOURCE.md)) |
| F-01 | Corrected through operation metadata: fail closed, no role names, route gating as well as visibility ([F01_RESOLUTION.md](F01_RESOLUTION.md)) |
| Nurse workspace | 7 routes and 7 screens over 21 P07 operations ([SCREEN_OPERATION_MAPPING.md](SCREEN_OPERATION_MAPPING.md)) |
| Doctor workspace | Explicit boundary module; nothing fabricated |
| Mutation safety | One shared idempotent-command model for patient and nurse ([MUTATION_AND_VERSION_SAFETY.md](MUTATION_AND_VERSION_SAFETY.md)) |
| Time | Hospital zone not published → UTC with an explicit label; the device zone is no longer used (P16.04 used it) |
| Localization | 180 new keys per language (sq, en); `patient.time.deviceZone` removed |
| Tests | 560 → 638, all pass; full gate 16 / 16 exit 0; web 22 / 22 + regression 22 / 22 and 24 / 24 ([TEST_EVIDENCE.md](TEST_EVIDENCE.md)) |

## Design, implementation and verified runtime behaviour

| Level | What it covers |
|---|---|
| **Design** | The coordination stages and the action presentation follow the P07 coordination document. The Doctor workspace is designed only as a list of capabilities (`DOCTOR_CAPABILITIES`) |
| **Implemented** | Nurse screens; typed calls; projections; command model; F-01; UTC time; i18n |
| **Verified at runtime** | jest, with the real router, session, client and a mock fetch; Expo web in Chromium with a synthetic backend; three platform exports. **Not verified:** a real backend, real Supabase, devices or simulators, screen readers |

## MOB-CARE matrix

| ID | Status | Evidence | Limitation |
|---|---|---|---|
| 01 Workspaces and checkpoint preservation | **PASS** | P16.04 published (`c053695`); the patient, workflow and careRecords areas are kept; 558 / 560 baseline tests unchanged, 2 replaced for F-01; P16.03 and P16.04 web regressions pass | workflow and careRecords remain shells |
| 02 Contract synchronization and compatibility | **PARTIAL** | P07 verified by hashes, `contracts:check` and `api:check` exit 0; every used operation verified as published, protected and idempotent (unit test) | P11 not published → no sync; doctor contract absent |
| 03 Professional presentation and F-01 | **PASS** | 6 catalog tests, 2 patient tests, scenario A, 2 web checks | a professional holding only patient-shared codes is hidden (fail closed) until audience metadata exists |
| 04 Nursing profile and department context | **PASS** (synthetic) | scenario B; web home | no names published (codes and references only) |
| 05 Assignments and patient collections | **PASS** (synthetic) | scenario B; cursor pagination; server filters | — |
| 06 Task inbox and detail | **PASS** (synthetic) | scenario C; web screenshots 02–04 | priority is operational only |
| 07 Nursing task execution | **PASS** (synthetic) | scenario D; units; web accept and start | follow-up execution uses the generic task flow |
| 08 Doctor-review escalation | **PASS** (synthetic) | scenario E; web review request | destinations limited to the task department and own departments |
| 09 Doctor profile and context | **BLOCKED** | `doctorBoundaryStatus()` = blocked; contract has 0 doctor operations | needs the P08 contract |
| 10 Doctor patient and encounter presentation | **BLOCKED** | same | same |
| 11 Doctor review inbox and detail | **BLOCKED** | same | same |
| 12 Doctor review execution | **BLOCKED** | same | same |
| 13 Doctor response, clarification and amendment | **BLOCKED** | same | same |
| 14 Effective-response acknowledgement and follow-up | **PASS** (synthetic, nurse side) | scenario F; web acknowledgement checks | doctor side SIMULATED |
| 15 Patient–Nurse–Doctor coordination integrity | **PARTIAL** | scenario I (12 stages) | stages 7, 8, 10 and the doctor's completion are SIMULATED; stage 2 is a fixture |
| 16 Mutation safety | **PASS** (synthetic) | scenario D and F; units; 4 web checks | exactly-once relies on the server's idempotency store (mocked) |
| 17 Authorization, privacy and isolation | **PASS** (synthetic) | scenario G; web storage and host checks; bundle search | — |
| 18 Localization, accessibility, One Click | **PASS** (web / jest) | scenario H; sq/en screenshots; 320 px; ≥ 44 px targets; accessible names | no screen-reader, device or native-speaker validation |
| 19 Regression, dependency and release validation | **PASS** | gate 16 / 16 exit 0; audit 0; 3 exports; regressions | — |
| 20 Isolation, documentation and handoff | **PASS** | only `mobile/` changed; docs in `docs/p16-05`; [P16_06_HANDOFF.md](P16_06_HANDOFF.md) | P16.05 is **not committed** (no authorization) |

**Totals:** 13 PASS, 2 PARTIAL, 5 BLOCKED.

## Excluded claims

None of the following is claimed:
- clinical acceptance;
- production readiness;
- physical-device or assistive-technology validation;
- real Supabase validation;
- real backend integration;
- a working Doctor workspace.

The ML, NLP and LLM categories are not involved; nothing in P16.05 uses them.

## Known limitations

1. P07 publishes no hospital time zone, so instants are shown in UTC with a "UTC" label.
2. No staff, department or patient names are published, so short references are shown.
3. Escalation and review destinations are limited to the task's department and the nurse's own published departments.
4. The follow-up task (`nursing.follow.up.execute`) is worked through the generic task screens.
5. The workflow and careRecords workspaces remain P16.03 shells.
6. The doctor side exists only as SIMULATED steps in mocks.
7. A professional whose codes are all shared with patient self-service sees no professional workspace (fail closed).
8. Branch coverage is 90.28 %, 0.62 points lower than P16.04, because of defensive projection branches.

## Repository state

- Branch `feature/hospitalflow-one-frontend`; HEAD is `c053695` (P16.04).
- P16.05 is uncommitted in the working tree: 15 files modified plus new files, all inside `mobile/`.
- **No commit and no push** of P16.05, which awaits separate authorization.
- P16.06 has not been started.
