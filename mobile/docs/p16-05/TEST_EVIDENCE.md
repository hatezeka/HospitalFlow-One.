# P16.05 test evidence

**Environment:** Linux container; Node v22, npm 10, Expo CLI 58.
**Contract:** P11 pinned source, backend commit `bae1b57…`, OpenAPI `781db991…`; see [CONTRACT_SOURCE.md](CONTRACT_SOURCE.md).
**Data:** all synthetic. The mocks are labelled; see the end of this file.
**Final gate:** one full run (`gate05c`) on the final code, after the last code change. Earlier figures (partial checkpoint: 638 tests) are kept below as the baseline.

## Commands and exit codes (final run)

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | clean install from the lockfile (no dependency change in P16.05) |
| 2 | `EXPO_OFFLINE=1 npx expo install --check` | 0 | dependencies up to date |
| 3 | `npx expo config --type public` | 0 | config resolves |
| 4 | `npm ls --all` | 0 | no missing or invalid packages |
| 5 | `npm run typecheck` | 0 | 0 errors (strict; typed routes regenerated for `/doctor/*`) |
| 6 | `npm run lint:full` | 0 | 0 errors, 0 warnings |
| 7 | `npx expo lint` | 0 | clean |
| 8 | `npm run contracts:check` | 0 | pinned source verified (`bae1b57…`); 340 permission codes and 46 error codes up to date |
| 9 | `npm run api:check` | 0 | generated client up to date: 218 operations, SHA-256 `781db991…` |
| 10 | `npm run test:ci` | 0 | 44 suites, **729 tests, all pass** (with coverage) |
| 11 | `npm audit` | 0 | 0 vulnerabilities |
| 12 | `npm audit --omit=dev` | 0 | 0 vulnerabilities |
| 13 | `npx expo export --platform android` | 0 | 6.5 MB |
| 14 | `npx expo export --platform ios` | 0 | 5.3 MB |
| 15 | `npx expo export --platform web` | 0 | 5.5 MB |
| 16 | `npx jest --ci --json` (inventory) | 0 | 729 tests, 0 failed |
| 17 | Bundle search (below) | — | 0 forbidden values on all platforms |
| 18 | P16.05 Doctor web verification (Playwright) | 0 | **32 / 32** |
| 19 | P16.05 Nurse web verification (re-run on the final code) | 0 | **22 / 22** |
| 20 | P16.04 patient web regression | 0 | **22 / 22** (1 adapted check) |
| 21 | P16.03 navigation web regression | 0 | **24 / 24** (adapted checks: [F01_RESOLUTION.md](F01_RESOLUTION.md#adapted-web-regression-checks-cumulative-for-p1605)) |
| 22 | `git diff --check` | 0 | clean |

- `npm audit fix --force` was not used.
- Exports and gate logs were written to the session scratchpad, not to the repository.

## Test inventory

- **Baseline:** partial checkpoint `3fd62fc`, 638 tests. **Now:** 729, all pass. 638 − 5 + 96 = 729.
- No assertion was weakened and no file was excluded from the run or from coverage.
- Full list: [test-inventory.txt](test-inventory.txt).

**Removed (5):**

| Test | Reason |
|---|---|
| `nursing-units` › "Doctor workspace boundary (MOB-CARE-09..13 BLOCKED)" › 3 tests | The boundary they asserted (no doctor operation published; doctor deferred) no longer holds on P11. `doctor-boundary.ts` is deleted. Replaced by the 3 tests of "Doctor workspace contract (MOB-CARE-09..13, P11 bae1b57)": 15 operations published / protected / idempotent; the criteria mapping; doctor navigable, not deferred, entered through `canEnterWorkspace` |
| `workspace-catalog` › "assigns every permission-protected operation to exactly one workspace and invents none" | Renamed "… to exactly one workspace or deferred contract area and invents none": P11 publishes operations of later packages, listed as deferred |
| `api-client` › "exposes exactly the 76 published operations of the pinned OpenAPI document" | Renamed for the 218 operations of the pinned P11 document; the assertion still compares against the pinned document |

**Added (96):**

| Suite | New | Covers |
|---|---|---|
| `features/doctor/doctor-scenarios.test.tsx` | 44 | A access, F-01, F-02 (13); B context, patients, encounters (6); C inbox, lifecycle, responses, conflicts, unknown outcome, masking (18); D hospital switch, late answer, revocation, sign-out, deep links, Albanian (6); E 13-step coordination (1). Rendered through expo-router with the real session, `useHospitalApi` and `createApiClient`, over a MOCK fetch |
| `features/doctor/doctor-units.test.ts` | 33 | guards, projections, `doctorStage` for every stage, `doctorOffers`, permissions, labels, request shapes through `createApiClient().call`, malformed results, `sameDoctorAction` |
| `features/nursing/nursing-projections.test.ts` | 9 | every defensive branch of the nurse projections (malformed body never shown) |
| `features/nursing/nursing-units.test.tsx` | 3 | Doctor workspace contract (replacing the boundary tests) |
| `navigation/workspace-catalog.test.ts` | 6 | 4 F-02, 1 deferred contract areas, 1 rename |
| `services/api/client/api-client.test.ts` | 1 | rename (218 operations) |

Some kept `workspace-catalog` tests had their identities given a `nursing.*` code, because F-02 changed the entry rule; see [F01_RESOLUTION.md](F01_RESOLUTION.md#f-02-nurse-and-doctor-share-their-own-context-code-found-during-the-p11-sync).

**Nurse scenario map (unchanged from the partial checkpoint):** A workspaces and F-01; B context and patients; C inbox and detail; D lifecycle and safety; E escalation and doctor review; F effective response; G isolation; H localization and accessibility; I 12-stage nurse-side coordination (doctor steps SIMULATED).

## Coverage

| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| P16.04 | 95.24 % | 90.90 % | 93.73 % | 97.34 % |
| Partial checkpoint (P16.05 nurse) | 95.08 % | 90.28 % | 94.07 % | 97.59 % |
| **Final (P16.05)** | **95.89 %** | **91.57 %** | **94.23 %** | **97.59 %** |

| File or folder | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|
| `features/doctor` (contracts, api, presentation, nav) | 97.51 | 98.83 | 91.30 | 96.69 |
| `features/doctor/screens` | 96.53 | 90.90 | 98.38 | 98.14 |
| `features/nursing/nursing-contracts.ts` | 100 | 100 | 100 | 100 (was 82 / 88) |
| `features/nursing/screens` | 96.86 | 86.73 | 93.54 | 98.00 |
| `navigation/workspace-catalog.ts` | 100 | 96 | 100 | 100 |

Lower spots: `use-doctor-nav.ts` (66.7 % statements; router callbacks for patient and history are exercised through routes but not all counted); `use-instant-text.ts` (the hospital-zone branch cannot run, because no zone is published). Route files under `src/app` are outside `collectCoverageFrom`; scenario tests and web runs exercise them.

## Release bundle isolation

Every file of the three final exports (including the Hermes `.hbc` bytecode, searched as text) was searched for 27 patterns: mock module and factory names (`nursing-backend`, `createNursingBackend`, `patient-backend`, `createPatientBackend`, `session-doubles`, `test-utils`), mock identifiers (`NURSE_CODES`, `DOCTOR_CODES`, `NUR-0001`, `DOC-0001`, `doctorSelf`, `setDoctorTask`, `Synthetic internal medicine`, `Infermiere Sintetike`, `Sintetike: kam`, `SIMULATED`, `fixture-`, the synthetic UUID prefix), the synthetic hosts and key, test libraries, and secret shapes (`sk_live`, `sb_secret_`, `BEGIN PRIVATE KEY`, JWT prefix).

**Result: 0 forbidden values.** The only matches are of the bare prefix `sb_secret_`:

- the app's own env validator, which **rejects** a secret key (`privileged-key`), and supabase-js's key-format check (web);
- Hermes string-table adjacency on Android and iOS (`sb_secret_` followed directly by an unrelated expo-router string).

No key value is present: a search for `sb_secret_` followed by a key body, and for JWTs, finds only those two adjacency strings.

Positive controls, present in every export: `/api/v1/hospitals/doctors/me` and the nursing and patient paths.

## Web verification (synthetic)

**Setup:**
- Expo web dev server with synthetic configuration (`https://synthetic-project.supabase.co`, `https://api.hf1.synthetic`); restarted after the last code change (with `CI=1` Metro does not watch).
- Chromium through Playwright; 390 × 844 and 320 × 844; scale 2; time zone Europe/Tirane, so a device-zone leak would be visible.
- Every Auth and API request is answered by a **contract-shaped synthetic backend** in the script (P07 nurse and P08 doctor rules). Any other host fails the run.

**P16.05 Doctor checks:** [doctor-web-verification-results.json](doctor-web-verification-results.json), **32 / 32**:

- F-02 chooser: a doctor is offered Doctor and not Nursing; a nurse is not offered Doctor; a nurse's deep link to the doctor inbox is denied with no doctor request; F-01: a patient-only deep link to a review is denied;
- home: staff code, role, department reference, published specialization name; 24-hour Albanian dates with a UTC label;
- patients: only the assigned patient; a malformed record code is refused locally and never sent; the exact record-code filter and the encounter type filter are sent to the server;
- review detail never shows the private description;
- submit disabled until an outcome is explicitly chosen; no amendment or completion while a clarification is open; no completion before the nurse acknowledges; no further amendment with a mandatory follow-up; "completed" only after the authoritative response;
- commands accept, start, clarification, amend (of the effective version), complete: one POST each with its own key and the current version; the clarification named no effective version when none existed;
- every doctor call (22) carries Bearer, `X-Hospital-Id` and a request id; nothing in browser storage; no non-synthetic host;
- unknown outcome: not retried, other steps locked, the dialog reports it and offers a state check; a same-key re-send applies once;
- a stale amendment is refused and nothing is shown as sent; refresh shows the newer version and still no completion;
- no horizontal overflow at 320 px; every visible button at least 44 × 44 px;
- coordination: private description never on the doctor's screen; obsolete acknowledgement refused; every step app-driven with its own key and a version.

**Doctor screenshots (real renders):** [screenshots/doctor/](screenshots/doctor/)

| # | Screenshot | Language / theme |
|---|---|---|
| 01 | Doctor home | sq, light |
| 02 | Assigned patients | sq, light |
| 03 | Patient encounters | sq, light |
| 04 | Review inbox | sq, light |
| 05 | Review offered | sq, light |
| 06 | Respond (outcome choice) | sq, light |
| 07 | Clarification confirmation | sq, light |
| 08 | Awaiting the nurse's clarification | sq, light |
| 09 | Clarification answered, amend | sq, light |
| 10 | Awaiting acknowledgement | sq, light |
| 11 | Ready to complete, follow-up shown | sq, light |
| 12 | Review completed | sq, light |
| 13 | Response versions | sq, light |
| 14 | Doctor home | en, dark |
| 15 / 15b | Unknown outcome dialog; re-send | en, dark |
| 16 | Awaiting acknowledgement | en, dark |
| 17 | Review awaiting acknowledgement | en, light |
| 18 | Stale amendment conflict | en, light |
| 19 | Doctor home | sq, dark |
| 20 | Review offered | sq, dark |
| 21 | Nurse denied the Doctor workspace (F-02) | sq |
| 22 | Respond, 320 px | sq |
| 23 | Coordination: nurse task completed | en |

**P16.05 Nurse checks:** [web-verification-results.json](web-verification-results.json), **22 / 22**, re-run on the final code. Nurse screenshots from the partial checkpoint are in [screenshots/](screenshots/) (01–15); the Nurse screens are unchanged.

### Web regression

| Script | Result |
|---|---|
| P16.04 patient (`regression/p16-04-patient-web-results.json`) | 22 / 22 |
| P16.03 navigation (`regression/p16-03-navigation-web-results.json`) | 24 / 24 |

The adapted checks and their reasons are listed in [F01_RESOLUTION.md](F01_RESOLUTION.md#adapted-web-regression-checks-cumulative-for-p1605).

### Defects found and fixed during P16.05 verification (partial checkpoint)

1. **ActionRunner** lost the confirmed action, because the pending state is null after confirmation, and it set state during render. It was rewritten with a ref and an effect, with derived dialog visibility.
2. **Duplicate profile reads** for patient-only members: the inline dashboard at `/` also rendered beneath `/patient`. It is replaced by `<Redirect>`.
3. **No direct way back to the chooser** from the Nurse home for members with several workspaces. Account → Home still worked. A "Home" button was added (as in the P16.03 shell), with a test.
4. **Device-zone times** (P16.04) were replaced by UTC labelled "UTC" (MOB-CARE-18). This was a requirement of this phase rather than a regression.
5. **Web script:** expo-router keeps the previous stack screen in the DOM. The verification locators were restricted to visible elements; the application is unchanged.

### Defects found and fixed during the Doctor work

1. **F-02**, the shared own-context code: see [F01_RESOLUTION.md](F01_RESOLUTION.md).
2. **Web script:** after an unknown outcome or a conflict on a confirmed action, the confirmation dialog stays open with its status; the script closes it before pressing re-send or refresh. The application is unchanged.
3. **Test hygiene:** a combined malformed-body and unknown-token test was split in two; a test title that claimed Care revocation but tested another doctor's review was renamed; a tautological web coordination check was replaced by an on-screen check.

**Not verified:**
- Android or iOS devices or simulators;
- screen readers;
- a real backend or a real Supabase project;
- GitHub publication of the P11 source commit;
- native-speaker review.

## Mocks (labelled)

| Mock | Used by | Not evidence of |
|---|---|---|
| `src/test-utils/nursing-backend.ts`: contract-shaped P07 nursing / workflow and **P08 doctor** backend behind a fake `fetch`. It models version checks, BUSINESS_STATE_CONFLICT, idempotency replay, the P08 doctor lifecycle (OFFERED assignment, clarification, amendment of the effective version, acknowledgement before completion, FINISH_TO_START follow-up) and 404 masking. Its SIMULATED doctor helpers remain only for nurse scenario I | jest nurse and doctor scenarios and units | real backend behaviour |
| `src/test-utils/patient-backend.ts`, `session-doubles.ts` (P16.04 / P16.03) | jest | real Supabase or backend |
| `page.route` backends in the Doctor, Nurse and regression scripts (session scratchpad) | web runs | same as above |

## Isolation

- Every changed file is inside `mobile/`.
- Modified: 30 tracked files (generated contract files, scripts, nurse shared runner, catalog, routes, i18n, mock backend, tests, docs). Deleted: `src/features/doctor/doctor-boundary.ts`. New: `contracts/`, `scripts/contract-source.mjs`, `scripts/import-contract-package.mjs`, `src/app/(app)/doctor/`, `src/features/care/{CommandRunner.tsx,contract-guards.ts}`, `src/features/doctor/**`, `src/features/nursing/nursing-projections.test.ts`, Doctor evidence in `docs/p16-05`.
- No env file, coverage, export, `node_modules` or cache is in the working tree changes.
- Nothing is staged; **the Doctor work is not committed or pushed**.
- `/home/user/VERITRACE` working tree: 0 changes. No backend file, migration, root configuration or `AGENTS.md` was touched.
