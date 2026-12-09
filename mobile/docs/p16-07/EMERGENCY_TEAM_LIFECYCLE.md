# Emergency Team lifecycle — receiving side (P16.07-D)

## Sources

This lifecycle is derived only from the Emergency Team section of `CONTRACT_DIGEST.md`: 39 operations of the pinned INT-01 OpenAPI, with their summaries, schemas, enums and `x-authorization`. No narrative backend domain document is available (see the ledger § Contract source). Every rule that is not in the contract is listed under § MOCK assumptions or § Open questions. None of them is presented as a backend fact.

## Code

All under `src/features/emergency-team/`:

| File | Content |
|---|---|
| `team-contracts.ts` | enums, fail-closed projections, `TEAM_OPERATIONS` (39), version semantics |
| `team-api.ts` | reads, the `TeamAction` union (24 mutation kinds), `run` with re-read (`REVALIDATED_TEAM_ACTIONS`), `acceptableAt`, `reviewBody` |
| `team-access.ts` | perspectives and screens from codes, `canRelease`, `canReplaceRoom`, `canRecordPreparation` |
| `team-presentation.ts` | labels, command rules, `acceptanceBlockers` |
| `screens/` | `TeamShared`, `TeamHomeScreens`, `IncomingScreens`, `TeamResourceScreens`, `HandoverScreens` |

## Perspectives (from codes only)

`teamPerspectives(permissions)` derives each perspective from one published operation's `x-authorization` (`canOp`):

| Perspective | Operation |
|---|---|
| `incomingReader` | `listEmergencyReceivingCases` |
| `offerResponder` | `respondToEmergencyReceivingOffer` |
| `teamMember` | `acknowledgeEmergencyReceivingAssignment` |
| `arrivalObserver` | `observeEmergencyReceivingArrival` |
| `handoverReviewer` | `reviewEmergencyReceivingHandover` |
| `handoverAcceptor` | `acceptEmergencyReceivingHandover` (ALL of `emergency.handover.accept` and `emergency.responsibility.transfer`) |
| `teamCoordinator` | `assignEmergencyReceivingTeam` |
| `roomCoordinator` | `reserveEmergencyReceivingRoom` |
| `readinessConfirmer` | `confirmEmergencyReceivingReadiness` |
| `specialistManager` | `requestEmergencyReceivingSpecialist` |
| `specialist` | `respondToEmergencyReceivingSpecialist` |
| `communicator` | `listEmergencyReceivingMessages` |
| `unitAdministrator` | `configureEmergencyReceivingUnit` |

How the common roles map onto this:

- The Emergency Doctor, Emergency Nurse, coordinator and unit administrator are only sets of codes. A role-like code (`EMERGENCY_DOCTOR`) grants nothing. Evidence: U4.
- The server decides who acts, from:
  - the case department;
  - the own member row;
  - the assigned preparation member;
  - the personal specialist assignment;
  - the accepting doctor of the receipt.

## Incoming case

`status` is `OFFERED` or `ACKNOWLEDGED`, shown as text. An incoming case is destination-specific: it exists because the sender (P16.07-C) offered a sharing grant to this hospital.

| Act | Operation | Rule in the UI | Evidence |
|---|---|---|---|
| Acknowledge | `respondToEmergencyReceivingOffer` `ACKNOWLEDGE` | offered while `OFFERED` | S4 O; E L |
| Decline | `respondToEmergencyReceivingOffer` `DECLINE` | confirmation; re-read; the decline rule is shown | S4 P (older version refused before sending) |

- The queue (`listEmergencyReceivingCases`) lists current offers only.
- The case read (`getEmergencyReceivingCase`) publishes the minimal mission context (identifiers, phase, version, scope `EMERGENCY_COORDINATION_V1`) only to an acknowledged receiver. There are no patient data.

## Availability is not a reservation

- `declareEmergencyReceivingAvailability` records a short-lived declaration by the professional. The form offers 1, 2, 4 or 8 hours, or "end". The resulting expiry is shown.
- It reserves nothing and allocates nobody.
- `listEmergencyReceivingPersonnel` lists who is available.
- Evidence: S4 H "availability is a short-lived declaration".

## Alerts: receipt is not acknowledgement

`processEmergencyReceivingAlert` has two actions:

1. `RECEIVE`: the system receipt.
2. `ACKNOWLEDGE`: the human acknowledgement. It is offered only after the receipt.

Both instants are shown separately. Evidence: S4 I alerts; U4 alert rules.

## Tracking and arrival

- **Tracking** (`getEmergencyReceivingTracking`) uses the shared location components:
  - `PositionStateCard`, with `receivedAt` shown as "not published" because the tracking read lacks it;
  - `TrackingEtaSummary`: the estimate, the source as returned, the uncertainty, and "never a guarantee".
- **A position never confirms an arrival.** `team-tracking-no-arrival` states this.
- **Arrival** (`observeEmergencyReceivingArrival`) is a human, attributable observation:
  - `OBSERVED` or `DISCREPANCY`, with nothing pre-selected;
  - it needs confirmation.
- **An arrival observation is not acceptance:**
  - `team-arrival-not-acceptance` states this;
  - custody stays `IN_AMBULANCE_CUSTODY`;
  - the acceptance still shows the "not reviewed" blocker.
- Evidence: S4 I; UI4 "arrival observation is a human statement, not acceptance".

## Team, members and individual acknowledgement

- **Assignment** (`assignEmergencyReceivingTeam`) allocates or replaces the team:
  - replacing is explicit: the action carries the assignment the user saw (`replacing`), and the re-read refuses if the current one differs;
  - history: `listEmergencyReceivingAssignments`.
- **Members** (`listEmergencyReceivingMembers`) shows each member's duty, whether the member is required, and the individual acknowledgement.
- **Acknowledgement** (`acknowledgeEmergencyReceivingAssignment`) is per member, own row only, once.
- Evidence: S4 H "team acknowledgement is individual".

## Room reservation (no implicit substitution)

- **Reserve** (`reserveEmergencyReceivingRoom`) takes an eligible, unoccupied room.
- **Replacing** the current reservation is an explicit act:
  - it sends `replace: true` only when the user chose to replace the reservation shown;
  - the re-read checks that `roomReservationId` is unchanged.
- **The server never substitutes another room.** An occupied room is refused.
- **History** is read with `listEmergencyReceivingReservations` (cursor pages).
- **A reservation is not availability** and creates no occupancy.
- Evidence: S4 H; Q (130 reservations).

## Preparations and evidence

- **Assign** (`assignEmergencyReceivingPreparation`): a configured obligation goes to a current team member.
- **Record evidence** (`recordEmergencyReceivingPreparation`):
  - `PASS`, `FAILED` or `UNAVAILABLE`, with nothing pre-selected;
  - only the assigned member, holding the code of the stored kind (`canRecordPreparation`), can record it.
- Evidence: S4 H; O "preparation evidence".

## Readiness is evaluated by the backend

- `confirmEmergencyReceivingReadiness` asks the backend to attest readiness against the current required staff and the preparation evidence.
- The app never computes readiness. It shows the returned `ready` as text, together with the rule `team-case-header-readiness-rule`.
- In the MOCK, any team, room or preparation change clears it (§ MOCK assumptions).
- Evidence: S4 H "readiness is evaluated by the backend".

## Specialist lifecycle

`REQUESTED → ASSIGNED → ACCEPTED → RESOLVED`, or `CANCELLED` from `REQUESTED`, `ASSIGNED` or `ACCEPTED`.

| Act | Operation | Version |
|---|---|---|
| Request | `requestEmergencyReceivingSpecialist` (configured specialization) | incoming |
| Assign | `assignEmergencyReceivingSpecialist` | request version |
| Accept / resolve | `respondToEmergencyReceivingSpecialist` (the PERSONAL assignee only) | request version |
| Cancel | `cancelEmergencyReceivingSpecialist` | request version |

Evidence: S4 H "specialist lifecycle"; E N.

## Release

- `releaseEmergencyReceivingResources` releases `ROOM`, `TEAM` or `BOTH`, chosen explicitly (radio) and confirmed.
- Only resources the returned case holds are offered.
- `ROOM` and `BOTH` additionally need `emergency.room.reserve`.
- Evidence: S4 O; E L, N.

## Handover review, revisions and clarification

- **Evidence** (`getEmergencyReceivingHandoverEvidence`) publishes:
  - the incoming `version`;
  - the current `handoverVersion`;
  - the effective review and clarification state;
  - care evidence kinds and times (no clinical content);
  - readiness and the latest arrival.
- **Review** (`reviewEmergencyReceivingHandover`) is `REVIEWED`, `CLARIFICATION_REQUIRED` or `DEFERRED`:
  - a reason is required for the last two and absent for `REVIEWED` (`reviewBody`);
  - nothing is pre-selected; the review needs confirmation and is re-read;
  - **a review is not acceptance** (`team-review-not-acceptance`).
- **Clarification round trip:**
  1. A clarification request reaches the sender.
  2. The sender answers with a NEW revision (P16.07-B `clarifyAmbulanceTransportHandover`).
  3. The earlier review does not carry over.
  - History: `listEmergencyReceivingHandoverRevisions` and `listEmergencyReceivingHandoverReviews`.
- Evidence: S4 J; UI4 no pre-selection.
- **Who reviews and reads (P16.08 INT-22):** only an assigned member who confirmed the current assignment (MOCK assumption 13). A doctor without that sees the evidence error state and no review form (`em-team-ui` "P16.08 INT-22 …").

## Exact-version acceptance

`acceptEmergencyReceivingHandover` requires ALL of `emergency.handover.accept` and `emergency.responsibility.transfer`.

It is offered only when `acceptanceBlockers` is empty. Each blocker is shown as text: `permission`, `transferred`, `staleCase`, `clarificationPending`, `notReviewed`, `reviewedOtherVersion`.

**Before sending**, the app re-reads the evidence. `acceptableAt` must hold:

- the same incoming version;
- the same handover version;
- no pending clarification;
- an effective `REVIEWED` review of exactly that handover version.

Otherwise nothing is sent: the result is a local `EXPECTED_VERSION_CONFLICT`, with a refresh. A server 409 is handled the same way. Nothing is ever resubmitted automatically.

**The acceptance is atomic.** In one step the backend:

- transfers responsibility (custody `TRANSFERRED`);
- marks the grant `TRANSFERRED`;
- creates the receiving encounter.

The UI never registers anything in Care itself. The transfer receipt (`getEmergencyReceivingTransfer`) shows what the backend created: the receiving identity, the encounter and the instant. After the transfer the active evidence is closed (404, EHT:47); the screen then shows the receipt, a note that the evidence closed, and the accepting doctor's reviews and revisions, with no command (P16.08 D-8).

**A lost response is an unknown outcome:**

- the re-read shows the result;
- a retry is refused locally;
- a raw replay with the same key returns the same `transferId`;
- a new key is refused.

Evidence:

- S4 K: stale and superseded versions refused locally and by the server; the atomic transfer; both codes required.
- S4 P: lost response.
- UI4: on screen, a stale version is refused with zero acceptance POSTs; with one code missing, the acceptance is not offered.
- E L.

## Messages

- `listEmergencyReceivingMessages` is a bounded snapshot of at most 100 messages.
- `sendEmergencyReceivingMessage` sends a structured kind (nothing pre-selected) to the current crew. It carries the MISSION version of the linked mission context.
- `acknowledgeEmergencyReceivingMessage` acknowledges a message addressed to `RECEIVING`, once.

## Configuration (write-only)

These four operations are form-based: department, room type or "any", and an explicit yes or no for "specialist required", "member required" and "mandatory":

- `configureEmergencyReceivingUnit`
- `configureEmergencyReceivingTeam`
- `configureEmergencyReceivingTeamMember` (add or remove; removal is confirmed)
- `configureEmergencyReceivingPreparation`

The contract publishes no read for the configuration (Open question 6).

## Versions (exactly which resource each body version refers to)

| Body field | Resource | Read from |
|---|---|---|
| `version` of every incoming-case command (offer, alert, arrival, team, acknowledgement, preparation, room, readiness, release, specialist request, review, acceptance) | incoming case | `getEmergencyReceivingCase.version` (also `version` of the evidence read and the handover rows) |
| `handoverVersion` (review, acceptance) | current handover revision | `getEmergencyReceivingHandoverEvidence.handoverVersion` |
| `version` of specialist assign / cancel / respond | specialist request | `SPECIALIST_REQUEST` resource row |
| `missionVersion` of a message | linked mission | `getEmergencyReceivingCase.mission.version` |

## Re-read before sending (`REVALIDATED_TEAM_ACTIONS`)

| Action | Re-read and check |
|---|---|
| `respondToOffer`, `confirmReadiness`, `release` | case version |
| `assignTeam` | case version and `teamAssignmentId === replacing` |
| `reserveRoom` | case version and `roomReservationId === replacing` |
| `assignSpecialist`, `cancelSpecialist` | request version |
| `review` | evidence version, handover version, no pending clarification |
| `accept` | `acceptableAt` |

## Lists, time and states

- Cursor lists use `EmPagedList` or `useAllPages`. Cursors are opaque, bound to the operation, filter and actor (in the MOCK), and traverse more than 100 rows (S4 Q).
- Instants are shown in the hospital time zone with UTC (`useExactTimeText`).
- Every read shows loading, empty, not found, and error with retry (`ResourceStates`).
- Labels are text and never colour alone. Keys use the `em.*` resources with exact sq/en parity (U4).

## MOCK assumptions (only in `src/test-utils/emergency-backend.ts`)

1. **Source of an incoming case.** An incoming case comes from one sender sharing grant offered to a hospital with a configured unit. Its department is the unit department at that moment. `status` mirrors the grant, and stays `ACKNOWLEDGED` after the transfer.
2. **Visibility.** Cases are visible to staff of the case department and to an assigned specialist. Other departments and hospitals see nothing.
3. **Ended offers.** A revoked or superseded offer leaves the queue but stays readable, so that held resources can be released and pending specialist requests cancelled. It publishes no mission context and accepts no other command.
4. **Decline.** A decline requires that no team or room is held. A decline does not change the grant.
5. **Availability** lasts at most 12 hours ahead.
6. **Team assignment** takes the roster members with an active availability who are not on another current case. Every required member must be eligible.
7. **Readiness** needs:
   - a current team with every required member acknowledged;
   - a current room;
   - PASS evidence for every mandatory preparation (ROOM evidence is checked against the current reservation);
   - an ACCEPTED specialist when the unit requires one.

   Any change clears it.
8. **Acceptance** needs:
   - an effective REVIEWED review of the current handover version;
   - no pending clarification;
   - the latest arrival OBSERVED;
   - an emergency doctor as the caller;
   - the mission `HANDOVER_PENDING`.
9. **The transfer receipt** is readable by the accepting staff member only.
10. **After the transfer**, the mission phase stays `HANDOVER_PENDING` in the MOCK. The UI detects the transfer from the receipt, and the server refuses a second acceptance.
11. **Idempotency.** The same key with the same body replays; the same key with a different body is a conflict.
12. **Cursors.** The page cursor scope is operation, hospital, actor and filter query.
13. **Handover review and evidence (P16.08 INT-22, from the P15 narrative EHT:45, 49, 53 and ETC-HAND-02/03/04/05/16).** The handover queue, the active evidence, the stored revisions and reviews and the review command belong to an assigned member who confirmed the current team assignment. A department professional who is not a member is refused (reads 403, review 403); an unconfirmed member's review is refused with 409, as for the acceptance (P16.08 D-5). After the transfer the stored history is the accepting doctor's own archive only. That these reads answer 403 rather than 404 is the MOCK's choice: both are published responses. The TEAM-A roster carries an OPTIONAL second physician (`rdoctor2`), who joins only with a declared availability, so that two doctors can be confirmed members of one case in tests.

## Open questions (recorded, not resolved by inference)

1. **No published path for crew messages.** No published operation creates a message ADDRESSED TO the receiving side, and the crew cannot read receiving messages. The test hook `receivingInbox.fromCrew` is labelled MOCK.
2. **Only one read publishes resource identifiers.** Preparation ids, the room list and specialist requests are published only by `listEmergencyReceivingResources`, which requires `emergency.team.assign`. As a result:
   - a nurse without that code cannot discover a `preparationId` in the UI;
   - a specialist cannot list the own request to respond to;
   - a room-only coordinator cannot list rooms.

   The screens state this and send nothing.
3. **No read of eligible specialists.** The staff id is entered as text.
4. **Missing tracking fields.** The tracking read lacks `receivedAt`, `estimatedAt` and an ETA status. They are shown as "not published".
5. **Mission phase after a transfer.** The phase after a transfer is not specified. The UI uses the transfer receipt (accept codes), and the server refuses a second acceptance.
6. **Configuration is write-only.** The contract publishes no configuration read, so department and team ids are entered as text.
7. **The dispatcher sees the workspace.** A dispatcher holding `emergency.communication` sees the `emergencyTeam` workspace (communicator perspective), because codes are hospital-wide. The server scopes the reads to receiving staff (404).
8. **Standalone missions.** P16.07-B missions without a dispatch grant have no published receiving path. Those tests keep the MOCK hooks.
9. **Effect of a decline.** Whether a decline ends the sender's grant is not published.
10. **Who may accept.** The exact arrival and mission-phase preconditions of the acceptance are not published (MOCK assumption 8). The UI never pre-judges them: it shows the server refusal as returned.
11. **Own acknowledgement state (found in P16.07-E).** After a team member acknowledges their assignment, the "Acknowledge my assignment" command is still offered to that member. The member rows show the acknowledgement, but the case read gives no own-staff context, so the screen cannot tell which row is the signed-in member's. The server decides on a repeat acknowledgement. This is recorded as a known limitation and was not changed; `em-team-render.test.tsx` asserts the acknowledged member row instead.
