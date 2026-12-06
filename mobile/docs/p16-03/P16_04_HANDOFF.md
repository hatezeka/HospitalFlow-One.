# P16.03 → P16.04 handoff

P16.04 has **not** been started. It needs separate authorization; P16.03
must first be committed/pushed under its own authorization.

## What P16.04 can rely on

| Need | Use | Notes |
|---|---|---|
| Ready hospital context | `useSession()` (state `ready`), `useSessionController()` | hospital id, memberships, permissions, `contextKey`, `timezone` |
| API calls bound to the context | `useHospitalApi()(operationId, { …, validate })` | sends verified `X-Hospital-Id`, Bearer, request id; stale results discarded; writes after a switch become `outcomeUnknown` |
| Typed operations | `Operations`, `OPERATIONS`, `Schema_*` from `src/services/api/generated/openapi.generated.ts` | regenerate with `npm run api:generate`; CI fails on drift |
| Visibility | `canPresentOperation(permissions, op)`, `presentableOperations`, `PresentWhen` | presentation only; the server decides |
| Failure feedback | `useApiFailureToast()`, `failureFeedback()` | translated, with request reference; nothing for `aborted` |
| Revocation | handled centrally: `useHospitalApi` reports failures to the controller | screens need no own handling of `HOSPITAL_ACCESS_DENIED` / `PERMISSION_DENIED` / token codes |
| Routes | add screens under `src/app/(app)/…`; reuse `WorkspaceHeader` / `AuthorizedScreen` patterns | `(app)` is remounted on every context change |
| Patient workspace | `WORKSPACES` id `patient`, 11 `/patients/me*` operations | planned package P16.04 |

## Rules to keep

* Never read `kerkesat_pastrimit`, `service_requests`, `user_roles` or RPCs;
  the invariant test fails if a new production file does.
* Unknown permission codes stay denied; no role names; no code implies
  another.
* No automatic retry of mutations; always pass an `Idempotency-Key` where the
  contract requires it, and treat `outcomeUnknown` as "verify before
  repeating".
* Labels and messages in both `sq` and `en`; plural keys via `tp()`.
* Synthetic data only in tests; mocks labelled.

## Open items (blockers or decisions outside mobile)

1. **Hospital name** — not in any published operation; label is
   `Spitali <id fragment>` (backend contract change needed).
2. **Hospital time zone** — `hospitals.timezone` exists in the database but
   not in the HTTP contract; `HospitalTimezone` is `unavailable`. Screens
   that need hospital-local wall-clock time are blocked until it is
   published.
3. **Cleaning** — no published operation; listed as not available; legacy
   screens retained unrouted (`src/legacy/`). Decide deletion once a contract
   exists.
4. **Sign-up, password reset, MFA** — not in scope of P16.03; accounts are
   created by the hospital administrator.
5. **Supabase URL validator** — still accepts subdomains of reserved
   placeholder hosts (P16.01.01 gap, unchanged; the API URL validator
   rejects them).
6. **Real environment** — no validation against a real backend, a real
   Supabase project, or Android / iOS devices; web secure storage is
   `localStorage` (browser limitation).
7. `SignedOutReason` `userChanged` is declared but not emitted (account
   change reloads identity instead).
