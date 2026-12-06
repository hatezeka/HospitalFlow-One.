# Legacy Supabase dependencies (MOB-NAV-02/18)

P16.03 does **not** expand legacy access: no new table, view, RPC or role
read was added. Identity, memberships, context and permissions come only
from the published API. Enforced by `src/security/p16-03-invariants.test.ts`.

## Remaining uses on this branch (`mobile/`)

| File | Use | Routed / bundled? | Status |
|---|---|---|---|
| `src/legacy/LegacyCleaningRequestsScreen.tsx` (was `src/app/index.tsx`) | `.from('kerkesat_pastrimit')` select + realtime | **No** — not under `src/app`, not imported by any route; 0 hits in android / ios / web exports | retained unrouted for reference and its existing security tests; to be deleted or replaced when cleaning has a published contract |
| `src/components/NewRequestScreen.tsx` | `.from('kerkesat_pastrimit')` insert | **No** — imported only by the legacy screen | same |
| `src/components/auth/LoginScreen.tsx` | `auth.signInWithPassword` | **No** — imported only by the legacy screen | superseded by `SignInScreen` |

Uses of `user_roles`, `service_requests` and `.rpc(` in production code on
this branch: **none** (the strings appear only in comments that state the
prohibition, and in the invariant test).

Supabase importers are fixed to an exact list by the invariant test:
`lib/supabase.ts`, `src/session/runtime-services.ts`,
`src/session/supabase-auth-gateway.ts`, and the three legacy files above
(imports of the configuration validator are not counted).

## Legacy uses on master that were *not* brought over

| Master file | Legacy access |
|---|---|
| `mobile/src/features/kujdesi/api.ts`, `KujdesiApp.tsx` | `service_requests`, `task_escalations`, `task_status_history`, `doctor_responses`, `response_acknowledgments`, `user_roles` |
| `mobile/src/components/auth/rolet.ts` | role chosen at login, checked against `user_roles` |
| `mobile/src/app/index.tsx`, `NewRequestScreen.tsx` | `kerkesat_pastrimit` (same as this branch) |
| `mobile/scripts/m5-test-e2e.mjs` | test script against legacy tables |

Their published replacements are the `/nursing/*`, `/workflow/*`,
`/patients*` and `/encounters/*` operations (PERMISSION_PRESENTATION.md);
P16.04+ must use those, never the tables.

## Cleaning

There is no published operation for cleaning requests. The workspace home
lists "Cleaning — not available" under *Planned*. The legacy screen is not
reachable. This is a backend-contract gap, not a mobile decision.
