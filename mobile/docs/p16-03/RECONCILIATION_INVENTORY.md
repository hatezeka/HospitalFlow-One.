# Reconciliation inventory (MOB-NAV-02)

Scope: selective reuse of **mobile** files only, as authorized for P16.03.
No branch was merged, checked out, rebased or modified. Sources were read
with `git show origin/master:<path>` at master `97a362a`. Branches
`architecture`, `rbac-laptop` and `independent-qa` were read only for the
contract hash comparison.

## Read from master and adapted (no file copied verbatim)

| Master file (blob) | What was reused | Where | Adaptation |
|---|---|---|---|
| `mobile/src/app/_layout.tsx` (`309b33b`) | `Stack.Protected` guarding by session, splash handling, `AnimatedSplashOverlay` placement | `src/app/_layout.tsx` | one guard per session **state** instead of a boolean; P16.01 providers; toast and session providers; deep-link resume |
| `mobile/src/providers/sesioni.tsx` (`b4550fc`) | 60-minute inactivity sign-out, `AppState` activity tracking, `onAuthStateChange` subscription | `src/session/session-controller.ts`, `SessionProvider.tsx`, `activity-store.ts` | activity timestamp in secure storage (not `localStorage`); no role read from `user_roles`; identity from the API |
| `mobile/src/app/hyrja.tsx` (`5d3396e`) + `mobile/src/components/auth/LoginScreen.tsx` (`8ca7bb2`) | e-mail + password sign-in flow, in-flight lock | `src/navigation/screens/SignInScreen.tsx`, `src/session/supabase-auth-gateway.ts` | P16.02 form components; neutral status-based errors (master showed `error.message`); **no** role picker, no sign-up (role comes from server permissions, not user choice) |
| `mobile/src/components/Logo.tsx` (`4b9db8f`) | hospital-building brand mark | `BrandMark` in `src/navigation/screens/shared.tsx` | rebuilt with design-system tokens and `View`s; no SVG dependency |
| `mobile/lib/supabase.ts` (`fe5f8ae`) | client options (auto refresh, persisted session) | `lib/supabase.ts` (existing file on this branch) | storage replaced by keystore-backed storage; legacy plaintext purge; AppState-bound auto refresh |

## Deliberately not reused

| Master file | Reason |
|---|---|
| `mobile/src/components/auth/rolet.ts` | user-chosen login role checked against `user_roles`: a role assumption, contradicts permission-based presentation |
| `mobile/src/features/kujdesi/api.ts` and other feature APIs | read/write legacy tables and RPCs directly; replaced by the typed API client |
| `mobile/src/i18n/*`, `mobile/src/tema/*` | superseded by P16.01 localization and theme |

## Files on this branch changed by P16.03

| Change | File | Reason |
|---|---|---|
| moved (`git mv`, then left unstaged) | `src/app/index.tsx` → `src/legacy/LegacyCleaningRequestsScreen.tsx` | legacy screen that writes `kerkesat_pastrimit` directly; no longer routed; header marks it LEGACY |
| moved | `src/app/explore.tsx` → `src/legacy/ExploreTemplateScreen.tsx` | Expo template screen; no longer routed |
| removed | `src/components/app-tabs.tsx`, `app-tabs.web.tsx` | unused template tabs referencing `/explore` |
| modified | `lib/supabase.ts` | secure storage, purge, AppState refresh, test reset |
| modified | `src/app/_layout.tsx`, `src/app/dev/_layout.tsx` | new root; dev layout no longer re-creates providers |
| modified | `src/localization/resources/{sq,en}.ts` | 67 new keys, identical key sets in both languages |
| modified | `src/security/home-screen-*.test.tsx` | import path of the moved legacy screen (assertions unchanged) |
| modified | `src/config/supabase-client.test.ts` | mock of the new storage module; purge and AppState tests |
| modified | `package.json`, `package-lock.json`, `app.json` | `expo-secure-store ~58.0.2` (SDK-matched) and its config plugin; `api:generate` / `api:check` scripts |
| modified | `eslint.config.js` | ignore generated `.expo/*` router types |
| new | `src/app/{sign-in,session,select-hospital,+not-found}.tsx`, `src/app/(app)/*` | routes |
| new | `src/session/*`, `src/navigation/*`, `src/config/api-config.ts`, `src/services/api/client/*`, `src/services/api/generated/*`, `src/services/identity/identity-api.ts`, `scripts/generate-api-client.mjs` | implementation |
| new | `src/test-utils/session-doubles.ts` (labelled mocks), `src/security/p16-03-invariants.test.ts` and other tests | evidence |

No other contributor's file outside `mobile/` was touched.
