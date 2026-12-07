# Handover and responsibility — sender side (P16.07-B), dispatch view (P16.07-C), receiving side (P16.07-D)

Derived only from the pinned INT-01 OpenAPI. P16.07-B implements the SENDER (ambulance crew) side. P16.07-D implements the RECEIVING (Emergency Team) side through the 39 published `/emergency-team` operations; see § Receiving side (P16.07-D) and § The full chain below. The MOCK hooks `backend.receiving.requestClarification` / `acceptHandover` remain only for standalone P16.07-B missions without a dispatch grant, which have no published receiving path (`EMERGENCY_TEAM_LIFECYCLE.md` § Open questions 8); for a dispatched mission `acceptHandover` refuses and points to the published path.

Code: `src/features/ambulance/mission-api.ts` (`revalidate`, `staleHandoverFailure`), `mission-presentation.ts` (`responsibilities`, `unresolvedItems`, `completionAllowed`, `handoverStage`, `handoverCommands`), `screens/MissionHandoverScreens.tsx`, `screens/MissionShared.tsx` (`ResponsibilitiesCard`, `UnresolvedList`).

## Separate facts

| Fact | Server field | Never inferred from |
|---|---|---|
| Vehicle allocation held | `allocation.endedAt === null` | status, completion |
| Patient custody | `custody` `NONE` / `ASSOCIATED` / `IN_AMBULANCE_CUSTODY` / `TRANSFERRED` | pickup alone, arrival |
| Clinical responsibility transferred | `custody === TRANSFERRED` AND `transferredAt` | arrival, submission, time elapsed |
| Arrival at destination | `destination.arrived` (human-confirmed) | position, pre-arrival, nearby |
| Open support requests | `openSupportRequests` | — |

The responsibilities card shows all five side by side with the boundary statement: a position never confirms arrival; arrival is not the handover; pickup is custody, not clinical transfer; only the receiving acceptance transfers clinical responsibility; completion does not return the vehicle to service.

## Sender handover stages

`handoverStage(handover)`: `none` → `prepared` (`preparedAt`, not submitted) → `submitted` (`submittedAt`) ⇄ `clarificationRequired` → `transferred` (`transferredAt`, set by the receiving acceptance).

| Command | Operation | Offered when (clinician of the assigned crew, `ambulance.handover.submit`) | Body |
|---|---|---|---|
| Prepare / prepare again | `prepareAmbulanceTransportHandover` | destination arrived, nothing submitted | `{ version }` (mission version) |
| Submit | `submitAmbulanceTransportHandover` | prepared record for the CURRENT destination | `{ version, handoverId }` — exact record and mission version as last read |
| Clarify | `clarifyAmbulanceTransportHandover` | server `clarificationRequired` with a `receivingRevision` | `{ handoverVersion, incomingVersion, answer }` — the exact receiving revision |

Revisions are listed as returned (`listAmbulanceTransportHandoverRevisions`).

## Versioning: revalidate, never resubmit

1. Immediately before a submission, the app re-reads the handover and the transport. It sends the command only if the handover is the same record (`handoverId`), still unsubmitted, for the current destination, the destination is arrived and the transport version equals the reviewed version.
2. Immediately before a clarification, the app re-reads the handover: it must still require a clarification, not be transferred, and carry exactly the reviewed revision pair.
3. Otherwise nothing is sent: the result is a local `EXPECTED_VERSION_CONFLICT` with a known outcome; the CommandRunner shows the conflict and a refresh. There is no automatic resubmission (asserted in S2 L and UI2: zero submission POSTs).
4. The server still enforces the expected versions; a 409 from the server is handled the same way.

## Completion and unresolved items

- Completion (`completeAmbulanceTransport`) is offered only when `completionAllowed`: `HANDOVER_PENDING`, custody `TRANSFERRED` with `transferredAt`, no open support request, mission open. Before that the mission screen states why completion is not available.
- Completion is not vehicle recovery: the vehicle stays `RECOVERY_REQUIRED` until the P16.07-A recovery confirmation.
- A cancelled or otherwise closed mission lists the still-open items (`openSupport`, `patientInCustody`, `patientAssociated`, `vehicleHeld`, `notTransferred`); they are never hidden.

## Which version (open question #1, resolved for P16.07-B)

All mission-scoped command bodies carry the MISSION record version (the only `version` that the mission and transport reads publish). The clarification carries the receiving revision pair. See `AMBULANCE_LIFECYCLE.md` § Open questions 1 for the re-check of P16.07-A.

## What P16.07-D must connect to (done; see § Receiving side)

- The receiving acceptance must set, on the same backend state, `handover.transferredAt`, the mission `transferredAt`, custody `TRANSFERRED`, advance the mission version and add `emergency.responsibility.transferred` to the transport events; a clarification request sets `clarificationRequired` and advances `incomingVersion`. The MOCK hooks `backend.receiving.*` do exactly this and should be replaced by D's handlers.
- The sender screens need no change for D: they read only the published sender operations.

## Dispatch (P16.07-C)

- The dispatch mission monitoring screen shows the same `ResponsibilitiesCard` and `UnresolvedList` (testIDs `dispatch-mission-responsibilities-*` and `dispatch-mission-unresolved`) from `getEmergencyDispatchMission`, which is the P16.07-B transport shape. Dispatch changes no custody and no responsibility.
- Transport completion is not case closure. Closing the dispatch case (`closeEmergencyDispatchCase`, `emergency.case.close`) is a separate act by a separate authority. It is offered only when the complete list of linked missions shows no open mission, no open support and no held allocation, and the server re-checks. See `EMERGENCY_DISPATCH_LIFECYCLE.md` § Closure.
- A dispatch cancellation (`cancelEmergencyDispatchMission`) keeps the unresolved items listed, as the standalone cancellation does. Open support requests stay open.
- Destination sharing grants are separate from the handover:
  - an offered or acknowledged grant transfers nothing;
  - **MOCK.** The receiving acceptance (`backend.receiving.acceptHandover`) also marks the active grant of the current destination `TRANSFERRED` through `sharingFlow.transfer`;
  - a destination change (diversion) marks it `SUPERSEDED`;
  - P16.07-D's acceptance handler must call `sharingFlow.transfer(m)` on the same state.

## Receiving side (P16.07-D)

Code: `src/features/emergency-team/`:

- `team-api.ts`: `revalidate`, `acceptableAt`, `reviewBody`;
- `team-presentation.ts`: `reviewOffered`, `acceptanceBlockers`, `transferredPhase`;
- `screens/HandoverScreens.tsx`: evidence, receipt, decisions, reviews, revisions;
- `screens/IncomingScreens.tsx`: tracking and arrival observation.

Lifecycle details: `EMERGENCY_TEAM_LIFECYCLE.md`.

### Separate receiving facts

Each of these receiving facts is a separate act or read:

| Fact | Operation / field | Not implied by |
|---|---|---|
| Offer acknowledged | `respondToEmergencyReceivingOffer` `ACKNOWLEDGE` → case `ACKNOWLEDGED` | the offer, a message |
| Availability declared | `declareEmergencyReceivingAvailability` (short-lived) | a reservation, an assignment |
| Room reserved | `reserveEmergencyReceivingRoom` (explicit replacement only) | availability, readiness |
| Readiness | `confirmEmergencyReceivingReadiness` → `ready` (backend-evaluated) | team, room or evidence alone, as seen by the UI |
| Alert received / acknowledged | `processEmergencyReceivingAlert` `RECEIVE` / `ACKNOWLEDGE` | each other |
| Arrival observed | `observeEmergencyReceivingArrival` (human, attributable) | a position, a pre-arrival alert, the sender's arrival |
| Handover reviewed | `reviewEmergencyReceivingHandover` `REVIEWED` at a handover version | arrival, submission |
| Responsibility transferred | `acceptEmergencyReceivingHandover`. This is the ONLY act that moves responsibility. | arrival, review, readiness, time elapsed |
| Receiving encounter | created by the backend inside the acceptance; shown on the receipt (`getEmergencyReceivingTransfer`) | anything the UI registers: the UI creates no Care record |

### Review is not acceptance; arrival is not acceptance

- The review form shows "A review is not acceptance and transfers no responsibility" (`team-review-not-acceptance`).
- The tracking screen shows:
  - "An arrival observation is not acceptance: responsibility is not transferred" (`team-arrival-not-acceptance`);
  - "A position never confirms the arrival" (`team-tracking-no-arrival`).
- Nothing is pre-selected (no clinical default or suggestion).
- Evidence:
  - UI4 checks that custody stays `IN_AMBULANCE_CUSTODY` after the confirmed observation and that the acceptance still shows the "not reviewed" blocker.
  - S4 I asserts the same through the typed client.
  - E L checks custody after the observation and after the review.

### Exact-version acceptance: revalidate, never resubmit

1. **When the acceptance is offered.** It is offered only when `acceptanceBlockers(permissions, case, evidence)` is empty:
   - BOTH codes, `emergency.handover.accept` and `emergency.responsibility.transfer` (`canOp` evaluates the published ALL);
   - the case not transferred;
   - evidence and case at the same incoming version;
   - no pending clarification;
   - an effective `REVIEWED` review of exactly the current `handoverVersion`.

   Every blocker is shown as text. The version to be accepted is stated: "Version N will be accepted".
2. **Re-read before sending.** After the confirmation dialog, the app re-reads the evidence. It sends only if `acceptableAt(evidence, version, handoverVersion)` holds for the pair the user saw.
3. **If not, nothing is sent.** The result is a local `EXPECTED_VERSION_CONFLICT`; the runner shows the conflict and a refresh. A server 409 is handled the same way, and the acceptance is never resubmitted automatically.
4. **A lost response is an unknown outcome.** The re-read shows the result: the receipt and custody `TRANSFERRED`. A second acceptance is refused. A replay with the same Idempotency-Key returns the same `transferId`, and a new key is refused.

Evidence:

- UI4: the doctor sees version 1 offered; meanwhile a new revision (v2) arrives; the confirmed acceptance is refused on screen, with zero acceptance POSTs. After the refresh, the "not reviewed" blocker shows and there is no accept command.
- UI4: without `emergency.responsibility.transfer`, a `permission` blocker shows and the acceptance is not offered.
- S4 K: superseded and stale versions are refused locally and by the server; BOTH codes are required; a nurse cannot accept.
- S4 P: lost response.
- U4: blockers, `acceptableAt`, `reviewBody`, the re-read set.

### Clarification from the receiving side

1. `reviewEmergencyReceivingHandover` `CLARIFICATION_REQUIRED` (with a reason) sets `clarificationRequired` on the sender's handover (P16.07-B) and advances the incoming version.
2. The sender answers with `clarifyAmbulanceTransportHandover`, which creates a NEW handover revision.
3. The earlier review does not carry over, so the new version must be reviewed before it can be accepted (S4 J, K).

### Atomic transfer on the shared state

One acceptance does all of the following on the backend:

- `handover.transferredAt`, the mission `transferredAt` and custody `TRANSFERRED`;
- the mission version is advanced;
- `emergency.responsibility.transferred` is added to the transport and receiving events;
- the sharing grant is set to `TRANSFERRED` (`sharingFlow.transfer`);
- the receiving encounter and receipt are created.

In the MOCK, this is the handler of `acceptEmergencyReceivingHandover` in `src/test-utils/emergency-backend.ts`. Evidence: S4 K "acceptance establishes responsibility, custody, the grant and the receiving encounter in ONE step"; E L.

## The full chain (sender → dispatch → receiving → completion → closure)

Asserted end to end in `em-e2e-scenarios.test.ts` L through published operations only:

1. **Dispatch (C):** register the case, assign the mission (or link one), and offer the sharing grant to the destination.
2. **Receiving (D):** the offer appears in the queue. The mission context is not published before acknowledgement. The receiver acknowledges, and the grant becomes `ACKNOWLEDGED`.
3. **Readiness (D):**
   - availability;
   - team assignment, then individual acknowledgements;
   - room reservation;
   - preparations assigned and evidenced;
   - the backend readiness attestation.
4. **Approach (B → D):**
   - the crew declares pre-arrival / nearby;
   - the receiving side records the receipt, then the human acknowledgement;
   - a structured message goes to the current crew.
5. **Arrival and submission (B):** the crew arrives at the destination, prepares and submits the handover. It appears in "My handovers".
6. **Human arrival observation (D):** custody is unchanged.
7. **Review (D):** `REVIEWED` at the current version. Custody is unchanged, and transport completion is still refused.
8. **Acceptance (D):** exact version and both codes. Responsibility, custody, grant and receiving encounter change atomically, and the receipt is shown to the accepting doctor.
9. **Completion (B):** transport completion is allowed only now. It is not vehicle recovery (M) and not case closure.
10. **Closure (C):** the supervisor closes the dispatch case separately, once no obligation remains.
11. **Release (D):** the receiving side releases its team and room. Closure does not end them.
12. **History:** the minimized receiving timeline records offered, acknowledged, readiness confirmed, arrival observed, handover reviewed, responsibility transferred.

Related scenarios:

- **M** (vehicle recovery before renewed availability): after the accepted handover and completion, a new assignment waits for the recovery inspection and confirmation.
- **N** (an offer ending with unresolved responsibilities): revoking the grant leaves the held team, room and specialist request listed. The mission keeps custody, and the dispatch obligations are `missionOpen` and `allocationHeld`. Closure is refused until the specialist request is cancelled and the resources are released.
