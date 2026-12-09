# P16.08 — Implementation ledger

An append-only record of each P16.08 step: what was done, the files, the executed evidence and the checkpoint. Base commit for every checkpoint: `f07507ed11817c044cc445b0af915c03fe717f64` (P16.07-CHECKPOINT). Nothing in P16.08 is committed or pushed until separately authorized.

## P16.08-0 — P15 contract import and regression (2026-12-07)

### Done

- **Import.** Verified the P15 archive and imported it with `import-contract-package.mjs`, adapted for `manifestVersion` 2 (see `CONTRACT_SOURCE.md`). The run without `--tree` is refused (exit 2); with the verified tree it is accepted (exit 0).
- **Snapshots.** `contracts:sync` regenerated the permission and error-code snapshots. Permissions are unchanged (header only); error codes 46 → 48.
- **Generator.** `responseMedia` classification. The single SSE operation is `event-stream` and is refused locally by the JSON client. Regenerated 542 operations, byte-deterministic.
- **Compatibility.** `scripts/contract-compatibility.mjs` plus `npm run contracts:compat` (also part of `npm run validate`) compare the transitive closure of every INT-01 operation, the baseline being `contracts/history/INT-01-ea0aa30c.operations.json`. Result: COMPATIBLE.
  - 313 / 313 identical;
  - P16.07 130 / 130 identical;
  - 229 added;
  - error codes +2 (see `CONTRACT_COMPATIBILITY.md`).
- **Emergency digest.** `docs/p16-07/CONTRACT_DIGEST.md` was regenerated. Only the two provenance lines changed (commit, OpenAPI SHA-256); the 130-operation body is byte-identical. This is independent confirmation of P16.07 compatibility.
- **TypeScript.** The TS2590 union limit at 542 operations was resolved without weakening the public client signature (`CONTRACT_SOURCE.md` § TypeScript).
- **Catalog.**
  - Equipment and Maintenance (39), Laboratory (37), Radiology (38), Pharmacy (45) and Nutrition (45) joined `DEFERRED_CONTRACT_AREAS`; none is counted as covered.
  - Communication (25) is deferred under `notifications`, re-planned to **P16.09**.
  - Internal Transport (29) stays deferred until P16.08-A.

### Files

| File | Change |
|---|---|
| `contracts/source/SOURCE.json`, `contracts/source/docs/architecture/openapi.json` | P15 pin (written by the importer) |
| `contracts/history/INT-01-ea0aa30c.operations.json` | new: compatibility baseline from `git show HEAD:…/openapi.json` (SHA-256 `6fdc76ba…`) |
| `scripts/import-contract-package.mjs` | manifestVersion 2, `--tree`, `--verify-only` |
| `scripts/generate-api-client.mjs` | `responseMedia`; `Last-Event-ID` only for SSE |
| `scripts/contract-compatibility.mjs` | new |
| `package.json` | `contracts:compat`; added to `validate` |
| `src/services/api/generated/openapi.generated.ts`, `src/access/permission-codes.generated.ts`, `src/services/api/error-codes.generated.ts` | regenerated |
| `src/services/api/errors.ts` | the two realtime codes → `unavailable` |
| `src/services/api/client/api-client.ts` | SSE refusal; deferred-conditional signature; `HospitalCallOptions`, `UntypedCall` |
| `src/session/SessionProvider.tsx` | wrapper uses `HospitalCallOptions` |
| `src/navigation/workspace-catalog.ts`, `src/features/feature-registry.ts` | deferred P15 areas; `P16.09` planned package |
| `src/services/api/contract-import.test.ts` | new (6 tests) |
| `src/services/api/client/api-client.test.ts`, `src/services/services.test.ts`, `src/navigation/workspace-catalog.test.ts` | documented replacements (below) |
| `docs/p16-07/CONTRACT_DIGEST.md` | regenerated provenance header |
| `docs/p16-08/*` | this documentation |

### Test replacements (documented in the test files)

| Removed | Replacement | Why it is not weaker |
|---|---|---|
| "exposes exactly the 313 published operations … (INT-01 ea0aa30c)" | "exposes exactly the 542 … a strict superset of INT-01" | asserts 542 and the pinned hash, **and** every one of the 313 INT-01 operations with its method, path, idempotency, hospital context and authorization unchanged, and exactly 229 added |
| "contains the 46 published error codes" | "contains the 48 published error codes" | exact count; the two additions are named in the test comment and in `CONTRACT_COMPATIBILITY.md` |
| "matches docs/architecture/openapi.json when present" | "matches the pinned contracts/source/docs/architecture/openapi.json" | the old test read a repository-root P07 copy outside `mobile/` that is no longer the generator input and returned early when absent; the new one reads the pinned, hash-verified input and **fails** if it is absent |
| catalog: deferred list `[['internalTransport', 29]]` | the seven deferred areas with exact counts, Communication planned as P16.09, SSE operation inside it | exact per-area counts; still asserts the exact partition (every protected operation in exactly one workspace or deferred area) |

### Evidence: official gate after import (`p1608/gate0`, 2026-12-07)

All 17 commands exit **0**:

- `npm ci`;
- `npm ls --all`;
- `contracts:check`;
- `api:check`;
- `contracts:compat`;
- the emergency digest `--check`;
- `typecheck`;
- `lint:full`;
- `expo lint`;
- `test:ci`;
- `expo install --check` (offline: "Dependencies are up to date"; Expo notes that offline dependency validation is unreliable);
- `npm audit` and `npm audit --omit=dev` (0 vulnerabilities);
- `expo export` for android, ios and web;
- `git diff --check`.

| Measure | P16.07 final | P16.08-0 |
|---|---|---|
| Suites / tests | 66 / 1158 | 67 / 1167, 0 failed |
| Inventory | — | 3 removed (replaced, above), 12 added, **0 regressions** |
| Coverage (statements / branches / functions / lines) | 86.07 / 80.69 / 81.99 / 88.55 | 86.09 / 80.69 / 82.03 / 88.56 |

### Checkpoint CP0

| Item | Value |
|---|---|
| Archive | `%USERPROFILE%\Documents\HospitalFlow-One-Backups\Frontend\HospitalFlow-One-P1608-CP0-f07507e.tar.gz`, 473 994 bytes |
| SHA-256 | `f6d3238595fc20fa71c9b5f448612a92cea6841d659c02cad352de05737ef388` (also in `.sha256`) |
| Contents | 23 changed or untracked files under `mobile/`, plus the manifest (base commit, branch, per-file SHA-256) |
| Extraction verification | actually extracted to a temporary directory: 23 / 23 file hashes equal; manifest equal; 0 changes outside `mobile/` (`…verification.json`) |

## P16.08-A — Internal Transport (2026-12-07)

### Done

- **Workspace.** `transport` holds exactly the 29 published `/internal-transport` operations: plannedPackage P16.08, professional, icon `team`.
  - `internalTransport` moved from `DEFERRED_CONTRACT_AREAS` to `COVERED_FEATURES`. Six areas remain deferred: equipment 39, laboratory 37, radiology 38, pharmacy 45, nutrition 45, Communication 25.
  - The home chooser and `/workspace/transport` open it.
  - `isResumablePath` accepts only the six fixed screens.
- **Feature.** `src/features/internal-transport/` covers:
  - strict fail-closed projections;
  - perspectives derived from codes;
  - pure presentation rules;
  - the transport API, which re-reads the version before consequential acts;
  - three screen modules.
- **Routes.** 11 routes under `src/app/(app)/transport/`. All 29 operations are reachable, each offered only through `canOp`, and every mutation goes through the CommandRunner (`EmActionRunner`).
- **MOCK services backend.** `src/test-utils/services-backend/` (`core.ts`, `transport.ts`, `index.ts`) is the shared, contract-enforcing core for P16.08-B…F, using the transport prefix `5e710000-0000-4000-8000-`. MOCK assumptions are listed in `INTERNAL_TRANSPORT_LIFECYCLE.md` § 5.
- **Localization.** `hs.sq.ts` / `hs.en.ts` (285 keys each, `it.*` and `workspace.transport.*`), wired after `em.*`. Albanian is primary.
- **Digest.**
  - `scripts/services-contract-digest.mjs` writes `docs/p16-08/CONTRACT_DIGEST.md`, covering 233 operations across six areas: 29 / 39 / 37 / 38 / 45 / 45.
  - The output is deterministic and has a `--check` mode.
  - The script fails if the total differs from 233.
  - npm script: `contracts:services-digest`.
- **Docs.** `INTERNAL_TRANSPORT_LIFECYCLE.md`, `SCREEN_OPERATION_MAPPING.md` § A (29 rows, checked by a unit test) and `ACCEPTANCE_CRITERIA.md` § A (MOB-IT-01…25).

### Files

| File | Change |
|---|---|
| `src/features/internal-transport/transport-{contracts,access,api,presentation}.ts`, `use-transport-nav.ts`, `screens/Transport{Shared,HomeScreens,RequestScreens}.tsx` | new |
| `src/app/(app)/transport/{index,inbox,create,equipment,modes}.tsx`, `requests/index.tsx`, `requests/[requestId]/{index,assignment,equipment,destination,history}.tsx` | new routes |
| `src/test-utils/services-backend/{core,transport,index}.ts`, `src/test-utils/transport-flow.ts` | new (MOCK / test-only) |
| `src/localization/resources/hs.sq.ts`, `hs.en.ts` | new; wired in `sq.ts`, `en.ts` |
| `src/navigation/workspace-catalog.ts`, `route-targets.ts`, `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx` | workspace, covered feature, chooser, redirect, resumable paths |
| `src/navigation/workspace-catalog.test.ts` | documented replacements (below), one new test |
| `src/features/internal-transport/transport-{units,scenarios}.test.ts`, `transport-{ui,render}.test.tsx` | new |
| `scripts/services-contract-digest.mjs`, `package.json` (`contracts:services-digest`) | new |
| `docs/p16-08/CONTRACT_DIGEST.md`, `INTERNAL_TRANSPORT_LIFECYCLE.md`, `SCREEN_OPERATION_MAPPING.md`, `ACCEPTANCE_CRITERIA.md` | new; this section |

### Test replacements (documented in `workspace-catalog.test.ts`)

| Removed | Replacement | Why it is not weaker |
|---|---|---|
| `['internalTransport', 29]` in the exact deferred list | Exact list of the six remaining areas, plus: the `transport` workspace equals exactly the 29 internal-transport paths; it is P16.08 and professional; no deferred area and no other workspace holds one of them | Exact counts kept, and the partition invariant is still asserted |
| "holding every code of the still-deferred Internal Transport area offers it only as planned" | The same guarantee for Equipment and Maintenance. In addition, all transport codes open `transport`, never list `internalTransport` as planned, and present exactly 29 operations | The same property for a still-deferred area, and a positive assertion for transport |
| `transport.equipment.read` → `['internalTransport']` planned | That code now yields `[]` and opens `transport`; the planned guarantee is kept with `laboratory.catalog.read` → `['laboratory']` | Same property, still-deferred area |

No assertion was deleted. The new test is "resumes only the fixed Internal Transport screens …".

### Evidence (local, 2026-12-07; synthetic MOCK backend; no device, no real backend)

All commands were run from `mobile/`, and each exited **0**:

- `npx tsc --noEmit`;
- `npx eslint . --max-warnings 0`;
- `node scripts/services-contract-digest.mjs --check`;
- `npm run contracts:services-digest`;
- `npm run contracts:compat`;
- `npm run api:check`;
- `npm run contracts:check`;
- the emergency digest `--check`;
- `git diff --check -- mobile`;
- `npx jest --ci src/features/internal-transport src/navigation src/localization src/services`;
- `npx jest --ci --silent`;
- `npx jest --ci --coverage`.

| Measure | P16.08-0 | P16.08-A |
|---|---|---|
| Suites / tests | 67 / 1167 | 71 / 1312, 0 failed |
| New transport tests | — | units 28, scenarios 60 (incl. § Z coverage of all 29 operations, § L 403 per missing code), UI 20, render 15; catalog +1 |
| Coverage (statements / branches / functions / lines) | 86.09 / 80.69 / 82.03 / 88.56 | 86.85 / 81.74 / 82.81 / 89.15 |

**Inventory against `p1608/gate0` (1167 tests).**

- **Added:** 148.
  - 124 come from P16.08-A.
  - 24 are emergency tests from the P16.07 reconciliation fixes D-1 … D-7 (`INTEGRATION_ISSUE_REGISTER.md` § D), made in the same working tree before P16.08-A.
- **Removed:** 3 emergency titles, each replaced by a renamed test because the P15 narrative documents contradict the old assertion. No P16.08-A test was removed.

| Removed title | Replacement | Source |
|---|---|---|
| `em-team-scenarios` O: "revocation: a revoked offer leaves the queue, publishes no mission context and accepts no command but release" | "revocation: a revoked offer leaves the queue; its case, tracking, commands, release and replays answer 404 and the server releases the allocation" | D-6 (ETR:92, ETR:137): a revoked grant is not readable or releasable by the hospital; the server releases team, members and room |
| `em-mission-scenarios` N: "a cancelled mission keeps its open support request listed as unresolved" | "an open support request blocks the cancellation; it stays listed as unresolved until withdrawn" | D-4 (DSP:69, DSP:107): cancellation is refused while support is unresolved |
| `em-e2e-scenarios` N: "receiving resources and requests stay listed until released; the mission keeps custody; the case cannot close" | "the revoked receiving case answers 404 and its allocation is released by the server; the mission keeps custody; the case cannot close" | D-6 |

The replacements are stricter: each one asserts the refusal or the 404 the old test allowed, and still asserts that custody and the unresolved obligation remain.

### Evidence: official gate after P16.08-A (`p1608/gateA`, 2026-12-07)

All 18 commands exit **0**: the 17 commands of gate0 plus `contracts:services-digest --check`. `npm audit` and `npm audit --omit=dev` report 0 vulnerabilities, and `expo export` succeeds for android, ios and web.

| Measure | P16.08-0 (gate0) | P16.08-A (gateA) |
|---|---|---|
| Suites / tests | 67 / 1167 | 71 / 1312, 0 failed |
| Inventory | — | 148 added, 3 replaced (above), **0 regressions** |
| Coverage (statements / branches / functions / lines) | 86.09 / 80.69 / 82.03 / 88.56 | 86.85 / 81.74 / 82.81 / 89.15 |

### Checkpoint CPA

The archive includes this ledger, so its hash is recorded after archiving. See the CPA row in § Checkpoints at the end of this ledger.

## P16.08-B — Equipment and Maintenance (2026-12-08)

### Done

- **Workspace.** `equipment` holds exactly the 39 published `/equipment` operations: plannedPackage P16.08, professional.
  - `equipmentMaintenance` moved from `DEFERRED_CONTRACT_AREAS` to `COVERED_FEATURES`. Five areas remain deferred: laboratory 37, radiology 38, pharmacy 45, nutrition 45, Communication 25.
  - The home chooser and `/workspace/equipment` open it.
  - `isResumablePath` accepts only the fixed Equipment screens (home, registry, registration, catalog, maintenance list); never asset or request screens or query strings.
- **Feature.** `src/features/equipment/` covers:
  - strict fail-closed projections (`equipment-contracts.ts`);
  - thirteen perspectives derived from codes (`equipment-access.ts`);
  - pure presentation rules that keep the domain boundaries: registered ≠ serviceable, inspection ≠ release, reservation ≠ availability ≠ use, completion ≠ verification ≠ restoration, no override of a restriction;
  - the equipment API, which re-reads the version before consequential acts and refuses a changed version locally;
  - four screen modules.
- **Routes.** 15 routes under `src/app/(app)/equipment/`. All 39 operations are reachable, each offered only through `canOp`, and every mutation goes through the existing CommandRunner (`EmActionRunner`). No parallel navigation, authorization, networking, date-time or mutation system was added.
- **MOCK services backend.** `src/test-utils/services-backend/equipment.ts` is the canonical equipment registry, installed next to Internal Transport (`installEquipment`), with the prefix `5e72…`. Transport assets are adopted into that registry. The one change to `transport.ts`: the pickup stamps `startedAt` on the canonical reservation. MOCK assumptions 1–23 and open questions 1–12 are in `EQUIPMENT_LIFECYCLE.md` § 6–7.
- **Localization.** 461 `eq.*` and `workspace.equipment.*` keys each in `hs.sq.ts` / `hs.en.ts`, with Albanian primary.
- **Decimals.** The 39 operations carry no decimal fields, so `decimal.ts` was **not** created. It is left to Laboratory (P16.08-C).
- **Docs.**
  - `EQUIPMENT_LIFECYCLE.md` (new);
  - `SCREEN_OPERATION_MAPPING.md` § B (39 rows, checked by a unit test);
  - `ACCEPTANCE_CRITERIA.md` § B (MOB-EQ-01…31).

### Files

| File | Change |
|---|---|
| `src/features/equipment/equipment-{contracts,access,api,presentation}.ts`, `use-equipment-nav.ts`, `screens/Equipment{Shared,HomeScreens,AssetScreens,MaintenanceScreens}.tsx` | new |
| `src/app/(app)/equipment/{index,register,catalog}.tsx`, `assets/index.tsx`, `assets/[assetId]/{index,reservations,history,inspection,schedule,new-maintenance}.tsx`, `maintenance/index.tsx`, `maintenance/[requestId]/{index,assignment,plans,history}.tsx` | new routes (15) |
| `src/test-utils/services-backend/equipment.ts`, `src/test-utils/equipment-flow.ts` | new (MOCK / test-only) |
| `src/test-utils/services-backend/{core,transport,index}.ts` | optional fields in core; pickup stamps `startedAt` on the canonical reservation; `installEquipment` and the `EQ*` exports |
| `src/localization/resources/hs.sq.ts`, `hs.en.ts` | `eq.*` and `workspace.equipment.*` keys |
| `src/navigation/workspace-catalog.ts`, `route-targets.ts`, `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx` | workspace, covered feature, chooser, redirect, resumable paths |
| `src/navigation/workspace-catalog.test.ts` | documented replacements (below), one new test |
| `src/features/internal-transport/transport-units.test.ts` | documented replacement (below) |
| `src/features/equipment/equipment-{units,scenarios}.test.ts`, `equipment-{ui,render}.test.tsx` | new |
| `docs/p16-08/EQUIPMENT_LIFECYCLE.md`, `SCREEN_OPERATION_MAPPING.md`, `ACCEPTANCE_CRITERIA.md` | new or extended; this section |

### Test replacements (documented in the test files)

| Removed | Replacement | Why it is not weaker |
|---|---|---|
| `['equipmentMaintenance', 39]` in the exact deferred list | The exact list of the five remaining areas, plus: the `equipment` workspace equals exactly the 39 `/equipment` paths; it is P16.08 and professional; no deferred area and no other workspace holds one of them | Exact counts kept, and the partition invariant is still asserted |
| "holding every code of the still-deferred Equipment and Maintenance area offers it only as planned" | The same guarantee for Laboratory. In addition, all equipment codes open `equipment`, never list `equipmentMaintenance` as planned, and present exactly 39 operations | The same property for a still-deferred area, and a positive assertion for equipment |
| transport-units i18n family filter `k.startsWith('it.') \|\| k.startsWith('workspace.transport.')` | An exact allow-list `HS_PREFIXES = ['it.', 'workspace.transport.', 'eq.', 'workspace.equipment.']` | `hs.*.ts` now also holds the equipment keys. The test still fails on any key outside the four named families; the transport families are unchanged, and parity and placeholders are still checked for every key |

No assertion was deleted. The new catalog test is "resumes only the fixed Equipment and Maintenance screens (P16.08-B) …". The 123 Internal Transport tests (units 28, scenarios 60, UI 20, render 15) pass with their assertions unchanged.

### Evidence (local, 2026-12-08; synthetic MOCK backend; no device, no real backend)

All commands were run from `mobile/`, and each exited **0**:

- `npx tsc --noEmit`;
- `npx eslint . --max-warnings 0`;
- `npm run contracts:check`;
- `npm run api:check`;
- `npm run contracts:compat`;
- `npm run contracts:services-digest`;
- `node scripts/emergency-contract-digest.mjs --check`;
- `git diff --check -- mobile`;
- `npx jest --ci --silent`;
- `npx jest --ci --coverage --silent`.

The official gate (`npm ci`, `npm audit`, `expo export`, `expo install --check`) was **not** run for P16.08-B.

| Measure | P16.08-A | P16.08-B |
|---|---|---|
| Suites / tests | 71 / 1312 | 75 / 1451, 0 failed |
| New equipment tests | — | units 16, scenarios 75 (incl. § Z coverage of all 39 operations, § L 403 per missing code), UI 32, render 15; catalog +1 |
| Coverage (statements / branches / functions / lines) | 86.85 / 81.74 / 82.81 / 89.15 | 87.55 / 82.58 / 83.52 / 89.89 |

No file was excluded from coverage.

### Checkpoint

Not written by this step; the coordinator creates the CPB checkpoint.

### Evidence: official gate after P16.08-B (`p1608/gateB`, 2026-12-08)

All 18 commands exit **0**, including `npm audit` and `npm audit --omit=dev` (0 vulnerabilities), `expo export` for android, ios and web, and `contracts:services-digest --check`.

| Measure | P16.08-A (gateA) | P16.08-B (gateB) |
|---|---|---|
| Suites / tests | 71 / 1312 | 75 / 1451, 0 failed |
| Inventory | — | 139 added, 0 removed, **0 regressions** |
| Coverage (statements / branches / functions / lines) | 86.85 / 81.74 / 82.81 / 89.15 | 87.55 / 82.58 / 83.52 / 89.89 |

The Equipment open questions are registered as INT-26 … INT-37 in `INTEGRATION_ISSUE_REGISTER.md`. Checkpoint CPB is recorded in § Checkpoints.

## P16.08-C — Laboratory (2026-12-08)

### Done

- **Workspace.** `laboratory` holds exactly the 37 published `/laboratory` operations: plannedPackage P16.08, professional.
  - `laboratory` moved from `DEFERRED_CONTRACT_AREAS` to `COVERED_FEATURES`. Four areas remain deferred: radiology 38, pharmacy 45, nutrition 45, Communication 25.
  - The home chooser and `/workspace/laboratory` open it.
  - `isResumablePath` accepts only the fixed Laboratory screens (home, catalog, create); never order, item or specimen screens, query strings or look-alike paths.
- **Feature.** `src/features/laboratory/` covers:
  - strict fail-closed projections (`laboratory-contracts.ts`): decimals must be contract strings, absent policy fields and counts are `null` (never `false` or zero), free-string statuses are kept raw;
  - nineteen perspectives derived from codes (`laboratory-access.ts`);
  - pure presentation rules (`laboratory-presentation.ts`) that keep the boundaries: no clinical interpretation, unspecified ≠ not required, reading never acknowledges, acknowledgement = exact effective release, reservation ≠ availability ≠ use;
  - the laboratory API (`laboratory-api.ts`), which sends only the published fields, re-reads the order version before consequential acts and refuses a changed version locally;
  - five screen modules.
- **Decimals.** `src/features/hospital-services/decimal.ts` (new, shared): exact decimal text (20 + 18 digits) for input, request and display, without `Number`, `parseFloat` or `toFixed`.
- **Routes.** 11 routes under `src/app/(app)/laboratory/`. All 37 operations are reachable, each offered only through `canOp`, and every mutation goes through the existing CommandRunner (`EmActionRunner`). No parallel navigation, authorization, networking, date-time or mutation system was added.
- **MOCK services backend.** `src/test-utils/services-backend/laboratory.ts`, installed next to Equipment, prefix `5e73…`. The analyzers are rows of the canonical Equipment registry; the only change to `equipment.ts` is additive (`seedCommissioned`, `capabilities`). MOCK assumptions 1–25 and open questions 1–12 are in `LABORATORY_LIFECYCLE.md` § 6–7.
- **Localization.** 365 `lab.*` and `workspace.laboratory.*` keys each in `hs.sq.ts` / `hs.en.ts`, with Albanian primary.
- **Docs.**
  - `LABORATORY_LIFECYCLE.md` (new);
  - `SCREEN_OPERATION_MAPPING.md` § C (37 rows, checked by a unit test);
  - `ACCEPTANCE_CRITERIA.md` § C (MOB-LAB-01…29) and its evidence list.

### Files

| File | Change |
|---|---|
| `src/features/laboratory/laboratory-{contracts,access,api,presentation}.ts`, `use-laboratory-nav.ts`, `screens/Lab{Shared,HomeScreens,OrderScreens,SpecimenScreens,ItemScreens}.tsx` | new |
| `src/features/hospital-services/decimal.ts`, `decimal.test.ts` | new |
| `src/app/(app)/laboratory/{index,catalog,create}.tsx`, `orders/[orderId]/{index,history,releases,register-specimen}.tsx`, `orders/[orderId]/specimens/[specimenId].tsx`, `orders/[orderId]/items/[itemId]/{index,processing,results}.tsx` | new routes (11) |
| `src/test-utils/services-backend/laboratory.ts`, `src/test-utils/laboratory-flow.ts` | new (MOCK / test-only) |
| `src/test-utils/services-backend/{equipment,index}.ts` | additive analyzer seeding (`seedCommissioned`, `capabilities`); `installLaboratory` and the `LAB*` exports |
| `src/localization/resources/hs.sq.ts`, `hs.en.ts` | `lab.*` and `workspace.laboratory.*` keys |
| `src/navigation/workspace-catalog.ts`, `route-targets.ts`, `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx` | workspace, covered feature, chooser, redirect, resumable paths |
| `src/navigation/workspace-catalog.test.ts` | documented replacements (below), one new test |
| `src/features/internal-transport/transport-units.test.ts` | documented replacement (below) |
| `src/features/laboratory/laboratory-{units,scenarios}.test.ts`, `laboratory-{ui,render}.test.tsx` | new |
| `docs/p16-08/LABORATORY_LIFECYCLE.md`, `SCREEN_OPERATION_MAPPING.md`, `ACCEPTANCE_CRITERIA.md` | new or extended; this section |

### Test replacements (documented in the test files)

| Removed | Replacement | Why it is not weaker |
|---|---|---|
| `['laboratory', 37]` in the exact deferred list | The exact list of the four remaining areas, plus: the `laboratory` workspace equals exactly the 37 `/laboratory` paths; it is P16.08 and professional with its title and description keys; no deferred area and no other workspace holds one of them | Exact counts kept, and the partition invariant is still asserted |
| "holding every code of the still-deferred Laboratory area offers it only as planned" | The same guarantee for Radiology. In addition, all laboratory codes open `laboratory`, never list it as planned, and present exactly 37 operations | The same property for a still-deferred area, and a positive assertion for laboratory |
| `deferredFeatures(perms('laboratory.catalog.read'))` → `['laboratory']` | `deferredFeatures(perms('laboratory.catalog.read', …))` → `[]`, and it opens `laboratory`; the deferred example now uses `radiology.catalog.read` → `['radiology']` | The deferred behaviour is still asserted on a deferred area; the laboratory case now asserts coverage |
| transport-units allow-list `HS_PREFIXES = ['it.', 'workspace.transport.', 'eq.', 'workspace.equipment.']` | The same exact allow-list plus `'lab.'` and `'workspace.laboratory.'` | `hs.*.ts` now also holds the laboratory keys. The test still fails on any key outside the six named families; none was removed; parity and placeholders are still checked for every key |

No assertion was deleted. The new catalog test is "resumes only the fixed Laboratory screens (P16.08-C) …". The 123 Internal Transport and 138 Equipment tests pass with their assertions unchanged. No P16.07 emergency or ambulance code or test was modified by this step.

### Evidence (local, 2026-12-08; synthetic MOCK backend; no device, no real backend)

All commands were run from `mobile/`, and each exited **0**:

- `npx tsc --noEmit`;
- `npx eslint . --max-warnings 0`;
- `npm run contracts:check`;
- `npm run api:check`;
- `npm run contracts:compat`;
- `npm run contracts:services-digest`;
- `node scripts/emergency-contract-digest.mjs --check`;
- `git diff --check -- mobile`;
- `npx jest --ci --silent`;
- `npx jest --ci --coverage --silent`.

A search of the new non-test sources (`src/features/laboratory`, `src/app/(app)/laboratory`, `src/features/hospital-services`, the laboratory MOCK and flow) for `Number(`, `parseFloat`, `toFixed` and `+value` finds nothing.

The official gate (`npm ci`, `npm audit`, `expo export`, `expo install --check`) was **not** run for P16.08-C.

| Measure | P16.08-B | P16.08-C |
|---|---|---|
| Suites / tests | 75 / 1451 | 80 / 1639, 0 failed |
| New laboratory tests | — | decimal 44, units 20, scenarios 74 (incl. § Z coverage of all 37 operations, § L 403 per missing code), UI 27, render 22; catalog +1 |
| Coverage (statements / branches / functions / lines) | 87.55 / 82.58 / 83.52 / 89.89 | 88.15 / 83.58 / 84.12 / 90.49 |

No file was excluded from coverage.

### Coordinator review

- **Fixed: silent truncation of the specimen lookup.** The contract has no single-specimen read, so the client scans at most 10 pages of 100. A scan that stopped at that limit was shown as "not found", which is a silent truncation. Now:
  - `specimenLookup` returns `{ specimen, scanLimitReached }`;
  - the specimen screen shows `lab.specimen.scanLimit.*` (sq/en) when the limit is reached and "not found" only after a complete scan;
  - the `specimen` wrapper returns an uncategorised failure (no code), never `RESOURCE_NOT_FOUND`, when the limit is reached.
  - Files: `laboratory-api.ts`, `screens/LabSpecimenScreens.tsx`, `hs.en.ts` / `hs.sq.ts` (+2 keys each).
  - New unit test: "a specimen scan stopped at its page limit is stated as such, never as \"not found\" (no silent truncation)". No assertion was changed.
- **Registered:** the Laboratory open questions are INT-38 … INT-48. The shared-runner presentation of every 409 (open question 12, MOB-LAB-23 PARTIAL) is INT-49, a frontend follow-up: changing the shared `CommandRunner` touches every area since P16.05.
- Checks after the fix: `tsc` exit 0; `eslint` exit 0 on the laboratory and localization folders; the laboratory, localization and transport-units suites give 6 / 6 suites and 190 / 190 tests. The official gate follows below.

### Evidence: official gate after P16.08-C (`p1608/gateC2`, 2026-12-08, after the coordinator fix)

All 18 commands exit **0**, including `npm audit` (0 vulnerabilities) and `expo export` for android, ios and web.

| Measure | P16.08-B (gateB) | P16.08-C (gateC2) |
|---|---|---|
| Suites / tests | 75 / 1451 | 80 / 1640, 0 failed |
| Inventory | — | 189 added (188 from the Laboratory step, 1 from the coordinator fix), 0 removed, **0 regressions** |
| Coverage (statements / branches / functions / lines) | 87.55 / 82.58 / 83.52 / 89.89 | 88.16 / 83.56 / 84.13 / 90.50 |

Checkpoint CPC is recorded in § Checkpoints.

## P16.08-D — Radiology (2026-12-08)

### Done

- **Workspace.** `radiology` holds exactly the 38 published `/radiology` operations: plannedPackage P16.08, professional.
  - `radiology` moved from `DEFERRED_CONTRACT_AREAS` to `COVERED_FEATURES`. Three areas remain deferred: pharmacy 45, nutrition 45, Communication 25.
  - The home chooser and `/workspace/radiology` open it.
  - `isResumablePath` accepts only the fixed Radiology screens (orders, catalog, create, catalog administration); never revision, order, item, schedule, report or release screens, query strings or look-alike paths.
- **Feature.** `src/features/radiology/` covers:
  - strict fail-closed projections (`radiology-contracts.ts`): a study has exactly four metadata fields, never a URL, image or viewer field; the stored schedule phase never carries the item projection `REVIEW_REQUIRED`;
  - twenty-six perspectives derived from codes (`radiology-access.ts`);
  - pure presentation rules (`radiology-presentation.ts`) that keep the boundaries: no images or interpretation, reservation ≠ availability ≠ use, Internal Transport authoritative, reading never acknowledges, acknowledgement = exact effective release;
  - the radiology API (`radiology-api.ts`). It sends only the published fields, re-reads the order version before consequential acts and refuses a changed version locally. Its two bounded scans (`scheduleLookup`, `allVersions`) state when they reached their limit;
  - seven screen modules.
- **Routes.** 12 routes under `src/app/(app)/radiology/`. All 38 operations are reachable, each offered only through `canOp`, and every mutation goes through the existing CommandRunner (`EmActionRunner`). No parallel navigation, authorization, networking, date-time or mutation system was added; the schedule start reuses the shared hospital-zone `OptionalMomentInput`.
- **MOCK services backend.** `src/test-utils/services-backend/radiology.ts`, installed next to Laboratory, prefix `5e74…`.
  - Schedules take interval `RADIOLOGY` rows of the ONE canonical reservation table on modalities of the Equipment registry. Equipment's maintenance plans and holds and Radiology's schedules therefore refuse each other.
  - Transport links only read the Internal Transport request.
  - `equipment.ts` changed only additively: an optional asset location, `seedCategory` and `hasCategory`. The RADIOLOGY_EQUIPMENT category and the modalities are seeded lazily by the Radiology tests only.
  - MOCK assumptions 1–30 and open questions 1–10 are in `RADIOLOGY_LIFECYCLE.md` § 6–7.
- **Fixed while writing R.** The offered operator assignment identifier was lost when the item was re-read after the offer: the re-read remounts the item view, and no read returns the identifier again (open question 1). It is now held above the re-read boundary (`ItemBody` in `RadItemScreens.tsx`), and R asserts that it stays visible and is used by the response.
- **Localization.** 475 `rad.*` and `workspace.radiology.*` keys each in `hs.sq.ts` / `hs.en.ts`, with Albanian primary.
- **Docs.**
  - `RADIOLOGY_LIFECYCLE.md` (new);
  - `SCREEN_OPERATION_MAPPING.md` § D (38 rows, checked by a unit test);
  - `ACCEPTANCE_CRITERIA.md` § D (MOB-RAD-01…32) and its evidence list.

### Files

| File | Change |
|---|---|
| `src/features/radiology/radiology-{contracts,access,api,presentation}.ts`, `use-radiology-nav.ts`, `screens/Rad{Shared,HomeScreens,CatalogScreens,OrderScreens,ItemScreens,ScheduleScreens,ReportScreens}.tsx` | new |
| `src/app/(app)/radiology/{index,catalog,create,catalog-admin}.tsx`, `revisions/[revisionId].tsx`, `orders/[orderId]/{index,history,releases}.tsx`, `orders/[orderId]/items/[itemId]/{index,schedule,report}.tsx`, `orders/[orderId]/items/[itemId]/schedules/[scheduleId].tsx` | new routes (12) |
| `src/test-utils/services-backend/radiology.ts`, `src/test-utils/radiology-flow.ts` | new (MOCK / test-only) |
| `src/test-utils/services-backend/{equipment,index}.ts` | additive: optional asset location, `seedCategory`, `hasCategory`; `installRadiology` and the `RAD*` exports |
| `src/localization/resources/hs.sq.ts`, `hs.en.ts` | `rad.*` and `workspace.radiology.*` keys |
| `src/navigation/workspace-catalog.ts`, `route-targets.ts`, `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx` | workspace, covered feature, chooser, redirect, resumable paths |
| `src/navigation/workspace-catalog.test.ts` | documented replacements (below), one new test |
| `src/features/internal-transport/transport-units.test.ts` | documented replacement (below) |
| `src/features/radiology/radiology-{units,scenarios}.test.ts`, `radiology-{ui,render}.test.tsx` | new |
| `docs/p16-08/RADIOLOGY_LIFECYCLE.md`, `SCREEN_OPERATION_MAPPING.md`, `ACCEPTANCE_CRITERIA.md` | new or extended; this section |

### Test replacements (documented in the test files)

| Removed | Replacement | Why it is not weaker |
|---|---|---|
| `['radiology', 38]` in the exact deferred list | The exact list of the three remaining areas, plus: the `radiology` workspace equals exactly the 38 `/radiology` paths; it is P16.08 and professional with its title and description keys; no deferred area and no other workspace holds one of them | Exact counts kept, and the partition invariant is still asserted |
| "holding every code of the still-deferred Radiology area offers it only as planned" | The same guarantee for Pharmacy. In addition, all radiology codes open `radiology`, never list it as planned, and present exactly 38 operations | The same property for a still-deferred area, and a positive assertion for radiology |
| `deferredFeatures(perms('radiology.catalog.read', …))` → `['radiology']` | `deferredFeatures(perms('radiology.catalog.read', …))` → `[]`, and it opens `radiology`; the deferred example now uses `pharmacy.catalog.read` → `['pharmacy']` (same exact equality) | The deferred behaviour is still asserted on a deferred area; the radiology case now asserts coverage |
| transport-units allow-list `HS_PREFIXES` with six prefixes (`it.`, `workspace.transport.`, `eq.`, `workspace.equipment.`, `lab.`, `workspace.laboratory.`) | The same exact allow-list plus `'rad.'` and `'workspace.radiology.'` | `hs.*.ts` now also holds the radiology keys. The test still fails on any key outside the eight named families; none was removed; parity and placeholders are still checked for every key |

No assertion was deleted. The new catalog test is "resumes only the fixed Radiology screens (P16.08-D) …". The 123 Internal Transport, 138 Equipment and 144 Laboratory (+ 44 decimal) tests pass with their assertions unchanged. No P16.07 emergency or ambulance code or test was modified by this step.

### Evidence (local, 2026-12-08; synthetic MOCK backend; no device, no real backend)

All commands were run from `mobile/`, and each exited **0**:

- `npx tsc --noEmit`;
- `npx eslint . --max-warnings 0`;
- `npm run contracts:check`;
- `npm run api:check`;
- `npm run contracts:compat`;
- `npm run contracts:services-digest`;
- `node scripts/emergency-contract-digest.mjs --check`;
- `git diff --check -- mobile`;
- `npx jest --ci --silent`;
- `npx jest --ci --coverage --silent`.

A search of the new non-test sources (`src/features/radiology`, `src/app/(app)/radiology`, the radiology MOCK and flow) for `Number(`, `parseFloat` and `toFixed` finds one use: the MOCK's offset parser, `Number(m[2])` / `Number(m[3])` on regex-matched digits in `services-backend/radiology.ts`. The feature uses `Number.parseInt` only in `wholeNumber`, on typed form input (duration, validity minutes), after a digits-only check.

The official gate (`npm ci`, `npm audit`, `expo export`, `expo install --check`) was **not** run for P16.08-D.

| Measure | P16.08-C (gateC2) | P16.08-D |
|---|---|---|
| Suites / tests | 80 / 1640 | 84 / 1805, 0 failed |
| New radiology tests | — | units 23, scenarios 84 (incl. § Z coverage of all 38 operations, § L 40 authorization cases), UI 36, render 21; catalog +1 |
| Coverage (statements / branches / functions / lines) | 88.16 / 83.56 / 84.13 / 90.50 | 88.72 / 84.36 / 84.66 / 91.13 |

No file was excluded from coverage.

**Bounded scans.**

- `scheduleLookup` scans at most 10 pages of 100. At the limit the screen shows `rad-schedule-scan-limit` (a warning); after a complete scan it shows `rad-schedule-not-in-item`. It never shows "not found" for a scan that stopped at the limit.
- `allVersions` collects at most 10 pages and returns `truncated`. The report screen then shows `rad-report-truncated` and withholds record / correct.

**Not done here.** No CPD checkpoint row; `INTEGRATION_ISSUE_REGISTER.md` is not edited (the open questions in `RADIOLOGY_LIFECYCLE.md` § 7 still need registering).

### Evidence: official gate after P16.08-D (`p1608/gateD`, 2026-12-08)

All 18 commands exit **0**, including `npm audit` (0 vulnerabilities) and `expo export` for android, ios and web.

| Measure | P16.08-C (gateC2) | P16.08-D (gateD) |
|---|---|---|
| Suites / tests | 80 / 1640 | 84 / 1805, 0 failed |
| Inventory | — | 165 added, 0 removed, **0 regressions** |
| Coverage (statements / branches / functions / lines) | 88.16 / 83.56 / 84.13 / 90.50 | 88.72 / 84.36 / 84.66 / 91.13 |

The Radiology open questions are registered as INT-50 … INT-58. Question 9 (409 presentation) extends INT-49. Checkpoint CPD is recorded in § Checkpoints.

## P16.08-E — Pharmacy (WORK IN PROGRESS, stopped for the cloud transfer, 2026-12-08)

The implementation agent was stopped at a safe point at the maintainer's request; no file was left syntactically broken. **Pharmacy is not accepted.** The exact state, remaining steps and open questions are in `docs/CLOUD_HANDOFF.md` § 5–6.

- **Done:**
  - feature (`src/features/pharmacy/*`) and 13 routes;
  - MOCK `services-backend/pharmacy.ts` (45 operations, MOCK assumptions 1–31) and `pharmacy-flow.ts`;
  - catalog and navigation wiring;
  - 536 `ph.*` / `workspace.pharmacy.*` keys per language;
  - `pharmacy-units.test.ts`;
  - `pharmacy-scenarios.test.ts` (written, never run).
- **Test replacements already made and commented in the tests:**
  - `workspace-catalog.test.ts`: pharmacy leaves the exact deferred list (nutrition 45 and notifications 25 remain); the planned-only check moves to Nutrition; `deferredFeatures` uses `nutrition.catalog.read`; a new test covers the fixed Pharmacy screens;
  - `transport-units.test.ts`: `HS_PREFIXES` gains `ph.` and `workspace.pharmacy.`.
  - These are to be confirmed in the final E section.
- **Missing:** see `docs/CLOUD_HANDOFF.md` § 6.2.

### Evidence: gate on the WIP state (`gateE-wip`, 2026-12-08)

16 of 18 commands exit 0. **`typecheck` exits 2** (10 errors in two Pharmacy test files) and **`test-ci` exits 1**.

| Measure | P16.08-D (gateD) | WIP (gateE-wip) |
|---|---|---|
| Suites / tests | 84 / 1805, 0 failed | 86 / 1829: 1827 passed, **2 failed**; 2 suites failed (`pharmacy-scenarios` does not parse; `pharmacy-units` has 2 failures) |
| Inventory | — | 24 added, 0 removed, **0 regressions** |
| Coverage (statements / branches / functions / lines) | 88.72 / 84.36 / 84.66 / 91.13 | 83.42 / 79.78 / 79.08 / 85.59 (untested Pharmacy screens counted; nothing excluded) |

## Cloud handoff (2026-12-08)

- **`docs/CLOUD_HANDOFF.md`:** the self-contained continuation document.
- **`contracts/narrative/P15-9e1367c/`:** a portable copy of the P15 narrative documents, verified by the new `scripts/verify-contract-narrative.mjs` (`npm run contracts:narrative`, also part of `validate`) and kept byte-exact by `.gitattributes`.
- **`tools/validation/`:** portable versions of the local gate (`gate.sh`, 19 steps including the narrative check), the Jest inventory comparison and the checkpoint tool. They have no Windows or session-specific paths.
- **Documentation corrections:**
  - the lifecycle documents, `CONTRACT_SOURCE.md` and `IMPLEMENTATION_GUIDE.md` now point to the narrative copy;
  - `P16_09_HANDOFF.md` no longer attributes "P16.10" to `FRONTEND_HANDOFF.md`, which does not name it.

## P16.08-E — Pharmacy (cloud continuation, 2026-12-08)

Continues the WIP above on `feature/hospitalflow-one-frontend-cloud` at `a957fb7` (tree `14d67c9`). The completed Pharmacy source (feature, 13 routes, MOCK, flow driver, localization) was kept; nothing was reimplemented.

### Environment (Linux cloud session)

- Node.js **22.23.5**, npm **10.9.9** (validated locally: 24.22.1 / 11.19.1).
- The six dependency-free contract checks exit 0: narrative (52 + 2 files verified, 3 excluded, 57 listed), snapshots (340 codes, 48 error codes), API client (542 operations, SHA-256 `bfab6ca6…`), compatibility (313 / 313 identical, 229 added), services digest (233), emergency digest (130).
- **`npm ci` is blocked:** `npm ping` → network error; `curl -sSI https://registry.npmjs.org/expo` → `Could not resolve host: registry.npmjs.org`. `registry.npmjs.org` is in `NO_PROXY`, and package installs are disabled for this account. Nothing was bypassed: no mirror, no TLS change, no proxy override.
- Consequently **NOT TESTED** under the project toolchain: `typecheck`, `lint:full`, `expo lint`, `test:ci` (Jest), `expo install --check`, `npm audit`, `expo export` (android, ios, web), and the browser harness.

### Substitute evidence (session-only tools, NOT committed, NOT Jest)

- **Partial typecheck.** TypeScript **6.0.3** (preinstalled outside the repository) over `src/`, `scripts/` and `tools/` with the project's strict options and loose `any` stubs for the absent packages (React types, React Native, Expo, Jest globals). The run on the untouched commit reproduced **exactly the documented 10 Pharmacy errors** (1 × TS1308, 9 × TS2345) among stub-induced noise; after the fixes those 10 are gone and no new error appeared outside stub-induced classes. This does not replace `npm run typecheck`.
- **Scratch Jest-compatible runner.** esbuild bundles each non-UI `*.test.ts`, a plugin rewrites `__dirname` per source file, absent native packages are inert stand-ins, and a small shim implements the matchers these suites use. **Calibration:** it reproduced the accepted counts exactly (Transport units 28 / scenarios 60, Equipment 16 / 75, Laboratory 21 / 74, decimal 44, Radiology 23 / 84, workspace catalog 27) and the two documented `pharmacy-units` failures. Suites that need fake timers, `jest.mock` or React Native behaviour do not run correctly under the shim; they are compared before / after only.

### Done

1. **The 10 `tsc` errors.**
   - `pharmacy-scenarios.test.ts` (§ H, "closure is refused while an issued item awaits its receipt"): the item id is read before `attempt(...)`; the action builder stays synchronous.
   - `pharmacy-units.test.ts`: the preparation and restriction fixtures are built through `toPreparation(...)` / `toRestriction(...)` (branded `Instant`) and each is asserted non-null. Not weaker: the fixtures now also have to pass the fail-closed guards.
2. **First run of `pharmacy-scenarios.test.ts`: 87 cases, 85 passed, 2 failed.** Both were investigated against the narrative:
   - § S "a restriction … is cleared by ANOTHER pharmacist …": the "already cleared" probe was sent by the recorder (`PHARM_A`), for whom both the separation refusal (403, asserted two lines earlier) and the state refusal apply; the narrative (`[PC]` `cleared_by_staff_id <> recorded_by_staff_id`) does not order them. The probe is now sent by `PHARM_B`, so the asserted 409 is attributable to the cleared restriction. **Not weaker:** the 403 for the recorder is still asserted, and the 409 now has a single cause.
   - § I "a request is visible in its Care or its Pharmacy context only …": **the MOCK was wrong.** Its request-command guard answered 403 to a pharmacist of another department, contradicting its own MOCK assumption 4 (an invisible request is the published 404). `command()` in `services-backend/pharmacy.ts` now applies visibility (404) before the version, the acting context (403) and the state (409). No expected value was changed. Registered as INT-70.
3. **`pharmacy-units.test.ts`, two failures.**
   - "pages … a page above 99 rows is refused": the `page()` fixture used `meta.requestId: 'r'`, which the shared validator refuses (a backend UUID is required), so **every** page was refused and the two "refused" assertions passed vacuously. The fixture now uses a synthetic UUID; each of the three assertions now tests its own bound. **Stronger, not weaker.**
   - "SCREEN_OPERATION_MAPPING § E …": `SCREEN_OPERATION_MAPPING.md` § E written (45 rows, derived from `pharmacy-access.ts`, the screens' call sites and the generated `x-authorization`).
4. **Docs.** `PHARMACY_LIFECYCLE.md` (new: states, transitions, boundaries, versions, perspectives, MOCK assumptions 1–31, open questions); `SCREEN_OPERATION_MAPPING.md` § E; `ACCEPTANCE_CRITERIA.md` § E (MOB-PH-01…25 with PASS\* / PARTIAL / NOT TESTED); `INTEGRATION_ISSUE_REGISTER.md` INT-59…70.
5. **`pharmacy-ui.test.tsx`** (new, 13 + 12 denial cases and 11 scenario cases, modelled on `radiology-ui.test.tsx`). **Written, NOT TESTED** (needs `@testing-library/react-native` and expo-router).

### Files

| File | Change |
|---|---|
| `src/features/pharmacy/pharmacy-units.test.ts` | fixtures through the projections; page fixture with a valid request id (comments in the test) |
| `src/features/pharmacy/pharmacy-scenarios.test.ts` | `await` fix (§ H); "already cleared" probe by the independent pharmacist (§ S, comment in the test) |
| `src/test-utils/services-backend/pharmacy.ts` | request-command guard: visibility (MOCK assumption 4) first |
| `src/features/pharmacy/pharmacy-ui.test.tsx` | new (not executed) |
| `docs/p16-08/PHARMACY_LIFECYCLE.md` | new |
| `docs/p16-08/{SCREEN_OPERATION_MAPPING,ACCEPTANCE_CRITERIA,INTEGRATION_ISSUE_REGISTER,IMPLEMENTATION_LEDGER}.md` | § E, INT-59…70, this section |

### Test replacements

- The two replacements made in the WIP (`workspace-catalog.test.ts`: deferred list and planned-only check; `transport-units.test.ts`: `HS_PREFIXES` + `ph.`, `workspace.pharmacy.`) are confirmed; their "why not weaker" comments are in the tests. Both files ran under the scratch runner: 27 / 27 and 28 / 28.
- No assertion was deleted. The § S probe change and the page fixture change are documented above and in the tests.

### Evidence (scratch runner, 2026-12-08; synthetic MOCK; no device, no real backend; NOT Jest)

| Run | Files | Tests | Passed | Failed |
|---|---|---|---|---|
| All 45 non-UI `*.test.ts` on the untouched commit | 45 (6 do not load under the shim, incl. `pharmacy-scenarios`, which does not parse) | 997 | 968 | 29 |
| Same files after the changes | 45 (4 do not load under the shim) | 1095 | 1068 | 27 |
| Per-test comparison | — | 98 added (87 Pharmacy scenarios that now parse; 11 in `lifecycle-values.test.ts`, which needs the repository-root `docs/` that the baseline export lacked) | **0 regressions** | 2 fixed (the documented `pharmacy-units` failures) |
| `pharmacy-units` + `pharmacy-scenarios` | 2 | 110 | **110** | 0 |

The remaining 27 failures and 4 load failures are shim-environment limits (fake timers, `jest.mock`, `__DEV__`, React Native modules) in suites that passed under Jest at gateD; they are identical before and after. The 41 `*.test.tsx` suites were not run.

### Remaining for P16.08-E

> Done in § "P16.08 final reconciliation" (local, same day).

- `pharmacy-render.test.tsx` (rendered flows of every form and command screen) — not written in this session.
- The full gate under Jest (`GATE=gateE bash tools/validation/gate.sh`), the inventory comparison against gateD (1805) and checkpoint CPE — need the local environment.

## P16.08-F — Nutrition (cloud session, 2026-12-08): CORE ONLY, not accepted

### Done

- **Contracts** (`src/features/nutrition/nutrition-contracts.ts`): the 45 operations (14 reads, 31 commands) as `NUTRITION_OPERATIONS`; the published request enums; strict fail-closed projections of every read (all response fields required, nullable where published). There is no consumption field. An absent allergen is `null`, never omitted.
- **API** (`nutrition-api.ts`): one logical action per command, with the version each contract publishes (request version, context version, catalog row version). Optional nullable fields are omitted, never sent as null. Path identifiers never leak into bodies. Pages are bounded at 99. Consequential acts re-read first; issue and delivery also require the server's `verificationCurrent`.
- **Access** (`nutrition-access.ts`): 32 perspectives from codes, plus screen predicates.
- **Presentation** (`nutrition-presentation.ts`): eligibility text keys (six distinct), the allergy section (`nothingRecorded`, never "no known allergies"), provenance, and command offers from codes and returned state.
- **MOCK** (`src/test-utils/services-backend/nutrition.ts`, prefix `5e76…`, installed after Pharmacy in `index.ts`): all 45 operations, server-side eligibility, capacity, patient context version, evidence currency, destination checks and receipt as custody. MOCK assumptions 1–19 are in `NUTRITION_LIFECYCLE.md` § 6. Flow driver: `src/test-utils/nutrition-flow.ts`.
- **Shared MOCK core** (`core.ts`): path parameters are now validated against their published schema. UUID parameters keep the identical `isUuid` check; the contract's single non-identifier path parameter (`readNutritionCatalog` `serviceDate`, a date) uses its own schema. Before this, the MOCK answered 400 to every valid catalog date. Regression: 0 (below).
- **Tests:** `nutrition-units.test.ts` (13) and `nutrition-scenarios.test.ts` (90: sections A, B, C, E, V, S, D, H, X, R, I, L, M, Z). The first run gave 82 / 90 (the core date parameter, and one wrong expectation of mine about the patient's work screen, corrected with a comment); the final run is 90 / 90. Every `afterEach` asserts zero OpenAPI response-schema violations of the MOCK.
- **Docs:** `NUTRITION_LIFECYCLE.md`, `ACCEPTANCE_CRITERIA.md` § F, `INTEGRATION_ISSUE_REGISTER.md` INT-71…80.

### Remaining for P16.08-F (not started in this session)

> Done in § "P16.08 final reconciliation" (local, same day).

- Screens (`src/features/nutrition/screens/`), `use-nutrition-nav.ts`, routes under `src/app/(app)/nutrition/`, and `nu.*` / `workspace.nutrition.*` keys in `hs.sq.ts` / `hs.en.ts`.
- Workspace entry: move `nutrition` from `DEFERRED_CONTRACT_AREAS` to `COVERED_FEATURES`, the chooser, `[area]` and `isResumablePath`, with the documented catalog-test replacements and `HS_PREFIXES` (`nu.`, `workspace.nutrition.`). This was deliberately not done without screens, so no navigation points to a missing route.
- `SCREEN_OPERATION_MAPPING.md` § F (45 rows), `nutrition-ui.test.tsx`, `nutrition-render.test.tsx`.

## P16.08-G — Consolidation (cloud session, 2026-12-08): NOT completed

> Done in § "P16.08 final reconciliation" (local, same day).

- **Done:** the full non-UI regression with a per-test comparison against the untouched start commit (below); the six contract checks; `git diff --check`; INT-22 and INT-49 reviewed against the narrative and the code (register § "Part G status").
- **Not done:** the 233-row mapping (needs § F); the aggregated 233-operation test; the cross-domain scenarios; the consolidated acceptance matrix; the Jest gate and coverage comparison; browser harness W53+; bundle correspondence of the exports; `ENGINEERING_REPORT.md` / `TEST_EVIDENCE.md`. They need Nutrition screens and / or the local toolchain (npm registry). Google Chrome exists in the cloud image, but the harness also needs `playwright-core` and `esbuild` from an external tools folder plus a web export, which needs `npm ci`.

### Evidence (scratch runner, final tree, 2026-12-08; NOT Jest)

| Run | Files | Tests | Passed | Failed |
|---|---|---|---|---|
| All non-UI `*.test.ts`, untouched start commit | 45 (6 do not load under the shim) | 997 | 968 | 29 |
| All non-UI `*.test.ts`, final tree | 47 (4 do not load under the shim) | 1198 | 1171 | 27 |
| Per-test comparison (whitespace-normalised titles) | — | 201 added (87 Pharmacy scenarios, 90 + 13 Nutrition, 11 `lifecycle-values` the baseline export could not load), **0 removed** | **0 regressions** | 2 fixed |

Contract checks on the final tree: all six exit 0. `git diff --check` exits 0. There are 0 changes outside `mobile/`. The 41 `*.test.tsx` suites (all UI and render tests, including the new `pharmacy-ui.test.tsx`) were **not run**.

## Local recovery and validation (2026-12-08, base `a957fb7`, no commit)

### Recovery of the Cloud artifacts: NOT POSSIBLE (archives missing)

> **Superseded (same day):** the archives were placed in `Cloud-Return` afterwards and reconciled; see § "P16.08 final reconciliation". The text below records the state at the time.

None of the four requested artifacts exist on this computer. The search covered the user profile, `C:` without system folders, `D:` and the recycle bin, and `Documents\HospitalFlow-One-Backups\Frontend\Cloud-Return` does not exist. The Cloud session could not be reached. Missing, by exact name:

- `HospitalFlow-One-P1608-CLOUD-FINAL-a957fb7.tar.gz` and `HospitalFlow-One-P1608-CLOUD-FINAL-a957fb7.manifest.json`
- `HospitalFlow-One-P1608-CLOUD-E-a957fb7.tar.gz` and `HospitalFlow-One-P1608-CLOUD-E-a957fb7.manifest.json`
- `HospitalFlow-One-P1608-CLOUD-F-CORE-a957fb7.tar.gz`
- `HF1-cloud-session-validation-tools.tar.gz`

Following the instruction not to silently reimplement existing work, **P16.08-E Pharmacy** and **P16.08-F Nutrition** were not reimplemented locally. They are **BLOCKED** until the archives are placed in `Cloud-Return`. The Pharmacy WIP of `a957fb7` is unchanged. It still has 10 type errors in two Pharmacy test files, and `pharmacy-scenarios` does not parse.

### Environment

- Node v24.22.1, npm 11.19.1, official registry.
- `npm ci`: exit 0. `npm ls --all`: exit 0.
- `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities.
- TLS verification was not changed and no mirror was used.

### Starting evidence (before any change)

The starting evidence reproduced the `gateE-wip` state exactly:

| Check | Result |
|---|---|
| `tsc` | exit 2, the 10 Pharmacy errors only |
| ESLint | exit 0 |
| Jest | 1829 tests, 1827 passed, 2 failed; 86 suites |
| Contract checks | all 6 exit 0 |

### INT-22: receiving handover authorization (MOCK)

Status: FIXED (MOCK). See the register and `EMERGENCY_TEAM_LIFECYCLE.md` (MOCK assumption 13).

- **Reads:** the queue, evidence, reviews and revisions are readable only by a confirmed member of the current team assignment. After the transfer, the history belongs to the accepting doctor.
- **Review:** 403 for a non-member, 409 while the member is unconfirmed.

Test steps that changed, each commented in the test file:

- `em-dispatch-scenarios` G, `em-team-scenarios` J and K, and the five `em-team-ui` flows now confirm the assignment first.
- DOCTOR2 joins TEAM-A as an optional physician wherever DOCTOR2 reviews.
- `em-team-render` "my handovers": DOCTOR acknowledges the assignment.

New tests:

- 3 scenario tests (non-member, unconfirmed member, after transfer), with positive controls;
- 1 UI test (non-member sees the evidence error, no command, nothing sent).

These tests do not prove production authorization.

### INT-49: conflict presentation (FRONTEND)

Status: FIXED (FRONTEND). See the register.

- The three 409 codes have distinct localized presentations, and no server text is shown.
- MOB-LAB-23 and MOB-RAD-27 are now PASS.
- MOB-EM-12 stays PARTIAL; INT-50 is unchanged.

### D-8: post-transfer receipt hidden (FRONTEND)

Status: FIXED (FRONTEND).

- **Found by:** browser check W50d.
- **Cause:** after D-6 the active evidence answers 404 once the transfer is done, and the receipt was rendered only inside the evidence success state.
- **Fix:** the screen now shows the receipt, a localized note and the history.
- **Tests:** the new `em-team-ui` test fails on the previous screen and passes with the fix.

### Browser verification (W53–W61, new)

| Check | Content |
|---|---|
| W53 | Entry and denial |
| W54 | Transport request list |
| W55 | Canonical asset registry |
| W56 | Laboratory INT-49, en and sq |
| W59 | Radiology INT-49, at 320 px |
| W60 | 4 homes × sq/en × light/dark × 390/320 |
| W61 | Network isolation |
| W57 (Pharmacy), W58 (Nutrition) | **NOT TESTED** (archives missing) |

Harness changes:

- `harness-backend.ts` routes the services actors (`5e710000-` hospital) to one `services-backend` instance and seeds the facts through the flow drivers.
- `build-backend.mjs` gives `src/test-utils/` modules that read the contract snapshot through `__dirname` their source directory.

### Evidence: official gate `gateFinal` (after the last correction)

17 of 19 steps exit 0. **`typecheck` exits 2** (the same 10 Pharmacy errors) and **`test-ci` exits 1** (the same 2 Pharmacy failures, plus `pharmacy-scenarios`, which does not parse). The exports for android, ios and web all exit 0.

| Measure | gateD | Start (`a957fb7` WIP) | gateFinal |
|---|---|---|---|
| Suites / tests | 84 / 1805, 0 failed | 86 / 1829, 2 failed | 87 / 1849: 1847 passed, 2 failed |
| Inventory vs gateD | — | — | 44 added, 0 removed, **0 regressions** |
| Inventory vs start | — | — | 20 added, 0 removed, **0 regressions** |
| Coverage (statements / branches / functions / lines) | 88.72 / 84.36 / 84.66 / 91.13 | 83.42 / 79.78 / 79.08 / 85.59 | 83.46 / 79.82 / 79.11 / 85.63 |

The lower coverage comes from the untested Pharmacy WIP screens. No file was excluded.

Other checks:

| Check | Result |
|---|---|
| `git fsck` | exit 0 (dangling objects only) |
| `git diff --check` | exit 0 |
| Release export scan | only `api.hf1.synthetic` and `synthetic-project.supabase.co`; no keys or personal data (the `service_role` text is the app's own key-rejection guard) |
| Browser, Chrome 159 (headless, playwright-core), gateFinal web export | 61 checks: **59 PASS, 0 FAIL, 2 NOT TESTED**; 53 of 53 sub-checks pass; 265 screenshots |

The browser run is not VoiceOver, TalkBack or native-device validation.

### Operation coverage (233)

> Superseded by § "P16.08 final reconciliation" § 8 (233 of 233).

- **143 of 233 validated:** Transport 29, Equipment 39, Laboratory 37, Radiology 38.
- **Pharmacy (45):** WIP, not accepted.
- **Nutrition (45):** BLOCKED.
- **P16.08-G:** incomplete.

## P16.08 final reconciliation (local, 2026-12-08, base `a957fb7`, no commit)

### 1. Preservation of the local work

- The working tree matched the `P1608-LOCAL-FINAL` checkpoint exactly before any change (32 / 32 files by SHA-256). INT-22, INT-49 and D-8 were **not repeated**.
- HEAD `a957fb7` and tree `14d67c9…` are unchanged. There was no commit, push, merge, reset, stash or rebase.

### 2. Recovery of the Cloud artifacts (read-only)

- The four Cloud archives were placed in `Cloud-Return` after the local recovery.
- Each archive was checked:
  - SHA-256 equal to its manifest or to the hash recorded in the checkpoint table;
  - every entry a regular file under `mobile/`, with no absolute path, no `..` and no link;
  - extracted into its own empty directory.
- `CLOUD-E` and `CLOUD-F-CORE` are intermediate states. Every one of their files is present in `CLOUD-FINAL`, either identical or newer, so they were not applied a second time.
- The recovery branch `origin/feature/hospitalflow-one-frontend-cloud-recovery` (`1bfe06f`, "recover P16.08 cloud pharmacy and nutrition implementation") was fetched as a remote-tracking ref only. Its 20 changed files (11 added, 9 modified, all under `mobile/`) are **byte-identical** to the `CLOUD-FINAL` extraction (20 / 20, 0 mismatches).

### 3. Three-way reconciliation (base `a957fb7` × Cloud × local)

- No Git merge was run and no file was overwritten blindly.
- **17 files** were changed only in the Cloud. They were copied from the verified extraction.
- **3 documents** were changed on both sides: `ACCEPTANCE_CRITERIA.md`, `IMPLEMENTATION_LEDGER.md` and `INTEGRATION_ISSUE_REGISTER.md`. They were merged section by section, keeping both sides; the base, cloud, local and merged copies were kept in the session workspace.
- There was no file whose code was changed on both sides.
- After the reconciliation, `tsc`, ESLint and Jest ran (90 suites, 2075 tests, 0 failed).
- Checkpoint `P1608-RECON` was created and verified (table below).

### 4. Pharmacy (P16.08-E): completed

- **`pharmacy-render.test.tsx` (new, 24 tests)** covers the rendered flows of every form and command screen:
  - catalog administration, creation, review, assignment and response;
  - reservation (the client names a location; the server chooses the lots, FEFO);
  - independent verification (preparer refused 403);
  - issue, receipt (≠ administration), return to quarantine and closure;
  - stock: receipt with exact decimals beyond binary floating point, the immutable ledger, restrictions and their clearance by another pharmacist, counts and their approval by another pharmacist, transfer and disposal;
  - local stale-version refusal, pagination beyond 100, not-found states and Albanian decimals.
- `pharmacy-ui.test.tsx` (36), `pharmacy-units` (23) and `pharmacy-scenarios` (87) ran under Jest for the first time.
- **INT-70** was reviewed against the P15 narrative (register § "Review of INT-70"). The Cloud correction (visibility 404 first) is consistent and kept. INT-70 stays OPEN for the 403 / 409 precedence among visible actors.
- Acceptance: MOB-PH-01…23 and 25 PASS (MOB-PH-12 PARTIAL for the session-only client exclusion, INT-59); MOB-PH-24 NOT TESTED (devices, assistive technology).

### 5. Nutrition (P16.08-F): completed

- **Screens** in `src/features/nutrition/screens/`:
  - `NuShared`;
  - `NuHomeScreens` (home, create);
  - `NuCatalogScreens` (catalog, meal, menu, catalog administration);
  - `NuContextScreens`;
  - `NuRequestScreens` (request, work, history).
- **Navigation:** `use-nutrition-nav.ts` and 10 routes under `src/app/(app)/nutrition/`. The workspace entry (`workspace-catalog`, chooser, `[area]`, `isResumablePath`, route targets) moved `nutrition` from deferred to covered.
- **Localization:** 464 `nu.*` / `workspace.nutrition.*` keys in `hs.sq.ts` and `hs.en.ts`, with the same placeholders in both.
  - The texts were afterwards reworded on disk outside this session (section headers "P16.08-F — Nutrition / Ushqyerja").
  - The key set did not change, and the reworded texts were kept.
  - The tests compare against the resource values, not against copies.
- **Rules kept:**
  - Eligibility, capacity and allergy status are what the server returns. No evidence means "nothing recorded" / unknown, never "no known allergies".
  - Allergy provenance and exact revisions are shown.
  - A context change invalidates the evidence: issue and delivery are withheld, and a new preparation is offered.
  - Receipt is custody, not consumption.
  - The preparer is never offered their own verification.
  - Nothing is pre-selected, suggested or substituted.
- **Tests:** `nutrition-ui.test.tsx` (36), `nutrition-render.test.tsx` (32), `nutrition-units` (16, including the § F mapping check and the `serviceDate` non-weakening check) and `nutrition-scenarios` (90).
- **`serviceDate` correction** (Cloud, MOCK core): verified against the pinned OpenAPI. Of 501 path parameters, `serviceDate` (format `date`) is the only non-UUID one, so the UUID check of the other 500 is unchanged. A test pins this.
- **Mapping:** `SCREEN_OPERATION_MAPPING.md` § F (45 rows).
- **New issue:** INT-81 (no Nutrition read returns a patient reference).
- **Acceptance:** MOB-NU-01…16 PASS; MOB-NU-17 NOT TESTED.

### 6. Consolidation (P16.08-G)

- `p16-08-operations.test.ts`: six workspaces, each exactly its prefix paths, disjoint, 233 in total, each operation mapped once in its section.
- **D-9 (FRONTEND, release build only), found by the browser run.** The Nutrition and Pharmacy create screens crashed on their first render in the exported bundle (register D-9).
  - Cause: the React Compiler turns a property read through a non-null assertion in a closure (`offer!.offerId`, `product!.revisionId`, `product!.productId`) into a memo dependency evaluated on every render.
  - Fix: guarded values computed at render. Bodies and behaviour are unchanged.
  - Guard: two source tests in `p16-08-operations.test.ts`.
  - Browser: W57d was added and W58b gained a page-error assertion.
  - No assertion was weakened.
- Other `!.` reads outside Pharmacy and Nutrition were checked in the compiled web bundle. They are either inside guarded compiled branches or in components the compiler did not memoize. None appears in a resource loader, and the guard pins that.

### 7. Evidence

Full record: `TEST_EVIDENCE.md`.

| Run | Result |
|---|---|
| `gateRecon` (before D-9) | 19 / 19 steps exit 0; 94 suites, 2178 tests |
| Browser on the `gateRecon` export | 59 PASS, 2 FAIL (W58b, W61: D-9) |
| **`gateRecon2` (final, after the last executable change)** | **19 / 19 steps exit 0; 94 / 94 suites, 2180 / 2180 tests**; coverage 88.83 / 84.28 / 84.85 / 91.43 |
| Inventory vs `gateD` / start / `gateFinal` / RECON | 0 removed and **0 regressions** in each comparison (added 375 / 351 / 331 / 105) |
| **Browser on the `gateRecon2` export** | **61 / 61 checks and 62 / 62 sub-checks PASS**, 0 NOT TESTED; W61: 73 contexts, 0 page errors |
| Pre-fix detection (services checks on the `gateRecon` export) | see § 7.1 below |
| Export scan | 0 MOCK, harness or test patterns and 0 key bodies on Android, iOS and web. Finding: the native Hermes bundles contain the bundler's temporary path, including the build account name. This is existing toolchain behaviour, also present in `gateFinal`, and was not changed |
| `git fsck` / `git diff --check` / outside `mobile/` | 0 / 0 / 0 |

### 7.1 Pre-fix detection

`HF1_WEB_ONLY=services` on the **pre-fix** `gateRecon` web export (same checks as the final run): **W57d FAIL, W58b FAIL** (the create screens never render), **W61 FAIL with 2 page errors** (`TypeError: Cannot read properties of null (reading 'revisionId')` for Pharmacy, `… (reading 'offerId')` for Nutrition); 6 PASS, 3 FAIL top-level, 18 PASS, 2 FAIL sub-checks. On the `gateRecon2` export, after the fix, all three pass. The checks therefore detect the defect, and the fix removes it.

### 8. Operation coverage (233)

The status of every operation, replacing the "143 of 233" of the local recovery:

- Transport 29, Equipment 39, Laboratory 37, Radiology 38, Pharmacy 45 and Nutrition 45 are all reachable from screens.
- Each answered 2xx through the real typed client against the MOCK.
- Each is mapped once.

MOB-EM-12 remains **PARTIAL**. Nothing here is a real-backend, device or clinical validation.

## Checkpoints

Each archive holds the changed and untracked files under `mobile/` relative to its base commit (`f07507e`; `a957fb7` for the LOCAL checkpoints), plus a manifest with per-file SHA-256. Each one was verified by extracting it into a temporary directory and comparing every file hash and the manifest. Location: `%USERPROFILE%DocumentsHospitalFlow-One-BackupsFrontend`.

| Checkpoint | Archive | Bytes | SHA-256 | Files verified | Outside `mobile/` |
|---|---|---|---|---|---|
| CP0 (after P16.08-0) | `HospitalFlow-One-P1608-CP0-f07507e.tar.gz` | 473 994 | `f6d3238595fc20fa71c9b5f448612a92cea6841d659c02cad352de05737ef388` | 23 / 23, manifest equal | 0 |
| CPA (after P16.08-A) | `HospitalFlow-One-P1608-CPA-f07507e.tar.gz` | 823 497 | `7e3ef9bf34c3a6b582f5b7f1b3415f1f16e3357adb0e7a6a3079a597ff87ee41` | 94 / 94, manifest equal | 0 |
| CPB (after P16.08-B) | `HospitalFlow-One-P1608-CPB-f07507e.tar.gz` | 936 006 | `068e5df9762c8d0768ec3b73ec1c7d737053e87b37a321609b1c863391af6673` | 125 / 125, manifest equal | 0 |
| CPC (after P16.08-C) | `HospitalFlow-One-P1608-CPC-f07507e.tar.gz` | 1 045 315 | `0746683de418f96fabe42b5da2f8e06797fed6c5f887628f93c0c9da9286ad79` | 155 / 155, manifest equal | 0 |
| CPD (after P16.08-D) | `HospitalFlow-One-P1608-CPD-f07507e.tar.gz` | 1 171 811 | `e2b921ffc2dd5809c95525c713561ae695675893b7e7874886c74c9a78ea95b5` | 186 / 186, manifest equal | 0 |
| P1608-CLOUD-PRE (before the cloud checkpoint commit; includes the Pharmacy WIP) | `HospitalFlow-One-P1608-CLOUD-PRE-f07507e.tar.gz` | 1 819 235 | `f2ffc6ab0dc0fd79a12cd31b671b799e73a3200bd01be147e064951590ec2c81` | 271 / 271, manifest equal | 0 |
| P1608-CLOUD-E (cloud; Pharmacy completion, relative to `a957fb7`) | `HospitalFlow-One-P1608-CLOUD-E-a957fb7.tar.gz` | 99 512 | `994ed6157d1776952835aa1b48a7a4c071cd39ce99685e6394a371cbdc8a742c` | 9 / 9, manifest equal | 0 |
| P1608-CLOUD-F-CORE (cloud; + Nutrition core, relative to `a957fb7`) | `HospitalFlow-One-P1608-CLOUD-F-CORE-a957fb7.tar.gz` | 160364 | `8f52de985f3f27806c874fd570fab7613f4c1ddea35334e11a276f6727bbbf68` | 19 / 19, manifest equal | 0 |
| P1608-LOCAL-INT (local recovery, after INT-22, INT-49 and D-8; base `a957fb7`) | `HospitalFlow-One-P1608-LOCAL-INT-a957fb7.tar.gz` | 235 334 | `0773c974583ad1d2aa730c054b1a45502fbb6b8f2aec272b5e9eaeec4653b1eb` | 30 / 30, manifest equal | 0 |
| P1608-LOCAL-FINAL (local recovery, final; base `a957fb7`) | `HospitalFlow-One-P1608-LOCAL-FINAL-a957fb7.tar.gz` | 262 631 | `9794ba8778423a5349c78015e4481984cec61a68ae19683e69112fe6d4320dc8` | 32 / 32, manifest equal | 0 |
| P1608-RECON (after the three-way Cloud reconciliation, before the Nutrition screens; base `a957fb7`) | `HospitalFlow-One-P1608-RECON-a957fb7.tar.gz` | 404 249 | `eae615d77312fdb0c1012f5079cd26bc392388036bb773ddcf8d04794d21e523` | 49 / 49, manifest equal | 0 |

Cloud checkpoints are created with `tools/validation/checkpoint.mjs` (`HF1_BACKUP_DIR` in the session workspace), verified by extraction, and delivered to the maintainer as files, because the cloud workspace is not durable. Nothing was committed or pushed. A final cloud checkpoint taken after this ledger entry is identified in the session report (its hash cannot be recorded inside the archive it covers).

## Verifikimi i konsoliduar 2026-12-09

CODEX-START verifikoi pemën fillestare me 70 skedarë. Snapshot-i paralel FINAL-RECON me 88 skedarë u verifikua kundrejt pemës së punës para patch-eve për D-10 dhe validimin e shtuar. GateFinal dhe Chrome provuan versionin përfundimtar dhe dokumentuan kontrollin e metodës, shtegut dhe lejeve për 233 operacionet. Backup-et CODEX-PHARMACY, CODEX-NUTRITION dhe HospitalFlow-One-P1608-CODEX-FINAL-a957fb7 shoqërohen me manifest, SHA-256 dhe provat e fazave në dosjen Frontend të backup-eve. [Raporti inxhinierik](ENGINEERING_REPORT.md).
