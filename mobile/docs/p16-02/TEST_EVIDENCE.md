# P16.02 — Test and validation evidence

Environment: Linux container, Node v22.23.5, npm 10.9.9, Expo CLI 58.1.19.
Working directory `mobile/`, branch `feature/hospitalflow-one-frontend`,
HEAD `ef04b8c` (= remote). P16.02 changes are uncommitted. No remote
Supabase or backend was contacted; all data is synthetic.

## Commands and exit codes (final run, after all fixes)

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | clean install from lockfile |
| 2 | `EXPO_OFFLINE=1 npx expo install --check` | 0 | "Dependencies are up to date" (offline mode: Expo warns its version check is less reliable) |
| 3 | `npx expo config --type public` | 0 | config resolves |
| 4 | `npm ls --all` | 0 | no missing/invalid packages |
| 5 | `npm run typecheck` (`tsc --noEmit`, strict) | 0 | 0 errors |
| 6 | `npm run lint:full` (`eslint . --max-warnings 0`) | 0 | 0 errors, 0 warnings |
| 7 | `npx expo lint` | 0 | clean |
| 8 | `npm run contracts:check` | 0 | snapshots match backend sources |
| 9 | `npm run test:ci -- --coverage` | 0 | 27 suites, 303 tests, all pass |
| 10 | `npm audit` | 0 | 0 vulnerabilities |
| 11 | `npm audit --omit=dev` | 0 | 0 vulnerabilities |
| 12 | `npx expo export --platform android` | 0 | 6.1 MB (Hermes bytecode) |
| 13 | `npx expo export --platform ios` | 0 | 5.0 MB (Hermes bytecode) |
| 14 | `npx expo export --platform web` | 0 | 4.1 MB, static routes |
| 15 | Bundle search (below) | — | 0 hits on all platforms |
| 16 | `git diff --check` | 0 | no whitespace errors |
| 17 | Isolation checks (below) | — | pass |

Exports were written to the session scratchpad, not the repository.

## Test inventory

* Baseline (`ef04b8c`, archived copy run against the same `node_modules`): **201 tests, 201 pass**.
* Now: **303 tests, 303 pass**. All 201 baseline test names are still present (0 removed or renamed); **102 new**.
* Full list: [test-inventory.txt](test-inventory.txt).

| New / changed test file | Tests | Covers |
|---|---|---|
| `forms/forms.test.tsx` | 18 | date/time/instant separation, number parsing, required/optional names, disabled/loading, counter, controlled sync, bounds, selection roles, no silent default, search clear/submit, select unknown value/close/loading |
| `feedback/feedback.test.tsx` | 23 | modal dismissal rules, confirmation only on press, in-flight lock, awaiting ≠ confirmed, no confirm after unknown outcome, retry-safe rule, acknowledgement, cancel, never-success states, banners, overlay, toast timing / announcement / non-confirmed message, provider guard |
| `display/display.test.tsx` | 6 | spoken metric, Not provided, decorative initials, progress clamp, state words, expandable state, light/dark tokens |
| `collections/collections.test.tsx` | 11 | exactly-one first-load state, stable rows, load-more lock, end, stale/refresh/more errors, guarded end-reached, row target, filters, sort |
| `variants.test.tsx` | 7 | badge long-label regression, optional content, disabled options, error hints, banner actions, pattern optional fields |
| `patterns/hospital/HospitalPatterns.test.tsx` | 7 | unknown values, priority ≠ immediate, verified only for APPROVED, server counts not derived, slot select ≠ book |
| `services/api/lifecycle-values.test.ts` | 11 | every enum list equals a published OpenAPI enum; labels in both languages |
| `services/pagination/cursor-pagination.test.ts` | 11 | limit clamp, page invariants, dedupe, verbatim cursor, duplicate load-more, stale query discard, contract error, no auto-retry, retry, load-more error, refresh keep/replace, abort |
| `dev-showcase/ComponentShowcaseSections.test.tsx` | 7 | sq/en sections, list paging/filter/failure, success only after confirmation, unknown outcome, destructive failure, slot |
| `security/home-screen-unconfigured.test.tsx` | 1 → 2 | fail-closed message from resources in Albanian **and** English; no login, no client |
| `security/security-invariants.test.ts` | (same count) | fixture allow-list now names both dev-showcase files exactly |

## Coverage (`collectCoverageFrom` unchanged)

| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Before (P16.01.01) | 94.32 % | 90.39 % | 92.68 % | 95.00 % |
| After (P16.02) | 94.46 % | 89.68 % | 91.34 % | 96.10 % |

Branches and functions are slightly lower: the new showcase file
(`ComponentShowcaseSections.tsx`, 67 % functions: inert demo handlers) and
optional-prop branches in display/collections are counted. All new service
modules are at 100 % (`lifecycle-values`, `cursor-pagination`) or ≥ 88 %
branches (`use-cursor-pagination`).

## Release bundle isolation

Searched every `.js` / `.hbc` / `.html` file of all three exports for:
`DesignSystemShowcase`, `ComponentShowcaseSections`, `component-fixtures`,
`SYNTHETIC_ROOM_REQUESTS`, `Arta Sintetike`, `syn-cursor`,
`identity-fixtures`, `5e000000-`, `@testing-library`, `jest-expo`,
`supabase.invalid` → **0 hits on android, ios and web**. The static
`dev/design-system.html` contains no showcase markup.

Limitation: the `showcase.*` translation **strings** (labels such as
"Synthetic patient 001") are part of the shipped sq/en resources, as in
P16.01. They are labels only; no fixture records, component code or IDs ship.

## Showcase verification

Dev web server (`expo start --web`, no Supabase variables set), Chromium via
Playwright, 390×844 and 320×844 at device scale 2: 15 real screenshots in
[screenshots/](screenshots/), 0 page or console errors. Two defects found
and fixed by this run (StatusBadge ellipse, web double focus outline).
Not captured on Android/iOS devices or simulators.

## Isolation

* All changed files are inside `mobile/`; nothing staged; no commit.
* `package.json` / `package-lock.json` unchanged (no dependency or override change).
* `backend/`, `qa/independent/`, migrations, root config, `AGENTS.md` untouched.
* VERITRACE working tree clean. Secret-pattern scan of changed files: no hits.
