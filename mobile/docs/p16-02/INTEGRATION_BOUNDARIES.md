# P16.02 — Component / API integration boundaries

## What the components do

* Present values given to them, in the user's language and theme.
* Parse user input into typed values (`number`, `LocalDate`, `LocalTime`)
  for the caller. Local parsing is a convenience; the server remains the
  validation authority (`errorText` from the server wins).
* Hold transient UI state only (open sheet, typed text, expanded section).

## What they never do

* Call an API, read a session or touch Supabase. No component imports
  `lib/supabase`, the identity gateway or a network client.
* Decide authorization. Visibility from permissions stays in P16.01
  `canPresent`; the server authorises every request. Unknown permission
  codes stay denied.
* Derive or advance lifecycle state (no state machines), compute readiness,
  triage, diagnosis or any clinical conclusion.
* Show success before the authoritative `confirmed` status, or retry a
  mutation automatically. Unknown outcome is neither success nor failure.
* Persist protected data. Pagination state is memory-only; only theme and
  locale preferences are stored (P16.01 invariant, unchanged).

## Contract verification

| Item | Source | Status |
|---|---|---|
| Cursor pagination (`cursor` 1..300 opaque, `limit` 1..100 default 20, `meta.pagination {limit, hasMore, nextCursor}`) | `docs/architecture/openapi.json` (P07) | Implemented in `cursor-pagination.ts`; invariants tested |
| Workflow task / verification / request / priority / assignment, encounter status / type, care-team duty enums | OpenAPI | `lifecycle-values.test.ts` asserts each list is an exact published enum |
| Rooms/beds, appointments, ambulances | **No published contract** | Components take caller-mapped `PresentedStatus`; no lifecycle values invented |
| Error codes / request ID | P16.01 `error-codes.generated.ts`, `toPresentableError` | Reused by `ErrorState` / `CollectionList` |

`contracts:check` (exit 0) confirms the P16.01 snapshots still match the
backend sources; P16.02 changed no backend file and no contract.

## Integration in P16.03+

The screen layer supplies a `fetchPage` built on the generated API client,
maps API values through `lifecycle-values.ts`, drives `status` from the
operation model, and supplies server validation messages. Until a contract
is published for rooms, appointments or ambulances, those screens must not
be connected to legacy Supabase business tables.
