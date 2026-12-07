# INT-01 integration evidence and SD-P16.06 resolution

Provenance, hashes, import commands and P11 → INT-01 compatibility are in `CONTRACT_SOURCE.md`. This document records how the snapshot is consumed and how each specification deviation is closed.

## Integration evidence

| Item | Evidence |
|---|---|
| Snapshot pinned verbatim | `contracts/source/SOURCE.json` and `openapi.json` (SHA-256 `6fdc76ba…8805`), committed in checkpoint A `d1583121` |
| Generated client | 313 operations; `x-authorization` per operation in `OPERATIONS[id].authorization`; deterministic (two runs byte-identical) |
| Generator correctness fix | INT-01 is the first snapshot with `oneOf` arrays of object literals. `wrap()` produced `readonly {…}\|{…}[]` (TS1354) and lost `&`/`\|` precedence. The new `isSingleObjectLiteral` helper parenthesizes unions and `Schema_*` references safely. The fix shipped in checkpoint B `eb5a570e`, and `api:check` still exits 0 |
| Workspace partition | Every one of the 313 operations is covered: by a workspace, by `COVERED_FEATURES`, or by `DEFERRED_CONTRACT_AREAS` (Ambulance 66, Emergency Dispatch 25, Emergency Team 39, Internal Transport 29). The catalog test enforces this |
| Domain use | 62/62 Appointment and Cleaning operations are mapped to screens (`SCREEN_OPERATION_MAPPING.md`), and the unit test "maps every … exactly once" enforces the mapping |

## SD-P16.06-01: the priority action needs all three permissions

| | |
|---|---|
| Deviation | P11 published `changeCleaningPriority` as ALL(`cleaning.priority.manage`). The backend SQL also requires the two workflow priority codes, so a UI gated on one code could offer an action that always fails. |
| INT-01 | ALL(`cleaning.priority.manage`, `workflow.request.priority.manage`, `workflow.task.priority.manage`) |
| Implementation | `canChangeCleaningPriority = canOp(p, 'changeCleaningPriority')` reads the **generated** requirement; no code list is hard-coded per role. `PriorityExplanation` names the missing codes (`missingCodes`) when the action is hidden. |
| Evidence | `U` 8/8 combinations (only the full set offers the action); scenario K: 8 masks against a backend that enforces the same requirement, so client and server agree on every mask; `api-client.test.ts` asserts the three-code requirement |
| Status | **Resolved in implementation.** The rendered check (`UI` K) is PENDING the Jest gate. |

## SD-P16.06-02: supervisor departments without a worker identity

| | |
|---|---|
| Deviation | Under P11 the only department context was `/cleaning/workers/me`. A cleaning supervisor without a cleaning-worker record therefore had no department to work in. |
| INT-01 | `listOwnCleaningSupervisorDepartments`: `GET /api/v1/hospitals/cleaning/supervisors/me/departments`, ALL(`cleaning.schedule.manage`), a cursor collection of `{departmentId, code, name}` |
| Implementation | `useSupervisorDepartments` (complete bounded traversal) and `CleaningDepartmentPicker` (auto-selects a single department). Supervisor task, inspection and schedule screens use **only** this context. No worker identity is created or required. Checklist administration is evaluated separately (`canChecklistAdministration` / `canPublishChecklist`) and is never implied by supervisor context. |
| Evidence | Scenario I (3 tests): a supervisor with no worker record reads its departments and department work; the checklist catalogue stays denied; revoking `cleaning.schedule.manage` removes the context on the next request; an administrator publishes a revision while existing work keeps its revision. `U` "supervisor context is independent of any cleaning-worker record" and "checklist administration is never implied". |
| Status | **Resolved in implementation** (MOB-OPS-16). The render check (`UI` I) is PENDING. |

## SD-P16.06-03: authoritative hospital time zone

| | |
|---|---|
| Deviation | P11 published no hospital time zone. Availability days and calendar times would otherwise have needed the device zone, which the package forbids. |
| INT-01 | `getHospitalContextMetadata`: `GET /hospitals/context/metadata`, boundary `hospital-context`, `X-Hospital-Id` required. The response is `{hospital:{hospitalId, name (1–200), timeZone (1–64)}}` with `additionalProperties: false`. |
| Implementation | The session loads the metadata after selecting a hospital, with the same context generation and signal. A late answer for an earlier hospital is discarded. An unexpected shape, a foreign `hospitalId` or a zone that `Intl` cannot apply all lead to `unavailable`, with an explicit reason. `retryMetadata()` is available. Failures go through the central authorization handling. `HospitalZoneGate` blocks availability search and calendar editing until the zone is available. **The device zone is never used.** |
| Evidence | `H` 7/7; `T` 16/16; scenario E (2) |
| Status | **Resolved in implementation** (MOB-OPS-04). The render check (`UI` E) is PENDING. |
