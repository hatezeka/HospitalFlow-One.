# P16.08 — Test and validation evidence (final Cloud and local reconciliation)

> The independent follow-up on 2026-12-09 is recorded in § 11 and the [engineering report](ENGINEERING_REPORT.md). The sections dated 2026-12-08 describe the earlier gateRecon2 evidence.

Recorded on 2026-12-08 on the Windows workstation, in the working tree of `feature/hospitalflow-one-frontend-cloud`. HEAD is `a957fb7` (tree `14d67c9…`), and the reconciled P16.08 work is uncommitted on top of it. Every result below was actually executed, and the exit codes are as recorded. A check that did not run is called **NOT TESTED**, never PASS.

## 1. Environment

| Item | Value |
|---|---|
| OS | Windows 11 Pro 10.0.26300 (Git Bash and PowerShell) |
| Node / npm | 24.22.1 / 11.19.1, official registry, TLS verification unchanged, no mirror |
| Expo SDK | `expo` 58 (unchanged; `package.json` and `package-lock.json` identical to `a957fb7`) |
| Jest | 30, jest-expo preset |
| Browser | Google Chrome 159.0.8154.59 (installed), driven by `playwright-core` from an external tools folder (not an app dependency) |
| Data | synthetic only: the labelled MOCK backends under `src/test-utils/` and the synthetic `EXPO_PUBLIC_*` values of the export |

## 2. Final official gate `gateRecon2` (after the last executable change)

Runner: `GATE=gateRecon2 bash tools/validation/gate.sh` (19 steps, each with its own log and exit code). It ran after the D-9 fix, which was the last code change. Only documentation was written afterwards.

| # | Step | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | 1254 packages from the lockfile |
| 2 | `npm ls --all` | 0 | |
| 3 | `npm run contracts:check` | 0 | backend commit `9e1367c…`; 340 permission codes, 48 API error codes |
| 4 | `npm run api:check` | 0 | 542 operations, SHA-256 `bfab6ca6…e5ee229fc4`, regeneration identical |
| 5 | `contracts:compat` | 0 | 313 / 313 identical, 229 added, error codes +2 |
| 6 | services contract digest `--check` | 0 | up to date (233 operations) |
| 7 | emergency contract digest `--check` | 0 | up to date (130 operations) |
| 8 | P15 narrative check | 0 | 52 files verified, 2 in `contracts/source`, 3 excluded as backend-only, 57 listed |
| 9 | `npm run typecheck` | 0 | `tsc --noEmit`, strict |
| 10 | `npm run lint:full` | 0 | `eslint . --max-warnings 0` |
| 11 | `expo lint` | 0 | |
| 12 | `npm run test:ci` (coverage) | 0 | **94 / 94 suites, 2180 / 2180 tests** |
| 13 | `expo install --check` | 0 | dependencies up to date |
| 14 | `npm audit` | 0 | 0 vulnerabilities (1306 dependencies) |
| 15 | `npm audit --omit=dev` | 0 | 0 vulnerabilities |
| 16 | `expo export --platform android` | 0 | 31 files, 8.9 MB |
| 17 | `expo export --platform ios` | 0 | 27 files, 7.7 MB |
| 18 | `expo export --platform web` | 0 | 521 files, 14 MB |
| 19 | `git diff --check` | 0 | |

An earlier gate on the same tree, before the D-9 fix (`gateRecon`), also exited 0 on all 19 steps, with 94 suites and 2178 tests. Its web export is the one on which W58b failed (§ 7).

## 3. Test inventory against the baselines

Comparison by file and full test name (`tools/validation/compare-jest-inventory.mjs`, Jest `--json` outputs).

| Baseline | Suites | Tests (passed / failed) | Added | Removed | Regressions |
|---|---|---|---|---|---|
| `gateD` (accepted P16.08-D) | 84 | 1805 (1805 / 0) | 375 | **0** | **0** |
| Local start (`a957fb7` with the Pharmacy WIP) | 86 | 1829 (1827 / 2) | 351 | **0** | **0** |
| `gateFinal` (local recovery) | 87 | 1849 (1847 / 2) | 331 | **0** | **0** |
| After the Cloud reconciliation (RECON checkpoint) | 90 | 2075 (2075 / 0) | 105 | **0** | **0** |
| **`gateRecon2` (final)** | **94** | **2180 (2180 / 0)** | — | — | — |

The two failures of the start and `gateFinal` baselines were the Pharmacy WIP failures; both tests now pass under the same names.

New tests against `gateD`:

| File | New tests |
|---|---|
| `features/pharmacy/pharmacy-scenarios.test.ts` | 87 |
| `features/pharmacy/pharmacy-units.test.ts` | 23 |
| `features/pharmacy/pharmacy-ui.test.tsx` | 36 |
| `features/pharmacy/pharmacy-render.test.tsx` | 24 |
| `features/nutrition/nutrition-scenarios.test.ts` | 90 |
| `features/nutrition/nutrition-units.test.ts` | 16 |
| `features/nutrition/nutrition-ui.test.tsx` | 36 |
| `features/nutrition/nutrition-render.test.tsx` | 32 |
| `navigation/p16-08-operations.test.ts` | 10 |
| `navigation/workspace-catalog.test.ts` | 1 |
| `features/care/command-runner-conflicts.test.tsx` (INT-49) | 13 |
| `features/emergency/em-team-scenarios.test.ts` (INT-22) | 3 |
| `features/emergency/em-team-ui.test.tsx` (INT-22, D-8) | 2 |
| `features/laboratory/laboratory-render.test.tsx`, `radiology/radiology-render.test.tsx` (INT-49) | 1 + 1 |

**Changed assertions in existing tests** (each one is commented in its file and none is weaker):

- `workspace-catalog.test.ts`: the "nutrition deferred" block was replaced by stronger assertions. `nutrition` is visible and not deferred, it has 45 presentable operations, and `notifications` is the only deferred area.
- `transport-units.test.ts`: the localization prefix list gains `nu.` and `workspace.nutrition.`.
- INT-22: the steps that let a non-member review now confirm the member first, and the assertions are unchanged (`IMPLEMENTATION_LEDGER.md` § INT-22).

## 4. Operation coverage (233)

| Workspace | Operations | Path prefix |
|---|---|---|
| `transport` | 29 | `/api/v1/hospitals/internal-transport/` |
| `equipment` | 39 | `/api/v1/hospitals/equipment/` |
| `laboratory` | 37 | `/api/v1/hospitals/laboratory/` |
| `radiology` | 38 | `/api/v1/hospitals/radiology/` |
| `pharmacy` | 45 | `/api/v1/hospitals/pharmacy/` |
| `nutrition` | 45 | `/api/v1/hospitals/nutrition/` |
| **Total** | **233** | |

`p16-08-operations.test.ts` checks three things:

- Each workspace equals exactly its published prefix paths.
- The six workspaces are disjoint and total 233.
- `SCREEN_OPERATION_MAPPING.md` maps each operation exactly once, in its own section.

Every domain's scenario suite (§ Z) asserts that each of its operations answered 2xx at least once **through the real typed client** against the MOCK, and § L asserts a 403 for every missing code.

## 5. Coverage (`gateRecon2`)

| Run | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| `gateD` | 88.72 | 84.36 | 84.66 | 91.13 |
| `gateFinal` (Pharmacy WIP untested) | 83.46 | 79.82 | 79.11 | 85.63 |
| **`gateRecon2`** | **88.83** | **84.28** | **84.85** | **91.43** |

No file is excluded from coverage. No threshold is configured: the numbers are reported, not enforced.

Coverage of the P16.08 areas (statements / branches / functions / lines):

| Area | Coverage |
|---|---|
| `features/internal-transport` / `screens` | 94.09 / 96.33 / 90 / 96.24 — 97.62 / 85.15 / 94.49 / 98.09 |
| `features/equipment` / `screens` | 94.3 / 94.45 / 92.98 / 97.47 — 93.49 / 84.45 / 88.26 / 96.22 |
| `features/laboratory` / `screens` | 93.64 / 95.8 / 92.92 / 97.47 — 94.31 / 89.69 / 89.18 / 95.92 |
| `features/radiology` / `screens` | 93.32 / 95 / 92.5 / 97.23 — 95.33 / 89.29 / 89.88 / 97.68 |
| `features/pharmacy` / `screens` | 88.06 / 90.01 / 92.08 / 96.07 — 84.27 / 72.39 / 77.86 / 86.26 |
| `features/nutrition` / `screens` | 90.5 / 92.95 / 91.07 / 96.35 — 94.34 / 82.6 / 87.63 / 95.65 |
| `navigation` | 95.36 / 94.4 / 88.7 / 98.23 |

`PhStockScreens.tsx` (about 71 % of lines) is the least covered screen module. Its lot, count and restriction commands have rendered tests, but several location and transfer form branches do not.

## 6. Traceability checks

| Check | Result |
|---|---|
| `SCREEN_OPERATION_MAPPING.md` § E lists the 45 Pharmacy operations exactly once | `pharmacy-units` (last case) |
| § F lists the 45 Nutrition operations exactly once, each with every published code | `nutrition-units` "SCREEN_OPERATION_MAPPING § F …" |
| § A–F together: 233 rows, each once, in the section of its workspace | `p16-08-operations` |
| The MOCK path-parameter correction (`serviceDate`) weakens no identifier | `nutrition-units`: in the pinned OpenAPI, `serviceDate` is the only non-UUID path parameter out of 501 |
| No compiler-hoistable non-null property read in the P16.08 screens (D-9) | `p16-08-operations` (two cases) |

## 7. Browser verification (actual Chrome, `gateRecon2` web export)

- Full record: `browser/web-verification-results.json` (summary, every result and the layout issues; the 295 screenshots stay in the session workspace and are not committed).
- Runner: `node tools/web-verification/run.mjs` on the final gate's own web export, so the browser ran the same bundle that the gate produced.
- **Top-level checks W01–W61: 61 PASS, 0 FAIL, 0 NOT TESTED. Sub-checks: 62 PASS, 0 FAIL, 0 NOT TESTED.** Exit code 0. 2027 API calls answered, 295 screenshots.
- The earlier 59 checks and 53 sub-checks are all still present and pass.
- W57 and W58, recorded NOT TESTED in the local recovery, are now executed:

| Check | Content | Result |
|---|---|---|
| W57a | Pharmacist: chooser → Pharmacy → unreviewed request; header shown, no error state, 0 writes | PASS |
| W57b | Member without pharmacy codes: 5 deep links denied, 0 hospital-services requests | PASS |
| W57c | Pharmacy home at sq/en × light/dark × 390/320: no overflow, targets ≥ 44 px, `lang` and theme follow the settings, no raw keys | PASS (8 / 8) |
| W57d | Doctor opens request creation (sq, dark, 320): incomplete hint, no command before input, 0 writes, **0 page errors** | PASS (new; see D-9) |
| W58a | Cook: chooser → Nutrition → unreviewed request; eligibility `NO_KNOWN_CONFLICT` shown as returned; decision required before any review command; 0 writes | PASS |
| W58b | Nurse opens request creation (sq, dark, 320): patient reference first, no command, 0 requests, **0 page errors** | PASS |
| W58c | Outsider: no Nutrition workspace; 6 deep links denied with 0 requests | PASS |
| W58d / W58e | Nutrition home and request in 8 layout combinations each | PASS (8 / 8, 8 / 8) |
| W61 | Network isolation over 73 browser contexts: 66 hospital-services requests, all with Bearer and `X-Request-Id`; the 3 writes carry an `Idempotency-Key`; 0 other-hospital, external or unrouted requests; **0 page errors** | PASS |

**Iteration (a product defect, not a harness relaxation).** The first browser run on the `gateRecon` export gave 59 PASS and 2 FAIL:

- W58b timed out because the Nutrition create screen crashed on its first render.
- W61 counted that crash as 1 page error (`TypeError: Cannot read properties of null (reading 'offerId')`).

The cause is D-9 (`INTEGRATION_ISSUE_REGISTER.md`): the release build's React Compiler hoists property reads made through non-null assertions inside closures. The Pharmacy create screen had the same pattern, and no check visited that screen. The fix keeps every assertion. W57d was added and a page-error assertion was added to W58b, so the checks are stronger. The services checks were then rerun **against the pre-fix export** to show that the new checks detect the defect (§ 7.1).

### 7.1 Detection on the pre-fix export

`HF1_WEB_ONLY=services` on the **pre-fix** `gateRecon` web export (same checks as the final run): **W57d FAIL, W58b FAIL** (the create screens never render), **W61 FAIL with 2 page errors** (`TypeError: Cannot read properties of null (reading 'revisionId')` for Pharmacy, `… (reading 'offerId')` for Nutrition); 6 PASS, 3 FAIL top-level, 18 PASS, 2 FAIL sub-checks. On the `gateRecon2` export, after the fix, all three pass. The checks therefore detect the defect, and the fix removes it.

## 8. Bundle isolation (`gateRecon2` exports)

`scan-exports` (a session script) scanned 27 text patterns and 3 key-body expressions over 2 Android, 2 iOS and 498 web bundle and asset files:

- the services MOCK (`5e710000-`, `services-backend`, `createServicesBackend`);
- the actor tables (`NU_ACTORS`, `PH_ACTORS`, `IT_ACTORS`, `EQ_ACTORS`, `LAB_ACTORS`, `RAD_ACTORS`);
- the flow drivers and seeding (`nutrition-flow`, `pharmacy-flow`, `nuRequestTo`, `phRequestTo`, `seedServices`);
- the earlier MOCKs;
- `web-verification`, `harness-backend`, `playwright`, `@testing-library`, `jest-expo`;
- the synthetic fixture display names;
- key bodies (`sb_secret_` followed by a key, a JWT, PEM private keys).

| Result | Android | iOS | Web |
|---|---|---|---|
| MOCK, harness or test-library pattern | 0 | 0 | 0 |
| Key bodies | 0 | 0 | 0 |
| Hosts | — | — | only `api.hf1.synthetic` and `synthetic-project.supabase.co`, plus library documentation and URL-parsing literals |

**Finding (toolchain, not changed):** the Android and iOS Hermes bundles contain the bundler's temporary source path, `C:\Users\<account>\AppData\Local\Temp\expo-bundler-…`, which includes the build machine's account name. The `gateFinal` exports contain it as well, so this is the existing Expo/Hermes build behaviour, not a P16.08 change. The web export does not contain it. Exports are not committed. Build any future public native release on a controlled build account or CI runner and verify that the exported bundles are free of unnecessary local identifiers. No dependency was changed to address this.

## 9. Repository isolation

- `git status --porcelain`: 0 entries outside `mobile/`. HEAD `a957fb7` is unchanged, and there were no commit, push, merge, reset, stash or rebase.
- `git fsck`: exit 0 (dangling objects only). `git diff --check`: exit 0.
- The recovery branch `origin/feature/hospitalflow-one-frontend-cloud-recovery` (`1bfe06f`) was only fetched as a remote-tracking ref and read. No local branch was created or changed.
- `package.json` and `package-lock.json` are identical to `a957fb7`.

## 10. What is not claimed

- No run against a real backend or a real Supabase project. The 233 operations were exercised against the synthetic MOCK, whose rules beyond the schemas are listed as MOCK assumptions in the lifecycle documents.
- No physical device, no VoiceOver or TalkBack session. The browser run is Chrome on the web export.
- No clinical validation of dietary, allergy, pharmacy, laboratory or radiology content. No production readiness.
- MOB-EM-12 remains **PARTIAL** (the pinned contract has no Emergency Team equipment reservation).

## 11. GateFinal follow-up (2026-12-09)

The starting recovery rerun had 91 suites, 2099 tests and 2 failing navigation assertions. The six contract commands passed. The starting TypeScript and full lint gates reported missing Nutrition localization and three lint warnings. The two dedicated D-10 tests failed on the reconciled source before the command fix and pass in gateFinal.

GateFinal ran all 19 commands. Package resolution used the official registry with TLS. Both audits reported zero vulnerabilities. Browser W57/W58 now exercise write workflows on the exported bundle as well as the original controls. 61 top-level checks and 67 sub-checks passed. The snapshot at `browser/web-verification-results.json` belongs to this rerun. W50d and all 53 baseline passing sub-controls were retained.

| Baseline | Suites | Tests | Passed | Failed | Added | Removed | Regressions |
|---|---:|---:|---:|---:|---:|---:|---:|
| gateD | 84 | 1805 | 1805 | 0 | 377 | 0 | 0 |
| localStart | 86 | 1829 | 1827 | 2 | 353 | 0 | 0 |
| localFinal | 87 | 1849 | 1847 | 2 | 333 | 0 | 0 |
| codexStart | 91 | 2099 | 2097 | 2 | 83 | 0 | 0 |
| final | 94 | 2182 | 2182 | 0 | — | — | — |

| Scope | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| Global gateD | 88.72% | 84.36% | 84.66% | 91.13% |
| Global localStart | — | — | — | — |
| Global localFinal | 83.46% | 79.82% | 79.11% | 85.63% |
| Global codexStart | 84.42% | 80.25% | 80.84% | 86.76% |
| Global final | 88.85% | 84.35% | 84.89% | 91.44% |
| Final transport | 95.88% | 90.71% | 92.59% | 97.26% |
| Final equipment | 93.89% | 89.54% | 90.00% | 96.79% |
| Final laboratory | 93.95% | 93.05% | 90.80% | 96.68% |
| Final radiology | 94.32% | 92.16% | 90.97% | 97.48% |
| Final pharmacy | 85.89% | 80.66% | 82.93% | 90.08% |
| Final nutrition | 92.86% | 87.16% | 88.77% | 95.86% |
| Final sharedNavigation | 95.52% | 90.77% | 89.36% | 97.69% |

The raw Jest inventories, gate logs, audit JSON, Chrome report, PNG screenshot checksums and three export inventories are stored next to the verified backup. Each export checksum covers its sorted file list and every file hash. The exported directory contents matched before and after Chrome verification. [Final engineering report](ENGINEERING_REPORT.md).
