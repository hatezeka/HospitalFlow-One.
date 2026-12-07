# P16.07 preliminary stabilization — S-B and S-C evidence

Recorded on 2026-12-07 on the Windows workstation, on `feature/hospitalflow-one-frontend` with HEAD `77f09c1`. The S-A (W21) evidence is in `W21_DOCTOR_BROWSER_REGRESSION.md`.

## S-C — Expo patch compatibility

The official Expo tooling was run **before** any dependency was changed.

| Command | Exit | Result |
|---|---|---|
| `npx expo install --check` (online, Expo API) | 1 | SDK 58 expects `expo-status-bar` ~58.0.5, `expo-symbols` ~58.0.5 and `expo-web-browser` ~58.1.0. It also lists 10 other packages, including `expo` ~58.1.1; those are **not authorized** and were not touched |
| `expo/bundledNativeModules.json` of the installed `expo` 58.0.23 (the table used by the established `EXPO_OFFLINE=1` gate) | — | `expo-status-bar` ~58.0.4, `expo-symbols` ~58.0.4, `expo-web-browser` ~58.0.7 |
| `npm view <pkg>@<version> peerDependencies` | 0 | all three: `expo: *`, `react-native: *` (and `react`, `expo-font` where applicable) |

Decision:

| Package | Before | After | Reason |
|---|---|---|---|
| `expo-status-bar` | 58.0.4 (`~58.0.4`) | **58.0.5** (`~58.0.5`) | Satisfies both the online SDK manifest and the installed SDK's bundled table. The changelog lists one iOS SwiftPM build fix |
| `expo-symbols` | 58.0.4 (`~58.0.4`) | **58.0.5** (`~58.0.5`) | Satisfies both |
| `expo-web-browser` | 58.0.7 (`~58.0.7`) | **58.0.7, unchanged** | 58.1.0 is a minor release aligned with `expo` 58.1.x. The installed `expo` 58.0.23 bundles `~58.0.7`, so 58.1.0 would fail the established offline gate. Compatibility with the installed SDK is therefore not established; the existing dependency is kept, as the authorization requires |

Two side effects of `npx expo install` were **rejected** to keep the change minimal:

- **`app.json`**: `expo install` added `expo-status-bar` to `plugins`. Without props the plugin is a no-op (its `resolveProps` returns `undefined`), and it is not part of the patch. Reverted.
- **`package-lock.json`**: npm 11 removed 33 `"dev": true` flags from unrelated entries (metadata recomputation; no version changed). The committed lockfile was restored, and only the `version`, `resolved` and `integrity` of the two packages were applied from npm's own resolution, plus the two root ranges. Result: `package.json` 2 lines and `package-lock.json` 8 lines.

Verification after the change:

| Command | Exit | Result |
|---|---|---|
| `npm ci` | 0 | lockfile consistent; installed 58.0.5 / 58.0.5 / 58.0.7 |
| `npm ls --all` | 0 | no missing or invalid package |
| `EXPO_OFFLINE=1 npx expo install --check` | 0 | dependencies up to date |
| `npm run validate` | 0 | 50 suites, 846 / 846 (840 + 6 new S-B tests); coverage 82.14 / 77.22 / 76.69 / 84.11 |
| `npm audit --json` / `npm audit --omit=dev --json` | 0 / 0 | 0 vulnerabilities each |
| `npx expo export --platform android \| ios \| web` (synthetic `EXPO_PUBLIC_*`) | 0 / 0 / 0 | exports produced |

## S-B — `formatInstant` portability and localization

### Reproduction (Node 24.22.1, ICU 78.3, CLDR 48.0)

| Case | Output before the correction |
|---|---|
| Albanian with full ICU data, `medium` | `6 dhj 2026, 2:30 m.d.`: a 12-hour clock with "p.d./m.d.", which P16.05 deliberately avoided |
| Engine without Albanian data (simulated with an unsupported tag) | `Dec 6, 2026, 1:30 PM`: English, 12-hour |
| Invalid instant | **throws** `RangeError: Invalid time value` (a render crash) |
| Unknown zone (`Mars/Olympus`) | **throws** `RangeError: Invalid time zone specified` |

Callers: `Display.tsx` (timeline and timestamp), `HospitalPatterns.tsx` (decision, assignment, encounter registration).

### Correction (smallest justified change, no new architecture)

`formatInstant` in `src/design-system/components/forms/date-time-values.ts` now builds its text from:

- the zone's wall clock, through the established `wallClockIn` (which uses only `en-US` `formatToParts`, shipped by every engine);
- the month tables already in the file.

| Style | sq | en (identical to `en-GB` ICU) |
|---|---|---|
| `medium` | `6 dhj 2026, 14:30` | `6 Dec 2026, 14:30` |
| `short` | `6.12.26, 14:30` | `06/12/2026, 14:30` |

- An invalid instant or an unknown zone returns `''`. Another zone is never substituted, so hospital-zone authority is kept.
- With no zone, the device wall clock is used (unchanged meaning).
- Instants stay UTC or explicit-offset values; only presentation changed.

### Tests (`forms.test.tsx`, block "formatInstant portability (P16.07 stabilization S-B)", 6 tests)

- Albanian 24-hour output with the app month names, and never "p.d."/"m.d.".
- English equals full ICU `en-GB` for 4 instants × 5 zones × 2 styles.
- DST in Europe/Tirane: the spring gap (00:59Z → 01:59, 01:00Z → 03:00) and the autumn repeat (00:30Z and 01:30Z → 02:30). An explicit `+01:00` input equals its UTC form.
- Fail-closed on an invalid instant, an unknown zone, and an invalid instant in the device zone.
- `Intl` is called only with `en-US` (no Albanian locale data is needed).
- The device zone is used only when no zone is given.

**Mutation check:** run against the previous `formatInstant`, 4 of the 6 tests fail (Albanian 24-hour, Albanian DST, fail-closed, `Intl` independence). The 2 English and device-zone tests pass on both versions, as intended, because English output did not change. Every existing timestamp-rendering test passes: design-system, nursing and doctor suites, 340 / 340.

Residual: `format.ts › formatDateTime` (used only by the development showcase) still uses `Intl`. It is not used by product screens.

## Contract digest tooling (P16.07 preparation)

`scripts/emergency-contract-digest.mjs` generates `docs/p16-07/CONTRACT_DIGEST.md` from the verified pinned OpenAPI: 130 operations, with summaries, authorization, Idempotency-Key, parameters, query, body and response shapes, including enums and `const` discriminators. `--check` exits 0 (deterministic); ESLint 0.
