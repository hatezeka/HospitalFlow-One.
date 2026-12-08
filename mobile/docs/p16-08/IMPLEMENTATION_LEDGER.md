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

## Checkpoints

Each archive holds the changed and untracked files under `mobile/` relative to base commit `f07507e`, plus a manifest with per-file SHA-256. Each one was verified by extracting it into a temporary directory and comparing every file hash and the manifest. Location: `%USERPROFILE%DocumentsHospitalFlow-One-BackupsFrontend`.

| Checkpoint | Archive | Bytes | SHA-256 | Files verified | Outside `mobile/` |
|---|---|---|---|---|---|
| CP0 (after P16.08-0) | `HospitalFlow-One-P1608-CP0-f07507e.tar.gz` | 473 994 | `f6d3238595fc20fa71c9b5f448612a92cea6841d659c02cad352de05737ef388` | 23 / 23, manifest equal | 0 |
| CPA (after P16.08-A) | `HospitalFlow-One-P1608-CPA-f07507e.tar.gz` | 823 497 | `7e3ef9bf34c3a6b582f5b7f1b3415f1f16e3357adb0e7a6a3079a597ff87ee41` | 94 / 94, manifest equal | 0 |
| CPB (after P16.08-B) | `HospitalFlow-One-P1608-CPB-f07507e.tar.gz` | 936 006 | `068e5df9762c8d0768ec3b73ec1c7d737053e87b37a321609b1c863391af6673` | 125 / 125, manifest equal | 0 |
| CPC (after P16.08-C) | `HospitalFlow-One-P1608-CPC-f07507e.tar.gz` | 1 045 315 | `0746683de418f96fabe42b5da2f8e06797fed6c5f887628f93c0c9da9286ad79` | 155 / 155, manifest equal | 0 |
| CPD (after P16.08-D) | `HospitalFlow-One-P1608-CPD-f07507e.tar.gz` | 1 171 811 | `e2b921ffc2dd5809c95525c713561ae695675893b7e7874886c74c9a78ea95b5` | 186 / 186, manifest equal | 0 |
| P1608-CLOUD-PRE (before the cloud checkpoint commit; includes the Pharmacy WIP) | `HospitalFlow-One-P1608-CLOUD-PRE-f07507e.tar.gz` | 1 819 235 | `f2ffc6ab0dc0fd79a12cd31b671b799e73a3200bd01be147e064951590ec2c81` | 271 / 271, manifest equal | 0 |
