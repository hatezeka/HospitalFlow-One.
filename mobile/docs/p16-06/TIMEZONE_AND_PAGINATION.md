# Timezone and pagination contracts

## 1. Hospital time (`src/features/ops/hospital-time.ts`)

The rule is that only the **hospital's IANA zone** from `getHospitalContextMetadata` is used. If the zone is not available, nothing that depends on it is shown or sent. There is no fallback to the device zone or to UTC.

| Concept | Representation | Never confused with |
|---|---|---|
| `LocalDate` | `YYYY-MM-DD`, a calendar date in the hospital | an instant |
| `LocalTime` | `HH:mm`, a wall-clock time; schedules use minutes after midnight | an instant |
| Instant | ISO-8601 UTC from the server | a local date |
| Offset | `±HH:MM` at a given instant (never `-00:00`) | the zone |

| Function | Behaviour |
|---|---|
| `toHospitalLocal(instant, zone)` | presents an instant in the hospital zone |
| `resolveHospitalLocal(date, time, zone)` | returns `unique`, or `repeated` (both occurrences, earlier first, told apart by offset), or `nonexistent` (the spring-forward gap; it is **reported, never shifted**) |
| `toOffsetDateTime` / `isApiTimeInput` | the API time input, with the hospital offset, matching the published pattern |
| `hospitalDayWindow(date, days, zone)` | `[start, end)` instants of whole hospital-local days. A day is 23 h at spring-forward and 25 h at fall-back. When local midnight does not exist, the day starts at the transition. The window is at most 31 days, the P09 limit |
| `hospitalToday(zone, now)` | today's date in the hospital, with `now` from `useMinuteClock` (no `Date.now()` during render) |
| `isRepeatedWallTime` | `useHospitalTimeText` appends the offset when a presented hour is ambiguous |

Evidence: `hospital-time.test.ts` 16/16 covers Europe/Tirane, a southern-hemisphere zone and a half-hour zone. Scenario E covers exceptions sent with the hospital offset, repeated hours, and a second hospital whose same wall time is a different instant.

## 2. Pagination

The P16.06 regression in which only the first page was read (`firstPage`) is **not** recreated. Every collection uses the opaque `meta.pagination.nextCursor` as given, with the backend's own limit of at most 100. Page limits were not increased.

| Mechanism | Where it is used | Guarantees |
|---|---|---|
| `useCursorPagination` (incremental, user-driven "load more") | bookings, slots, booking history, tasks, inspections, schedules, schedule revisions, occurrences, checklist revisions, requests, request history, calendar schedules and exceptions | one page request at a time; rows de-duplicated by key; the scope key (session, hospital, filters) resets the list; stale answers are discarded; **a repeated cursor is refused** with `PaginationContractError` (no infinite loop) |
| `collectAllPages` / `useAllPages` (complete bounded traversal) | selectors and small contexts: departments, types, doctors, own calendars, worker context, supervisor departments, eligible workers, assignments, attempts, locations, categories, checklist templates | follows cursors up to `maxPages` (default 20 × 100 rows); **reports `truncated: true`** instead of cutting silently, and the UI says so; refuses broken `hasMore`/`nextCursor` invariants and pages over the limit; aborts between pages on hospital switch or sign-out |

Evidence:

- `collect-pages.test.ts` 7/7 covers:
  - more than 100 rows in order;
  - a single request when there is one page;
  - explicit truncation;
  - de-duplication;
  - the repeated-cursor refusal;
  - the invariant violations;
  - abort.
- Scenario L uses 257 bookings paged with opaque cursors, with no truncation and no duplicates. A cursor from another filter is refused by the backend.
- Scenario L also checks that a bounded selector traversal reports truncation.
- Scenario M checks that the rows of the previous hospital are never shown.
