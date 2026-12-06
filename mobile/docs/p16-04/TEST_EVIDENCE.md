# P16.04 test evidence

Environment: Linux container, Node v22, npm 10, Expo CLI 58. Final gate run
on the final code (a first full run also passed; the code then changed, so
everything was run again).

## Commands and exit codes (final run)

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | clean install from lockfile (no dependency change in P16.04) |
| 2 | `EXPO_OFFLINE=1 npx expo install --check` | 0 | dependencies up to date |
| 3 | `npx expo config --type public` | 0 | config resolves |
| 4 | `npm ls --all` | 0 | no missing / invalid packages |
| 5 | `npm run typecheck` | 0 | 0 errors (strict; typed routes regenerated) |
| 6 | `npm run lint:full` | 0 | 0 errors, 0 warnings |
| 7 | `npx expo lint` | 0 | clean |
| 8 | `npm run contracts:check` | 0 | snapshots match P07 sources |
| 9 | `npm run api:check` | 0 | generated client matches `openapi.json` (`ad2f634c…`) |
| 10 | `npm run test:ci` | 0 | 39 suites, **560 tests, all pass** |
| 11 | `npm audit` | 0 | 0 vulnerabilities |
| 12 | `npm audit --omit=dev` | 0 | 0 vulnerabilities |
| 13 | `npx expo export --platform android` | 0 | 6.3 MB |
| 14 | `npx expo export --platform ios` | 0 | 5.1 MB |
| 15 | `npx expo export --platform web` | 0 | 4.6 MB |
| 16 | `npx jest --ci --json` (inventory) | 0 | 560 / 0 failed |
| 17 | Bundle search (below) | — | 0 forbidden hits, all platforms |
| 18 | Patient web verification (Playwright) | 0 | **22 / 22** |
| 19 | P16.03 web verification re-run | 0 | **24 / 24** |
| 20 | `git diff --check` | 0 | clean |

`npm audit fix --force` was not used. Exports were written to the session
scratchpad, not the repository.

## Test inventory

Baseline P16.03: 452 (incl. P16.02's 303). Now **560, all pass**. All 452
baseline names present unchanged (0 removed / renamed; no assertion
weakened); **108 new**. Full list: [test-inventory.txt](test-inventory.txt).

| New suite | Tests | Covers |
|---|---|---|
| `features/patient/patient-scenarios.test.tsx` | 42 | Scenarios A–H rendered through expo-router, real session controller, real `useHospitalApi`, REAL `createApiClient` with a MOCK fetch backend |
| `config/reserved-host.test.ts` | 42 | Scenario I: host normalisation, reserved names and subdomains, case, trailing dot, loopback (IPv4/IPv6/mapped), unspecified, malformed, dev exceptions, valid HTTPS, privileged keys, API config |
| `features/patient/patient-units.test.tsx` | 24 | field rules (code points), projectors and envelopes, presentation of unknown values, contact diff, extension points, home target, resumable paths, `useApiResource`, `useAssistanceSubmission` |

Scenario map: A home (dashboard, chooser, redirect, patient-only landing,
F-01, back-to-home) · B no encounter / no record / several encounters /
non-current id / no location · C contact (changed fields, absent vs null,
validation, no change, version conflict, unknown outcome, definite failure)
· D assistance (one key, no acceptance claim, empty / over-long description,
unknown outcome + same-key re-send, choice required, new key per request,
definite failure, idempotency conflict) · E progress (counters only, unknown
status, 404 fallback, foreign id, malformed id not resumed, verifications /
escalations) · F pagination (cursor, server filter, explicit retry) · G
authorization and privacy (denied without call, hidden actions, no contact
call, 403, no persisted patient data, resumable shapes) · H hospital switch
(new context only, late answer from previous hospital never shown) · I
reserved hosts.

MOCKS: `src/test-utils/session-doubles.ts` (auth, identity) and
`src/test-utils/patient-backend.ts` (patient backend behind fake `fetch`).
They support the unit / integration checks only; this is not real-backend
evidence.

## Coverage

| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Before (P16.03) | 94.59 % | 90.58 % | 92.48 % | 97.27 % |
| After (P16.04) | **95.24 %** | **90.90 %** | **93.73 %** | **97.34 %** |

`patient-contracts.ts` 100 / 100 / 100 / 100; `src/features/patient` and
`screens` ≥ 94 % statements; `host-policy.ts` 100 / 97 / 100 / 100.
Route files under `src/app` are outside `collectCoverageFrom` and are
exercised by the scenario tests and the web run.

## Release bundle isolation

All `.js` / `.hbc` / `.html` files of the three exports were searched for the
P16.03 list plus `patient-backend`, `createPatientBackend`,
`PATIENT_FULL_CODES`, `SYN-0001`, `api.hf1.invalid` → **0 hits**. Positive
control: `patients/me` is found in each export (the search works).

## Web verification (synthetic)

Expo web dev server with synthetic configuration; Chromium via Playwright,
390 × 844 and 320 × 844, scale 2, time zone Europe/Tirane. Every Supabase Auth
and API request was answered by a contract-shaped synthetic backend in the
script; any other host fails the run. Results:
[web-verification-results.json](web-verification-results.json), 22 / 22.
Screenshots (real): [screenshots/](screenshots/) 01 home · 02 assistance
form · 03 confirmed · 04 progress · 05 requests · 06 history · 07 profile ·
08 contact saved (sq, light) · 09 unknown outcome · 10 confirmed after re-send
(en, dark) · 11 no encounter · 12 no verified record (en) · 13 patient-only
home 320 px · 14 denied 320 px (sq).

Defects found and fixed during P16.04 verification:

1. Requests / history screens issued their request before the permission
   gate (scenario G) — data hooks moved into gated children.
2. "Back to my home" led to the workspace chooser for members with more
   workspaces — now returns to the patient dashboard.
3. Short references used the first 8 digits, identical for related ids —
   now the last 8.
4. Description counter duplicated by the field's UTF-16 counter — removed;
   counter is in code points as the contract.
5. Unknown-outcome screen showed a generic "check before repeating" line next
   to the specific safe re-send banner — only the banner remains.
6. `useApiResource` set state inside an effect (lint) — state is now derived.

Not verified: Android / iOS devices or simulators, screen readers, a real
backend, a real Supabase project, native-speaker review.

## Isolation

All changed files are inside `mobile/` (8 modified, new files under
`src/features/patient`, `src/app/(app)/patient`, `src/config`,
`src/test-utils`, `docs/p16-04`). Nothing staged, no commit, no push.
`/home/user/VERITRACE` working tree: 0 changes. No dependency change.
