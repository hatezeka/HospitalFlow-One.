# P16.03 — Test and validation evidence (MOB-NAV-19/20)

Environment: Linux container, Node v22.23.5, npm 10.9.9, Expo CLI 58.1.19.
Working directory `mobile/`, branch `feature/hospitalflow-one-frontend`,
HEAD `5a083d1` (= remote, P16.02). P16.03 changes are uncommitted and
unstaged. No real backend or Supabase project was contacted; all data is
synthetic.

## Commands and exit codes (final run, after all fixes)

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | clean install from lockfile |
| 2 | `EXPO_OFFLINE=1 npx expo install --check` | 0 | "Dependencies are up to date" (offline: Expo warns the check is less reliable) |
| 3 | `npx expo config --type public` | 0 | config resolves (incl. `expo-secure-store` plugin) |
| 4 | `npm ls --all` | 0 | no missing / invalid packages |
| 5 | `npm run typecheck` (`tsc --noEmit`, strict) | 0 | 0 errors |
| 6 | `npm run lint:full` (`eslint . --max-warnings 0`) | 0 | 0 errors, 0 warnings |
| 7 | `npx expo lint` | 0 | clean |
| 8 | `npm run contracts:check` | 0 | snapshots match backend sources |
| 9 | `npm run api:check` | 0 | generated client matches `openapi.json` (SHA `ad2f634c…`) |
| 10 | `npm run test:ci` (`jest --ci --coverage`) | 0 | 36 suites, **452 tests, all pass** |
| 11 | `npm audit` | 0 | 0 vulnerabilities |
| 12 | `npm audit --omit=dev` | 0 | 0 vulnerabilities |
| 13 | `npx expo export --platform android` | 0 | 6.1 MB (Hermes bytecode) |
| 14 | `npx expo export --platform ios` | 0 | 5.0 MB (Hermes bytecode) |
| 15 | `npx expo export --platform web` | 0 | 4.2 MB, static routes |
| 16 | Bundle search (below) | — | 0 forbidden hits on all platforms |
| 17 | Web navigation verification (Playwright, below) | 0 | 24 / 24 checks |
| 18 | `git diff --check` | 0 | no whitespace errors |
| 19 | Isolation checks (below) | — | pass |

`npm audit fix --force` was not used. Exports were written to the session
scratchpad, not the repository.

## Test inventory

* Baseline P16.02: **303 tests**. Now: **452 tests, 452 pass**.
* All 303 baseline test names are present unchanged (0 removed or
  renamed); **149 new**. Full list: [test-inventory.txt](test-inventory.txt).

| New / changed suite | Tests | Covers |
|---|---|---|
| `session/session-controller.test.ts` | 40 | every lifecycle state, restore re-verification, auto-select, switch, generation/abort stale-discard, revocation codes, inactivity, subject change, sign-out clearing |
| `services/api/client/api-client.test.ts` | 25 | headers (Bearer, X-Hospital-Id, X-Request-Id, Idempotency-Key), no token ⇒ no request, timeout, abort, validation, error mapping, outcome-unknown, no retry, no cookies |
| `navigation/navigation.test.tsx` | 20 | `renderRouter` integration: guards, deep-link resume, denial, switch reset, sign-out, dev showcase isolation (regression) |
| `session/session-storage.test.ts` | 15 | chunked keystore storage, limits, corrupt data, legacy plaintext purge, web storage |
| `navigation/screens/screens.test.tsx` | 14 | gate, selection, account, workspace screens, label, config issues, failure toasts (sq/en) |
| `navigation/workspace-catalog.test.ts` | 11 | operation-derived workspaces, ALL/ANY, unknown-code denial, deferred features |
| `security/p16-03-invariants.test.ts` | 10 | legacy access not expanded, Supabase importer list, no logging, no fixtures in runtime, no retry, no cookies, dev guard |
| `session/SessionProvider.test.tsx` | 9 | provider wiring, AccessProvider feed, foreground revalidation, `useHospitalApi` stale/write handling |
| `session/runtime-services.test.ts` | 3 | fail-closed wiring, real gateways only |
| `config/supabase-client.test.ts` | 4 → 6 | secure storage mock, purge, AppState refresh |
| `security/home-screen-*.test.tsx` | (same) | import path of moved legacy screen only |

Mocks are labelled (`src/test-utils/session-doubles.ts`, `// MOCK:`
comments). They support the unit / integration checks only.

## Coverage (`collectCoverageFrom` extended with `session`, `navigation`)

| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Before (P16.02) | 94.46 % | 89.68 % | 91.34 % | 96.10 % |
| After (P16.03) | **94.59 %** | **90.58 %** | **92.48 %** | **97.27 %** |

New modules: `navigation/*` 100 / 98.7 / 100 / 100; `session/*`
93.0 / 89.8 / 90.2 / 98.6 (`session-controller.ts` 92.2 / 88.4 / 92.9 / 100;
`SessionProvider.tsx` 83.6 / 84.6 / 70.6 / 91.1 — interval and AppState
cleanup paths); `api-client.ts` 95.3 / 94.3 / 100 / 100. Route files under
`src/app` are outside `collectCoverageFrom` (as in P16.02) and are exercised
by `navigation.test.tsx` and the web run.

## Release bundle isolation

Searched every `.js` / `.hbc` / `.html` file of all three exports for:
`DesignSystemShowcase`, `ComponentShowcaseSections`, `component-fixtures`,
`SYNTHETIC_ROOM_REQUESTS`, `Arta Sintetike`, `syn-cursor`,
`identity-fixtures`, `5e000000-`, `@testing-library`, `jest-expo`,
`supabase.invalid`, `session-doubles`, `createMockIdentity`,
`LegacyCleaningRequestsScreen`, `ExploreTemplateScreen`,
`kerkesat_pastrimit`, `service_requests`, `user_roles` → **0 hits on
android, ios and web**. The static `dev/design-system.html` contains no
showcase markup.

A secret-pattern search (`sb_publishable`, `eyJhbGciOi`, `service_role`)
matched only the fail-closed validator's own literals (`"sb_publishable_"` /
`"sb_secret_"` prefix checks and the `service_role` rejection rule); no key
or token is embedded (exports were built without any `EXPO_PUBLIC_*` value).

## Web navigation verification

Expo web dev server with synthetic configuration
(`https://synthetic-project.supabase.co`, `https://api.hf1.synthetic`);
Chromium via Playwright, 390×844 and 320×844 at device scale 2. Every
request to Supabase Auth and the API was intercepted and answered by a
synthetic backend in the script; any other external host fails the run.
Results: [web-verification-results.json](web-verification-results.json),
**24 / 24 pass**:

sign-in for a signed-out deep link · no API call before sign-in · neutral
wrong-credentials message · provider message never shown · hospital choice
with two memberships · preferences hold no identity or hospital · launch deep
link resumed after authorization · `X-Hospital-Id`, Bearer and request id on
hospital calls · only permitted workspaces · cleaning deferred · unknown code
reported · reload requires re-selection · non-permitted deep link denied ·
switch replaces workspaces · switch toast · navigation reset after switch ·
sign-out removes stored session · sign-out toast · protected route
unreachable after sign-out · no non-synthetic host contacted · disabled
profile stops at gate (en, dark) · single membership auto-selected · session
restored after reload with re-verification · no horizontal overflow at 320 px.

Screenshots (real, [screenshots/](screenshots/)): 01 sign-in sq light ·
02 sign-in error · 03 select hospital · 04 nursing workspace · 05 workspace
home · 06 access denied · 07 account · 08 switch toast · 09 signed-out toast ·
10 profile disabled en dark · 11 sign-in en dark · 12 workspace home en dark ·
13 workspace home 320 px.

Defects found by this run and fixed:

1. A guarded deep link could fall back to `/dev/design-system` in
   development (fixed with `devRequested`; regression test).
2. Header read "Spitali: Spitali 5E000000" (duplicated prefix).
3. "1 permissions …" — plural form now uses `_one` / `_other` keys (sq, en).
4. Two hospitals whose ids share their first 8 characters looked identical in
   the selection list; the full id is now shown under each.

Not verified: Android / iOS devices or simulators, screen readers, a real
backend, a real Supabase project.

## Isolation

* All changed files are inside `mobile/`; nothing staged; no commit, no push.
* `backend/`, `qa/independent/`, migrations, root configuration,
  `AGENTS.md`, other branches and remote Supabase untouched.
* `/home/user/VERITRACE` working tree: 0 changes.
* Dependency change: `expo-secure-store ~58.0.2` only (SDK-matched,
  audit 0 / 0).
