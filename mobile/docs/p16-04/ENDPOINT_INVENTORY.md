# Patient operations used (P07 OpenAPI, SHA-256 `ad2f634c…`)

All under `/api/v1/hospitals/patients/me`, Bearer + `X-Hospital-Id` +
`X-Request-Id` (P16.03 client). Responses are versioned envelopes
`{ data, meta: { requestId, pagination? } }`; every body is validated before
use and projected to the listed fields (unknown extra fields are dropped).

| # | operationId | Method / path | Permission (ALL) | Fields used | Client function |
|---|---|---|---|---|---|
| 1 | readOwnPatientProfile | GET `` | identity.membership.read.self | patientId (never sent back), recordCode, identityStatus=VERIFIED | `profile()` |
| 2 | readOwnPatientContact | GET `/contact` | + patient.contact.manage.self | telephone\|null, email\|null, version | `contact()` |
| 3 | updateOwnPatientContact | PATCH `/contact` | + patient.contact.manage.self | body `{expectedVersion, telephone?, email?}` | `updateContact()` |
| 4 | listOwnPatientEncounters | GET `/encounters` | identity.membership.read.self | encounterId, type, status, openedAt | `currentEncounters()` |
| 5 | readOwnPatientEncounterLocation | GET `/encounters/{id}/location` | identity.membership.read.self | locationId, roomId\|null, bedId\|null, startedAt | `location()` |
| 6 | listOwnPatientEncounterCareTeam | GET `/encounters/{id}/care-team` | identity.membership.read.self | assignmentId, duty, startedAt | `careTeamPage()` |
| 7 | listOwnPatientEncounterHistory | GET `/encounters/history` | + encounter.history.read.self | + activationRecordedAt, closedAt | `historyPage()` |
| 8 | listOwnPatientRequests | GET `/requests` | + workflow.request.read.self | requestId, encounterId, status, createdAt, updatedAt | `requestsPage()` |
| 9 | readOwnPatientRequest | GET `/requests/{id}` | + workflow.request.read.self | same | `requestDetailRead()` |
| 10 | readOwnPatientAssistanceProgress | GET `/requests/{id}/progress` | + workflow.request.read.self | + description, tasks{8}, verifications{4}, escalations{2} | `progress()` |
| 11 | createOwnPatientAssistance | POST `/requests` | + workflow.request.create | body `{encounterId, description?}`, header Idempotency-Key; 201 `{requestId}` | `createAssistance()` |

Validation details: identifiers are backend UUIDs; timestamps are RFC 3339
instants; counters are safe non-negative integers; contact `version`
0..2147483647; enumerations are accepted as bounded upper-case tokens and only
published values get a label (others show "unknown"); pages require
`limit` 1..100, ≤ 100 rows and `hasMore ⇔ nextCursor` (cursor 1..300 chars).

Not used: no professional `/patients/{id}`, `/encounters/{id}` or
`/workflow/*` operation is called by the patient screens; no legacy table
(`kerkesat_pastrimit` and others) is read.
