# Internal Transport — lifecycle (P16.08-A)

This document records how the mobile client presents the Internal Transport lifecycle of the pinned P15 contract (29 operations, prefix `/api/v1/hospitals/internal-transport`).

**Sources.** Citations refer to the P15 narrative in the verified extraction; since the cloud handoff (2026-12-08) a checksum-verified copy is in `contracts/narrative/P15-9e1367c/` (`npm run contracts:narrative`) (`CONTRACT_SOURCE.md` § Narrative documents):

- **[IPT]** `docs/architecture/internal-patient-transport.md`;
- **[API]** `docs/architecture/internal-patient-transport-api.md`;
- **[HO]** `docs/architecture/p14-hospital-services-handoff.md`.

The schema authority is the pinned OpenAPI, summarised in `CONTRACT_DIGEST.md` § A.

**The client never decides the lifecycle.** It:

- shows `phase`, `taskStatus`, `assignmentStatus`, `openEscalations`, `custodyActive`, `awaitingReturn`, `appliedLocationId` and the reservations exactly as returned;
- offers an action only when the operation's `x-authorization` codes allow it (`canOp`) and the returned state makes it plausible;
- leaves every precondition it cannot see (department, Care assignment, nominee, effective plan, time reached, hygiene evidence, Emergency hold) to the server.

## 1. States

| Field | Values (OpenAPI) | Meaning (narrative) |
|---|---|---|
| `phase` | `REQUESTED`, `PICKUP_CONFIRMED`, `IN_TRANSIT`, `ARRIVED`, `HANDOVER_PENDING`, `HANDED_OVER`, `COMPLETED`, `CANCELLED` | Physical transport phase. [IPT] § Cikli dhe transaksionet e komandave. `HANDED_OVER` is the receiver's confirmation. |
| `taskStatus` | `PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `PENDING_VERIFICATION`, `VERIFIED`, `COMPLETED`, `CANCELLED` | Workflow task state. `ASSIGNED`/`ACCEPTED` remain Workflow states. [IPT] § Cikli. |
| `assignmentStatus` | `OFFERED`, `ACCEPTED`, `REJECTED`, `REVOKED`, `FINISHED`, or null | Effective assignment as returned. |
| `kind` / `purpose` | `TEMPORARY` with `EXAMINATION`, `INTERNAL_SERVICE` or `RETURN`; `PERMANENT` with `CARE_RELOCATION` | [IPT] § Lëvizja e përkohshme dhe transferimi i përhershëm. |
| Destination reservation `endReason` | `REPLACED`, `CANCELLED`, `CONSUMED`, or null | Exclusive bed reservation. [API] § P14.01.01 › Pronësia dhe cikli. |

Every value is shown as **text** with a tone; colour is never the only signal. Unknown tokens fail the strict projection, so the screen shows an error, not a guessed state (`transport-contracts.ts`).

## 2. Transitions and who may request them

Each row names the narrative command and the screen that offers it. The "offered when" column is the client's presentation rule; the server re-checks everything ([API] § Kontrata HTTP: "PostgreSQL kontrollon lidhjet, fazën dhe integritetin").

| Operation | From → to (as returned) | Offered when (client) | Source |
|---|---|---|---|
| `createInternalTransportRequest` | → `REQUESTED`, task `PENDING`, plan 1 | code `request.create` | [IPT] § Cikli `create_request`; [API] § Autoriteti ¶1 |
| `rescheduleInternalTransport` | `REQUESTED` → `REQUESTED`, new plan revision; equipment reservation kept, destination reservation `REPLACED` | `REQUESTED` + `request.reschedule` | [IPT] § Vendime inxhinierike ¶4; [API] § P14.01.01 |
| `assignInternalTransportWorker` | task → `ASSIGNED` (offer) | `REQUESTED` + `task.assign` | [IPT] § Cikli `assign_task` |
| `respondToInternalTransportAssignment` | `ACCEPT` → `ACCEPTED`; `DECLINE` → task `PENDING` | `REQUESTED`, assignment `OFFERED` + `task.accept` (the offered worker is checked by the server) | [IPT] § Cikli `respond_assignment` |
| `reserveInternalTransportEquipment` / `releaseInternalTransportEquipment` | reservation of a canonical asset | `REQUESTED`, mode needs equipment + `equipment.reserve` | [IPT] § Cikli; [API] § Disponueshmëria ¶2 |
| `evaluateInternalTransportDestination` | evidence row; phase unchanged | open transport + `readiness.evaluate` | [IPT] § Evidenca e destinacionit |
| `reserveInternalTransportDestination` | exclusive bed reservation for the effective plan | `REQUESTED`, `PERMANENT` with a destination bed + `request.reschedule` | [API] § Disponueshmëria ¶1, § P14.01.01 |
| `confirmInternalTransportPickup` | `REQUESTED` → `PICKUP_CONFIRMED`; custody active | `REQUESTED` + `patient.pickup` | [IPT] § Cikli `confirm_pickup`; [API] § Autoriteti ¶2 |
| `startInternalTransportMovement` | `PICKUP_CONFIRMED` → `IN_TRANSIT`, task `IN_PROGRESS` | + `task.execute` | [IPT] § Cikli `start_transport` |
| `confirmInternalTransportArrival` | `IN_TRANSIT` → `ARRIVED` | + `destination.arrive`; sends the effective plan id and destination room as last read | [IPT] § Cikli `confirm_arrival` |
| `submitInternalTransportHandover` | `ARRIVED` → `HANDOVER_PENDING` with a nominee | + `handover.submit`; receiver id entered explicitly | [IPT] § Cikli `submit_handover` |
| `confirmInternalTransportHandover` | `HANDOVER_PENDING` → `HANDED_OVER` | + `handover.confirm`; sends the exact `handoverSubmissionId` as last read | [IPT] § Cikli `confirm_handover` |
| `applyInternalTransportCareLocationTransfer` | `HANDED_OVER` stays; `appliedLocationId` set; reservation `CONSUMED` | `PERMANENT`, `HANDED_OVER`, `appliedLocationId` null + `care.transfer` | [IPT] § Lëvizja ¶3; [API] § Autoriteti ¶4 |
| `completeInternalTransportRequest` | `HANDED_OVER` → `COMPLETED` | `HANDED_OVER` + `task.complete`; the returned obligations are shown | [IPT] § Cikli `finish_transport` |
| `cancelInternalTransportRequest` | `REQUESTED` → `CANCELLED`; offer and reservations closed | `REQUESTED`, `openEscalations` = 0 + `request.cancel` | [API] § Autoriteti ¶5; [API] § P14.01.01 |
| `createInternalTransportReturn` | new `TEMPORARY`/`RETURN` request linked by `returnOf` | `awaitingReturn` true + `return.create` (the nominee is checked by the server) | [IPT] § Lëvizja ¶2; [API] § Autoriteti ¶3 |
| `escalateInternalTransportRequest` | Workflow escalation; phase preserved | open transport + `escalation.report` or `escalation.manage` | [IPT] § Cikli `escalate` |
| `resolveInternalTransportEscalation` | escalation resolved; phase preserved | `escalation.manage`; selected escalation event | [IPT] § Cikli `resolve_escalation` |

The 11 reads are requests (`view=ALL|ASSIGNED`), request, destination, destination reservation, workers, equipment, modes, events, plans and assignments. They are paged by cursor, at most 100 per page ([API] § Privatësia, faqosja dhe gabimet). `EmPagedList` follows `nextCursor` on demand and never truncates silently.

## 3. Domain boundaries (`IMPLEMENTATION_GUIDE.md` § 6)

| Boundary | How it holds | Evidence |
|---|---|---|
| Temporary vs permanent | A temporary transport completes with custody open and `awaitingReturn`; the Care placement is unchanged ([IPT] § Lëvizja ¶1). A permanent transport needs the Care-authorized transfer before completion. | scenarios B/G; units "temporary vs permanent" |
| Care placement changes only via the Care-authorized operation | Only `applyInternalTransportCareLocationTransfer` changes the placement. The handover leaves it ([API] § Autoriteti ¶4). The mobile never writes Care. | scenarios B/G (placement read before and after each step) |
| Destination bed = exclusive reservation | Shown as a *reservation* card (`reservedAt`, `endedAt`, `endReason`, `legacy`), never as availability or occupancy. A second reservation is refused 409. | scenarios C; mapping § A |
| Equipment from the canonical registry | `operationallyAvailable` and `reserved` are shown as returned ([API] § Disponueshmëria ¶2). The client never computes availability. | scenarios D; units projections |
| Handover ≠ Care placement change | `HANDED_OVER` with `appliedLocationId` null is shown as "transfer not applied". | scenarios B/G |
| Cancellation before vs after pickup | Cancel is offered only in `REQUESTED`. After pickup the screen explains that an escalation must be reported ([API] § Autoriteti ¶5). | scenarios H; UI "no cancellation after pickup" |
| Obligations block completion as reported | The banner lists `appliedLocationId` null (PERMANENT) and `openEscalations` > 0 *as returned*. The server remains the authority; a 409 on completion is shown and the request re-read. | units "completion obligations"; UI blockers |
| No inference | Bed availability, transfer completion and custody are never derived from local state. Every command re-reads the request (`GET /requests/{id}`) after any outcome ([API] § Kontrata HTTP: "Merret gjendja e re me GET"). | scenarios N; UI command flow |

## 4. Commands

Every mutation goes through the CommandRunner (`EmActionRunner` → `useIdempotentCommand`), which provides:

- a stable UUID `Idempotency-Key` per unresolved action;
- confirmation for consequential acts (reschedule, assign, release equipment, reserve destination, pickup, confirm handover, Care transfer, complete, cancel, resolve; `CONSEQUENTIAL_TRANSPORT_ACTIONS`);
- no automatic retry ([API] § Privatësia: "Backend-i nuk përsërit automatikisht komandat Transport");
- reconciliation of an unknown outcome by reading;
- `version` exactly as last read;
- a re-read after 409.

Consequential acts also re-read the request before sending and refuse locally with `EXPECTED_VERSION_CONFLICT` when the version moved.

**Time.** `requestedAt` is entered in hospital time (`HospitalZoneGate`) and sent as a UTC instant ([API] § Kontrata HTTP: "`requestedAt` ruhet dhe serializohet në UTC"). Exact instants (plans, events, reservations) show the hospital time plus UTC.

**Privacy.** `patientReference` is shown only when returned, which happens for the accepted worker ([API] § Privatësia). No names, diagnoses or clinical content exist in the projection.

## 5. MOCK assumptions (synthetic backend `src/test-utils/services-backend/transport.ts`)

The rules below are enforced by the synthetic backend beyond the schema and the narrative. They are **not** claims about the real backend.

1. `awaitingReturn` is derived as "outbound `COMPLETED` while the journey's custody is open".
2. Read visibility (`view=ALL`, detail): staff of the source or destination department, a worker of the request, or the nominated receiver. The narrative states the principle, not the exact set.
3. A stale `expectedLocationId` (create, Care transfer) answers 409 `EXPECTED_VERSION_CONFLICT`. The narrative says the placement is checked but does not name the code.
4. A `TEMPORARY` plan naming a destination bed answers 409.
5. `replace` on assignment must state exactly whether an effective assignment is being replaced, and cannot name the same worker.
6. Evaluating a destination without a configured hygiene policy stores a satisfied row with `policyVersion` null. [IPT] § Evidenca says the row "records only the absence of this prerequisite".
7. The handover receiver must not be a transport worker.
8. Fixture: the stretcher mode is inactive; one wheelchair is not operationally available; one room carries an Emergency hold; one room has hygiene policy version 3.
9. Error ordering for commands: 404 (out of context), then version 409, then context 403, then phase 409.
10. All identifiers use the synthetic prefix `5e710000-0000-4000-8000-`. All persons, rooms and patients are synthetic.

## 6. Open questions / contract gaps

1. **No read of the request's own equipment reservation.** `GET /equipment` shows `reserved` per asset, but nothing links an asset reservation to a request. The equipment screen therefore offers release without naming the reserved asset.
2. **No escalation list.** Resolution needs `escalationId`; the client takes it from the `transport.condition.escalated` event's `resourceId`. Whether that equals the Workflow escalation id is assumed from the event contract and should be confirmed.
3. **No staff or receiver directory** in Transport. The handover receiver is entered as a UUID.
4. **No Care lookup inside Transport.** The create form takes patient, encounter, location and room/bed UUIDs. A picker needs a Care read the user is authorized for.
5. **`expectedLocationId` for the Care transfer** is sent as the request's `originalLocationId`. The narrative says "vendosja e pritur" without naming the field source.
6. **`transport.equipment.manage` and `transport.readiness.manage`** are published codes required by no Internal Transport operation. Their configuration endpoints are not in the contract.
7. **`priority`** is returned but cannot be set on create ([API] § Kontrata HTTP: the native default is `NORMAL`).
8. **Escalation reasons** (`ASSISTANCE`, `SUPERVISOR`, `BLOCKED`, `REASSIGNMENT`) have no narrative semantics. They are presented as published labels, and the user chooses one explicitly.
