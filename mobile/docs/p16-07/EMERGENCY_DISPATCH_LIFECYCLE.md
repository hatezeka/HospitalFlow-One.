# Emergency Dispatch lifecycle (P16.07-C)

This document covers the 25 operations under `/api/v1/hospitals/emergency-dispatch`: the `dispatch` workspace. The only contract source is `CONTRACT_DIGEST.md`, which comes from the generated client. Anything the contract does not publish is marked **MOCK assumption** or listed under open questions. Where a rule is not published, the app does not invent it: it shows the backend refusal as returned.

Code:

- `src/features/emergency-dispatch/`:
  - `dispatch-contracts.ts`: enums, fail-closed projections, the 25-operation inventory and version semantics.
  - `dispatch-api.ts`: reads, the `DispatchAction` union, and `run` with re-read before consequential acts.
  - `dispatch-access.ts`: perspectives and screens derived from codes.
  - `dispatch-presentation.ts`: labels, command rules, closure obligations and the incident location input.
  - `screens/`.
- The labelled MOCK lives in `src/test-utils/emergency-backend.ts` (section "P16.07-C").

## Case states (published enum, shown as text)

| Status | Meaning in the app | Commands the app may offer |
|---|---|---|
| `REPORTED` | Registered, not yet coordinated | coordinate, record location, assign, link, close (separate authority), attestation (designated doctor only) |
| `COORDINATING` | At least one coordination, assignment or link | same as above |
| `CLOSED` | Closed with outcome `COORDINATION_FINISHED` or `REFERRED_EXTERNALLY` | none |
| `CANCELLED` | Report withdrawn (`REPORT_WITHDRAWN`) | none |

- **MOCK assumption.** `REPORTED` becomes `COORDINATING` on the first coordination, assignment or link. `REPORT_WITHDRAWN` produces `CANCELLED` and the other outcomes produce `CLOSED`. The contract publishes the enums but not the transitions.
- Operational priority (`LOW`, `NORMAL`, `HIGH`, `URGENT`) is a dispatcher setting about the order of resources. It is always labelled "Operational priority" with a neutral tone. It is never presented as triage or severity.

## Registration

- `registerEmergencyDispatchCase` always sends `patientIdentity: 'UNKNOWN'`; registration never identifies a patient.
- Priority is optional and nothing is pre-selected. Without a choice the field is omitted and the system decides.
- **MOCK assumptions:**
  - registration creates incident location revision 0 with source `UNKNOWN`, because every linked mission row publishes a required `locationId`;
  - a reference is unique among the hospital's open cases (409 otherwise);
  - the default priority is `NORMAL`.

## Coordination and classification (strictly separate)

`coordinateEmergencyDispatchCase` sets the operational priority and the classifier designation: a staff identifier, or `null` to clear it.

- No operation lists eligible classifiers, so the dispatcher enters a staff identifier. The server decides whether that person is an authorized classifier.
- **MOCK assumption.** The authorized classifiers are a fixed synthetic set. Designating anyone else returns 409.

`recordEmergencyDispatchClassification` is a human attestation (`UNKNOWN` or `HUMAN_ASSESSMENT_RECORDED`) recorded by the designated emergency doctor.

- The form appears only when the caller holds `emergency.classification.record` **and** the case has a designation.
- No value is pre-selected, and the screen states that the app suggests, computes and pre-selects no clinical value: no triage, no severity, no treatment.
- The attestation needs a confirmation dialog and is re-read first: if the case version or the designation changed since review, the app sends nothing.
- **MOCK assumptions:**
  - a caller who is not the designated person returns 403, whatever their codes;
  - without a designation the result is 409;
  - every attestation is a new revision starting at 1.
- The case read publishes no author for the attestation. The UI shows the current designation and the note "the author is not published on this read". See open question 3.

## Incident location revisions

Exactly the three published body variants are accepted:

1. `{version, source: 'UNKNOWN'}`.
2. `{version, source: REPORT|DISPATCH_VERIFICATION, latitude, longitude, accuracyMeters?, description?}`.
3. `{version, source: REPORT|DISPATCH_VERIFICATION, description}`.

Rules:

- No source is pre-selected.
- Optional fields are omitted, never sent as `null`.
- Accuracy is a whole number from 1 to 100 000 metres. It is measurement uncertainty, never a distance.
- The list shows every revision with its source and recording time, latest first. A revision never overwrites an earlier one.

## Missions

| Act | Operation | Version(s) sent | Rule in the app | MOCK rule |
|---|---|---|---|---|
| Assign | `assignEmergencyDispatchMission` | `caseVersion` = case version | Shift chosen from the bounded snapshot as returned. Confirmation; re-read of the case | Same eligibility as P16.07-B (server-evaluated `AVAILABLE` vehicle, eligible crew, no current mission). Creates the mission in the shared `missions` state with `origin: 'DISPATCH'` and reserves A's vehicle. The scene starts as `DISPATCH_REPORT` from the current incident location if it has coordinates or a description; accuracy above 10 000 m becomes `null` because the mission scene schema allows at most 10 000. Returns 201 |
| Link | `linkEmergencyDispatchMission` | `caseVersion`; `missionVersion` = `getAmbulanceMission.version` (the mission is not linked yet) | Candidates come from the P16.07-B mission list (current missions) minus those already linked. Confirmation; re-read of the case and the ambulance mission | The mission must be open and not linked to any case, so a mission belongs to at most one case. It becomes `origin: 'DISPATCH'` |
| Reassign | `reassignEmergencyDispatchMission` | `caseVersion`, `missionVersion` = dispatch mission version | Offered while the mission is open. The target shift comes from the snapshot, excluding the current shift. Confirmation; re-read | Only in `ASSIGNED` (the native "before acceptance" rule), to another eligible shift. The earlier allocation is kept in the link's `previousAllocations` (assignment history preserved) |
| Cancel | `cancelEmergencyDispatchMission` | both versions | Offered while the mission is open. No reason is pre-selected. Confirmation; re-read. The refusal is shown as returned and unresolved items stay listed | Only in `ASSIGNED` or `ACCEPTED` (the native window of P16.07-B). Open support requests are NOT resolved by the cancellation |
| Support | `coordinateEmergencyDispatchSupport` | both versions | Request or resolve one kind. Neither the mode nor the kind is pre-selected | `resolve=false` opens one request of that kind (409 if one is already open). `resolve=true` withdraws the open one (409 if none is open). Uses the P16.07-B transport events `ambulance.support.requested` / `withdrawn` |

- **MOCK rule.** A dispatch-governed mission (`origin: 'DISPATCH'`) is refused by the standalone P16.07-B cancel and reassign (409). Dispatch-side acts go through the dispatch operations.
- **Monitoring.** `getEmergencyDispatchMission`, `getEmergencyDispatchPosition` and `listEmergencyDispatchTrajectory` publish the same shapes as P16.07-B. The app reuses B's projections and the shared `EmergencyLocation` components. See `LOCATION_AND_ETA_SEMANTICS.md` § Dispatch.
- **Available ambulances.** `listEmergencyDispatchAmbulances` (limit 100) is a bounded snapshot shown as returned. Readiness is never inferred from it, and the server re-checks eligibility on assignment.
  - **MOCK.** The snapshot is exactly the shifts that `eligibleShift` accepts now.
  - The optional `capabilityId` query and body field are not sent, because no operation lists capabilities (open question 6).

## Destination sharing (sender side)

- `getEmergencyDispatchGrant` publishes:
  - the mission's current destination (`destinationId` = the destination selection, `receivingHospitalId`);
  - the latest grant of that destination, or `null`.
- The grant scope is shown as returned (`EMERGENCY_COORDINATION_V1`).
- **Offer** (`offerEmergencyDispatchSharing`, both versions plus `destinationId`):
  - offered only when the read destination equals the mission's current destination and no grant of it is still `OFFERED` or `ACKNOWLEDGED`;
  - requires a confirmation and a re-read of the case, the mission version and the destination.
- **Revoke** (`revokeEmergencyDispatchSharing`, body `version` = GRANT version): revokes exactly that grant while it has not ended. Requires a confirmation and a re-read of the grant id and version.
- **Diversion.** A destination change happens on the ambulance side (`selectAmbulanceTransportDestination`). The earlier grant no longer applies to the new destination:
  - **MOCK.** The destination change marks the active grants `SUPERSEDED` (`sharingFlow.supersede`, case event `emergency.sharing.superseded`).
  - The dispatcher then sees no grant for the new destination and offers one. A revoke of the superseded grant is refused (version or state).
- **Transfer.** **MOCK:** the receiving acceptance marks the active grant of the current destination `TRANSFERRED` (`sharingFlow.transfer`, called from `receiving.acceptHandover`).

## Structured messages

- `sendEmergencyDispatchMessage` sends `{version, context, kind}`. Only the three published kinds exist; there is no free text and no clinical content.
- `version` is the MISSION version: the dispatch mission read, or for a crew member the P16.07-B mission read. Both are the same mission counter in the MOCK.
- **MOCK assumption.** Sending does not advance the mission version.
- Context and audience:
  - the caller's side comes from codes (`messageContexts`): `DISPATCH` for case readers, `CREW` for crew operators;
  - **MOCK.** The server checks `CREW` against the CURRENT crew of the mission (403 otherwise) and `DISPATCH` against `emergency.case.read`;
  - origin = context, audience = the other side.
- Acknowledgement (`acknowledgeEmergencyDispatchMessage`, empty body):
  - offered only to the audience while the message is unacknowledged;
  - **MOCK.** A non-audience caller gets 403 and a second acknowledgement gets 409.

## Closure (separate authority; transport completion is not closure)

- `closeEmergencyDispatchCase` (`emergency.case.close`) is a separate act from a separate authority. A completed transport leaves the case `COORDINATING`.
- The app offers closure only when the complete list of linked missions was read (not truncated) and shows no obligation. Otherwise it lists the unresolved obligations from the backend rows:
  - `missionOpen`: status not closed;
  - `supportOpen`: `openSupport > 0`;
  - `allocationHeld`: `activeAllocation` present.
- No outcome is pre-selected. Closure needs a confirmation and a re-read of the case.
- **MOCK.** The server refuses with 409 while any linked mission is open, holds an allocation, has open support, or has a grant that has not ended.

## Versions (exactly which resource each body version refers to)

| Body field | Resource |
|---|---|
| `version` in coordinate, classify, location, close | the CASE version (`getEmergencyDispatchCase.version`) |
| `caseVersion` in assign, link, reassign, cancel, support, offer | the CASE version |
| `missionVersion` in reassign, cancel, support, offer | the dispatch mission version (`getEmergencyDispatchMission.version`, the same mission record as P16.07-B) |
| `missionVersion` in link | `getAmbulanceMission.version` (the mission is not linked yet) |
| `version` in revoke | the GRANT version (`getEmergencyDispatchGrant.grant.version`) |
| `version` in send | the MISSION version (open question 2) |

- **MOCK.** Every command carrying the case version advances it. Revoke, send and acknowledge do not. Mission commands advance the mission version (P16.07-B `touch`).
- Consequential acts are re-read immediately before sending: assign, link, reassign, cancel, offer, revoke, attestation and close (`REVALIDATED_ACTIONS`). If anything differs, nothing is sent and a version conflict is shown. There is no automatic resubmission.

## Minimized history

- `listEmergencyDispatchHistory` (`emergency.audit.read`) publishes `eventType` as an unconstrained string. Known types have a text; any other type is shown as returned.
- **MOCK.** The event types are:
  - `emergency.case.registered`, `emergency.case.coordinated`, `emergency.case.closed`;
  - `emergency.classification.recorded`;
  - `emergency.location.recorded`;
  - `emergency.mission.assigned`, `emergency.mission.linked`, `emergency.mission.reassigned`, `emergency.mission.cancelled`;
  - `emergency.support.requested`, `emergency.support.resolved`;
  - `emergency.sharing.offered`, `emergency.sharing.revoked`, `emergency.sharing.superseded`;
  - `emergency.message.sent`, `emergency.message.acknowledged`.
- These live in a per-case dispatch history. Mission history and transport events keep only their enumerated P16.07-B types.

## Open questions (recorded, not resolved by inference)

1. **Case transitions.** Only the enums are published. The MOCK uses REPORTED → COORDINATING on the first coordination, assignment or link, REPORT_WITHDRAWN → CANCELLED, and other outcomes → CLOSED.
2. **Message version.** The send body `version` is described only as an expected version. The app sends the mission version and the MOCK does not advance it on send. Whether a message changes any version is not published.
3. **Attestation author.** The case read publishes no author or recorder of the attestation. The app shows the designation and states that the author is not published. The MOCK keeps the author internally.
4. **Eligible classifiers.** No operation lists them. The dispatcher enters a staff identifier and the server decides (MOCK: fixed synthetic set, 409 otherwise).
5. **Native windows.** The contract says "only while its native lifecycle permits" and "an eligible mission". The MOCK uses B's windows: cancel in `ASSIGNED` / `ACCEPTED`, reassign in `ASSIGNED`. The app offers both while the mission is open and shows the refusal.
6. **Capabilities.** `capabilityId` (snapshot query, assign and reassign bodies) has no listing operation. The app does not send it. The MOCK treats it as a fleet type identifier.
7. **Link visibility.** Which existing missions are "authorized" for linking is not published. The app lists current missions from `listAmbulanceMissions`. The MOCK requires open and unlinked missions.
8. **Patient identity on a mission row.** The MOCK derives it: `UNKNOWN` without an encounter, `VERIFIED` for an authorized patient, `TEMPORARY` otherwise.
9. **Crew reach.** No ambulance read publishes the `caseId` of a mission. The crew reaches dispatch messages only through the dispatch workspace route of the linked case.
10. **Grant on diversion and acceptance.** SUPERSEDED on a destination change and TRANSFERRED on the receiving acceptance are MOCK rules. Whether a revoke on a superseded grant is a 409 or a version conflict depends on the grant version: the MOCK advances the version when a grant ends.
11. **201 vs 200.** `registerEmergencyDispatchCase` and `assignEmergencyDispatchMission` publish 201 and the MOCK answers 201. The others publish 200.

## What P16.07-D must connect to

The receiving side (Emergency Team) uses the same MOCK state:

- **Offers.** `backend.sharing.offersFor(receivingHospitalId)` returns the grants of a receiving hospital that are still `OFFERED` / `ACKNOWLEDGED`. Each row carries the sender `hospitalId`, `caseId`, `missionId`, `destinationId`, `receivingHospitalId`, `status` and `version`. D's incoming-offer handlers should read these rows.
- **Acknowledgement.** `backend.sharing.acknowledge(grantId)` sets OFFERED → ACKNOWLEDGED and advances the grant version. D's acknowledgement handler should change exactly this row.
- **Arrival and acceptance.** `backend.receiving.acceptHandover(missionId, handoverVersion)` (P16.07-B hook) now also marks the active grant of the current destination `TRANSFERRED` (`sharingFlow.transfer`). D's acceptance handler must call the same `sharingFlow.transfer(m)`.
- **Diversion.** `selectAmbulanceTransportDestination` calls `sharingFlow.supersede(m)`, so D's incoming offers end when the crew diverts.
