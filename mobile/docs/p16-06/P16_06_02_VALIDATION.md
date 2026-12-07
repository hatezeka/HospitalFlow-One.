# P16.06.02 — Environment recovery and official validation

Recorded on 2026-12-07 on `feature/hospitalflow-one-frontend`, starting from the published checkpoint `e94b0b9c1cf2b109152613f7a57d715b0c94bf4b`. The P16.06 implementation was not reimplemented. Every result below comes from a command that was actually run; its exit code is shown.

## 1. Root cause of the earlier blocker

The PENDING items in P16.06 and P16.06.01 came from the **cloud workspace**. In that workspace npm traffic was not allowed: `registry.npmjs.org` did not resolve, `npm ping` failed, and the proxy refused the CONNECT tunnel with 403. That is a sandbox network policy, not a defect in the project.

P16.06.02 ran the gate on the maintainer's **local Windows 11 workstation** instead. That is option A of the package, with network access that is already authorized:

| Check | Exit | Result |
|---|---|---|
| `npm ping --registry https://registry.npmjs.org/` | 0 | PONG 836 ms |
| `npm config get proxy` / `https-proxy` | 0 | `null` / `null`: no proxy, no mirror |
| `node -v` / `npm -v` | 0 | v24.22.1 / 11.19.1 |
| `npx expo --version` | 0 | 58.1.19 |

No TLS verification was disabled, no proxy or mirror was used, and the lockfile was not modified.

### A second, local cause: CRLF checkout on Windows

On the workstation's own working tree, `npm run contracts:check` failed (exit 2) with `SHA-256 mismatch for contracts/source/docs/architecture/openapi.json`.

- Cause: Git for Windows sets `core.autocrlf=true` system-wide, so the pinned contract files are checked out with CRLF line endings.
- The committed blob is intact: `git show HEAD:mobile/contracts/source/docs/architecture/openapi.json | sha256sum` gives `6fdc76ba…8805`, which is the pinned value.
- The same happens to `*.generated.ts`, which `contracts:check` and `api:check` compare byte for byte with LF output.

Correction (portable, no global Git change): `mobile/.gitattributes`

- `contracts/source/** -text`: the pinned inputs stay byte-exact.
- `*.generated.ts text eol=lf`: generated files are always LF.

After the six affected files were refreshed, `contracts:check` and `api:check` exit 0 on the Windows working tree as well.

The official gate itself was run in an **isolated clone** (`git clone -c core.autocrlf=false --branch feature/hospitalflow-one-frontend`). It gave exactly the published bytes; the lockfile SHA-256 was `656bb5c8…9839c`, as recorded in P16.06.

## 2. Supported configuration mechanisms (cloud workspace)

These are relevant if the gate has to run in the cloud workspace again. Which domains are allowed is controlled by the **network access setting of the cloud environment**, which only the account owner can change in the Claude interface. The agent cannot change it.

Minimum domains for this project:

| Domain | Needed for |
|---|---|
| `registry.npmjs.org` | `npm ci`, `npm audit`. All 1 306 `resolved` URLs in `package-lock.json` point to this host; `npm ci` installs 1 254 of them on Windows, and the rest are optional packages for other platforms |
| `api.expo.dev` | online `npx expo install --check` only (`@expo/cli` `getExpoApiBaseUrl`). The established gate uses `EXPO_OFFLINE=1`, so this host is optional |
| `github.com`, `codeload.github.com` | only if the clone itself is made from inside the environment |

No other host is needed. Unrestricted internet access is not required. Metro, the exports and Jest run offline once `node_modules` exists.

## 3. GitHub Actions feasibility

| Check | Result |
|---|---|
| Actions on the repository (`gh api …/actions/permissions`) | enabled, `allowed_actions: all` |
| Workflow files on this branch / in the repository | none |

No existing workflow could be triggered. A dedicated workflow was **prepared for review only** in `PROPOSED_CI_WORKFLOW.md`. Nothing was written to `.github/workflows/`, and no setting was changed.

## 4. Official gate (final code, isolated clone)

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm ci` | 0 | 1 254 packages; `package.json` and `package-lock.json` unchanged |
| 2 | `EXPO_OFFLINE=1 npx expo install --check` (established command) | 0 | dependencies up to date |
| 2a | `npx expo install --check` (online, informational) | 1 | three newer patch releases are published: `expo-status-bar` 58.0.5, `expo-symbols` 58.0.5, `expo-web-browser` 58.1.0. Not applied: that would change the lockfile and needs approval |
| 3 | `npx expo config --type public` | 0 | resolves |
| 4 | `npm ls --all` | 0 | no missing or invalid package |
| 5 | `npm run contracts:check` | 0 | source `ea0aa30c`; 340 permission codes; 46 error codes |
| 6 | `npm run api:check` | 0 | 313 operations, SHA-256 `6fdc76ba…8805` |
| 7 | regenerate client and snapshots, then `git diff -- src` | 0 | 0 generated files changed (deterministic) |
| 8 | `npm run typecheck` | 0 | 0 errors |
| 9 | `npm run lint:full`, `npm run lint:p16`, `npx expo lint` | 0 / 0 / 0 | 0 errors, 0 warnings |
| 10 | `npx jest --ci --coverage --json` | 0 | **50 suites, 840 tests, 840 passed** |
| 11 | coverage | — | statements 82.09 %, branches 77.15 %, functions 76.67 %, lines 84.08 % |
| 12 | `npm audit --json` | 0 | 0 vulnerabilities (1 306 dependencies) |
| 13 | `npm audit --omit=dev --json` | 0 | 0 vulnerabilities |
| 14 | `npx expo export --platform android` | 0 | 6.8 MB |
| 15 | `npx expo export --platform ios` | 0 | 5.6 MB |
| 16 | `npx expo export --platform web` | 0 | 6.5 MB |
| 17 | release bundle isolation (section 6) | 0 | 0 forbidden values |
| 18 | browser verification (section 7) | 0 | **41 PASS, 0 FAIL, 1 NOT TESTED** |
| 19 | `git diff --check` | 0 | clean |

The same `npm run validate` also passed on the Windows working tree: 840 / 840, exit 0, while the browser run was loading the machine.

Exports used the synthetic, non-working configuration from P16.01.01: `https://synthetic-project.supabase.co`, `sb_publishable_synthetic0000000000000000`, `https://api.hf1.synthetic`.

## 5. Test inventory

Before is the published checkpoint `e94b0b9` (first real Jest run); after is the final code.

| | Tests | Passed | Failed |
|---|---|---|---|
| `e94b0b9` | 832 | 824 | 8 |
| final | 840 | 840 | 0 |

- **Regressions (pass → fail): 0.**
- Renamed (3), all in `ops-ui.test.tsx`: the three launch-time deep-link cases of scenario M became "a patient navigating to … is denied". The `/cleaning/checklists` launch case is kept as its own test.
- Added (11):
  - `ops-ui.test.tsx`: 7 (3 in-app denial cases, 1 launch case, 3 "query-string launch link is not resumed");
  - `forms.test.tsx`: 1 (F-WEB-01);
  - `localization.test.tsx`: 3 (F-WEB-02, F-WEB-03, native control).
- P16.05 baseline: 729 tests. Every earlier test identity is preserved.

## 6. Release bundle isolation

Every file of the three exports (Hermes `.hbc` read as text) was searched for 36 patterns. They cover:

- mock modules and factories (`ops-backend`, `createOpsBackend`, `OPS_CODES`, `nursing-backend`, `patient-backend`, `session-doubles`, `test-utils`, …);
- synthetic identities (`5e000000-0000-4000-8000`, `Synthetic General Hospital`, `Dr. Synthetic`, `NUR-0001`, …);
- test libraries;
- `kerkesat_pastrimit`;
- secret shapes.

Result: **0 forbidden values**, and 0 key bodies (`sb_secret_` followed by a key, or a JWT). The only matches are:

- the three synthetic `EXPO_PUBLIC_*` values given at build time (inlined by design);
- the configuration validator's own literals, which **reject** `sb_secret_` keys and `service_role`;
- Hermes string-table adjacency (for example `…patient-self-service_role…`).

These are the same categories as in P16.05.

## 7. Browser verification (actual Chrome, synthetic backend)

**Setup**
- Tools, outside the repository: `playwright-core` 1.65.2 and `esbuild` 0.28.2, from the official npm registry, driving the installed Google Chrome. No browser was downloaded.
- App: the real web release export, served on loopback.
- Backend: the repository's labelled synthetic `src/test-utils/ops-backend.ts`. One shared instance served every actor, so each lifecycle crossed actors. Supabase Auth and the five identity operations were answered synthetically, and any other host failed the run.
- Viewports 390 × 844 and 320 × 844, scale 2; device zone Europe/Tirane, plus an Asia/Tokyo leak check. The hospital zone is Europe/Berlin.

**Result:** `web-verification-results.json` has **41 PASS, 0 FAIL, 1 NOT TESTED**, with 81 screenshots in `screenshots/`.

| Area | Checks |
|---|---|
| Appointment lifecycle | W01–W10: book (non-guaranteed availability, one POST, no patient id), REQUESTED booking, my appointments, atomic reschedule (one POST), reception confirm and check-in (no-show not offered early), doctor start and complete, history, calendar with zone and revision |
| Cleaning lifecycle | W11–W16: own request for the current encounter, supervisor auto-department without a worker record, assignment, worker accept / start / checklist / submit (no self-approval), independent inspection and closure, patient sees completion, priority needs all three codes |
| Authorization | W17 (denied, 0 protected requests), W18 (query-string launch link not resumed), W39–W41 |
| Regression | W19 Patient and W20 Nursing workspaces open. **W21 Doctor (P16.05): NOT TESTED in the browser** (the synthetic doctor has only P16.06 codes); the P16.05 doctor Jest scenarios pass in the real run |
| Time zone | W02, W22: the device zone never replaces the hospital zone |
| Layout, language, theme | W23–W30: sq/en × light/dark × 390/320 px, 7 screens each, no horizontal overflow. W31 language, W32 theme, W33 `<html lang>`, W34 touch targets ≥ 44 × 44 px (0 violations) |
| Request discipline | W35–W38: Bearer, `X-Hospital-Id`, `X-Request-Id` on every call; `Idempotency-Key` on all 17 writes and on no read |

## 8. Defects found and corrected

| ID | Found by | Defect | Correction | Proof |
|---|---|---|---|---|
| ENV-01 | first `contracts:check` on Windows | CRLF checkout breaks the SHA-256 pins and generated-file comparison | `mobile/.gitattributes` | checks exit 0 on the Windows tree |
| T-01 | first real Jest run | scenarios M, I and K opened `?perspective=` screens as **launch** deep links. By the documented design (`route-targets.ts`, `isResumablePath`), query strings are never resumed, so the tests could not reach the screens (6 failures). | The tests now open those screens by in-app navigation once the session is ready (the established F-02 pattern), and **new** tests assert that a query-string launch link is not resumed and starts no protected request. No product change; no assertion weakened. | `ops-ui.test.tsx` 16 / 16 |
| T-02 | first real Jest run, repeated under load | 2–3 older render tests (P16.02/P16.03) exceed Jest's default 5 s under coverage plus parallel load; alone they take 1–3 s | `"testTimeout": 20000` in the Jest configuration. A real hang still fails; no assertion changed. | `npm run validate` 840 / 840 under load, twice |
| F-WEB-01 | browser (Albanian screenshots) | `formatLocalDate` used `Intl` `sq-AL`. Engines without Albanian data fall back to English, so the booking note read "2026 M12 8, Tue". | Albanian text comes from CLDR 48 tables (the approach P16.05 already used for instants). The output equals full ICU output for every style. English keeps `Intl` (`en-GB`). | new test compares all 4 styles × 12 months with ICU and asserts that `Intl` is not used. Browser: "e martë, 8 dhjetor 2026" |
| F-WEB-02 | browser W33 | `<html lang>` was always `en` on web, so screen readers read Albanian with English rules | `LocalizationProvider` keeps `document.documentElement.lang` equal to the UI language (web only) | new test; W33 PASS |
| F-WEB-03 | code review of F-WEB-01 | the device language was read only through `Intl`, so an Albanian browser without Albanian `Intl` data started in English | on web, `navigator.languages` is consulted first; native behaviour is unchanged | new tests (web, fallback, native) |

All three new defect tests were run against the **old** code and failed there (3 failed, 34 passed). They pass on the corrected code.

## 9. What is still not claimed

- Real backend, PostgreSQL concurrency or transactions: the backend is the labelled synthetic mock.
- Physical devices, VoiceOver and TalkBack.
- `formatInstant` and `formatDateTime` (design-system timestamps) still use `Intl` for Albanian. They are not used by the P16.06 screens, which use `formatInstantInZone`; this is listed as a residual risk for later screens.
- Publication of the INT-01 source commit on GitHub (`SOURCE.json`: `PENDING_NETWORK`) was not checked again here.
