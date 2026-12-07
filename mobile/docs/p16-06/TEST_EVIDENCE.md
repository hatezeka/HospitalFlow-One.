# P16.06 + P16.06.01 — Test and validation evidence

> **P16.06.02 (2026-12-07):** the PENDING gate in section 4 **was executed**, with real registry access, on the published checkpoint `e94b0b9` and then on the corrected code. The final results, with exit codes, are in `P16_06_02_VALIDATION.md`:
>
> - `npm ci` exit 0; typecheck, lint, contracts and API checks exit 0;
> - Jest **840 / 840** with coverage; 0 regressions;
> - `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities;
> - Android, iOS and web exports exit 0; bundle isolation clean;
> - browser verification **41 PASS, 0 FAIL, 1 NOT TESTED**, with `web-verification-results.json` and `screenshots/`.
>
> Sections 1–4 below are the unchanged P16.06.01 record from the cloud workspace. Their harness figures are substitutes and remain superseded by the official run.

Recorded on 2026-12-07 in the cloud workspace, on `feature/hospitalflow-one-frontend`, starting from `ae7304a98071fe3287d0ff8d0ef05e0c21c662b5`. Every row below shows a command that was **actually executed**, with its exit code. Rows marked **PENDING** were not executed, and nothing is inferred for them.

## 1. Environment (section 6 of the package)

| Check | Command | Exit | Result |
|---|---|---|---|
| Node | `node -v` | 0 | v22.23.5 |
| npm | `npm -v` | 0 | 10.9.9 |
| DNS for the official registry | `getent hosts registry.npmjs.org` | **2** | not resolvable from the workspace |
| Registry reachability | `npm ping --registry=https://registry.npmjs.org/` | **1** | network error (account network access disabled) |
| Existing dependency caches | `ls node_modules`, `ls ~/.npm/_cacache` | 2 / 2 | none |
| Lockfile | `sha256sum package-lock.json` | 0 | `656bb5c8…9839c`, lockfileVersion 3, 1 307 entries |
| Lockfile and manifest unchanged | `git diff --stat ae7304a -- mobile/package.json mobile/package-lock.json` | 0 | empty (no upgrade or downgrade) |
| Declared stack | `package.json` | — | expo ~58.0.23, react-native 0.88.1, react 19.3.0, typescript ~6.0.3, jest ^30.5.2, jest-expo ~58.0.14 |

No mirror was used, TLS verification was never disabled, and `npm audit fix` was not run. **`npm ci` is therefore not possible**, and every gate that depends on it is PENDING (section 4).

## 2. Contract gate (executed with the project's own scripts)

| Command | Exit | Output |
|---|---|---|
| `node scripts/import-contract-package.mjs …` (INT-01, archive SHA-256 verified) | 0 | 2 inputs imported from `ea0aa30c` |
| `node scripts/sync-contract-snapshots.mjs` | 0 | permission and error snapshots written |
| `node scripts/generate-api-client.mjs` | 0 | 313 operations, OpenAPI SHA-256 `6fdc76ba…8805` |
| regenerate a second time and compare hashes | 0 | byte-identical (**deterministic**) |
| `contracts:check` | 0 | source `ea0aa30c`, 340 codes, 46 errors |
| `api:check` | 0 | 313 operations, `6fdc76ba…8805` |
| `api:check` after the generator `wrap()` fix (checkpoint B) | 0 | identical inventory; the generated client has no TS1354 |

## 3. Source-level verification executed here (substitutes, **not** the official gate)

### 3.1 Pure-module test harness

`/home/claude/tools/minijest` is a small Jest-compatible runner (outside the repository, never committed). It supports `describe`, `it`, `it.each`, `beforeEach`, `afterEach`, the core `expect` matchers and `jest.fn`. It cannot run anything that needs the React Native renderer, `jest-expo` transforms, fake timers or `require`. Those tests are reported as harness failures in **both** baseline and current runs. They are never counted as product failures, and never as passes.

| Run | Command | Exit | Totals printed by the runner |
|---|---|---|---|
| Baseline (`ae7304a`, worktree `/home/claude/tc-base`) | `MJ_SRC=…/tc-base/mobile/src node --import ./register.mjs runner.mjs <44 test files>` | 1 | 357 passed, 170 failed, 527 total |
| Current (working tree = checkpoint D content) | same over 50 test files | 1 | 448 passed, 171 failed, 619 total |

The runner's totals count `load` failures of whole files as one failure each. The comparison below is made per test, keyed by file and full test name:

| Measure | Baseline | Current |
|---|---|---|
| Passing tests (unique names) | 350 | 441 |
| Failing tests (harness limits) | 154 | 154 (identical set) |
| Files that cannot load (render tests) | 13 | 14 (+ `ops-ui.test.tsx`, a new render test) |
| **Regressions (pass → fail)** | — | **0** |
| New passing tests | — | **93** |
| Baseline passes no longer present by name | — | 2, both **renamed with stronger assertions** (see below) |

The two renamed tests:

- `api-client.test.ts` › "exposes exactly the 218 published operations … (P11 bae1b57)". It is now "… 313 … (INT-01 ea0aa30c)", and also asserts the two new operations and the three-code priority requirement. The P11 pin cannot hold after the authorized contract upgrade.
- `workspace-catalog.test.ts` › "defers published P09–P11 contract areas …". It now covers the INT-01 deferral of Ambulance, Emergency Dispatch, Emergency Team and Internal Transport, and no longer lists Appointment and Cleaning as deferred.

New passing tests by file:

| File | Tests | Covers |
|---|---|---|
| `src/features/ops/ops-scenarios.test.ts` | 31 | scenarios A–N through the **real typed client** and a contract-enforcing synthetic backend (`src/test-utils/ops-backend.ts`) |
| `src/features/ops/ops-units.test.ts` | 30 | inventory, perspectives, priority combinations, projections, offered commands |
| `src/features/ops/hospital-time.test.ts` | 16 | offsets, DST gaps and repeats, day windows, 31-day limit |
| `src/services/pagination/collect-pages.test.ts` | 7 | traversal over 100 rows, truncation, de-duplication, cursor loop, abort |
| `src/session/hospital-metadata.test.ts` | 7 | metadata load, stale discard, invalid zone, retry, revocation, exact shape |
| `src/navigation/workspace-catalog.test.ts` | +1 | INT-01 deferred areas |
| `src/services/api/client/api-client.test.ts` | +1 | INT-01 contract identity |

Per-file confirmation run on the final tree:

| File | Exit | Result |
|---|---|---|
| hospital-time | 0 | 16/16 |
| collect-pages | 0 | 7/7 |
| hospital-metadata | 0 | 7/7 |
| ops-units | 0 | 30/30 |
| ops-scenarios | 0 | 31/31 |
| workspace-catalog | 0 | 22/22 |

`api-client.test.ts` scored 24/25 and `session-controller.test.ts` 39/40. The single failure in each is harness-only (`jest.useFakeTimers`, `require`), and it fails identically on the baseline.

### 3.2 Stubbed strict type-check

This uses global TypeScript 6.0.2 (`/opt/node22/lib/node_modules/typescript`), the repository's `strict` options and hand-written typed stubs for missing packages (`/home/claude/tools/tc/types`). The same configuration was run on the `ae7304a` baseline and on the current tree, and the outputs were compared.

| Command | Exit | Result |
|---|---|---|
| `tsc -p tsconfig.current.json --noEmit` | 2 (stub noise, as on the baseline) | 165 diagnostic lines |
| `python3 diff.py` (baseline vs current) | 0 | 16 diagnostics appear, 2 disappear. **All 16 are stub artifacts**, and **0** are real type errors |

The 16 stub artifacts:

- 10 × TS2347: the generic `useLocalSearchParams<…>()` call is made on an untyped stub, in every new route that uses it.
- 2 × TS7053 in `feedback.test.tsx`: the same 2 baseline diagnostics, whose message text now lists more translation keys.
- 4 × TS7006: `it.each` callbacks are untyped in the stub.

| `tsc -p tsconfig.unused.json` (`noUnusedLocals`, `noUnusedParameters`) | 2 | 9 hits, **all in pre-existing, unchanged files** (type-only imports seen through stubs); **0** in new files |

Real type errors found and fixed during the work:

- the optional `getContextMetadata!` call;
- `'status' in` narrowing in the synthetic backend;
- TS1354 in the generated client, fixed through the generator.

### 3.3 Repository, privacy and localization checks

| Check | Exit | Result |
|---|---|---|
| `git diff --name-only ae7304a` outside `mobile/` | 0 | none |
| `git diff --check` (each checkpoint) | 0 | clean |
| forbidden storage or legacy access (`kerkesat_pastrimit`, `localStorage`, `AsyncStorage`, `SecureStore`, `supabase.from`) in new code | 0 | only comments stating that the legacy table is not used |
| legacy cleaning screen reachable from a route | 0 | no (`src/legacy` is referenced only by the P16.03 invariant tests) |
| `ops.en.ts` and `ops.sq.ts` key parity | 0 | 441 = 441, identical key set, 0 empty values |
| secret scan of staged diffs (keys, tokens, `.env`, JWT-shaped strings) | 0 | none |

## 4. PENDING — the official frontend gate (section 18), not executed

Every item below needs `node_modules` from `npm ci`, which the environment cannot provide.

| Gate item | Command (to run unchanged) | Status |
|---|---|---|
| Install | `npm ci` | **PENDING** |
| Expo compatibility and configuration | `npx expo install --check`, `npx expo config --type public` | **PENDING** |
| Strict TypeScript | `npx tsc --noEmit` | **PENDING** (only the stubbed equivalent above ran) |
| Complete application lint | `npm run lint` | **PENDING** |
| `contracts:check`, `api:check`, deterministic generation | npm scripts | executed directly with `node` (section 2): **exit 0** |
| Complete automated regression | `npx jest --ci` | **PENDING**. This includes every render test, `ops-ui.test.tsx` (scenarios E, I, K, M, O on screen) and `navigation.test.tsx` |
| Baseline test inventory comparison | `jest --listTests` / `--json` against `ae7304a` | **PENDING** (harness comparison above only) |
| Coverage | `npx jest --coverage` | **PENDING** |
| Dependency security | `npm audit`, `npm audit --omit=dev` | **PENDING** |
| Android, iOS and web release exports | `npx expo export --platform android\|ios\|web` | **PENDING** |
| Release bundle isolation | the established P16.05 bundle scan | **PENDING** |
| Actual Appointment and Cleaning web verification; screenshots at 320 and 390 px, light and dark | Playwright on the web export | **PENDING** |
| Existing Patient, Nurse, Doctor and navigation regression (scenario O) | covered by the Jest run | **PENDING**. The pure parts pass in the harness with 0 regressions |
| Native device, VoiceOver, TalkBack | — | **not performed, not claimed** |

## 5. What is explicitly not claimed

- Real backend integration: the scenarios use a synthetic backend that enforces the published contract.
- PostgreSQL concurrency or transactional guarantees.
- Execution on a physical device.
- Production readiness.
