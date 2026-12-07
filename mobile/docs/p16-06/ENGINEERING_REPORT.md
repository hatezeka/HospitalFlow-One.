# P16.06 + P16.06.01 — Engineering report

**Package:** a complete reimplementation of Appointment and Cleaning with INT-01 contract integration.
**Branch:** `feature/hospitalflow-one-frontend`.
**Start:** `ae7304a`.
**Checkpoints:** A `d1583121`, B `eb5a570e`, C `204f2ef0`, D (this commit).

**Consolidated status after P16.06.02: 20 PASS out of 20** (engineering acceptance). The official gate ran with real registry access, and its evidence is in `P16_06_02_VALIDATION.md`.

P16.06.02 corrected six defects:

- ENV-01: CRLF checkout on Windows;
- T-01: launch-time deep links used in scenarios M, I and K;
- T-02: Jest timeout under load;
- F-WEB-01: Albanian dates depended on the engine's `Intl` data;
- F-WEB-02: `<html lang>`;
- F-WEB-03: Albanian browser detection.

Historical, P16.06.01: 2 PASS, 17 PARTIAL, 1 PENDING, because the gate could not run in the cloud workspace.

## Scope delivered

| Area | Delivered |
|---|---|
| Contract | The INT-01 snapshot pinned and verified (313 operations, 340 codes); generator union fix; deterministic client |
| Hospital metadata | `getHospitalContextMetadata` in the session; name and IANA zone with fail-closed states; stale-answer discard; retry; header and account screen |
| Hospital time | LocalDate, LocalTime, instant and offset kept apart; DST gaps and repeats; hospital-local day windows |
| Appointment (26 ops) | Patient: departments, types, doctors, availability, self booking, own bookings, detail, cancel, atomic reschedule, history. Reception: department queue, record-code lookup, assisted booking, confirm, reject, cancel, reschedule, check-in, no-show. Doctor: own calendars, schedules and exceptions under `calendarRevision`, visits, start, complete |
| Cleaning (36 ops) | Patient self request and nurse-assisted request (from encounter rows); operational request; request progress and history. Worker: context, inbox, respond, start, checklist evidence, submit. Supervisor (INT-01 departments, no worker identity needed): assignment, priority (three codes), inspections, independent approve or reject with corrective attempts, close or cancel, schedules, revisions, manual occurrences. Administrator: checklist templates, revisions, publication |
| Pagination | Bounded complete traversal with explicit truncation; cursor-loop refusal in both mechanisms |
| Navigation | Two `shared` workspaces and 20 routes; entry points from the patient home and nurse encounters; INT-01 deferred areas |
| Localization | 441 `ops.*` keys in Albanian and English with exact parity |
| Tests | 5 new pure test files (91 tests) and 2 strengthened tests, executed in the harness; 1 render test file (`ops-ui.test.tsx`) written, with its execution PENDING |
| Documentation | This directory |

## SD resolution

All three specification deviations are resolved in the implementation; their rendered confirmation is PENDING. Details are in `INT01_INTEGRATION_AND_SD_RESOLUTION.md`.

- **SD-P16.06-01:** the priority action requires all three codes.
- **SD-P16.06-02:** supervisor departments work without a worker identity.
- **SD-P16.06-03:** the hospital zone comes from authoritative metadata.

## Files

Changed relative to `ae7304a`: **79 files** before this checkpoint (50 added, 29 modified), all under `mobile/`. Checkpoint D adds the documentation in this directory and modifies `OpsShared.tsx`, `AppointmentScreens.tsx`, `AppointmentShared.tsx`, `ops-scenarios.test.ts` and `ops-ui.test.tsx`.

Main new modules:

- `src/features/ops/` (`hospital-time`, `ops-access`, `OpsShared`)
- `src/features/appointments/`
- `src/features/cleaning/`
- `src/services/pagination/collect-pages.ts`, `use-all-pages.ts`
- `src/session/hospital-timezone.ts`
- `src/test-utils/ops-backend.ts`
- `src/localization/resources/ops.{sq,en}.ts`
- 20 routes under `src/app/(app)/{appointments,cleaning}/`

## Isolation

- No change outside `mobile/`.
- No backend, QA, migration, `AGENTS.md` or root change.
- No other branch touched.
- No real infrastructure or patient data; synthetic identifiers only.
- No dependency change.
- No legacy direct database access.

## Limitations

1. The official gate is PENDING (`TEST_EVIDENCE.md` §4). The cause is that the registry is unreachable; nothing was installed from an unverified source.
2. Render-level behaviour has not been executed. This covers the zero-request denial on screen, the zone gate, the priority explanation and navigation.
3. Web verification, the 320 and 390 px layouts, light and dark screenshots, and native and assistive-technology checks have not been performed.
4. The synthetic backend validates contract behaviour, not PostgreSQL concurrency.
5. The GitHub publication of the INT-01 backend commit has not been independently verified (the manifest says `PENDING_NETWORK`).

## Readiness for P16.07

The handoff is ready (`P16_07_HANDOFF.md`, 130 operations). P16.07 has **not** been started. It is recommended that the PENDING gate run first.
