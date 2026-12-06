# Existing mobile work, legacy dependencies and proposed integration

Status: **proposal only.** Nothing from `master` or
`feature/hospitalflow-one-rbac-laptop` has been merged or cherry-picked, apart
from two byte-identical configuration files (section 4).

## 1. Branch topology (verified)

| Ref | SHA | Notes |
|---|---|---|
| `master` | `97a362a` | Merge of PR #1 (laptop work). **Not** an ancestor of the P07 checkpoint. |
| `feature/hospitalflow-one-rbac-laptop` | `ca19aa0` | Differs from `master` only in `Logo.tsx`, `LoginScreen.tsx`, `tema/tema.tsx`. |
| `feature/hospitalflow-one-architecture` | `9744482` | Published P07 checkpoint; its `mobile/` is the earlier M1–M3 app. |
| `feature/hospitalflow-one-independent-qa` | `a48d73f` | QA branch; not touched. |
| `feature/hospitalflow-one-frontend` | — | **Did not exist on the remote.** Created locally from `9744482`. |

`git diff master 9744482 -- mobile` shows 44 files and ~7,800 lines present only on `master`.

## 2. Existing functionality on `master` (read-only inventory)

| Area | Files | Reuse assessment |
|---|---|---|
| Session / auth | `providers/sesioni.tsx` (Supabase session, 60-min inactivity sign-out), `app/hyrja.tsx`, `components/auth/LoginScreen.tsx` | **Reuse.** Supabase Auth remains the approved identity provider; its access token becomes the Bearer token for the API. |
| Protected navigation | `app/_layout.tsx` (`Stack.Protected` by session) | **Reuse** as the P16.03 root; mount `AppProviders` inside it; `/dev` routes then work without the P16.01 Slot branch. |
| Theme | `tema/tema.tsx` (`TemaProvider`, 27 colour keys, light/dark, `localStorage hf_tema`), `tema/ButoniTemes.tsx` | **Replace** with the P16.01 token theme; map screens' `c.<key>` to semantic roles. No `system` mode, no contrast tests there. |
| i18n | `i18n/gjuha.tsx`, `teksti.ts` (1,369 lines), `tekstiM5.ts` (429 lines), `ZgjedhesiGjuhes.tsx` | **Migrate text** into P16.01 resources by feature namespace; keep the provider from P16.01 (typed completeness, fallback, plurals, Intl). `teksti.ts` contains ~13 languages (e.g. German, Turkish, French, Portuguese, Greek); P16.01 scope approves only `sq`/`en`, so additional languages need an explicit scope decision. `tekstiM5.ts` is `sq`/`en` only. |
| Role dashboards | `features/{admin,cleaner,doctor,nurse,patient,shared}/*Dashboard.tsx`, `features/shared/roles.ts` | **Rework.** `roles.ts` hardcodes 5 roles including `ADMIN`, which is not in the 23-role IAM catalog. Replace role checks with `canPresent()` over effective permissions. |
| Login role picker | `components/auth/rolet.ts` | **Remove the role check** (client-side, from `user_roles`); keep the UX idea only if backed by the API. |
| Nurse–doctor coordination (M5) | `features/kujdesi/*` | **Keep the UI flows; replace the data layer** with the P07 nursing/workflow API (P16.05). |
| Components | `components/Ikona.tsx`, `Logo.tsx`, `features/kujdesi/ui.tsx` | `Ikona` overlaps with P16.01 `Icon` (same `expo-symbols` approach). Merge icon names. `Logo` is reusable as is. |
| Build config | `metro.config.js`, `css.d.ts` | Already adopted (identical copies). |

## 3. Legacy Supabase business-data access

Direct table/RPC access on `master` that bypasses the NestJS API:

| Location | Access | P07 API replacement (to be verified in P16.05/P16.10) |
|---|---|---|
| `app/index.tsx`, `components/NewRequestScreen.tsx` (also in P07 tree) | `.from('kerkesat_pastrimit')` read/insert | Cleaning/workflow request operations (`/api/v1/hospitals/workflow/requests`, cleaning module when published) |
| `features/kujdesi/api.ts` | `.from('user_roles')` | **None needed** — use `GET /hospitals/permissions` |
| `features/kujdesi/api.ts` | `.from('service_requests' / 'task_status_history' / 'task_escalations' / 'doctor_responses' / 'response_acknowledgments')` | `workflow/*` and `nursing/*` operations (requests, tasks, escalations, reviews, responses/acknowledge) |
| `features/kujdesi/api.ts` | `.rpc('krijo_kerkese', 'prano_kerkesen', 'fillo_kerkesen', 'perfundo_kerkesen', 'eskalo_te_mjeku', 'mjeku_pranon_eskalimin', 'mjeku_pergjigjet', 'infermieri_konfirmon', 'emrat_e_stafit', 'mjeket_e_disponueshem')` | Workflow/nursing mutations with `Idempotency-Key` and expected-version handling |

These must not be extended. Each consumer migrates when its P16 package
integrates the generated API client (P16.10 provides the shared HTTP client).

## 4. Files P16.01 changed outside new directories

| File | Change | Reconciliation |
|---|---|---|
| `mobile/package.json`, `package-lock.json` | dev dependencies + scripts + jest config | Re-apply on top of `master` (master's `package.json` deps are identical to P07). |
| `mobile/tsconfig.json` | `"types": ["jest","node"]` | Trivial merge. |
| `mobile/src/app/_layout.tsx` | dev-only `Slot` branch for `/dev` | **Drop** when adopting master's `Stack` root. |
| `mobile/css.d.ts`, `mobile/metro.config.js` | added, byte-identical to `master` | No conflict. |

## 5. Proposed order (requires separate authorization)

1. Create/confirm the remote `feature/hospitalflow-one-frontend` from `9744482` and push P16.01.
2. P16.02 builds the full component set on these tokens.
3. P16.03: bring in master's root `Stack`, session provider, login and `Logo`
   (file-level, reviewed), mount `AppProviders`, implement permission-driven
   navigation; delete `features/shared/roles.ts` usage.
4. Migrate `teksti*.ts` into feature-namespaced resources as each screen is ported.
5. P16.05/P16.10: replace `features/kujdesi/api.ts` with API adapters.

## 6. Parallel-development rules

* Mobile work stays in `mobile/`. Do not edit `backend/`, `qa/independent/`,
  migrations, root config, or other contributors' branches.
* Backend contracts enter only through `npm run contracts:sync` and reviewed
  diffs of the generated snapshot files.
* This workspace must not diverge into a second product: screens from `master`
  are ported, not rewritten in parallel.
