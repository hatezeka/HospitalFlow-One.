# P16.07 — Test and validation evidence

Recorded on 2026-12-07 on the Windows workstation, in the working tree of `feature/hospitalflow-one-frontend`. HEAD is `77f09c1` and P16.07 is uncommitted on top of it. Every result below was actually executed, and the exit codes are as recorded. Nothing is inferred.

## 1. Environment

| Item | Value |
|---|---|
| OS | Windows 11 Pro 10.0.26300 (Git Bash and PowerShell) |
| Node / npm | 24.22.1 / 11.19.1 |
| Expo SDK | `expo` 58.0.23 (unchanged); `expo-status-bar` and `expo-symbols` 58.0.5 (S-C) |
| Jest | 30, jest-expo preset, `testTimeout` 20000 |
| Browser | Google Chrome 159.0.8154.59 (installed), driven by `playwright-core` 1.65.2 from an external tools folder (not an app dependency) |
| Data | synthetic only. The labelled MOCK `src/test-utils/emergency-backend.ts` uses identifiers `5e700000-0000-4000-8000-…`, and the export uses the synthetic `EXPO_PUBLIC_*` values |

## 2. Final official gate (final tree)

Runner: a local, uncommitted shell script that runs each command below in sequence, with its own log and exit code (the commands are reproducible as listed). It ran after the last code change of P16.07; only documentation was written afterwards.

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | 1254 packages from the lockfile |
| 2 | `npm ls --all` | 0 | no missing or invalid package |
| 3 | `npm run contracts:check` | 0 | up to date; backend commit `ea0aa30c…`; 340 permission codes, 46 API error codes |
| 4 | `npm run api:check` | 0 | 313 operations, SHA-256 `6fdc76ba…8805`; regeneration byte-identical |
| 5 | `node scripts/emergency-contract-digest.mjs --check` | 0 | up to date (130 operations) |
| 6 | `npm run typecheck` | 0 | `tsc --noEmit`, strict |
| 7 | `npm run lint:full` | 0 | `eslint . --max-warnings 0` (includes `tools/web-verification` and `scripts/`) |
| 8 | `npm run lint` (`expo lint`) | 0 | |
| 9 | `npm run test:ci -- --json --outputFile=…` | 0 | **66 / 66 suites, 1158 / 1158 tests**, 30.4 s |
| 10 | `EXPO_OFFLINE=1 npx expo install --check` | 0 | dependencies up to date |
| 11 | `npm audit --json` | 0 | 0 vulnerabilities (1306 dependencies) |
| 12 | `npm audit --omit=dev --json` | 0 | 0 vulnerabilities |
| 13 | `CI=1 npx expo export --platform android` | 0 | 31 files, 7.5 MB, Hermes bytecode |
| 14 | `CI=1 npx expo export --platform ios` | 0 | 27 files, 6.3 MB, Hermes bytecode |
| 15 | `CI=1 npx expo export --platform web` | 0 | 305 files, 8.9 MB |
| 16 | `git diff --check` | 0 | no whitespace errors |

`npm run validate` is the chain of steps 6, 7, 3, 4 and `test:ci` (step 9). Every part exited 0. During P16.07-E the gate was also run once **before** the render-coverage tests were added: every step exited 0, with 63 suites and 1108 tests.

## 3. Test inventory against the verified baseline

Comparison by file and full test name (a local script that compares the Jest `--json` outputs by test file and full test name). The baseline is the 840-test Jest JSON taken at `77f09c1` before any P16.07 change.

| | Suites | Tests | Passed | Failed |
|---|---|---|---|---|
| Baseline (`77f09c1`) | 50 | 840 | 840 | 0 |
| Final | 66 | 1158 | 1158 | 0 |

- **Removed: 0. Regressions: 0.** Every baseline test still exists under the same name and passes.
- **Added: 318.**

| File | New tests |
|---|---|
| `design-system/components/forms/forms.test.tsx` (S-B `formatInstant`) | 6 |
| `features/emergency/em-scenarios.test.ts` (A) | 23 |
| `em-units.test.ts` (A) | 24 |
| `em-ui.test.tsx` (A) | 14 |
| `em-mission-scenarios.test.ts` (B) | 29 |
| `em-mission-units.test.ts` (B) | 21 |
| `em-mission-ui.test.tsx` (B) | 15 |
| `em-dispatch-scenarios.test.ts` (C) | 29 |
| `em-dispatch-units.test.ts` (C) | 17 |
| `em-dispatch-ui.test.tsx` (C) | 22 |
| `em-team-scenarios.test.ts` (D) | 29 |
| `em-e2e-scenarios.test.ts` (D: L, M, N) | 3 |
| `em-team-units.test.ts` (D) | 18 |
| `em-team-ui.test.tsx` (D) | 18 |
| `em-ambulance-render.test.tsx` (E) | 24 |
| `em-team-render.test.tsx` (E) | 20 |
| `em-dispatch-render.test.tsx` (E) | 6 |

**Changed assertions in existing tests.** Some assertions in `workspace-catalog.test.ts`, `em-units.test.ts`, `em-scenarios.test.ts` and `em-dispatch-scenarios.test.ts` were replaced while the tests kept their names. The reason is that an area left `DEFERRED_CONTRACT_AREAS`. Each replacement is a documented, stronger guarantee: a comment in the test, and `IMPLEMENTATION_LEDGER.md` §A–D.

## 4. Mandatory scenarios A–R

All of them run through the **real typed client** against the contract-enforcing MOCK. Where a scenario is visual, it is also rendered through expo-router with the real root navigator, and in Chrome.

| Scenario | Jest evidence | Browser |
|---|---|---|
| A Fleet | `em-scenarios` A; `em-ambulance-render` vehicle, registration, fleet types | W44a–d |
| B Crew readiness | `em-scenarios` B; `em-mission-scenarios` B; `em-ambulance-render` crews, shift activation | W44e |
| C Mission assignment and execution | `em-mission-scenarios` C; `em-mission-ui`; `em-ambulance-render` missions | W45a–c |
| D Transport and sender handover | `em-mission-scenarios` D | W50a |
| E Position and trajectory | `em-mission-scenarios` E; `em-mission-ui` missing and stale position | W46a, W46c |
| F Dispatch | `em-dispatch-scenarios` F (10); `em-dispatch-ui`; `em-dispatch-render` | W48a–d, f |
| G Sharing and diversion | `em-dispatch-scenarios` G | W48e |
| H Team readiness and reservations | `em-team-scenarios` H; `em-team-render` room, preparations, readiness, release | W49a–c |
| I Arrival and ETA | `em-mission-scenarios` I; `em-team-scenarios` I; `em-team-ui` | W46b, W50b |
| J Prehospital evidence and clarification | `em-mission-scenarios` J; `em-team-scenarios` J; `em-ambulance-render` prehospital | — |
| K Acceptance (exact version, both codes, atomic transfer) | `em-team-scenarios` K | W50c–d |
| L Stale or re-read refusals and the full chain | `em-mission-scenarios` L; `em-dispatch-scenarios` L; `em-e2e-scenarios` L | W50d, W51 |
| M Recovery before renewed availability | `em-scenarios` M; `em-mission-scenarios` M; `em-e2e-scenarios` M | W51a–b |
| N Cancellation, no transport, closure obligations, revocation | `em-mission-scenarios` N; `em-dispatch-scenarios` N; `em-e2e-scenarios` N | W51c |
| O Authorization and isolation | per-area O: presentation ⇔ MOCK 403 for every operation and actor; hospital and department isolation; denied deep links with zero requests | W43a–c, W52 |
| P Idempotency, stale versions, unknown outcome, headers | per-area P | W35–W38, W45b, W52 |
| Q Pagination over 100 rows, cursor binding, late answers discarded | per-area Q (130 missions, 130 cases, 130 reservations) | — |
| R Regression of the existing workspaces | full suite (840 baseline tests unchanged); `em-team-ui` R | W01–W42, W21a–i |

## 5. Coverage

`jest --ci --coverage` (statements / branches / functions / lines):

| Run | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Baseline `77f09c1` (840 tests) | 82.09 | 77.15 | 76.67 | 84.08 |
| After S-B/S-C (846 tests) | 82.14 | 77.22 | 76.69 | 84.11 |
| After P16.07-D (1108 tests) | 76.42 | 71.03 | 68.74 | 78.50 |
| **Final (1158 tests)** | **86.07** | **80.69** | **81.99** | **88.55** |

After D, coverage had fallen below the baseline. Several new screens had little or no render coverage:

| Screen | Statements after D |
|---|---|
| `CrewScreens` | 4% |
| `MissionPatientScreens` | 3% |
| `TeamResourceScreens` | 1% |
| `FleetScreens` | 24% |
| `IncomingScreens` | 23% |

P16.07-E added 50 behavioural render tests for these screens, not snapshots. The final coverage is above the baseline on all four measures.

Final coverage of the P16.07 areas (statements / branches / functions / lines):

| Area | Coverage |
|---|---|
| `features/ambulance` | 90.68 / 91.42 / 88.19 / 95.78 |
| `features/ambulance/screens` | 91.72 / 78.67 / 85.35 / 93.35 |
| `features/emergency` | 91.34 / 78.12 / 100 / 92.94 |
| `features/emergency-dispatch` | 92.81 / 95.21 / 90.12 / 96.80 |
| `features/emergency-dispatch/screens` | 95.25 / 82.28 / 91.27 / 96.81 |
| `features/emergency-team` | 89.56 / 88.03 / 93.04 / 97.32 |
| `features/emergency-team/screens` | 97.09 / 83.51 / 98.34 / 98.71 |
| `navigation` | 95.10 / 94.01 / 87.50 / 98.11 |

No coverage threshold is configured. The numbers are reported, not enforced.

## 6. Traceability checks

| Check | Result |
|---|---|
| `SCREEN_OPERATION_MAPPING.md` has one row per contract operation | Jest `em-team-units` "lists every Emergency operation exactly once (130 rows)". An independent script matched the first table cell exactly: 130 of 130 exactly once, 0 missing, 0 extra |
| Workspaces equal their published paths | `workspace-catalog.test.ts`: `ambulances` 66, `dispatch` 25, `emergencyTeam` 39; 130 with nothing counted twice; only `internalTransport` deferred |
| Every browser API path is a published INT-01 operation | W39 PASS |

## 7. Browser verification (actual Chrome)

Full record: `browser/BROWSER_VERIFICATION.md` and `browser/web-verification-results.json`.

- **Top-level checks W01–W52:** 52 PASS, 0 FAIL, 0 NOT TESTED.
- **Sub-checks:** 42 PASS, 0 FAIL, 0 NOT TESTED. These are W21a–i plus 33 new P16.07 checks.
- **Exit code:** 0.
- **API calls answered:** 1448. Blocked external requests: 0.
- **Layout:** W47 rendered 80 screens (Ambulance, Dispatch, Team × sq/en × light/dark × 390/320 px) with no overflow, all targets at least 44 px, the correct `<html lang>`, the matching theme, and no raw keys. W23–W34 still pass.
- **Hospital zone:** with the device zone set to Asia/Tokyo, emergency times render in Europe/Berlin (W46c).
- **Same bundle.** The web export used by the browser run (`CI=1`, synthetic values) and the final gate's web export are **byte-identical**: the SHA-256 of all 99 JS bundle files is the same. The browser result therefore applies to the final source.
- **Iterations.** Two emergency-only runs exited 1 because of harness or expectation errors; none was a product defect, and none was relaxed. They are recorded in `BROWSER_VERIFICATION.md` §Iterations.

The preliminary S-A evidence (W21 Doctor regression, 42 / 42 and 9 / 9) is in `stabilization/W21_DOCTOR_BROWSER_REGRESSION.md`.

## 8. Bundle isolation (final exports)

56 patterns were scanned in the Android, iOS and web exports: the 36 from P16.06 plus 20 for P16.07.

The P16.07 patterns are:

- `5e700000-0000-4000-8000`, `emergency-backend`, `createEmergencyBackend`, `EM_CODES`, `EM_API_BASE`;
- the three `emergency-*-flow` module names, `MISSION_ACTORS`, `DISPATCH_ACTORS`, `TEAM_ACTORS` and the three `*ApiAs` drivers;
- `Synthetic Emergency Hospital`, `Synthetic unit one`, `Synthetic east unit`;
- `web-verification`, `harness-backend`, `playwright`.

| Result | Android | iOS | Web |
|---|---|---|---|
| Mock, test-utility, harness or test-library pattern | 0 | 0 | 0 |
| Key bodies (`sb_secret_` followed by a key, or a JWT) | 0 | 0 | 0 |
| Expected matches | the three synthetic `EXPO_PUBLIC_*` values (inlined by design); the configuration validator's literals `sb_secret_` / `service_role`, which **reject** such keys; Hermes string-table adjacency | same | same |

## 9. Repository isolation

- `git status --short` lists 0 entries outside `mobile/`.
- Tracked modifications: 12 files, +278 / −39 lines. All other P16.07 files are new, under `mobile/`.
- Not touched:
  - `AGENTS.md`, root configuration, `.github/`;
  - `contracts/source`, the generated client;
  - `docs/p16-06/`, `app.json`;
  - the backend workspace and remote Supabase.
- No commit, no push. Checkpoints are archives in `.git/hf1-checkpoints/`, outside the working tree.

## 10. What is not claimed

- No run against a real backend or a real Supabase project. The 130 operations were exercised against the synthetic MOCK, whose rules beyond the schemas are listed as MOCK assumptions in the lifecycle documents.
- No physical device (Android or iOS), no VoiceOver or TalkBack session, no real GPS hardware, no real emergency or dispatch infrastructure.
- No PostgreSQL concurrency claim.
- No production readiness or clinical use.
