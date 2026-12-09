# P16.09 handoff — Communication (25 operations, including SSE)

P16.09 **has not been started**. Starting it requires the maintainer's separate authorization. This document records what P16.08 leaves for it and the binding rules from the P15 package.

## 1. State left by P16.08

- **P16.08 (final reconciliation, local, 2026-12-08, not committed).**
  - The six P16.08 workspaces (Transport 29, Equipment 39, Laboratory 37, Radiology 38, Pharmacy 45 and Nutrition 45; 233 operations) are implemented and mapped.
  - Final gate `gateFinal` on 2026-12-09: 19 / 19 commands exit 0, 94 suites and 2182 tests pass.
  - Chrome on the exact gate export: 61 / 61 checks and 67 / 67 sub-checks pass.
  - Pharmacy and Nutrition keep unresolved mutation payloads and keys while the user edits the form. Carry that behaviour into any new command UI.
  - Details: `TEST_EVIDENCE.md` and `IMPLEMENTATION_LEDGER.md` § "P16.08 final reconciliation".
  - `notifications` (Communication) is now the **only** deferred area.
  - Before starting, the maintainer must decide how this uncommitted work is preserved (commit authorization). The verified checkpoint archives are listed in the ledger.
- **Release-build rule for new screens (D-9).** In a closure (a resource loader, a callback), do not read a property through a non-null assertion (`x!.prop`): the React Compiler of the exported bundle evaluates such reads on every render, and Jest cannot see this. Compute a guarded value at render instead. Run the browser harness on the gate's web export and keep W61's "0 page errors".
- **Contract.** The P15 contract (`9e1367c`, `CONTRACT_SOURCE.md`) is already pinned. P16.09 needs **no new import** unless a newer package supersedes it.
- **Catalog.** The 25 operations under `/api/v1/hospitals/communication` are in `DEFERRED_CONTRACT_AREAS` under the registry feature `notifications`, planned for `P16.09`. They are shown only as "planned, not available" and are never navigable. The partition test asserts exactly 25 and that the SSE operation is among them.
- **Client.** Generated and typed, but no screen calls them.
- **SSE guard.** `streamNotificationInvalidations` is generated with `responseMedia: 'event-stream'`. The JSON client **refuses it locally**: zero requests, `REQUEST_CONTENT_UNSUPPORTED` (tested in `api-client.test.ts`). P16.09 must add a dedicated streaming adapter and must not remove this guard from the JSON path.
- **Error codes.** `REALTIME_CAPACITY_REACHED` (429) and `REALTIME_UNAVAILABLE` (503) are present and presented as `unavailable`: retryable, never an unknown write outcome.

## 2. The 25 operations

| Method | Path (`/api/v1/hospitals/communication…`) | operationId | Idempotency-Key | `x-authorization` |
|---|---|---|---|---|
| GET | `/notifications/inbox` | `listNotificationInbox` | | `notification.inbox.read` |
| GET | `/notifications/inbox/{recipientId}` | `readPersonalNotification` | | `notification.inbox.read` |
| POST | `/notifications/inbox/{recipientId}/read` | `markNotificationRead` | | `notification.inbox.update` |
| POST | `/notifications/inbox/{recipientId}/acknowledge` | `acknowledgeNotification` | | `notification.acknowledge` |
| POST | `/notifications/inbox/{recipientId}/archive` | `archiveNotification` | | `notification.inbox.update` |
| GET | `/notifications/inbox/{recipientId}/trace` | `traceOwnCommunicationNotification` | | ALL `notification.inbox.read`, `audit.trace.read` |
| GET | `/notifications/history` | `listNotificationHistory` | | `notification.inbox.read` |
| GET | `/notifications/unread` | `countUnreadNotifications` | | `notification.inbox.read` |
| GET | `/notifications/categories` | `listNotificationCategories` | | `notification.inbox.read` |
| GET | `/notifications/preferences` | `listNotificationPreferences` | | `notification.preference.manage` |
| POST | `/notifications/preferences` | `setNotificationPreference` | yes | `notification.preference.manage` |
| GET | `/notifications/endpoints` | `listMyNotificationEndpoints` | | `notification.channel.manage` |
| POST | `/notifications/endpoints` | `registerNotificationEndpoint` | yes | `notification.channel.manage` |
| GET | `/notifications/endpoints/{endpointId}` | `readMyNotificationEndpoint` | | `notification.channel.manage` |
| POST | `/notifications/endpoints/{endpointId}/revoke` | `revokeNotificationEndpoint` | yes | `notification.channel.manage` |
| GET | `/notifications/realtime` | `streamNotificationInvalidations` (**SSE**) | | `notification.inbox.read` |
| GET | `/notifications/realtime/metrics` | `readNotificationRealtimeMetrics` | | `notification.worker.manage` |
| POST | `/threads` | `createContextualCommunicationThread` | yes | `communication.thread.create` |
| GET | `/threads/{threadId}` | `readContextualCommunicationThread` | | `communication.thread.read` |
| GET | `/threads/{threadId}/messages` | `listContextualCommunicationMessages` | | `communication.message.read` |
| POST | `/threads/{threadId}/messages` | `sendContextualCommunicationMessage` | yes | `communication.message.send` |
| POST | `/threads/{threadId}/messages/{messageId}/receipt` | `confirmContextualMessageReceipt` | | `communication.message.acknowledge` |
| POST | `/threads/{threadId}/participants` | `addContextualCommunicationParticipant` | yes | `communication.participant.manage` |
| POST | `/threads/{threadId}/participants/{participantId}/remove` | `removeContextualCommunicationParticipant` | yes | `communication.participant.manage` |
| GET | `/audit/requests/{requestId}` | `readCommunicationOperationalAudit` | | `audit.history.read` |

Totals: 14 GET and 11 POST. Seven operations require `Idempotency-Key`. Four POSTs without it (read, acknowledge, archive, receipt) are state transitions on an existing resource. Whether repeating one is safe must be taken from the narrative documents, not assumed. Media: 24 JSON operations and 1 `text/event-stream`.

## 3. Binding rules from the P15 package

Sources: `FRONTEND_HANDOFF.md`, `docs/architecture/realtime-integration-contracts.md`, `communication-notifications-api.md`, `communication-event-coverage.md`, `communication-notifications-audit.md` and `p17-integration-readiness.md` in the verified extraction.

**Placement.** Communication belongs to the shared authenticated layer, after P16.08:

- the inbox and unread badge sit in authenticated navigation;
- preferences and endpoints sit in the settings of the active membership;
- threads open from the context of a request.

**JSON operations**

- The cursor is opaque, bound to filter and membership.
- Read, acknowledge and archive are separate actions, presented from the server state. After success, refresh the unread count and the affected pages.
- Acknowledging a **notification** ends the notification obligation. It is **not** the clinical acknowledgement of a Laboratory or Radiology release, which uses the domain command and version (P16.08-C/D). The UI must keep the two apart.
- Preference writes use the version last read plus `Idempotency-Key`; a version conflict reloads before any further decision.
- PUSH endpoint registration takes an opaque UUID reference and creates `PENDING`. `VERIFIED` and `REVOKED` come from the server (worker boundary). Real delivery and device configuration need their own acceptance.

**Streaming adapter (SSE)**

- Use an authenticated streaming `fetch` with incremental UTF-8 decoding. The documents name `expo/fetch` with a stream reader on mobile and web. The installed `expo` 58.0.23 exports `./fetch` (`node_modules/expo/fetch.js`, checked 2026-12-07), so no new dependency is needed. Its streaming behaviour on devices is unverified.
- Headers: `Accept: text/event-stream`, bearer, `X-Hospital-Id`, and `Last-Event-ID` only with the last applied id of the **same** context.
- `inbox.invalidate` (`{"resource":"notification.inbox"}`) is a minimal signal. Coalesce the inbox and unread refreshes and re-read an open detail. Deduplicate by the frame `id`.
- **Reconnect.** Start from `retry` (3000 ms) or `Retry-After`; use bounded backoff from 3 s to 30 s.
  - On `CURSOR_INVALID`: drop the token, refresh the snapshot and open a new stream.
  - On 401 or 403: re-check the session and membership before reconnecting.
  - Expect server-side closure on token expiry, after at most 60 s, or on revocation.
- **Context change** (hospital, membership, session): abort the stream and stale requests, and drop the previous context's cursor and cache. Sign-out clears the local invalidation state.
- **Limits.** At most 2 streams per subject: 429 with `Retry-After` (`REALTIME_CAPACITY_REACHED`). Use one stream per session controller.

## 4. Reuse, do not duplicate

`SessionController` and `useHospitalApi` (context and abort), the session generation guard, `CommandRunner`, `useCursorPagination` / `useAllPages`, `StateViews`, `HospitalZoneGate`, the catalog partition test and `isResumablePath` (fixed screens only).

## 5. Testing and Accessibility

Retain the original testing and accessibility scope alongside all 25 Communication and Realtime operations. Carry forward the Jest identities, authorized and denied navigation, browser controls, responsive layouts and Albanian / English language coverage. Validate focus, labels, keyboard access, screen reader announcements and touch targets for the Communication flows. Record physical-device and assistive-technology work separately against the applicable acceptance requirements.

## 6. Outside P16.09

- Real delivery providers and device push configuration.
- Proxy and CORS validation, multi-instance load and physical devices (P17 scenarios O–Q).
- HTTP adapter binding to a real backend. `p17-integration-readiness.md` lists the HTTP/SSE integration adapters as a prerequisite of a frontend acceptable for P17; the P15 documents assign it no package number (the maintainer names it P16.10).

## 7. Mandatory roadmap after P16.09

- **P16.10 — Complete API Integration.** Bind the frontend to the backend through the approved API contracts.
- **P17 — Complete System Integration.** Validate the integrated frontend and backend using the P17 prerequisites above.
- **P18 — Final Independent System Validation.** After P17, this mandatory phase validates the integrated system independently against the approved original requirements and acceptance criteria.
