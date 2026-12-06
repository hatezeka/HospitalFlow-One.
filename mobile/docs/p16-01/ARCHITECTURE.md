# Mobile architecture specification (P16.01)

## 1. Baseline

| Item | Value |
|---|---|
| Repository | `hatezeka/HospitalFlow-One.` |
| Starting commit | `974448236df38211f291b32618c1d18f4d2878e2` (published P07 checkpoint, `feature/hospitalflow-one-architecture`) |
| Working branch | `feature/hospitalflow-one-frontend`, created **locally** from that commit (the branch did not exist on the remote) |
| Expo SDK / RN / React | `expo ~58.0.23`, `react-native 0.88.1`, `react 19.3.0` — unchanged |
| TypeScript | `~6.0.3`, `strict: true` — unchanged |
| Router | Expo Router `~58.0.30` with typed routes — unchanged |

No framework upgrade was performed. All new runtime code uses packages that
were already dependencies.

## 2. Layering

```text
src/app/                 Expo Router routes (thin: compose features, no logic)
  _layout.tsx            Existing root (tabs). P16.01 adds a dev-only Slot branch for /dev.
  dev/                   Development-only route group (showcase). Not in release bundles.
src/app-shell/           AppProviders: theme + localization + error boundary
src/design-system/
  tokens/                palette (only literal colours) → semantic roles → scales, contrast
  theme/                 createTheme, preference resolution, AppThemeProvider
  components/            Foundational components + usePressGuard
src/localization/        locales, resources (sq base, en), translator, Intl formatting, provider
src/preferences/         Allow-listed, non-sensitive preference store (+ device/web adapters)
src/access/              Permission-code snapshot, requirement evaluation, presentation snapshot
src/services/
  api/                   Transcribed contract types, error-code snapshot, error presentation
  identity/              IdentityGateway interface + loadAccessSnapshot
  operations/            Client-side operation status (pending ≠ completed)
src/features/
  feature-registry.ts    Extension points for 15 future modules (no screens)
  dev-showcase/          Showcase implementation (synthetic)
src/fixtures/synthetic/  Clearly labelled synthetic identity fixtures
src/config/              Build flags (showcase gate)
src/errors/              AppErrorBoundary
src/test-utils/          renderWithProviders, style helpers
scripts/sync-contract-snapshots.mjs   Copies published backend contracts into typed snapshots
```

Dependency direction: `app → features → (design-system, localization, access, services) → tokens`.
`design-system` never imports `services` or `access`; `access` never imports UI.
Pure modules (tokens, translator, permissions, errors, operation status,
preference store) have no React dependency and are tested directly.

## 3. Routing and navigation extension points

* The existing P07 root is a tab navigator that only registers `index` and
  `explore`. Routes outside those tabs are unreachable on web and native.
  P16.01 adds a dev-only branch in `src/app/_layout.tsx` that renders a plain
  `Slot` for `/dev/*` paths. With `__DEV__ === false` the branch is constant-false.
* `master` already replaced the root with a `Stack` with protected groups
  (laptop work). The P16.01 `_layout.tsx` change becomes unnecessary once that root is adopted
  (see RECONCILIATION_PLAN.md).
* P16.03 owns the final role-based navigation. It should consume
  `FEATURE_REGISTRY` + `canPresent()` to decide which entry points to show and
  mount `AppProviders` at the root.

## 4. Feature module boundaries

`src/features/feature-registry.ts` declares Patient, Nurse, Doctor,
Appointments, Cleaning, Ambulance, Emergency Dispatch, Emergency Team, Internal
Transport, Equipment and Maintenance, Laboratory, Radiology, Pharmacy,
Nutrition and Notifications. Each has an explicit audience
(`patient-self-service` or `professional`), the P16 package that will
implement it, and a **provisional** entry requirement built only from
published permission codes. No placeholder screens were created.

A future module lives in `src/features/<module>/` with its own screens,
hooks and gateway adapters, and only imports the shared layers above.

## 5. Dependency decisions

| Package | Type | Version | Why |
|---|---|---|---|
| `jest-expo` | dev | `~58.0.14` | Expo SDK 58 test preset (version from `expo/bundledNativeModules.json`) |
| `jest` | dev | `^30.5.2` | Required peer of jest-expo 58 (`^29 \|\| ^30`) |
| `@react-native/jest-preset` | dev | `^0.88.1` | Required peer of jest-expo 58, matches RN 0.88.1 |
| `@testing-library/react-native` | dev | `^14.1.1` | Behavioural component tests (async API) |
| `test-renderer` | dev | `^1.3.2` | Required peer of RNTL 14 |
| `@types/jest` | dev | `^30.0.0` | Jest globals under TS 6 strict |
| `@types/node` | dev | `^22.0.0` | Node APIs used by contract-parity tests; matches the Node 22 runtime |
| `eslint` | dev | `^9.39.0` | `expo lint`; ESLint 10 is not accepted by `eslint-plugin-react`/`eslint-plugin-import` peers |
| `eslint-config-expo` | dev | `~58.0.4` | SDK-matched config (bundledNativeModules) |

**No new runtime dependency.** Localization uses `Intl` (no i18n library),
icons use the existing `expo-symbols`, preferences use the existing
`expo-sqlite/localStorage` (native) or `window.localStorage` (web). No UI kit
was introduced.

Configuration files added: `eslint.config.js`, `jest.setup.tsx`,
`css.d.ts` and `metro.config.js` (copies of the files already on `master`,
needed for type checking and web bundling; P16.01.01 removed the UTF-8 BOM from
`css.d.ts` for the zero-warning lint, so it is now content-identical but not
byte-identical).
`tsconfig.json` gained `"types": ["jest", "node"]` because TS 6 no longer
includes ambient `@types` automatically.

## 6. Error handling model

* `AppErrorBoundary` contains render failures and never displays the error text.
* Backend errors are converted with `toPresentableError()` into a category +
  translation key; server `message` text is not shown.
* `TRANSACTION_OUTCOME_UNKNOWN` is never auto-retryable.
* Operation status (`services/operations`) distinguishes submitting,
  awaiting confirmation, queued offline, confirmed, failed, conflict and
  outcome unknown. Only `confirmed` counts as completed.
