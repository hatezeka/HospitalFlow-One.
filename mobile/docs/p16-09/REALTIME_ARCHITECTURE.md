# Communication realtime

The protected application stack owns one coordinator per ready session generation. The streaming transport uses the generated path, the current bearer token and hospital header, and the last applied opaque cursor. Native uses `expo/fetch`; Web uses the browser Fetch reader. The JSON client retains its rejection of event-stream operations.

The parser incrementally decodes UTF-8 and accepts only P15 `inbox.invalidate` for `notification.inbox`. Comments indicate activity. The client coalesces pending invalidations and commits a cursor after refreshing inbox, server unread count and the focused detail. A new invalidation arriving during an older read schedules another authoritative read. EOF and cancellation mark the connection stale immediately. A final in-flight reconciliation cannot restore the live indicator after EOF. Each reconnect reconciles the current state, including when the server emits only heartbeats.

P15 sends `retry: 3000`, typically sends heartbeats every 10 s, revalidates authorization about every 2 s and closes connections by 60 s. The client uses 25 s inactivity and 65 s connection watchdogs, a 3–30 s backoff and respects longer Retry-After guidance. The backend limits connections to 2 per subject and 64 per instance. The signed cursor expires after 15 minutes. On an invalid cursor, the client clears it and reconciles before resuming. An HTTP 401 or 403 stops the current coordinator and rechecks authority.

A context change aborts the stream and scoped reads and remounts the scoped provider. The in-memory IDs, cursor, inbox and drafts belong to that generation. A reconnect carries the last reconciled invalidation. The server may coalesce several source commits into one revision.

[Binding P15 realtime contract](../../contracts/narrative/P15-9e1367c/docs/architecture/realtime-integration-contracts.md)
