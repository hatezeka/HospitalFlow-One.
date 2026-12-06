# Navigation architecture (MOB-NAV-01/03/12/13/16)

## Root providers (`src/app/_layout.tsx`)

Initialization order, outermost first:

1. `AppProviders` (P16.01): theme → localization → error boundary. Reads
   only device preferences (language, appearance), never identity data.
2. `ToastProvider` (P16.02): global transient feedback. Needs translations.
3. `SessionProvider` (P16.03): owns the single `SessionController`, starts
   it on mount, revalidates on foreground, and feeds the P16.01
   `AccessProvider` with a presentation snapshot derived from the session.
4. `ConfigIssuesContext`: variable names + issue codes (never values) when
   configuration is invalid.
5. `RootNavigator`: one `Stack.Protected` guard per session state.

Services are created once (`createRuntimeServices()`). With invalid auth or
API configuration no client exists and the controller stays in
`configUnavailable` (fail-closed, MOB-NAV-04).

## Route groups and guards

| Session status | Route group | Route |
|---|---|---|
| `ready` | `(app)` | `/`, `/workspace/[area]`, `/account` |
| `signedOut` | `sign-in` | `/sign-in` |
| `selectingHospital` | `select-hospital` | `/select-hospital` |
| every other state (`configUnavailable`, `restoring`, `loadingIdentity`, `profileUnavailable`, `identityError`, `noHospitalAccess`, `loadingContext`, `contextError`) | `session` | `/session` (gate screen) |
| development only | `dev` | `/dev/design-system` — guarded by `devRequested` |
| any | `+not-found` | |

`routeGroupFor(status)` (`src/navigation/route-targets.ts`) is the single
mapping. A guard that is false makes its screens unreachable: expo-router
falls back to the first reachable route, and the redirect effect then
replaces the location with the group's start route.

`(app)/_layout.tsx` renders only in `ready` and keys its Stack by
`contextKey` (`hospitalId` + generation), so a hospital switch unmounts every
screen of the previous context — no state survives the switch.

## Deep links

* A link opened **at launch**, before any context is ready, is remembered
  in memory only if it matches `isResumablePath` (`/account` or
  `/workspace/<letters>`). Arbitrary external URLs are never replayed.
* Resume is two-step: replace to `/` once `(app)` is reachable, then replace
  to the pending path. The destination re-checks its own permissions and
  shows `AccessDenied` if they do not allow it.
* Switching, revocation and sign-out always reset to the start route of the
  new state; no pending path survives them.
* A `navigatingTo` ref suppresses duplicate `replace()` calls while a
  transition is in flight.

## Development showcase isolation

`devRequested = SHOWCASE_ENABLED && launch pathname starts with /dev`.
Release builds set `SHOWCASE_ENABLED = false`, so the guard is always false
and no showcase or fixture module is bundled (verified by bundle search,
TEST_EVIDENCE.md). Defect found in the browser and fixed: before
`devRequested`, a guarded deep link could fall back to `/dev/design-system`
in development; regression test `navigation.test.tsx` fails on the old code.

## Layouts (role-oriented shell only)

There are no role names in the client. Layouts are oriented by
**permission-derived workspaces** (PERMISSION_PRESENTATION.md):

* `WorkspaceHomeScreen` — header (name, hospital label, account button),
  list of permitted workspaces, unknown-permission notice, deferred features.
* `WorkspaceAreaScreen` — area shell: count of presentable operations and a
  "screens arrive in P16.0x" notice. No clinical feature is implemented.
* `AccountScreen` — identity, hospital, time-zone status, switch (only with
  more than one membership), language/appearance, sign-out.
* `AccessDenied` — for a workspace the permissions do not allow.

## Accessibility and responsiveness

All screens use P16.02 components (roles, labels, 48 dp targets,
`accessibilityRole="summary"` header, radio groups for preferences). The web
run checks no horizontal overflow at 320 px (screenshot 13). Screen-reader
behaviour on devices was **not** verified.
