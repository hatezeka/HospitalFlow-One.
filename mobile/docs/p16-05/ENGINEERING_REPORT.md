# P16.05 engineering report — Nurse and Doctor interfaces

**Overall status: PASS. 20 / 20 criteria supported, on synthetic, contract-shaped evidence.**

- The Nurse workspace (partial checkpoint `3fd62fc`, published) was revalidated on P11 without reimplementation.
- The P11 contract package was verified by checksum and pinned; mobile was regenerated from it.
- The Doctor workspace is implemented on the 15 P08 operations, and the Patient → Nurse → Doctor → Patient chain runs through the app.
- The Doctor criteria rely on decision record **D-01**: the package is verified and owner-authorized, but **not published on GitHub** ([ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md#decision-record-d-01-verified-unpublished-p11-package)).
- No real backend integration, device validation, clinical acceptance or production readiness is claimed.

## What was done

| Area | Result |
|---|---|
| Partial checkpoint | Published (authorized): `3fd62fc70149b80871d4bb483f857f41afe95366`, verified with `git ls-remote` |
| Archive | SHA-256 `d061914b…` matches; 19 manifest checksums verified; commit `bae1b57…` ([CONTRACT_SOURCE.md](CONTRACT_SOURCE.md)) |
| Synchronization | Pinned inputs in `mobile/contracts/source/`, re-verified on every generate or check; 218 operations, 340 permission codes, 46 error codes. P11 is a strict superset of P07: 76 operations unchanged |
| F-02 | Nurse and Doctor share their own-context code; entry now also needs the P16.01 registry domain ([F01_RESOLUTION.md](F01_RESOLUTION.md)) |
| Doctor workspace | 7 routes, 7 screens, 15 operations ([SCREEN_OPERATION_MAPPING.md](SCREEN_OPERATION_MAPPING.md)) |
| Command model | Nurse runner generalised into the shared `CommandRunner`; used by both workspaces ([MUTATION_AND_VERSION_SAFETY.md](MUTATION_AND_VERSION_SAFETY.md)) |
| Localization | 132 new keys per language (sq, en); `workspace.deferred.body` reworded |
| Tests | 638 → 729, all pass; gate 16 / 16 exit 0; web Doctor 32 / 32, Nurse 22 / 22, P16.04 22 / 22, P16.03 24 / 24 ([TEST_EVIDENCE.md](TEST_EVIDENCE.md)) |

## Design, implementation and verified runtime behaviour

| Level | What it covers |
|---|---|
| **Design** | Stages and offers follow P07 clinical coordination and the P08 doctor lifecycle (`doctor-management-api.md` @ bae1b57) |
| **Implemented** | Nurse and Doctor screens; typed calls through the regenerated client; projections; shared command model; F-01 and F-02; UTC time; i18n |
| **Verified at runtime** | jest with the real router, session, `useHospitalApi`, `createApiClient` and a MOCK fetch; Expo web in Chromium with a synthetic backend; three platform exports. **Not verified:** a real backend, real Supabase, devices or simulators, screen readers |

## MOB-CARE matrix

| ID | Status | Evidence | Limitation |
|---|---|---|---|
| 01 Workspaces and checkpoint preservation | **PASS** | partial checkpoint published (`3fd62fc`); Nurse not reimplemented; patient, workflow, careRecords kept; 633 / 638 baseline tests kept, 5 replaced with reasons; regressions pass | workflow and careRecords remain shells |
| 02 Contract synchronization and compatibility | **PASS** (D-01) | archive and 19 checksums verified; pin re-verified by `contracts:check` / `api:check` (exit 0); P07 ⊂ P11 with 76 operations byte-identical; full gate | `bae1b57` not on GitHub (`PENDING_NETWORK`) |
| 03 Professional presentation, F-01 | **PASS** (revalidated) | F-01 tests unchanged and passing; F-02 added (4 catalog tests, doctor scenario A, 4 web checks) | a professional holding only shared codes sees no clinical workspace (fail closed) |
| 04 Nursing profile and department context | **PASS** (synthetic) | nurse scenario B; Nurse web 22 / 22 | names not published |
| 05 Nursing assignments and patients | **PASS** (synthetic) | nurse scenario B | — |
| 06 Nursing task inbox and detail | **PASS** (synthetic) | nurse scenario C; web | priority is operational only |
| 07 Nursing task execution | **PASS** (synthetic) | nurse scenario D; units; web | — |
| 08 Doctor-review escalation | **PASS** (synthetic) | nurse scenario E; doctor scenario E step 4; web | destinations limited to published departments |
| 09 Doctor profile and context | **PASS** (synthetic, D-01) | doctor scenario B; units; web home (code, role, department, specialization) | staff and department names not published |
| 10 Doctor patient and encounter presentation | **PASS** (synthetic, D-01) | doctor scenario B; web (assigned patient only, local record-code check, server filters) | — |
| 11 Doctor review inbox and detail | **PASS** (synthetic, D-01) | doctor scenario C (inbox, history, detail, versions, masking, malformed, unknown) | — |
| 12 Doctor review execution | **PASS** (synthetic, D-01) | doctor scenario C (accept, start, complete; conflicts; unknown outcome; premature completion refused); web | no reject operation exists, none offered |
| 13 Response, clarification and amendment | **PASS** (synthetic, D-01) | doctor scenario C; units; web (explicit outcome, clarification, amend of the effective version, stale amendment refused) | structured outcomes only; no free clinical text in the contract |
| 14 Effective-response acknowledgement and follow-up | **PASS** (synthetic, revalidated) | nurse scenario F; doctor scenarios C and E (exact version, obsolete refused, follow-up FINISH_TO_START); both web runs | — |
| 15 Patient–Nurse–Doctor coordination | **PASS** (synthetic) | doctor scenario E, 13 steps, every patient / nurse / doctor step app-driven; web coordination checks ([WORKFLOW_COORDINATION.md](WORKFLOW_COORDINATION.md)) | manager steps 2 and 13 are fixtures; one member holds all three code sets |
| 16 Mutation safety | **PASS** (synthetic, revalidated) | nurse D / F; doctor C; units; both web runs | exactly-once relies on the server's idempotency store (mocked) |
| 17 Authorization, privacy, isolation | **PASS** (synthetic, revalidated) | nurse G; doctor A and D; F-02; storage and host checks; bundle search | — |
| 18 Localization, accessibility, One Click | **PASS** (web / jest) | nurse H; doctor D (Albanian); sq/en light/dark screenshots; 320 px; ≥ 44 px targets | no screen-reader, device or native-speaker validation |
| 19 Regression, dependency, release | **PASS** | gate 16 / 16 exit 0; audit 0; 3 exports; 4 web runs | — |
| 20 Isolation, documentation, handoff | **PASS** | only `mobile/` changed; docs updated; [P16_06_HANDOFF.md](P16_06_HANDOFF.md) | Doctor work **not committed** (needs authorization) |

**Totals:** 20 PASS, 0 PARTIAL, 0 BLOCKED.

## Excluded claims

None of the following is claimed:
- publication of `bae1b57` on GitHub, or independent GitHub verification of it;
- real backend integration or real Supabase validation;
- physical-device or assistive-technology validation;
- clinical acceptance or production readiness.

The ML, NLP and LLM categories are not involved; nothing in P16.05 uses them.

## Known limitations

1. The P11 source commit is not published on GitHub (D-01). If the published bytes differ, the pin check fails.
2. No hospital time zone is published: instants are shown in UTC with a "UTC" label; the device zone is never used.
3. Staff, department and patient names are not published: codes and short references are shown.
4. The coordination chain in jest uses one member holding the patient, nurse and doctor codes; the manager steps are fixtures.
5. Doctor outcomes are the structured P08 enum; no clinical free text exists in the contract.
6. Workflow and Care records workspaces remain P16.03 shells; P11 operations of later packages are listed as deferred.
7. A professional whose codes are all shared (patient self-service, or nurse/doctor shared codes) sees no clinical workspace (fail closed).

## Repository state

- Branch `feature/hospitalflow-one-frontend`; HEAD and remote are `3fd62fc` (partial checkpoint).
- The Doctor work and the synchronization are uncommitted in the working tree, all inside `mobile/`.
- **No commit and no push** of this work: it needs separate authorization.
- P16.06 has not been started.
