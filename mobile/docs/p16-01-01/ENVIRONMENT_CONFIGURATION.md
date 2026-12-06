# P16.01.01 — Authentication environment configuration (MOB-STAB-06/07)

## Root cause

`lib/supabase.ts` (inherited from P07) validated `EXPO_PUBLIC_SUPABASE_URL` /
`EXPO_PUBLIC_SUPABASE_ANON_KEY` and created the client **at module
evaluation**. `app.json` uses `web.output: "static"`, so `expo export --platform
web` evaluates every route in Node. Without a `.env` the import threw
(`Mungon konfigurimi i Supabase ne skedarin .env`) and the export failed
(reproduced: exit 1). With configuration present, `createClient` would still
run in Node during the static render.

## Correction

| Piece | Behaviour |
|---|---|
| `src/config/supabase-config.ts` | Pure validator, never throws, never contacts Supabase. It returns `{ ok, config }` or a list of `{ variable, code }` issues. |
| `lib/supabase.ts` | `readSupabaseConfig()` reads the two `EXPO_PUBLIC_*` values (static member access, so Expo inlines them). `getSupabase()` creates the client **on first use**, once, from a valid configuration only. Otherwise it throws `SupabaseConfigError`. The client options are unchanged: localStorage persistence, auto-refresh, `detectSessionInUrl: false`. |
| `src/app/index.tsx` | Resolves the configuration once, purely, at module level. If invalid, it renders a fail-closed screen ("Identifikimi nuk është i disponueshëm"): no sign-in form, no client, no data access. Variable names and issue codes are shown in development builds only. |
| `LoginScreen.tsx`, `NewRequestScreen.tsx` | Call `getSupabase()` inside their existing `try` blocks. |

Validation rules, where *release* means `__DEV__ === false`:

| Issue code | Rule |
|---|---|
| `missing` | Empty, blank or absent value. |
| `malformed` | URL does not parse. Key shorter than 20 characters or containing whitespace. |
| `insecure-protocol` | Anything but `https:`. `http:` is allowed only for `localhost`/`127.0.0.1`/`[::1]` in development builds. |
| `unexpected-url-components` | URL with credentials, query string or fragment. |
| `placeholder` | Keys such as `placeholder`, `changeme` or `your-anon-key` in every build. In release builds, also loopback hosts and reserved names (`*.invalid`, `*.example`, `*.test`, `*.localhost`, `example.com/net/org`). |
| `privileged-key` | `sb_secret_…` keys or JWTs whose `role` is `service_role`, refused in **every** build. These keys bypass row-level security and must never be in a client bundle. |

Security properties:

* **No fallback.** There is no default URL, no default key, no synthetic
  authentication mode and no mock client in application code.
* **Fail closed.** If configuration is missing or invalid, no client exists, so
  no session can be created or restored and no request is sent.
* **Value-free errors.** Issue text and `SupabaseConfigError.message` contain
  only variable names and codes. This is tested with secret-like inputs.
* **Authority stays with the backend.** Valid configuration only enables Supabase
  Auth sign-in. Authorization remains with the API and RLS.

## Safe build configurations (verified)

| Command | Configuration | Result |
|---|---|---|
| `npx expo export --platform web` | none (no `.env`, no `EXPO_PUBLIC_*`) | exit 0. `index.html` shows the fail-closed screen and no sign-in form. |
| `EXPO_PUBLIC_SUPABASE_URL=https://synthetic-project.supabase.co EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_synthetic0000000000000000 npx expo export --platform web` (scratch output only) | synthetic, non-working values on the command line | exit 0. `index.html` shows the session check. No request is made at build time. |
| `npx expo start --web` | none | `/` fails closed; `/dev/design-system` works; 0 console errors. |

Real configuration belongs in an uncommitted `.env` or in the CI secret store
of the build pipeline. Only the public anon/publishable key may ever be used.
