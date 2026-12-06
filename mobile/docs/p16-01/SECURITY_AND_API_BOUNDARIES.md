# Security and API integration boundaries (P16.01)

## What P16.01 does not do

* No calls to the backend, Supabase or any hospital environment.
* No credentials requested, stored or committed. No `.env` was created.
* No authentication or authorization logic. **UI visibility is not authorization;**
  the NestJS API + PostgreSQL RLS remain the security boundary.
* No direct database access was added; no IAM tables are read from the client.

## Authoritative contracts used (P07 checkpoint `9744482`)

| Contract | Use in mobile |
|---|---|
| `backend/src/modules/authorization/permission-codes.generated.ts` | Copied by `scripts/sync-contract-snapshots.mjs` into `src/access/permission-codes.generated.ts` (340 codes, source SHA-256 recorded). `contracts:check` fails on drift. |
| `docs/architecture/openapi.json` (OpenAPI 3.1.2, 66 paths / 76 operations) | Error-code enum (46 codes) copied into `src/services/api/error-codes.generated.ts` (SHA-256 `ad2f634c…80e4`). Response shapes of `/auth/me`, `/identity/profile`, `/identity/hospitals`, `/hospitals/context`, `/hospitals/permissions` transcribed in `services/api/contracts.ts`. |
| `docs/architecture/hospital-transaction-context.md` | `X-Hospital-Id` header; context is per request; switching hospitals invalidates permissions. |
| `docs/architecture/identity-authorization.md` | 23 IAM roles exist, but **no published operation returns role codes**. The mobile app therefore models effective **permissions**, not roles. |

## Presentation model

* `parseEffectivePermissions(hospitalId, body)` keeps known catalog codes and
  isolates unknown ones. Unknown codes are **never** granted.
* `satisfies(permissions, { all, any })` mirrors OpenAPI `x-authorization`
  semantics and is deny-by-default (empty requirement → false).
* `canPresent(snapshot, requirement)` additionally requires a resolved
  identity, a selected hospital that is one of the caller's memberships, and
  permissions loaded **for that same hospital**.
* Multiple roles are supported naturally: effective permissions are the union
  the backend computes; every module whose requirement is met is presentable.
* Administrative permissions never imply clinical ones: requirements list
  explicit codes and roles are never consulted (tested with an admin fixture).
* Patient self-service vs professional is an explicit `audience` on each
  feature. `.self` codes mean *own data*, not *patient*
  (e.g. `appointment.schedule.manage.self`).
* With several memberships, no hospital is selected silently.

## Replaceable boundaries

`IdentityGateway` (`services/identity/identity-gateway.ts`) has two intended
implementations:

| Implementation | Status |
|---|---|
| `createSyntheticIdentityGateway` (fixtures) | Implemented; showcase and tests only; `kind: 'synthetic-fixture'` |
| HTTP adapter for the four identity/context operations | **Deferred to P16.10** (Bearer = verified Supabase access token, `X-Hospital-Id`, `X-Request-Id`) |

## Local storage

Only two keys can ever be written: `hf1.pref.theme` and `hf1.pref.locale`
(allow-list enforced at runtime, values validated on read and write).
Verified in the running web showcase: storage contained exactly these two keys.

## Development showcase isolation

* Route group `src/app/dev/` redirects to `/` unless `__DEV__`.
* The showcase and fixtures are `require`d only under `__DEV__`; Metro folds the
  constant, so release bundles exclude them. Verified by searching the exported
  Android and iOS Hermes bundles: 0 occurrences of fixture names, the unknown
  demo code and the showcase test id; 0 occurrences of Jest.
* Fixture ids use the recognisable prefix `5e000000-…`; names are marked "(sintetik)".

## Legacy direct Supabase business-data access (existing code)

See [RECONCILIATION_PLAN.md](RECONCILIATION_PLAN.md#3-legacy-supabase-business-data-access).
None of it was modified or extended by P16.01.
