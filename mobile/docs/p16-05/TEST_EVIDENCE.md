# P16.05 test evidence

**Environment:**
- Linux container; Node v22, npm 10, Expo CLI 58.
- Contract: P07 (`ad2f634c…`); see [CONTRACT_SOURCE.md](CONTRACT_SOURCE.md).

**Data:** all data is synthetic. The mocks are labelled; see the end of this file.

**Final gate run:** on the final code.
- A first full run also passed (16 / 16, 637 tests).
- The Nurse home then gained the "Home" button and its test, so **the whole gate was run again**. The figures below are from that second run.

## Commands and exit codes (final run)

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | clean install from the lockfile (no dependency change in P16.05) |
| 2 | `EXPO_OFFLINE=1 npx expo install --check` | 0 | dependencies up to date |
| 3 | `npx expo config --type public` | 0 | config resolves |
| 4 | `npm ls --all` | 0 | no missing or invalid packages |
| 5 | `npm run typecheck` | 0 | 0 errors (strict; typed routes regenerated for `/nursing/*`) |
| 6 | `npm run lint:full` | 0 | 0 errors, 0 warnings |
| 7 | `npx expo lint` | 0 | clean |
| 8 | `npm run contracts:check` | 0 | 340 permission codes and 46 error codes match P07 |
| 9 | `npm run api:check` | 0 | generated client matches `openapi.json` (`ad2f634c…`) |
| 10 | `npm run test:ci` | 0 | 41 suites, **638 tests, all pass** |
| 11 | `npm audit` | 0 | 0 vulnerabilities |
| 12 | `npm audit --omit=dev` | 0 | 0 vulnerabilities |
| 13 | `npx expo export --platform android` | 0 | 6.4 MB |
| 14 | `npx expo export --platform ios` | 0 | 5.2 MB |
| 15 | `npx expo export --platform web` | 0 | 5.1 MB |
| 16 | `npx jest --ci --json` (inventory) | 0 | 638 tests, 0 failed |
| 17 | Bundle search (below) | — | 0 forbidden hits on all platforms |
| 18 | P16.05 Nurse web verification (Playwright) | 0 | **22 / 22** |
| 19 | P16.04 patient web regression | 0 | **22 / 22** (1 adapted check) |
| 20 | P16.03 navigation web regression | 0 | **24 / 24** (3 adapted checks) |
| 21 | `git diff --check` | 0 | clean |

- `npm audit fix --force` was not used.
- Exports and gate logs were written to the session scratchpad, not to the repository.

## Test inventory

- **Baseline:** P16.04, 560 tests. **Now:** 638, all pass.
- **Removed:** 2. Both are replaced because the F-01 behaviour changed deliberately; see [F01_RESOLUTION.md](F01_RESOLUTION.md#replaced-p1604-tests-behaviour-deliberately-changed).
- **Added:** 80.
- **Kept:** the other 558 baseline names, unchanged.
- Two kept tests had their expectation changed because of the F-01 redirect: the patient-only landing test (`/patient`, one profile read) and the malformed-id test (`/patient`). They are documented in F01_RESOLUTION.md. No assertion was weakened.
- Full list: [test-inventory.txt](test-inventory.txt).

| Suite | New | Covers |
|---|---|---|
| `features/nursing/nursing-scenarios.test.tsx` | 49 | Scenarios A–I, rendered through expo-router with the real session controller, the real `useHospitalApi` and the REAL `createApiClient`, backed by a MOCK fetch |
| `features/nursing/nursing-units.test.tsx` | 22 | contract projections (published shapes, malformed values, every used operation published / protected / idempotent); task lifecycle presentation (`taskActions`, `sameAction`); review stages (`reviewStage`); the idempotent command; deterministic instant text (`wallClockIn` / `formatInstantInZone`); the Doctor boundary |
| `navigation/workspace-catalog.test.ts` | 6 | F-01 correction |
| `features/patient/patient-scenarios.test.tsx` | 2 | F-01 resolved (replacing 1) |
| `features/patient/patient-units.test.tsx` | 1 | home target (renamed and replaced) |

**Scenario map:**

| Scenario | Area | What it covers |
|---|---|---|
| A | workspaces and F-01 | chooser; `/workspace/nursing` redirect; return to the chooser; patient-only denied on 4 routes with no request; administrative codes; multi-context; per-operation gating of the inbox; unknown code |
| B | context and patients | own context; assignments; departments; patients with cursor pagination; encounters with the server status filter; history scope; missing staff record |
| C | inbox and detail | status filter; patient words with no inference; malformed id; foreign task; malformed body |
| D | lifecycle and safety | lifecycle; mutation safety |
| E | escalation and doctor review | — |
| F | effective response | acknowledgement; clarification; amendment; follow-up; no clinical content; unknown state |
| G | isolation | privacy and hospital isolation |
| H | localization and accessibility | sq/en; UTC label; accessible names |
| I | coordination | the 12-stage coordination; see [WORKFLOW_COORDINATION.md](WORKFLOW_COORDINATION.md) |

## Coverage

| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Before (P16.04) | 95.24 % | 90.90 % | 93.73 % | 97.34 % |
| After (P16.05) | **95.08 %** | **90.28 %** | **94.07 %** | **97.59 %** |

Branch coverage fell by 0.62 points. The contributors:

- the defensive branches of `nursing-contracts.ts`, which has 82 % statements and 88 % branches: the malformed-shape paths of the less-used projections;
- `use-instant-text.ts`, whose hospital-zone branch cannot run because P07 publishes no zone;
- `use-nursing-nav.ts`, whose router callbacks are exercised by the route tests but are not all counted.

`src/features/nursing/screens` has 97.2 / 87.9 / 94.1 / 98.2. `workspace-catalog.ts` has 100 / 94.7 / 100 / 100. Route files under `src/app` are outside `collectCoverageFrom`; the scenario tests and the web runs exercise them.

## Release bundle isolation

All `.js`, `.hbc` and `.html` files of the three final exports were searched for 30 patterns:

- the P16.03 and P16.04 lists;
- `nursing-backend`, `createNursingBackend`, `NURSE_CODES`, `SIMULATED`, `Infermiere Sintetike`, `NUR-0001`, `Sintetike: kam`.

Result: **0 hits** on Android, iOS and web.

Positive controls, found in every export: `/api/v1/hospitals/nursing/me` and `patients/me`.

## Web verification (synthetic)

**Setup:**
- Expo web dev server with synthetic configuration (`https://synthetic-project.supabase.co`, `https://api.hf1.synthetic`).
- Chromium through Playwright; 390 × 844 and 320 × 844; scale 2; time zone Europe/Tirane, so a device-zone leak would be visible.
- Every Auth and API request is answered by a **contract-shaped synthetic backend** in the script. The doctor's steps are performed by that mock (SIMULATED). Any other host fails the run.
- **Note:** with `CI=1` Metro does not watch files. The server was restarted after the last code change, and every final run used the final code.

**P16.05 Nurse checks:** [web-verification-results.json](web-verification-results.json), 22 / 22:

- chooser and nurse home;
- 24-hour Albanian dates with an explicit UTC label;
- Bearer, `X-Hospital-Id` and request id on every nursing call;
- task detail without clinical inference;
- accept, start and review request as one POST each, with their own key and the current version;
- review request content;
- review waiting state;
- reading does not acknowledge;
- the acknowledgement targets the exact effective response id;
- "resolved" is not shown early, and "completed" only after the server;
- no clinical value in storage;
- no non-synthetic host;
- unknown outcome locked and not retried;
- a same-key re-send applies once;
- a version conflict changes nothing;
- F-01: deep link denied, patient-only redirect;
- multi-context chooser;
- no overflow at 320 px;
- every visible button is at least 44 × 44 px.

**Screenshots (real):** [screenshots/](screenshots/)

| # | Screenshot |
|---|---|
| 01 | Nurse home (sq) |
| 02 | Inbox |
| 03 | Task assigned |
| 04 | In progress, with the review form |
| 05 | Doctor-review confirmation |
| 06 | Review awaiting the doctor |
| 07 | Acknowledgement required |
| 08 | Resolved |
| 09 | Task completed |
| 10 | Unknown outcome (en, dark) |
| 11 | Accepted after re-send (en, dark) |
| 12 | Version conflict (en) |
| 13 | Patient-only `/nursing` denied |
| 14 | Multi-context chooser, 320 px |
| 15 | Task detail, 320 px |

### Web regression

| Script | Result | Adapted checks (the F-01 behaviour changed deliberately; the P16.03 nursing shell is replaced) |
|---|---|---|
| P16.04 patient (`regression/p16-04-patient-web-results.json`) | 22 / 22 | "patient-only member lands on the dashboard at /" → "… at /patient" |
| P16.03 navigation (`regression/p16-03-navigation-web-results.json`) | 24 / 24 | (1) the `/workspace/nursing` deep link resumes into the Nurse workspace at `/nursing`, not the shell; (2) after switching to a hospital where the member holds patient codes only, the patient dashboard is shown instead of the chooser, still with no nursing workspace; (3) "navigation reset to home" expects `/patient` there |

The other 42 regression checks are unchanged.

### Defects found and fixed during P16.05 verification

1. **ActionRunner** lost the confirmed action, because the pending state is null after confirmation, and it set state during render. It was rewritten with a ref and an effect, with derived dialog visibility.
2. **Duplicate profile reads** for patient-only members: the inline dashboard at `/` also rendered beneath `/patient`. It is replaced by `<Redirect>`.
3. **No direct way back to the chooser** from the Nurse home for members with several workspaces. Account → Home still worked. A "Home" button was added (as in the P16.03 shell), with a test.
4. **Device-zone times** (P16.04) were replaced by UTC labelled "UTC" (MOB-CARE-18). This was a requirement of this phase rather than a regression.
5. **Web script:** expo-router keeps the previous stack screen in the DOM. The verification locators were restricted to visible elements; the application is unchanged.

**Not verified:**
- Android or iOS devices or simulators;
- screen readers;
- a real backend or a real Supabase project;
- a real Doctor workspace or doctor contract;
- native-speaker review.

## Mocks (labelled)

| Mock | Used by | Not evidence of |
|---|---|---|
| `src/test-utils/nursing-backend.ts`: contract-shaped P07 nursing and workflow backend behind a fake `fetch`. It models version checks, BUSINESS_STATE_CONFLICT and idempotency replay. **Doctor steps (`doctor.accept / respond / complete`) are SIMULATED** | jest scenarios A–I and units | real backend behaviour, or a doctor contract |
| `src/test-utils/patient-backend.ts`, `session-doubles.ts` (P16.04 / P16.03) | jest | real Supabase or backend |
| `page.route` backends in `p16-05` and the regression scripts (session scratchpad) | web runs | same as above |

## Isolation

- Every changed file is inside `mobile/`: 15 files modified, and new files under:
  - `src/features/{nursing,care,doctor}`
  - `src/app/(app)/nursing`
  - `src/services/operations`
  - `src/test-utils`
  - `docs/p16-05`
- Nothing is staged; there is no commit and no push.
- `/home/user/VERITRACE` working tree: 0 changes.
- No dependency change; generated contract files are unchanged.
