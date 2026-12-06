# Hospital context lifecycle (MOB-NAV-07/08/09/17)

## Sequence after authentication

| Step | Operation | Validation |
|---|---|---|
| 1 | `GET /auth/me` | `isAuthMeResponse` |
| 2 | `GET /identity/profile` | `isIdentityProfileResponse`; `APPLICATION_PROFILE_MISSING/DISABLED`, `PROFILE_MAPPING_CONFLICT` ⇒ `profileUnavailable` |
| 3 | `GET /identity/hospitals` | `isIdentityHospitalsResponse` (strict, duplicates rejected); none ⇒ `noHospitalAccess`; one ⇒ auto-select; several ⇒ `selectingHospital` |
| 4 | `GET /hospitals/context` with `X-Hospital-Id` | `isHospitalContextResponse`, hospital id must match the request |
| 5 | `GET /hospitals/permissions` with `X-Hospital-Id` | `isHospitalPermissionsResponse`; codes parsed into known / unknown |

Every response is validated at runtime; an invalid body is an
`invalidResponse` failure, never partially used. The hospital id is only
ever taken from the membership list returned by the server.

## Stale-safety

* Every transition increments a **generation** and aborts the previous
  `AbortController`. Responses of an older generation are discarded.
* `useHospitalApi()` binds calls to the ready context: it sends the
  verified `hospitalId` and the context signal; a result that returns after
  a switch becomes `aborted` (read) or `aborted` + `outcomeUnknown` (write) —
  never applied to the new hospital.
* `(app)` is keyed by `contextKey = hospitalId:generation`, so all screen
  state is destroyed on switch. Navigation is reset to `/` and a toast names
  the new hospital.

## Revocation

| Server answer during `ready` | Effect |
|---|---|
| `HOSPITAL_ACCESS_DENIED`, `APPLICATION_PROFILE_DISABLED/MISSING` | memberships re-read; hospital gone ⇒ selection with "access no longer active" notice, or `noHospitalAccess`; profile ⇒ `profileUnavailable` |
| `HOSPITAL_CONTEXT_INVALID/MISMATCH/REQUIRED/AMBIGUOUS` | back to selection with "context invalid" notice |
| `PERMISSION_DENIED` | permissions re-read; screens re-render from the new set |
| auth token codes | sign-out (`expired`) |

## Hospital name and time zone — contract gap

The published OpenAPI returns **ids only**: no hospital name and no time
zone in any operation. The database has `hospitals.timezone`, but it is not
exposed over HTTP.

* Label: `hospitalLabel()` shows `Spitali {first 8 chars}` /
  `Hospital {…}`; the selection list also shows the full id because a
  prefix alone does not guarantee uniqueness. No name is invented and none is
  read from legacy tables.
* Time zone: typed boundary `HospitalTimezone` (`src/session/hospital-timezone.ts`):
  `{status:'unavailable', reason:'notInPublishedContract'}` today;
  `hospitalTimezoneFromApi()` accepts only a valid IANA name once a published
  field exists. The device zone is never substituted. The account screen
  states "not yet published by the server". Screens that need hospital-local
  wall-clock time are blocked on this backend change (handoff).
