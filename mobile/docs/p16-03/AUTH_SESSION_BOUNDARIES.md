# Authentication and session boundaries (MOB-NAV-04/05/17/18)

## What authenticates and what authorizes

* **Supabase Auth** is only the identity provider: e-mail + password sign-in,
  token refresh, local sign-out. The client uses `auth.*` only — never
  `.from()`, `.rpc()`, `user_metadata` or `user_roles` for identity or
  permissions (`src/session/supabase-auth-gateway.ts`, enforced by
  `src/security/p16-03-invariants.test.ts`).
* **The backend API** is the only authority for profile, memberships,
  hospital context and effective permissions. The client presents; the
  server decides every operation.

## Configuration (fail-closed)

| Variable | Validator | Rejected |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | `src/config/supabase-config.ts` (P16.01.01, unchanged) | missing, placeholder, malformed, secret/service-role keys |
| `EXPO_PUBLIC_HF1_API_BASE_URL` | `src/config/api-config.ts` (new) | missing, malformed, non-HTTPS (HTTP only for loopback incl. `10.0.2.2` in development), credentials / query / fragment, reserved placeholder hosts (`example.com` and its subdomains, `.invalid`, `.test`, …) |

Any issue ⇒ no Supabase client and no API client are created; the gate
screen shows "configuration unavailable" with variable names and issue codes
only, never values. Known gap (unchanged from P16.01.01): the Supabase URL
validator does not reject *subdomains* of reserved hosts; the API validator
does.

## Session storage

| Platform | Storage | Notes |
|---|---|---|
| Android / iOS | `expo-secure-store` (Keystore / Keychain), `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, chunked (1800 chars × ≤ 32) | `src/session/secure-session-storage.ts`; legacy plaintext copies (`sb-*-auth-token` in the expo-sqlite `localStorage` polyfill) are purged at start-up |
| Web | `window.localStorage` (origin-scoped), guarded for static rendering | browsers have no keystore; documented limitation |

Tokens are **never** stored in the preference store (`hf1.preferences`),
never logged, never put in a URL. The preference store holds only language
and appearance (checked by the web run: "preferences hold no hospital or
identity"). Activity time is stored as `hf1.session.lastActivity` (a number).
`detectSessionInUrl: false`; requests use `credentials: 'omit'` and
`cache: 'no-store'`.

## Lifecycle states (`SessionController`)

```
configUnavailable
restoring ──► signedOut{reason: none|signedOut|expired|inactivity}
          └─► loadingIdentity ─► profileUnavailable{missing|disabled|conflict}
                              ├► identityError (retry / sign-out)
                              ├► noHospitalAccess{notice}
                              └► selectingHospital{notice} ─► loadingContext ─► ready{contextKey, timezone}
                                                                            └► contextError
```

* A restored session is never trusted on its own: identity, profile,
  memberships, context and permissions are re-read from the API.
* Hospital selection is **memory only**; after a reload the user chooses
  again unless exactly one membership exists (auto-selected).
* **Inactivity**: more than 60 minutes since the last recorded activity ⇒
  local sign-out with reason `inactivity`, checked at start-up, on foreground
  and periodically (behaviour preserved from master's `sesioni.tsx`, now
  stored in secure storage instead of `localStorage`).
* **Account change**: if the provider reports a different subject (e.g.
  another tab signed in), hospital state is dropped and identity is
  re-read from the API. (The `userChanged` reason is declared but not yet
  emitted.)
* **Auth failures** (`AUTH_TOKEN_*`, `AUTH_CREDENTIALS_*`,
  `AUTH_CONTEXT_MISSING`) ⇒ sign-out with reason `expired`.
* **Foreground**: auto-refresh starts/stops with `AppState` (native) and the
  provider revalidates memberships and context on return to `active`.

## Sign-in presentation

Sign-in errors are mapped by HTTP status only to neutral messages
("e-mail or password incorrect", "service unavailable"); provider messages
are never shown (web check "provider message not shown"). No sign-up, no
role picker, no password reset in this package (see handoff).

## Sign-out and clearing

`signOut()` (local scope) clears: provider session, activity timestamp,
in-memory identity, memberships, hospital, permissions, pending deep link;
aborts every in-flight request of the old generation; unmounts `(app)`.
A "signed out" toast confirms it. The web run checks that the stored session
is removed and that protected routes are unreachable afterwards.
