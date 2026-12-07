# P16.07 — Implementation ledger

Persistent record of actual progress. Every entry names the evidence it rests on. Nothing in this file is inferred.

## Authorization and boundaries

- P16.07 authorized by the maintainer (2026-12-07), including preliminary stabilization S-A (W21), S-B (`formatInstant`) and S-C (three Expo patch updates only).
- No commit or push without separate authorization. GitHub Actions is not activated. All changes stay under `mobile/`.
- The backend workspace developed by Codex is neither read nor modified.

## Baseline (verified)

| Item | Value | Evidence |
|---|---|---|
| HEAD = `origin/feature/hospitalflow-one-frontend` | `77f09c19310b4394d7f66773379647ce7b363be1` | `git rev-parse`, `git fetch` |
| Working tree | clean | `git status --short` |
| `npm ci` | exit 0 | baseline log |
| `npm run validate` | exit 0: 50 suites, **840 / 840** | baseline log |
| Coverage | 82.09 / 77.15 / 76.67 / 84.08 (statements / branches / functions / lines) | Jest coverage summary |

## Contract source for P16.07

- The pinned INT-01 OpenAPI in `contracts/source` (`ea0aa30c`, SHA-256 `6fdc76ba…8805`) covers 130 Ambulance, Emergency Dispatch and Emergency Team operations, with summaries, inline request and response schemas, enums and `x-authorization`.
- The INT-01 commit itself is **not published** on GitHub: `git ls-remote` shows `feature/hospitalflow-one-architecture` at `c55a95b3`, which is the parent of `ea0aa30c`. Narrative backend domain documents are therefore unavailable here.
- Lifecycles are derived only from the OpenAPI summaries, schemas, enums and authorization metadata. This is recorded as a limitation.

## Progress

| Step | State | Evidence |
|---|---|---|
| Baseline verification | done | above |
| S-C: Expo patches | done | `expo-status-bar` and `expo-symbols` 58.0.4 → 58.0.5. `expo-web-browser` stays at 58.0.7: 58.1.0 is not compatible with the installed `expo` 58.0.23 bundled table. Lockfile diff: 8 lines. `stabilization/STABILIZATION_EVIDENCE.md` |
| S-B: `formatInstant` | done | deterministic 24-hour sq/en output and fail-closed on invalid input; 6 tests, 4 of which fail on the old code. `stabilization/STABILIZATION_EVIDENCE.md` |
| S-A: W21 browser regression; harness persisted | done | `tools/web-verification/`; 42 / 42 top-level and 9 / 9 W21 sub-checks. `stabilization/W21_DOCTOR_BROWSER_REGRESSION.md` |
| Gate after stabilization | done | `npm run validate` 0 (846 / 846); both audits 0; Android, iOS and web exports 0; typecheck and lint 0 after the harness move |
| Contract digest tooling | done | `scripts/emergency-contract-digest.mjs`, `CONTRACT_DIGEST.md` (130 operations, `--check` 0) |
| Checkpoint 0 | stored | `.git/hf1-checkpoints/cp0-stabilization.tgz` (37 files, base `77f09c1`); outside the working tree, not a commit |
| P16.07-A: Ambulance fleet and crew readiness | done (not committed) | 29 operations in the `ambulances` workspace; gate below; `AMBULANCE_LIFECYCLE.md`, `SCREEN_OPERATION_MAPPING.md` |
| P16.07-B: Ambulance missions, transport, location, sender handover | done (not committed) | 37 operations added; `ambulances` workspace = 66, `ambulance` left `DEFERRED_CONTRACT_AREAS`; gate below; `LOCATION_AND_ETA_SEMANTICS.md`, `HANDOVER_AND_RESPONSIBILITY.md` |
| P16.07-C: Emergency Dispatch | done (not committed) | 25 operations in the new `dispatch` workspace; `emergencyDispatch` left `DEFERRED_CONTRACT_AREAS`; gate below; `EMERGENCY_DISPATCH_LIFECYCLE.md` |
| P16.07-D: Emergency Team and handover (receiving side) | done (not committed) | 39 operations in the new `emergencyTeam` workspace; `emergencyTeam` left `DEFERRED_CONTRACT_AREAS`; all 130 Emergency operations covered, only `internalTransport` deferred; gate below; `EMERGENCY_TEAM_LIFECYCLE.md`, `AUTHORIZATION_AND_PRIVACY.md` |
| P16.07-E: integration and validation | done (not committed) | final gate 16 / 16 exit 0, 1158 / 1158 tests, 0 regressions against the 840 baseline; coverage 86.07 / 80.69 / 81.99 / 88.55; Chrome W01–W52 52 / 52 and 42 / 42 sub-checks; section below; `TEST_EVIDENCE.md`, `ACCEPTANCE_CRITERIA.md` |
| P16.07-CHECKPOINT | authorized | the maintainer authorized one consolidated commit, a normal push, a verified bundle and the P16.08 handoff. MOB-EM-12 was reconciled to PARTIAL (equipment reservation not in the contract). `INTEGRATION_ISSUE_REGISTER.md` was created. The commit SHA is recorded in the checkpoint report |
| Checkpoint 5 | stored | `.git/hf1-checkpoints/cp5-p1607E.tgz`; outside the working tree, not a commit |

## P16.07-A — Ambulance fleet and crew readiness

### Scope

29 operations under `/api/v1/hospitals/ambulances` that are not under `/missions` or `/support-requests`:
crews (5), fleet types and equipment requirements (3), personnel (2), shifts, inspections, readiness and recovery (12), vehicles (7).
The other 37 ambulance operations (missions, support requests) stay in `DEFERRED_CONTRACT_AREAS` for P16.07-B.

### Files

Created:

- `src/features/emergency/em-shared.ts`, `EmergencyShared.tsx` — shared foundation for P16.07-A…D (canonical payload equality, short references, cursor-paged list, exact hospital time with UTC, re-exports of the ops screen frame and the CommandRunner wrapper).
- `src/features/ambulance/ambulance-contracts.ts` (enums, projections, 29-operation inventory), `ambulance-api.ts` (reads, typed `AmbulanceAction` union, `run`), `ambulance-access.ts` (perspectives from operation codes and server context), `ambulance-presentation.ts` (status badges, offered commands, inspection drafts), `use-ambulance-nav.ts`.
- `src/features/ambulance/screens/` — `AmbulanceShared.tsx`, `AmbulanceHomeScreens.tsx`, `FleetScreens.tsx`, `CrewScreens.tsx`, `ShiftScreens.tsx`.
- `src/app/(app)/ambulance/` — 12 route files (`index`, `me`, `fleet-types`, `personnel`, `vehicles/{index,register,[vehicleId]}`, `crews/{index,[crewId]}`, `shifts/{index,activate,[shiftId]}`).
- `src/localization/resources/em.sq.ts`, `em.en.ts` — `em.*` keys (exact parity, asserted) plus `workspace.ambulances.*`.
- `src/test-utils/emergency-backend.ts` — single labelled MOCK for all 130 emergency operations (A handlers implemented; others answer 500 and are listed in `unimplemented`), shared state, identifiers `5e700000-0000-4000-8000-…`, hooks for P16.07-B (`fleet.reserveForMission/startMission/releaseMission`).
- Tests: `src/features/emergency/em-scenarios.test.ts`, `em-units.test.ts`, `em-ui.test.tsx`.
- Docs: `docs/p16-07/AMBULANCE_LIFECYCLE.md`, `docs/p16-07/SCREEN_OPERATION_MAPPING.md`.

Modified:

- `src/navigation/workspace-catalog.ts` — new workspace `ambulances` (29 operations); the deferred `ambulance` area narrowed to the 37 mission / support-request operations; `deferredFeatures` lists the partially covered Ambulance entry as "planned" only to holders of a still-deferred code.
- `src/navigation/workspace-catalog.test.ts` — the expectation `['ambulance', 66]` replaced by a stronger one: deferred 37, workspace 29, workspace ∪ deferred = all 66 `/ambulances` operations (disjoint, by path), workspace + three deferred emergency areas = 130, full A codes open the workspace and do not list the entry as planned.
- `src/navigation/route-targets.ts` — resumable ambulance paths: fixed screens only, no detail screens, no query strings.
- `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx` — `ambulances` → `/ambulance`.
- `src/features/ops/OpsShared.tsx` — `OpsScreen.workspace` typed as `WorkspaceId`.
- `src/localization/resources/sq.ts`, `en.ts` — spread of `emSq` / `emEn`.

Not touched: `package.json`, `package-lock.json`, `contracts/source`, generated client, `tools/web-verification/`, `docs/p16-06/`, `docs/p16-07/stabilization/`.

### Tests

| Suite | Tests | Content |
|---|---|---|
| `em-scenarios.test.ts` | 23 | A fleet (4); B crew readiness partial (4); M recovery partial (2); O authorization and hospital isolation partial (7 actors + 2); P idempotency, stale versions, unknown outcome partial (3); Q pagination > 100 rows, cursors bound to filter and actor (1) |
| `em-units.test.ts` | 24 | inventory 29 / 37 / 66 and disjoint codes; projections fail closed; perspectives; partial "planned" entry; crew role from membership rows; vehicle / shift / recovery command rules; inspection drafts; canonical payload equality; resumable paths; `em.*` parity and dynamic keys |
| `em-ui.test.tsx` | 14 | denied deep link and in-app navigation (6) start zero `/ambulances` requests; detail deep link not resumed; workspace entry (2); fleet list rows / empty / error + retry; readiness flow on the shift screen (checklist, attestations, confirmation dialog, server result) |

Jest: 50 suites / 846 tests → **53 suites / 907 tests**, all passing (61 new; the catalog test count is unchanged).

### Gate (exit codes)

| Command | Exit |
|---|---|
| `npm run typecheck` | 0 |
| `npm run lint:full` | 0 |
| `npm run contracts:check` | 0 |
| `npm run api:check` | 0 |
| `node scripts/emergency-contract-digest.mjs --check` | 0 |
| `npx jest --ci` | 0 (53 / 53 suites, 907 / 907 tests) |

### Open questions (recorded, not resolved by inference)

See `AMBULANCE_LIFECYCLE.md` § Open questions. In short: which version every `version` body field expects (implemented as the vehicle version); restriction preconditions; whether readiness / recovery confirmation is limited to the crew lead; the exact crew eligibility rule; no operation lists requirements of a fleet type; commands return only `{ id }`, so results are read back. The MOCK's rules for these points are assumptions for tests only.

## P16.07-B — Ambulance missions, transport, location and sender handover

### Scope

The 37 operations under `/api/v1/hospitals/ambulances/missions` and `/support-requests` (inventory `AMBULANCE_B_OPERATIONS`): missions (list, create, get, accept, decline, reassign, cancel, depart), scene (get, record, arrive), support (request, withdraw), position (get, publish), trajectory, prehospital (encounter get / register, pickup, evidence list, assessment, intervention), no transport, transport (get, start, destination, estimate, pre-arrival, arrive), sender handover (get, prepare, submit, clarify, revisions), completion, mission history, transport events. The `ambulances` workspace now holds all 66 `/ambulances` operations; Emergency Dispatch (25), Emergency Team (39) and Internal Transport (29) stay deferred.

### Files

Created:

- `src/features/ambulance/mission-contracts.ts` (enums, guards, fail-closed projections, 37-operation inventory, version semantics), `mission-api.ts` (reads, `MissionAction` union, `run` with handover revalidation, `staleHandoverFailure`), `mission-presentation.ts` (status / custody badges, responsibilities, unresolved items, completion rule, mission / transport / clinical / handover command rules, correction targets).
- `src/features/emergency/em-location.ts`, `EmergencyLocation.tsx` — shared position / trajectory / ETA semantics and components (reusable by C and D).
- `src/features/ambulance/screens/MissionShared.tsx`, `MissionScreens.tsx` (list, create, detail with commands and timeline), `MissionLocationScreens.tsx`, `MissionTransportScreens.tsx`, `MissionPatientScreens.tsx`, `MissionHandoverScreens.tsx`.
- `src/app/(app)/ambulance/missions/` — 7 route files (`index`, `create`, `[missionId]/{index,location,transport,patient,handover}`).
- `src/test-utils/emergency-mission-flow.ts` — test-only driver of the lifecycle through the real typed client (`driveMission`, `readyMissionShift`, mission actors).
- Tests: `src/features/emergency/em-mission-scenarios.test.ts`, `em-mission-units.test.ts`, `em-mission-ui.test.tsx`.
- Docs: `LOCATION_AND_ETA_SEMANTICS.md`, `HANDOVER_AND_RESPONSIBILITY.md`.

Modified:

- `src/test-utils/emergency-backend.ts` — all 37 mission handlers on the shared state; the A hooks `fleet.reserveForMission/startMission/releaseMission` replaced by the internal `vehicleFlow` driven by real mission operations; labelled MOCK receiving stand-ins `receiving.requestClarification / acceptHandover` (for D); mock clock `advance / now`; synthetic patients and receiving hospitals; mission actor codes.
- `src/features/ambulance/ambulance-access.ts` (mission perspectives, `missionScreens`, `missionCrewRole`), `screens/AmbulanceShared.tsx`, `use-ambulance-nav.ts` (mission routes), `screens/AmbulanceHomeScreens.tsx` (mission links replace the "missions later" notice).
- `src/navigation/workspace-catalog.ts` — workspace = all `/ambulances` operations; `ambulance` removed from `DEFERRED_CONTRACT_AREAS` and added to the covered features; the partial-coverage mechanism is kept, now empty.
- `src/navigation/route-targets.ts` — `/ambulance/missions` and `/ambulance/missions/create` resumable; mission detail screens are not.
- `src/localization/resources/em.sq.ts`, `em.en.ts` — P16.07-B keys (exact parity), `em.home.missionsLater` removed, workspace / home descriptions updated.
- `src/features/emergency/em-scenarios.test.ts` — the M recovery scenarios and the shift-completion scenario drive real mission operations (`driveMission`) instead of the removed hooks; same test identities and assertions (the no-transport case now asserts the real `NO_TRANSPORT` release).
- `src/navigation/workspace-catalog.test.ts`, `src/features/emergency/em-units.test.ts` — changed identities, each with a documented stronger replacement (comments in the tests):
  - catalog: `['ambulance', 37]` deferred / workspace 29 → deferred areas without Ambulance; workspace 66 = every `/ambulances` operation, 37 mission + 29 other; partition invariant over all deferred areas; mission-only codes open the workspace and never list it as planned; dispatch codes still listed as planned. `'ambulance.assessment.record' → ['ambulance']` → `[]`, with the same guarantee asserted for `'emergency.case.create' → ['emergencyDispatch']`.
  - units: "37 … stay deferred" → "P16.07-B maps the 37 … exactly once; A + B are the whole workspace" (B inventory, A / B disjoint, no deferred area holds an Ambulance operation); "P16.07-A maps the 29 … exactly once" keeps its name and asserts each A operation exactly once in the workspace; "the partially covered entry is planned only for holders of a deferred mission code" → "the Ambulance entry is never planned: every mission code opens the workspace instead" (every single mission code checked).
- `docs/p16-07/AMBULANCE_LIFECYCLE.md`, `SCREEN_OPERATION_MAPPING.md` (37 rows), this ledger.

Not touched: `package.json`, `package-lock.json`, `contracts/source`, generated client, `tools/web-verification/`, `docs/p16-06/`, `docs/p16-07/stabilization/`.

### Tests

| Suite | Tests | Content |
|---|---|---|
| `em-mission-scenarios.test.ts` | 29 | B readiness gates creation (2); C accept / decline (lead only), reassign, depart, mission history (4); D transport and sender handover to completion with MOCK receiving acceptance, destination rules (2); E position (missing / current / stale, no status change), effective measurement, trajectory window and order, scene rule (3); I ETA and declarations (1); J encounter (authorized / unverified, driver refused), pickup custody, append-only evidence incl. intervention (2); L stale submission refused before sending, clarification on the exact revision (2); M completion vs open support and recovery (1); N cancellation and no-transport unresolved items (2); O presentation ⇔ authorization on all 37 operations for 4 actors, hospital isolation (5); P lost acceptance replay, stale version, headers (3); Q 130 missions over cursors, filters, crew visibility, stale-response discard when switching missions (2) |
| `em-mission-units.test.ts` | 21 | projections fail closed (3); screens and crew role (2); mission / transport / clinical / handover command rules, completion, local stale failure (7); responsibilities, unresolved items, correction targets (2); position state, coordinates, accuracy, delay, trajectory window, crew input, ETA (5); resumable paths and dynamic keys (2) |
| `em-mission-ui.test.tsx` | 15 | denied deep links and in-app navigation (outsider x4, driver x3, malformed id) start zero `/ambulances` requests; lead acceptance only after confirmation, responsibilities card and boundaries; driver told acceptance is the lead's act; completion blocked before the receiving acceptance; missing and stale position (no status change, exact trajectory query keys); stale ETA never a guarantee; stale handover submission refused with zero submission POSTs, refresh without resubmission |

Jest: 53 suites / 907 tests → **56 suites / 972 tests**, all passing (65 new; the 3 replaced identities keep the A suites at 23 / 24 / 14).

### Gate (exit codes)

| Command | Exit |
|---|---|
| `npm run typecheck` | 0 |
| `npm run lint:full` | 0 |
| `npm run contracts:check` | 0 |
| `npm run api:check` | 0 |
| `node scripts/emergency-contract-digest.mjs --check` | 0 |
| `npx jest --ci` | 0 (56 / 56 suites, 972 / 972 tests) |

### Open questions

Recorded in `AMBULANCE_LIFECYCLE.md` § Open questions 1 (resolved for B: mission version everywhere, receiving revision pair for clarification; A re-checked and kept) and 8–14, `LOCATION_AND_ETA_SEMANTICS.md` and `HANDOVER_AND_RESPONSIBILITY.md`. In short: mission vs transport version counter; support withdrawal version; no listing of support requests or receiving hospitals; an unverified identity is not distinguishable in the encounter read; MOCK-only rules (staleness thresholds, trajectory bounds, cancellation window, crew / lead / clinician context, visibility, reference uniqueness, evidence retraction).

### Hand-off to P16.07-C / D

- C (Emergency Dispatch): dispatch-created missions must appear in the same MOCK `missions` state with `origin: 'DISPATCH'` (not cancellable or reassignable here); reuse `em-location.ts` / `EmergencyLocation.tsx` for location display.
- D (Emergency Team): replace `backend.receiving.*` with the receiving handlers on the same state (see `HANDOVER_AND_RESPONSIBILITY.md`); the sender screens need no change.

## P16.07-C — Emergency Dispatch

### Scope

The 25 operations under `/api/v1/hospitals/emergency-dispatch` (inventory `DISPATCH_OPERATIONS`), grouped by screen:

- **Cases:** list, register, get, coordinate, classify, close, history.
- **Incident locations:** list, record.
- **Available-ambulance snapshot.**
- **Missions:**
  - list, assign, link, get, reassign, cancel, support;
  - position and trajectory.
- **Sharing:** get, offer, revoke.
- **Messages:** list, send, acknowledge.

They form the new professional `dispatch` workspace. Emergency Team (39) and Internal Transport (29) stay deferred.

### Files

Created:

- `src/features/emergency-dispatch/`:
  - `dispatch-contracts.ts`: enums, fail-closed projections, the inventory and the version semantics.
  - `dispatch-api.ts`: reads, the `DispatchAction` union, and `run` with re-read of consequential acts (`REVALIDATED_ACTIONS`).
  - `dispatch-access.ts`: perspectives, screens and message sides, all from codes.
  - `dispatch-presentation.ts`: labels, command rules, closure obligations and the incident location input.
  - `use-dispatch-nav.ts`.
  - `screens/DispatchShared.tsx`, `DispatchHomeScreens.tsx`, `CaseScreens.tsx`, `DispatchMissionScreens.tsx`.
- `src/app/(app)/dispatch/`: 10 route files (`index`, `ambulances`, `cases/{index,register}`, `cases/[caseId]/{index,locations,history}`, `cases/[caseId]/missions/[missionId]/{index,sharing,messages}`).
- `src/test-utils/emergency-dispatch-flow.ts`: test-only driver through the real typed client (dispatch actors, `dispatchApiAs`, `registerCase`, `assignMission`, `linkMission`, `bothVersions`).
- Tests: `src/features/emergency/em-dispatch-scenarios.test.ts`, `em-dispatch-units.test.ts`, `em-dispatch-ui.test.tsx`.
- Docs: `EMERGENCY_DISPATCH_LIFECYCLE.md`.

Modified:

- `src/test-utils/emergency-backend.ts`:
  - the 25 dispatch handlers on the shared state (cases, links, grants, messages, classifiers);
  - `newMission(…, origin)` shared by standalone creation and dispatch assignment;
  - `sharingFlow` (end, supersede on destination change, transfer on the receiving acceptance);
  - labelled MOCK stand-ins `sharing.offersFor / acknowledge` for D;
  - synthetic emergency doctors `EM.edoctor` / `edoctor2`;
  - actor codes `dispatcher`, `dispatchSupervisor`, `emergencyDoctor`.
- `src/navigation/workspace-catalog.ts`:
  - new `dispatch` workspace (all `/emergency-dispatch` operations);
  - `emergencyDispatch` removed from `DEFERRED_CONTRACT_AREAS` and added to the covered features.
- `src/navigation/route-targets.ts`: `/dispatch`, `/dispatch/cases`, `/dispatch/cases/register` and `/dispatch/ambulances` are resumable. Case and mission screens are not.
- `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx`: open `/dispatch`.
- `src/localization/resources/em.sq.ts`, `em.en.ts`: 259 new `workspace.dispatch.*` / `em.dispatch.*` keys with exact parity.
- `src/navigation/workspace-catalog.test.ts`: changed identities, each with a documented stronger replacement (comments in the test):
  - `['emergencyDispatch', 25]` deferred → deferred areas are `emergencyTeam` and `internalTransport` only. The `dispatch` workspace equals EXACTLY the 25 published emergency-dispatch paths.
  - `66 + slice(0, 2) = 130` → `ambulances 66 + dispatch 25 + emergencyTeam 39 = 130`, with no operation counted twice.
  - "every dispatch code is listed as planned" → every Emergency Team code is listed as planned. Every Dispatch code opens the `dispatch` workspace, and Emergency Dispatch is then never planned. The single entry code `emergency.case.create` opens exactly `['dispatch']`.
  - `'emergency.case.create' → ['emergencyDispatch']` → `[]` plus the `dispatch` workspace. The same guarantee is asserted with `'emergency.team.acknowledge' → ['emergencyTeam']`.
- `docs/p16-07/SCREEN_OPERATION_MAPPING.md` (25 rows), `LOCATION_AND_ETA_SEMANTICS.md` § Dispatch, `HANDOVER_AND_RESPONSIBILITY.md` § Dispatch, and this ledger.

Not touched: `package.json`, `package-lock.json`, `contracts/source`, the generated client, `tools/web-verification/`, `docs/p16-06/`, `docs/p16-07/stabilization/`.

### Boundary guarantees and their tests

| Guarantee | Evidence |
|---|---|
| Perspectives from codes only; role-like labels grant nothing; cross-domain operations need both domains | U3 perspectives; S3 O (6 actors × 25 operations, presentation ⇔ MOCK 403; one domain refused) |
| Denied or malformed deep links start zero requests | UI3: outsider × 7 routes, emergency-only × 2 mission routes, malformed × 2, doctor on registration |
| Operational priority ≠ clinical classification; neutral tone | U3 labels; UI3 queue text "Operational priority: Urgent" |
| Classification: designated human only; nothing pre-selected; no triage, severity or treatment suggestion | S3 F (dispatcher 403, other doctor 403, no designation 409); UI3 radios unchecked, the no-suggestion statement, confirmation, "author not published" |
| Snapshot shown as returned; readiness never inferred | S3 F (snapshot = eligible shifts; empties after assignment; same shift refused) |
| ETA is never a guarantee; position and accuracy as reported; no arrival from position | UI3 `dispatch-eta-not-guarantee`, missing position, no-arrival note; S3 F monitoring (no status change) |
| Consequential acts re-read first; nothing resubmitted | S3 L (case, designation, mission, grant: zero POSTs); UI3 cancellation refused once, no resubmission |
| Diversion = destination change + revoke / offer of the exact grant; scope shown | S3 G; UI3 scope text |
| Closure needs resolved obligations; transport completion ≠ closure; separate authority | S3 N (obligations listed, completed transport leaves the case `COORDINATING`, dispatcher 403); UI3 obligations listed, outcome not pre-selected |
| Messages reach the CURRENT crew; audience-only acknowledgement | S3 F messages; UI3 crew acknowledgement |
| Idempotency, stale versions, cursors | S3 P, Q |

### Tests

| Suite | Tests | Content |
|---|---|---|
| `em-dispatch-scenarios.test.ts` | 29 | F registration, coordination and attestation, location variants, assignment, reassignment and cancellation, native window, link, messages, support, monitoring (10); G grant lifecycle and receiving offers, diversion, transfer on acceptance (3); L re-read refusals (2); N obligations and closure, completion ≠ closure (2); O 6 actors × 25 operations, cross-domain, hospital isolation (8); P replay, stale version, headers (3); Q 130 cases (1) |
| `em-dispatch-units.test.ts` | 17 | projections fail closed and published enums (3); perspectives and screens from codes (2); case, mission, sharing, acknowledgement and closure rules (5); labels and dynamic keys (2); location input, bodies, re-read set (3); inventory and resumable paths (2) |
| `em-dispatch-ui.test.tsx` | 22 | denied and malformed deep links with zero requests (12); registration and queue (2); classification without suggestion or pre-selection, no designation (2); ETA not a guarantee (1); cancellation refusal shown once, closure obligations, closure confirmed (3); sharing offer with scope, crew acknowledgement (2) |

Jest: 56 suites / 972 tests → **59 suites / 1040 tests**, all passing. That is 68 new tests; the 972 existing tests all pass, and the four replaced catalog assertions are in tests that keep their names.

### Gate (exit codes)

| Command | Exit |
|---|---|
| `npm run typecheck` | 0 |
| `npm run lint:full` | 0 |
| `npm run contracts:check` | 0 |
| `npm run api:check` | 0 |
| `node scripts/emergency-contract-digest.mjs --check` | 0 |
| `npx jest --ci` | 0 (59 / 59 suites, 1040 / 1040 tests) |

### Open questions

Recorded in `EMERGENCY_DISPATCH_LIFECYCLE.md` § Open questions 1–11:

- case transitions;
- the message version;
- the attestation author is not published;
- no listing of eligible classifiers or capabilities;
- the native cancel and reassign windows;
- link visibility;
- the derivation of patient identity on mission rows;
- the crew cannot discover the case of its mission;
- grant supersession and transfer;
- 201 vs 200.

### Hand-off to P16.07-D

D's receiving handlers must use the same MOCK state:

- **Incoming offers:** `backend.sharing.offersFor(receivingHospitalId)`.
- **Acknowledgement:** `backend.sharing.acknowledge(grantId)`, which advances the grant version.
- **Acceptance:** call `sharingFlow.transfer(m)`, as `backend.receiving.acceptHandover` now does.
- **Diversion:** handled by `sharingFlow.supersede`, called from `selectAmbulanceTransportDestination`.

Details are in `EMERGENCY_DISPATCH_LIFECYCLE.md` § What P16.07-D must connect to.

## P16.07-D — Emergency Team and handover (receiving side)

### Scope

The 39 operations under `/api/v1/hospitals/emergency-team` (inventory `TEAM_OPERATIONS`), grouped by screen:

- **Incoming queue and case:** list, get, offer response, history.
- **Alerts:** list, and receipt vs human acknowledgement.
- **Tracking and arrival:** tracking, and the human arrival observation.
- **Team:** assignment and replacement, assignments, members, individual acknowledgement.
- **Personnel:** availability declaration, personnel list.
- **Resources:** eligible resources, room reservation and its history, preparations and their evidence, backend readiness, release.
- **Specialists:** request, assign, respond, cancel.
- **Handover:** my handovers, evidence, revisions, reviews, review / clarification / deferral, exact-version acceptance, transfer receipt.
- **Messages:** list, send, acknowledge.
- **Configuration:** unit, team, member, preparation.

They form the new professional `emergencyTeam` workspace. With it, all 130 Ambulance and Emergency operations are covered (66 + 25 + 39). Only Internal Transport (29) stays deferred.

### Files

Created:

- `src/features/emergency-team/`:
  - `team-contracts.ts`: enums, fail-closed projections, the 39-operation inventory, version semantics.
  - `team-api.ts`: reads, the `TeamAction` union (24 mutation kinds), `run` with re-read (`REVALIDATED_TEAM_ACTIONS`), `acceptableAt`, `reviewBody`.
  - `team-access.ts`: 13 perspectives and screens from codes, `canRelease`, `canReplaceRoom`, `canRecordPreparation`.
  - `team-presentation.ts`: labels, command rules, `acceptanceBlockers`.
  - `use-team-nav.ts`.
  - `screens/TeamShared.tsx`, `TeamHomeScreens.tsx`, `IncomingScreens.tsx`, `TeamResourceScreens.tsx`, `HandoverScreens.tsx`.
- `src/app/(app)/emergency-team/`: 15 route files:
  - `index`, `handovers`, `personnel`, `configuration`, `cases/index`;
  - `cases/[incomingId]/{index,alerts,tracking,team,room,preparations,specialists,handover,history,messages}`.
- `src/test-utils/emergency-team-flow.ts`: a test-only driver through the real typed client:
  - receiving actors;
  - `offeredIncoming`, `declareAvailable`, `submitHandover`, `makeReady`, `reviewCurrent`, `acceptCurrent`.
- Tests:
  - `src/features/emergency/em-team-scenarios.test.ts`
  - `em-e2e-scenarios.test.ts`
  - `em-team-units.test.ts`
  - `em-team-ui.test.tsx`
- Docs: `EMERGENCY_TEAM_LIFECYCLE.md`, `AUTHORIZATION_AND_PRIVACY.md`.

Modified:

- `src/test-utils/emergency-backend.ts`:
  - the 39 receiving handlers on the shared state, reusing the P16.07-B handover and custody state and the P16.07-C grants: departments, units, staff, rosters, rooms, preparation definitions, specializations, incoming cases, reviews, arrivals, reservations, specialist requests, messages, transfer receipts;
  - the acceptance performs the atomic transfer (custody, mission, grant via `sharingFlow.transfer`, receiving encounter);
  - for a dispatched mission, `receiving.acceptHandover` now refuses and points to the published path. The hook remains only for standalone B missions;
  - the labelled MOCK hook `receivingInbox.fromCrew`;
  - actor codes `receivingDoctor`, `receivingNurse`, `teamCoordinator`, `unitAdministrator`, `specialist`.
- `src/features/emergency/em-location.ts`, `EmergencyLocation.tsx`:
  - `PositionFacts.receivedAt` is nullable ("not published");
  - new `TrackingEtaSummary`, reusable for estimates without `estimatedAt`.
- `src/features/emergency/em-dispatch-scenarios.test.ts`: the G acceptance step now uses the real team operations, with a documented stronger replacement (comment in the test). It asserts that the MOCK hook refuses a dispatched mission.
- `src/navigation/workspace-catalog.ts`: the new `emergencyTeam` workspace (all `/emergency-team` operations); `emergencyTeam` removed from `DEFERRED_CONTRACT_AREAS` and added to the covered features.
- `src/navigation/workspace-catalog.test.ts`: changed identities, each with a documented stronger replacement (comments in the test):
  - **Deferred list.** `[['emergencyTeam', 39], ['internalTransport', 29]]` → `[['internalTransport', 29]]`. The `emergencyTeam` workspace equals EXACTLY the 39 published paths, and 66 + 25 + 39 = 130 with no operation counted twice. No deferred area holds an Emergency operation.
  - **Planned listing.** "every Emergency Team code is listed as planned" → every team code opens the workspace and is never planned. The planned-listing guarantee is asserted with Internal Transport codes.
  - **Single code.** `'emergency.team.acknowledge' → ['emergencyTeam']` deferred → that code opens exactly `['emergencyTeam']` and lists nothing as planned. The deferred guarantee is asserted with `transport.equipment.read` → `['internalTransport']`.
- `src/navigation/route-targets.ts`: `/emergency-team`, `/emergency-team/cases`, `/handovers`, `/personnel` and `/configuration` are resumable. Case screens are not.
- `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx`: open `/emergency-team`.
- `src/localization/resources/em.sq.ts`, `em.en.ts`: 363 new keys with exact parity: `workspace.emergencyTeam.*`, `em.team.*`, `em.eta.reported`, `em.eta.estimatedAtNotPublished`, `em.position.receivedNotPublished`.
- `docs/p16-07/SCREEN_OPERATION_MAPPING.md` (39 rows; total 130), `HANDOVER_AND_RESPONSIBILITY.md` (receiving side and the full chain), and this ledger.

Not touched:

- `package.json`, `package-lock.json`;
- `contracts/source`, the generated client;
- `tools/web-verification/`, `docs/p16-06/`, `docs/p16-07/stabilization/`.

### Boundary guarantees and their tests

| Guarantee | Evidence |
|---|---|
| Arrival ≠ acceptance; a position never confirms the arrival | S4 I; UI4: observation confirmed, custody `IN_AMBULANCE_CUSTODY`, acceptance blocked "not reviewed"; E L |
| Review ≠ acceptance | UI4 `team-review-not-acceptance`, REVIEWED body only; E L (custody unchanged after the review) |
| Acceptance ≠ Care registration by the UI: the backend creates the encounter atomically, and the UI only shows the receipt | S4 K (atomic: custody, grant, encounter, receipt); E L |
| Reservation ≠ availability; no implicit room substitution | S4 H (occupied room refused, implicit replacement refused, availability reserves nothing) |
| Readiness is backend-evaluated; any change clears it | S4 H |
| Responsibility moves only via acceptance | S4 K; E L (completion refused before acceptance) |
| No stale acceptance: re-read before sending, 409 → re-read, never auto-resubmitted | S4 K, P; UI4 (stale version refused on screen with zero acceptance POSTs; refresh shows the "not reviewed" blocker) |
| Acceptance needs BOTH `emergency.handover.accept` and `emergency.responsibility.transfer` | U4; S4 K; UI4 |
| No autonomous clinical decision (no defaults or suggestions) | UI4 (review action and reason, arrival: nothing pre-selected; no command before an explicit choice) |
| Denied or malformed deep links make zero requests | UI4: outsider × 9 routes, malformed × 2, nurse on configuration |
| Department and hospital isolation; revocation | S4 O; E N |
| Idempotency, lost outcome, cursors, late answers | S4 P, Q |
| R: the existing workspaces still open | UI4: ambulance, dispatch and Emergency Team side by side; full Jest suite |
| Mapping: 130 rows, each operationId once | U4 "SCREEN_OPERATION_MAPPING lists every Emergency operation exactly once (130 rows)" |

### Tests

| Suite | Tests | Content |
|---|---|---|
| `em-team-scenarios.test.ts` | 29 | **H** readiness, reservation vs availability, availability expiry, individual acknowledgement, specialist lifecycle (5)<br>**I** arrival human / GPS, alerts receipt vs acknowledgement (2)<br>**J** clarification round trip (1)<br>**K** exact version, atomic transfer, both codes (3)<br>**O** 39 operations for each of 7 actors (7), perspectives, isolation, revocation, room release code, preparation evidence (12)<br>**P** stale version, decline refused before sending and key conflict, lost acceptance outcome, headers (4)<br>**Q** 130 reservations over cursors, late answer discarded (2) |
| `em-e2e-scenarios.test.ts` | 3 | **L** full chain dispatch → receiving → acceptance → completion → closure → release<br>**M** recovery before renewed availability<br>**N** revocation with unresolved receiving resources and obligations |
| `em-team-units.test.ts` | 18 | inventory and the 130-row mapping (2); projections fail closed (2); perspectives, both acceptance codes, release / replacement codes (3); offer, alert, release and specialist rules (4); blockers, `acceptableAt`, review offer, review body, re-read set (5); resumable paths, em.* parity and dynamic keys (2) |
| `em-team-ui.test.tsx` | 18 | denied and malformed deep links with zero requests (12); stale acceptance refused on screen, both codes (2); arrival observation is not acceptance (2); nothing pre-selected in the review (1); R regression (1) |

Jest: 59 suites / 1040 tests → **63 suites / 1108 tests**, all passing.

- 68 tests are new.
- The 1040 existing tests all pass.
- The three replaced catalog assertions and the dispatch G acceptance step keep their test names.

### Gate (exit codes)

| Command | Exit |
|---|---|
| `npm run typecheck` | 0 |
| `npm run lint:full` | 0 |
| `npm run contracts:check` | 0 |
| `npm run api:check` | 0 |
| `node scripts/emergency-contract-digest.mjs --check` | 0 |
| `npx jest --ci` | 0 (63 / 63 suites, 1108 / 1108 tests) |

### Open questions

Recorded in `EMERGENCY_TEAM_LIFECYCLE.md` § Open questions 1–10 (MOCK assumptions in § MOCK assumptions 1–12):

- no published path for a crew message addressed to the receiving side;
- preparation ids, rooms and specialist requests are discoverable only through the `emergency.team.assign` resource read;
- no read of eligible specialists;
- the tracking read lacks `receivedAt`, `estimatedAt` and an ETA status;
- the mission phase after a transfer;
- configuration is write-only;
- the dispatcher with `emergency.communication` sees the workspace (server-scoped);
- standalone B missions have no published receiving path;
- the effect of a decline on the grant;
- the exact acceptance preconditions.

## P16.07-E — Consolidated integration and validation

### Work

1. **Traceability.**
   - The `SCREEN_OPERATION_MAPPING.md` rows were checked by script against the contract on the exact first cell: 130 of 130 appear exactly once, 0 missing, 0 extra.
   - An earlier check reported 1 of 130; that was a false negative, because the script searched backticked ids while the rows use bare ids.
2. **First full gate on the tree after D.**
   - Every step exited 0 (63 suites, 1108 tests).
   - Coverage had fallen to 76.42 / 71.03 / 68.74 / 78.50, below the 82.09 / 77.15 / 76.67 / 84.08 baseline, because several new screens had almost no render coverage.
3. **Render coverage (product code unchanged).** 50 behavioural rendered-flow tests were added:
   - `src/features/emergency/em-ambulance-render.test.tsx`: 24;
   - `em-team-render.test.tsx`: 20;
   - `em-dispatch-render.test.tsx`: 6.

   The listed screens rose to 90–100 % statement coverage. No defect was found. One limitation was recorded: `EMERGENCY_TEAM_LIFECYCLE.md` open question 11.
4. **Browser verification (product code unchanged).**
   - `tools/web-verification/checks/emergency.mjs` (W43–W52, 33 sub-checks) was added.
   - The shared `emergency-backend` was wired into `harness-backend.ts`, and `run.mjs`, `build-backend.mjs` and `README.md` were updated.
   - Complete Chrome run: 52 / 52 and 42 / 42, exit 0.
   - Evidence: `browser/`.
5. **Final full gate on the final tree.**
   - 16 commands, all exit 0.
   - 66 suites, 1158 tests.
   - Coverage 86.07 / 80.69 / 81.99 / 88.55.
   - Bundle scan of 56 patterns: 0 leaks.
   - The browser-tested web bundle is byte-identical to the final export.
6. **Documents.**
   - Written: `CONTRACT_SOURCE.md`, `TEST_EVIDENCE.md`, `ENGINEERING_REPORT.md`, `P16_08_HANDOFF.md`, the `ACCEPTANCE_CRITERIA.md` matrix.
   - Updated: `EMERGENCY_TEAM_LIFECYCLE.md` (open question 11) and this ledger.

### Files

- **Created:**
  - `src/features/emergency/em-ambulance-render.test.tsx`, `em-team-render.test.tsx`, `em-dispatch-render.test.tsx`;
  - `tools/web-verification/checks/emergency.mjs`;
  - `docs/p16-07/browser/` (`BROWSER_VERIFICATION.md`, `web-verification-results.json`, 20 screenshots, 3.0 MB);
  - `docs/p16-07/CONTRACT_SOURCE.md`, `TEST_EVIDENCE.md`, `ENGINEERING_REPORT.md`, `P16_08_HANDOFF.md`.
- **Modified:**
  - `tools/web-verification/harness-backend.ts`, `build-backend.mjs`, `run.mjs`, `README.md`;
  - `docs/p16-07/ACCEPTANCE_CRITERIA.md`, `EMERGENCY_TEAM_LIFECYCLE.md`, this ledger.
- **Not touched:** product code under `src/` (other than new test files), `package.json`, `package-lock.json`, `contracts/source`, the generated client, `docs/p16-06/`.

### Gate (exit codes)

See `TEST_EVIDENCE.md` §2: steps 1–16 all exit 0.
