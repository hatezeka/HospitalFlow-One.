# Authorization, privacy and hospital isolation (MOB-CARE-17)

## Presentation is not authorization

- The app shows a screen, section or action only when the **operation** it uses can be presented: `canPresentOperation` checks the contract's `permission-protected` requirements (ALL / ANY) against the member's effective permissions for the *selected* hospital.
- No decision is based on a role name.
- An unknown code grants nothing.
- The backend authorizes every request. A 403 is shown as "not permitted" and is never retried.

| Level | Mechanism |
|---|---|
| Workspace | `canEnterWorkspace` (F-01-corrected; see [F01_RESOLUTION.md](F01_RESOLUTION.md)) |
| Screen | `NursingScreen requires=<operation key>`. If it cannot be presented → `AccessDenied`, **with no data hook mounted**, so no request |
| Section | `useNursingAccess().can(key)`. For example: no departments section without `listOwnNursingDepartmentAssignments`; no escalation list without `listWorkflowTaskEscalations` |
| Action | `taskActions()` and the review stage. They offer only actions the operation requirements allow, in a task or review state where P07 permits them |
| Doctor | No operation is published, so there is nothing to present. See [CONTRACT_SOURCE.md](CONTRACT_SOURCE.md#doctor-boundary-mob-care-0913-blocked) |

## Request properties

Every nursing call goes through `useHospitalApi()`, which adds:

- `Authorization: Bearer`;
- the verified `X-Hospital-Id`;
- `X-Request-Id`;
- the context abort signal.

Every mutation also carries one `Idempotency-Key` and the contract `version`. Responses are validated by the contract projections (`nursing-contracts.ts`); a malformed body is reported as an error and never shown.

The web run confirms that every nursing call carries Bearer, `X-Hospital-Id` and a request id.

## Privacy

- **Minimum data.** Only fields published by P07 are projected, and unknown fields are dropped. Names are not published, so only staff and record codes and short references are shown.
- **No clinical inference:**
  - the patient's own words are shown verbatim and labelled as such;
  - priority is captioned as an operational setting, not a triage level;
  - the doctor response shows the structured outcome only (no diagnosis, order or treatment; none exists in P07).
- **Nothing persisted:**
  - nursing data lives in component memory;
  - sign-out unmounts every nursing screen;
  - the web run checks that no nursing or clinical value is in `localStorage` or `sessionStorage`.
- **Logs and screenshots:** synthetic data only, with no tokens.
- **Bundles:** the release exports contain no mock, fixture or synthetic identifier (30 patterns, 0 hits on Android, iOS and web).

## Hospital isolation

| Rule | Evidence |
|---|---|
| Switching hospital discards all nursing data and re-reads it with the new `X-Hospital-Id` | scenario G "switching hospital discards nursing data…" |
| A late answer from the previous hospital is never shown (stale response → `aborted`; a stale write → `outcomeUnknown`) | scenario G "a late answer from the previous hospital is never shown" |
| Losing the nursing codes in the other hospital denies the workspace there | scenario G |
| A forged deep link that is not a resumable shape is not replayed | scenario G |
| A task or review that is not the nurse's own is "not available" (404/403), never guessed | scenario C |
