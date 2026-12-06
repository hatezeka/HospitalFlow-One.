# Permission presentation (MOB-NAV-10/11/13)

**Visibility only.** Nothing the client shows or hides is a security
control; the backend authorizes every request again. The client never
holds role names and never infers one permission from another.

## Source of truth

* Effective permissions: `GET /hospitals/permissions` for the **selected**
  hospital, parsed by the P16.01 `parseEffectivePermissions` into
  `known` (codes in the generated catalog) and `unknown`.
* Operation requirements: the generated `OPERATIONS[id].authorization`
  (`x-authorization` of the published OpenAPI): `boundary` and a list of
  `{mode: ALL|ANY, codes}` requirements that must **all** hold.

`canPresentOperation(permissions, op)` (`src/navigation/operation-access.ts`)
mirrors that rule and returns false for: no permissions, an operation that is
not `permission-protected`, an empty requirement list, an empty code list,
and any code not in `known`.

## Unknown codes

Codes the build does not know are **denied** (never in `known`). The home
screen reports their number with a neutral notice ("1 permission from the
server is not recognised by this version and is not used"); the codes
themselves are not displayed.

## Workspaces (derived, not hard-coded per role)

A workspace is a set of published operations selected by path; it is shown
when at least one of its operations is presentable.

| Workspace | Operations (by path) | Count | Planned package |
|---|---|---|---|
| `patient` (self-service) | `/patients/me*` | 11 | P16.04 |
| `nursing` | `/nursing/*` | 11 | P16.05 |
| `careRecords` | `/patients*` (not `/me`), `/encounters/*` | 16 | P16.05 |
| `workflow` | `/workflow/*` | 30 | P16.06 |

68 of 76 operations belong to a workspace; the remaining 8 are identity,
context and health endpoints used by the shell itself.

The area screen shows "Actions allowed: n of m" for the selected hospital and
states that its screens arrive in the planned package. A deep link to a
workspace the permissions do not allow renders `AccessDenied` (no data call).

## Deferred features

`FEATURE_REGISTRY` entries without published operations (e.g. cleaning) are
listed under "Planned" as **not available**, only to users holding a related
published code, and are never navigable. Nothing is read from legacy tables
to fill them.

## Clinical authority

No code implies another: an administrative code never unlocks a clinical
operation, and patient self-service operations are separate from
professional ones. Tests: `workspace-catalog.test.ts` (11) and
`navigation.test.tsx`.
