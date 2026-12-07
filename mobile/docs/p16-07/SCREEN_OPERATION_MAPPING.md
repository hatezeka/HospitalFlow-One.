# Screen ↔ operation mapping (P16.07)

One row per published operation. Perspectives are derived from the operation's `x-authorization` codes and server-returned context (own personnel record, membership rows), never from role names. Every screen fails closed (access denied, zero protected requests) when its first read is not authorized.

Test evidence: **S** `src/features/emergency/em-scenarios.test.ts` (typed client + MOCK backend), **U** `em-units.test.ts`, **UI** `em-ui.test.tsx` (rendered through expo-router). Every one of the 29 operations is called in S; the MOCK records no unimplemented operation (S, P).

## P16.07-A — fleet, crews, shifts, readiness, recovery (29)

| operationId | Screen / route | Perspective · codes | Mutation UI | Evidence |
|---|---|---|---|---|
| listAmbulanceVehicles | Vehicles `/ambulance/vehicles`; lookups on Activate shift | fleet / any reader · ALL `ambulance.fleet.read` | — | S A, Q; UI fleet list (rows, empty, error + retry) |
| getAmbulanceVehicle | Vehicle `/ambulance/vehicles/[vehicleId]`; availability on Shift | any reader · ALL `ambulance.fleet.read` | — | S A, B, M; UI readiness |
| listAmbulanceVehicleHistory | Vehicle (history section) | any reader · ALL `ambulance.fleet.read` | — | S A, B |
| registerAmbulanceVehicle | Register vehicle `/ambulance/vehicles/register` | fleet · ALL `ambulance.fleet.manage` | form + CommandRunner | S A; UI denied for crew lead |
| setAmbulanceMaintenanceState | Vehicle (commands) | fleet · ALL `ambulance.fleet.manage` | confirmation dialog | S A; U command rules |
| setAmbulanceOperationalRestriction | Vehicle (commands) | availability · ALL `ambulance.availability.manage` | confirmation dialog | S A; U command rules |
| retireAmbulanceVehicle | Vehicle (commands) | fleet · ALL `ambulance.fleet.manage` | confirmation dialog | S A; U command rules |
| listAmbulanceFleetTypes | Fleet types `/ambulance/fleet-types`; type lookup and Register vehicle | any reader · ALL `ambulance.fleet.read` | — | S A |
| createAmbulanceFleetType | Fleet types (create form) | fleet · ALL `ambulance.fleet.manage` | form + CommandRunner | S A |
| createAmbulanceEquipmentRequirement | Fleet types (requirement form) | fleet · ALL `ambulance.fleet.manage` | form + CommandRunner | S A |
| listAmbulanceCrews | Crews `/ambulance/crews`; crew lookup; Activate shift | crews / crewOperator · ANY `ambulance.crew.manage`, `ambulance.crew.operate` | — | S B, O |
| registerAmbulanceCrew | Crews (register form) | crews · ALL `ambulance.crew.manage` | form + CommandRunner | S B; UI fixture |
| listAmbulanceCrewMembers | Crew `/ambulance/crews/[crewId]`; own duty on My duty | crews / crewOperator · ANY `ambulance.crew.manage`, `ambulance.crew.operate` | — | S B; U own crew role |
| changeAmbulanceCrewMembership | Crew (membership form: assign driver, assign clinician ± lead, remove) | crews · ALL `ambulance.crew.manage` | form + CommandRunner (remove confirmed) | S B |
| retireAmbulanceCrew | Crew (commands) | crews · ALL `ambulance.crew.manage` | confirmation dialog | S B |
| listEligibleAmbulancePersonnel | Personnel `/ambulance/personnel`; staff picker of the membership form | crews · ALL `ambulance.crew.manage` | — | S B |
| getOwnAmbulancePersonnel | My duty `/ambulance/me` | crewOperator · ALL `ambulance.crew.operate` | — | S B, O |
| listAmbulanceShifts | Shifts `/ambulance/shifts` | any reader · ALL `ambulance.fleet.read` | — | S B |
| activateAmbulanceShift | Activate shift `/ambulance/shifts/activate` | shifts · ALL `ambulance.shift.manage` | form + CommandRunner | S B; UI fixture |
| getAmbulanceShift | Shift `/ambulance/shifts/[shiftId]` | any reader · ALL `ambulance.fleet.read` | — | S B; UI readiness, denied deep links |
| completeAmbulanceShift | Shift (commands) | shifts · ALL `ambulance.shift.manage` | confirmation dialog | S B, M; U shift commands |
| listAmbulanceReadinessChecklist | Shift (inspection form) | crew member · ALL `ambulance.equipment.inspect` | — | S B; UI readiness |
| recordAmbulanceInspection | Shift (inspection form) | crew member · ALL `ambulance.equipment.inspect` | form + CommandRunner | S B, P; UI readiness |
| listAmbulanceInspections | Shift (inspections section) | crew member · ALL `ambulance.equipment.inspect` | — | S B |
| listAmbulanceInspectionItems | Shift (inspection items) | crew member · ALL `ambulance.equipment.inspect` | — | S B |
| confirmAmbulanceReadiness | Shift (commands) | crew member · ALL `ambulance.readiness.confirm` | confirmation dialog; result read back | S A, B, P; UI readiness |
| getAmbulanceRecovery | Shift (recovery section) | crew member · ALL `ambulance.equipment.inspect` | — | S M |
| recordAmbulanceRecoveryInspection | Shift (recovery inspection form) | crew member · ALL `ambulance.equipment.inspect` | form + CommandRunner | S M; U recovery commands |
| confirmAmbulanceRecovery | Shift (recovery commands) | crew member · ALL `ambulance.readiness.confirm` | confirmation dialog | S M; U recovery commands |

## P16.07-B — missions and support requests (37)

Part of the `ambulances` workspace since P16.07-B (no longer deferred). Perspectives: `missionReader`, `dispatchOwner`, `crewResponder`, `crewExecutor`, `clinicalCrew` from operation codes; crew, lead and clinician from the server-returned own personnel record and CURRENT membership rows of the assigned crew. Evidence: **S2** `em-mission-scenarios.test.ts`, **U2** `em-mission-units.test.ts`, **UI2** `em-mission-ui.test.tsx`. All 37 operations are agreed between client presentation and MOCK authorization for four actors (S2 O); the MOCK records no unimplemented operation (S2 O, P).

| operationId | Screen / route | Perspective · codes | Mutation UI | Evidence |
|---|---|---|---|---|
| listAmbulanceMissions | Missions `/ambulance/missions` (current / history / all, status filter; cursor pages) | missionReader · ANY `ambulance.mission.read.assigned`, `ambulance.history.read` | — | S2 O, Q; U2 screens |
| createAmbulanceMission | New mission `/ambulance/missions/create` (only shifts whose vehicle the server says `AVAILABLE` are offered) | dispatchOwner · ALL `ambulance.mission.assign` (+ `listAmbulanceShifts`) | form + confirmation dialog | S2 B, Q; UI2 denied for outsider and driver |
| getAmbulanceMission | Mission `/ambulance/missions/[missionId]`; header of every mission sub-screen | missionReader · ANY `ambulance.mission.read.assigned`, `ambulance.history.read` | — | S2 C, O; UI2 mission detail |
| acceptAmbulanceMission | Mission (commands; crew LEAD of the assigned crew from server membership rows) | crewResponder · ALL `ambulance.mission.respond` | confirmation dialog | S2 C, P; U2 command rules; UI2 accept after confirmation, driver not offered |
| declineAmbulanceMission | Mission (commands, decline reason) | crewResponder · ALL `ambulance.mission.respond` | confirmation dialog | S2 C; U2 command rules |
| reassignAmbulanceMission | Mission (commands, eligible-shift picker; ASSIGNED only) | dispatchOwner · ALL `ambulance.mission.assign` | confirmation dialog | S2 C; U2 command rules |
| cancelAmbulanceMission | Mission (commands, cancel reason; unresolved items listed before and after) | dispatchOwner · ALL `ambulance.mission.assign` | confirmation dialog | S2 C, N; U2 unresolved items |
| departOnAmbulanceMission | Mission (commands) | crewExecutor · ALL `ambulance.mission.execute` | confirmation dialog | S2 C, P |
| getAmbulanceMissionScene | Scene and position `/ambulance/missions/[missionId]/location` (scene card) | crew / reader · ALL `ambulance.location.read` | — | S2 E |
| recordAmbulanceMissionScene | Scene and position (scene form: coordinate pair or address, source) | crew · ALL `ambulance.mission.execute` | form + CommandRunner | S2 E; U2 scene draft |
| arriveAtAmbulanceMissionScene | Mission (commands) | crew · ALL `ambulance.mission.execute` | confirmation dialog | S2 E |
| requestAmbulanceMissionSupport | Transport `/ambulance/missions/[missionId]/transport` (support section) | crew · ALL `ambulance.support.request` | form + CommandRunner | S2 M, N; U2 max 4 |
| withdrawAmbulanceMissionSupport | Transport (support section: only requests made in this screen session; the contract lists none) | requester / crew lead · ALL `ambulance.support.request` | CommandRunner | S2 M |
| getAmbulanceMissionPosition | Scene and position (last reported position: missing / current / stale from the server) | crew / reader · ALL `ambulance.location.read` | — | S2 E; U2 position state; UI2 missing and stale |
| publishAmbulanceMissionPosition | Scene and position (explicit crew publication of entered values; no device location) | crew · ALL `ambulance.location.publish` | form + CommandRunner | S2 E; UI2 stale |
| listAmbulanceMissionTrajectory | Scene and position (trajectory: exact `from` / `to` window, server order) | crew / reader · ALL `ambulance.location.read` | — | S2 E; U2 window; UI2 query keys |
| getAmbulancePrehospitalEncounter | Patient and evidence `/ambulance/missions/[missionId]/patient` (encounter card) | clinicalCrew · ALL `ambulance.clinical.read` | — | S2 J; UI2 driver denied |
| registerAmbulancePrehospitalEncounter | Patient and evidence (authorized patient identifier, or explicitly unverified `null`) | clinicalCrew · ALL `ambulance.patient.register` | form + confirmation dialog | S2 J; U2 clinical commands |
| pickUpAmbulancePatient | Patient and evidence (pickup = custody) | clinicalCrew · ALL `ambulance.patient.register` | confirmation dialog | S2 J |
| listAmbulancePrehospitalEvidence | Patient and evidence (append-only list, server order, author / occurred / recorded / supersedes) | clinicalCrew · ALL `ambulance.clinical.read` | — | S2 J; U2 correction targets |
| recordAmbulancePrehospitalAssessment | Patient and evidence (append: new / correction / retraction) | clinicalCrew · ALL `ambulance.assessment.record` | form + CommandRunner | S2 J |
| recordAmbulancePrehospitalIntervention | Patient and evidence (append: new / correction / retraction) | clinicalCrew · ALL `ambulance.intervention.record` | form + CommandRunner | S2 J (own kind; cannot supersede an assessment) |
| endAmbulanceMissionWithoutTransport | Mission (commands; AT_SCENE without a patient) | crew · ALL `ambulance.mission.complete` | confirmation dialog | S2 N; U2 command rules; S M (A recovery) |
| getAmbulanceTransport | Mission (responsibilities, unresolved items); Transport (card, destination, ETA); Handover | missionReader · ANY `ambulance.mission.read.assigned`, `ambulance.history.read` | — | S2 D, N; UI2 responsibilities |
| startAmbulanceTransport | Mission (commands; after pickup) | crew · ALL `ambulance.mission.execute` | confirmation dialog | S2 D (flow); U2 command rules |
| selectAmbulanceTransportDestination | Transport (this hospital or a receiving hospital identifier; server checks it is active) | crew · ALL `ambulance.destination.manage` | form + CommandRunner | S2 D |
| setAmbulanceTransportEstimate | Transport (crew estimate: minutes + optional uncertainty) | crew · ALL `ambulance.eta.update` | form + CommandRunner | S2 D, I; UI2 ETA |
| submitAmbulanceTransportPrearrival | Transport (pre-arrival / nearby declarations) | crew · ALL `ambulance.prearrival.submit` | CommandRunner | S2 I |
| arriveAtAmbulanceTransportDestination | Mission (commands; human-confirmed arrival at the current destination) | crew · ALL `ambulance.mission.execute` | confirmation dialog | S2 D; U2 command rules |
| getAmbulanceTransportHandover | Handover `/ambulance/missions/[missionId]/handover` (card, stage); revalidation read | clinicalCrew · ALL `ambulance.clinical.read` | — | S2 D, L; UI2 handover |
| prepareAmbulanceTransportHandover | Handover (prepare / prepare again) | clinicalCrew · ALL `ambulance.handover.submit` | CommandRunner | S2 D, L |
| submitAmbulanceTransportHandover | Handover (exact `handoverId` + mission version, revalidated first) | clinicalCrew · ALL `ambulance.handover.submit` | confirmation dialog | S2 D, L; UI2 stale version refused, no resubmission |
| clarifyAmbulanceTransportHandover | Handover (answer to the exact receiving revision, revalidated first) | clinicalCrew · ALL `ambulance.handover.submit` | confirmation dialog | S2 L; U2 handover commands |
| listAmbulanceTransportHandoverRevisions | Handover (revisions list) | clinicalCrew · ALL `ambulance.clinical.read` | — | S2 L |
| completeAmbulanceTransport | Mission (commands; only after the server-confirmed transfer and no open support) | crew · ALL `ambulance.mission.complete` | confirmation dialog | S2 D, M; U2 completion; UI2 completion blocked |
| listAmbulanceMissionHistory | Mission (timeline) | history reader · ALL `ambulance.history.read` | — | S2 C (decline: events, crew without history code refused) |
| listAmbulanceTransportEvents | Mission (timeline) | history reader · ALL `ambulance.history.read` | — | S2 D |

## P16.07-C — Emergency Dispatch (25)

The `dispatch` workspace covers the whole `/emergency-dispatch` area; Emergency Dispatch left `DEFERRED_CONTRACT_AREAS`. Perspectives come from operation codes only (`dispatchPerspectives`): `caseReader`, `intake`, `coordinator`, `locationVerifier`, `classifier`, `missionDispatcher`, `destinationCoordinator`, `communicator`, `supportCoordinator`, `closer`, `auditor`. Server-returned context decides who acts: the designated classifier, the current crew, and a message's audience. Several operations require codes from BOTH domains (`emergency.*` AND `ambulance.*`).

Routes: `/dispatch`, `/dispatch/ambulances`, `/dispatch/cases`, `/dispatch/cases/register`, `/dispatch/cases/[caseId]` (plus `/locations`, `/history`), and `/dispatch/cases/[caseId]/missions/[missionId]` (plus `/sharing`, `/messages`).

Evidence:

- **S3**: `em-dispatch-scenarios.test.ts`. Typed client plus MOCK. Covers F, G, L-partial, N-partial, O (6 actors × 25 operations, presentation ⇔ authorization), P and Q.
- **U3**: `em-dispatch-units.test.ts`.
- **UI3**: `em-dispatch-ui.test.tsx`. Rendered through expo-router.

| operationId | Screen / route | Perspective · codes | Mutation UI | Evidence |
|---|---|---|---|---|
| listEmergencyDispatchAmbulances | Available ambulances `/dispatch/ambulances`; shift pickers of assign / reassign (bounded snapshot, shown as returned, never readiness) | ALL `emergency.resource.read` | — | S3 F (snapshot = eligible shifts, empties after assignment), O; UI3 denied |
| listEmergencyDispatchCases | Case queue `/dispatch/cases` (OPEN / ALL, cursor pages) | caseReader · ALL `emergency.case.read` | — | S3 Q (130 cases, cursor bound to filter and actor), O; UI3 queue |
| registerEmergencyDispatchCase | Register `/dispatch/cases/register` (identity always `UNKNOWN`, priority optional and not pre-selected) | intake · ALL `emergency.case.create` | form (no confirmation: creates an empty report) | S3 F, P (lost response replay, key conflict); UI3 registration, doctor denied |
| getEmergencyDispatchCase | Case `/dispatch/cases/[caseId]`; header of the location screen; re-read before consequential acts | caseReader · ALL `emergency.case.read` | — | S3 F, L, O; UI3 case detail |
| coordinateEmergencyDispatchCase | Case → Operational coordination (priority, classifier designation) | coordinator · ALL `emergency.case.manage` | form | S3 F (non-classifier 409), P (stale version) |
| recordEmergencyDispatchClassification | Case → Classification (only with a designation; nothing pre-selected; no suggestion) | classifier · ALL `emergency.classification.record` + server: the caller IS the designated person | radio + confirmation dialog; re-read (case version and designation) | S3 F (dispatcher 403, other doctor 403, designated ok, revisions), L; UI3 no pre-selection, confirm, "author not published" |
| recordEmergencyDispatchLocation | Incident location `/dispatch/cases/[caseId]/locations` (form: three published variants, no pre-selected source) | locationVerifier · ALL `emergency.location.verify` | form | S3 F (variants, invalid bodies refused); U3 parsing, body omits nulls |
| listEmergencyDispatchLocations | Incident location (revisions with provenance, latest first) | caseReader · ALL `emergency.case.read` | — | S3 F |
| listEmergencyDispatchHistory | History `/dispatch/cases/[caseId]/history` (minimized; unknown types shown as returned) | auditor · ALL `emergency.audit.read` | — | S3 F, G; U3 labels |
| listEmergencyDispatchMissions | Case → Linked missions (allocation, progress, identity, grant, open support); closure obligations | ALL `emergency.case.read`, `ambulance.mission.read.assigned` | — | S3 F, N; UI3 obligations, doctor reads none (no request) |
| assignEmergencyDispatchMission | Case → Assign (snapshot shift + reference) | missionDispatcher · ALL `emergency.mission.assign`, `ambulance.mission.assign` (+ snapshot read) | confirmation dialog; re-read | S3 F (origin DISPATCH, vehicle reserved, scene from report, same shift refused), L (stale: nothing sent), O (one domain refused) |
| linkEmergencyDispatchMission | Case → Link existing mission (current missions from `listAmbulanceMissions`) | missionDispatcher · ALL `emergency.mission.assign`, `ambulance.mission.assign` (+ `listAmbulanceMissions`) | confirmation dialog; re-read (case and ambulance mission) | S3 F (one case per mission), G |
| getEmergencyDispatchMission | Mission monitoring `/dispatch/cases/[caseId]/missions/[missionId]` (progress, destination, ETA, custody); re-read for reassign / cancel / offer; message version | ALL `emergency.case.read`, `ambulance.mission.read.assigned` | — | S3 F, G; UI3 ETA "never a guarantee", emergency-only denied |
| reassignEmergencyDispatchMission | Mission monitoring → Reassign (snapshot minus the current shift) | missionDispatcher · ALL `emergency.mission.assign`, `ambulance.mission.assign` | confirmation dialog; re-read | S3 F (history preserved; refused after acceptance) |
| cancelEmergencyDispatchMission | Mission monitoring → Cancel (no pre-selected reason; unresolved items listed) | missionDispatcher · ALL `emergency.mission.assign`, `ambulance.mission.assign` | confirmation dialog; re-read; refusal shown | S3 F (ACCEPTED ok, after departure 409), L, N; UI3 refusal shown, one request only |
| coordinateEmergencyDispatchSupport | Mission monitoring → Support (request / resolve one kind; nothing pre-selected) | supportCoordinator · ALL `emergency.support.coordinate`, `ambulance.mission.assign` | buttons (no confirmation: reversible) | S3 F (one per kind, resolve), N |
| getEmergencyDispatchPosition | Mission monitoring → Position (`PositionStateCard`) | ALL `emergency.case.read`, `ambulance.mission.read.assigned`, `ambulance.location.read` | — | S3 F (monitoring); UI3 missing position, no arrival |
| listEmergencyDispatchTrajectory | Mission monitoring → Trajectory (exact `from` / `to` window, server order) | ALL `emergency.case.read`, `ambulance.mission.read.assigned`, `ambulance.location.read` | — | S3 F (monitoring), O |
| getEmergencyDispatchGrant | Sharing `/dispatch/cases/[caseId]/missions/[missionId]/sharing` (current destination, grant status, scope, times) | destinationCoordinator · ALL `emergency.case.read`, `emergency.sharing.manage` | — | S3 G; UI3 scope shown |
| offerEmergencyDispatchSharing | Sharing → Offer (current destination only, no live grant) | ALL `emergency.sharing.manage`, `ambulance.mission.assign` | confirmation dialog; re-read (case, mission, destination) | S3 G (one live grant; receiving side sees it; diversion → new offer; old destination refused); UI3 offer |
| revokeEmergencyDispatchSharing | Sharing → Revoke (exact grant while it has not ended) | ALL `emergency.sharing.manage` | confirmation dialog; re-read (grant id and version) | S3 G, L (acknowledged grant: stale refused locally and by the server) |
| listEmergencyDispatchMessages | Messages `/dispatch/cases/[caseId]/missions/[missionId]/messages` (side from codes; bounded snapshot) | communicator · ALL `emergency.communication`, `ambulance.mission.read.assigned` + server: current crew / case reader | — | S3 F (other crew 403); UI3 crew view |
| sendEmergencyDispatchMessage | Messages → Send (structured kind only, nothing pre-selected) | communicator · same codes | buttons | S3 F (both directions, stale mission version), P (headers) |
| acknowledgeEmergencyDispatchMessage | Messages → Acknowledge (audience only, once) | communicator · same codes + server: the audience side | button | S3 F (non-audience 403, second 409); UI3 crew acknowledges |
| closeEmergencyDispatchCase | Case → Closure (separate authority; only on a complete, obligation-free read; outcome not pre-selected) | closer · ALL `emergency.case.close` | confirmation dialog; re-read | S3 N (obligations, completion ≠ closure, dispatcher 403), Q; UI3 obligations listed, close confirmed |

## P16.07-D — Emergency Team, receiving side (39)

The `emergencyTeam` workspace covers the whole `/emergency-team` area, and Emergency Team has left `DEFERRED_CONTRACT_AREAS`.

**Perspectives** come from operation codes only (`teamPerspectives`, `src/features/emergency-team/team-access.ts`): `incomingReader`, `offerResponder`, `teamMember`, `arrivalObserver`, `handoverReviewer`, `handoverAcceptor`, `teamCoordinator`, `roomCoordinator`, `readinessConfirmer`, `specialistManager`, `specialist`, `communicator`, `unitAdministrator`. The Emergency Doctor, Emergency Nurse, coordinator and unit administrator are code sets, never role names.

**Server-returned context decides who acts:**

- case department membership;
- the individual member row;
- the assigned preparation member;
- the personal specialist assignment;
- the accepting doctor of the receipt.

**Routes:**

- `/emergency-team`, `/emergency-team/cases`, `/emergency-team/handovers`, `/emergency-team/personnel`, `/emergency-team/configuration`;
- `/emergency-team/cases/[incomingId]`, plus `/alerts`, `/tracking`, `/team`, `/room`, `/preparations`, `/specialists`, `/handover`, `/history`, `/messages`.

**Evidence:**

- **S4**: `em-team-scenarios.test.ts`, typed client plus MOCK. Covers:
  - H, I, J, K;
  - O, 7 actors × 39 operations, presentation ⇔ authorization;
  - P and Q.
- **E**: `em-e2e-scenarios.test.ts`, with L (full chain), M (recovery) and N (revocation).
- **U4**: `em-team-units.test.ts`.
- **UI4**: `em-team-ui.test.tsx`, rendered through expo-router.

**Re-read before sending** (`REVALIDATED_TEAM_ACTIONS`): offer response, team assignment, room reservation, readiness, release, specialist assignment and cancellation, review, acceptance.

| operationId | Screen / route | Perspective · codes | Mutation UI | Evidence |
|---|---|---|---|---|
| listEmergencyReceivingCases | Incoming queue `/emergency-team/cases` (current offers, cursor pages, status as text) | incomingReader · ALL `emergency.incoming.read` | — | S4 O, isolation (other department / hospital sees nothing), revocation (revoked offer leaves the queue); E L; UI4 denied |
| getEmergencyReceivingCase | Incoming case `/emergency-team/cases/[incomingId]` (header on every case screen: offer status, backend readiness verdict, team, room, latest human arrival, minimal mission context); re-read before consequential acts | incomingReader · ALL `emergency.incoming.read` | — | S4 H, K, O, Q (late answer discarded); E L, N; UI4 denied / malformed deep links |
| respondToEmergencyReceivingOffer | Incoming case → Acknowledge / Decline (decline rule shown) | offerResponder · ALL `emergency.incoming.acknowledge` | acknowledge: button; decline: confirmation dialog; re-read | S4 O, P (decline prepared on an older version refused before sending; key conflict); E L |
| listEmergencyReceivingAlerts | Alerts `/emergency-team/cases/[incomingId]/alerts` (bounded snapshot; receipt and acknowledgement shown separately) | ALL `emergency.incoming.acknowledge` | — | S4 I (alerts), O |
| processEmergencyReceivingAlert | Alerts → Record receipt / Acknowledge (two distinct acts) | ALL `emergency.incoming.acknowledge` | buttons | S4 I (receipt ≠ human acknowledgement; acknowledgement follows receipt), O |
| getEmergencyReceivingTracking | Tracking `/emergency-team/cases/[incomingId]/tracking` (shared `PositionStateCard` with `receivedAt` "not published", `TrackingEtaSummary` "never a guarantee") | ALL `emergency.incoming.acknowledge` | — | S4 I (position at the destination confirms nothing), O; UI4 "a position never confirms the arrival" |
| observeEmergencyReceivingArrival | Tracking → Arrival observation (OBSERVED / DISCREPANCY, nothing pre-selected) | arrivalObserver · ALL `emergency.arrival.confirm` | radio + confirmation dialog | S4 I (attributable, discrepancy variant, not acceptance); UI4 no pre-selection, confirmation, custody unchanged, acceptance still blocked |
| declareEmergencyReceivingAvailability | Personnel `/emergency-team/personnel` → Availability (1 / 2 / 4 / 8 h or end; expiry shown) | teamMember · ALL `emergency.team.acknowledge` | form | S4 H (short-lived, reserves nothing; expiry); E L |
| listEmergencyReceivingPersonnel | Personnel (active availability in the department, cursor pages) | teamCoordinator · ALL `emergency.team.assign` | — | S4 H, O |
| listEmergencyReceivingResources | Team / Room / Preparations / Specialists pickers (`kind` TEAM, ROOM, PREPARATION, SPECIALIZATION, SPECIALIST_REQUEST) | teamCoordinator · ALL `emergency.team.assign` | — | S4 H, O; open question (only source of preparation ids and specialist requests) |
| assignEmergencyReceivingTeam | Team `/emergency-team/cases/[incomingId]/team` → Assign / Replace (explicit replacement of the CURRENT assignment) | teamCoordinator · ALL `emergency.team.assign` | confirmation dialog; re-read (`replacing` = current assignment) | S4 H (only available, uncommitted roster members), O; E L |
| listEmergencyReceivingAssignments | Team (allocation history, cursor pages) | incomingReader · ALL `emergency.incoming.read` | — | S4 H, O |
| listEmergencyReceivingMembers | Team → Members (duty, required, individual acknowledgement) | incomingReader · ALL `emergency.incoming.read` | — | S4 H (individual acknowledgement), O |
| acknowledgeEmergencyReceivingAssignment | Team → Acknowledge (own member row only, once) | teamMember · ALL `emergency.team.acknowledge` | button | S4 H (member acknowledges only own row, once), O; E L |
| reserveEmergencyReceivingRoom | Room `/emergency-team/cases/[incomingId]/room` → Reserve / Replace (explicit `replace`; no implicit substitution) | roomCoordinator · ALL `emergency.room.reserve` (replace also needs `emergency.team.assign` for the room list) | confirmation dialog; re-read (`replacing` = current reservation) | S4 H (occupied room refused, implicit substitution refused, reservation ≠ availability), O; E L |
| listEmergencyReceivingReservations | Room (current and historical reservations, cursor pages) | incomingReader · ALL `emergency.incoming.read` | — | S4 H, Q (130 reservations, cursor bound to op and actor), O |
| assignEmergencyReceivingPreparation | Preparations `/emergency-team/cases/[incomingId]/preparations` → Assign to a current team member | teamCoordinator · ALL `emergency.team.assign` | form + CommandRunner | S4 H, O; E L |
| recordEmergencyReceivingPreparation | Preparations → Record evidence (PASS / FAILED / UNAVAILABLE, nothing pre-selected; assigned member only) | teamMember · ALL `emergency.team.acknowledge` | radio + CommandRunner | S4 H, O (only the assigned member with the code of the stored kind) |
| confirmEmergencyReceivingReadiness | Incoming case → Confirm readiness (verdict evaluated by the backend, shown as text) | readinessConfirmer · ALL `emergency.readiness.confirm` | confirmation dialog; re-read | S4 H (backend evaluation against current team, room, preparations; any change clears it), O; E L |
| releaseEmergencyReceivingResources | Incoming case → Release (ROOM / TEAM / BOTH, nothing pre-selected) | teamCoordinator · ALL `emergency.team.assign` (ROOM / BOTH also `emergency.room.reserve`) | radio + confirmation dialog; re-read | S4 O (room release code); E L (release BOTH), N (release after revocation) |
| requestEmergencyReceivingSpecialist | Specialists `/emergency-team/cases/[incomingId]/specialists` → Request (configured specialization) | specialistManager · ALL `emergency.specialist.manage` | form + CommandRunner | S4 H (specialist lifecycle), O |
| assignEmergencyReceivingSpecialist | Specialists → Assign (request version; staff id entered: no published eligibility read) | specialistManager · ALL `emergency.specialist.manage` | confirmation dialog; re-read (request version) | S4 H, O |
| respondToEmergencyReceivingSpecialist | Specialists → Accept / Resolve (personal assignment only) | specialist · ALL `emergency.specialist.respond` | confirmation dialog | S4 H (only the personal specialist), O |
| cancelEmergencyReceivingSpecialist | Specialists → Cancel (pending or active request, at its version) | specialistManager · ALL `emergency.specialist.manage` | confirmation dialog; re-read (request version) | S4 H, O; E N (cancellation after revocation) |
| listEmergencyReceivingHandovers | My handovers `/emergency-team/handovers` (assigned to the caller, cursor pages) | handoverReviewer · ALL `emergency.handover.review` | — | S4 O; E L |
| getEmergencyReceivingHandoverEvidence | Handover `/emergency-team/cases/[incomingId]/handover` (evidence, effective review, handover version); re-read before review and acceptance | handoverReviewer · ALL `emergency.handover.review` | — | S4 J, K, O; UI4 exact version shown |
| listEmergencyReceivingHandoverRevisions | Handover → Revisions (cursor pages) | handoverReviewer · ALL `emergency.handover.review` | — | S4 J (clarification → NEW revision), O |
| listEmergencyReceivingHandoverReviews | Handover → Reviews (authored history, cursor pages) | handoverReviewer · ALL `emergency.handover.review` | — | S4 J, O |
| reviewEmergencyReceivingHandover | Handover → Review (REVIEWED / CLARIFICATION_REQUIRED / DEFERRED + reason; nothing pre-selected; "review is not acceptance") | handoverReviewer · ALL `emergency.handover.review` | radio + confirmation dialog; re-read (case and handover version) | S4 J, K, O; UI4 no pre-selection, reason required, REVIEWED body |
| acceptEmergencyReceivingHandover | Handover → Accept exact version (blockers listed as text; offered only with BOTH codes, current reviewed version, no pending clarification) | handoverAcceptor · ALL `emergency.handover.accept`, `emergency.responsibility.transfer` | confirmation dialog; re-read (`acceptableAt`); 409 → refresh, never resubmitted | S4 K (stale / superseded refused locally and by the server; atomic transfer; both codes), P (lost response: no second transfer); E L; UI4 stale version refused on screen with zero acceptance POSTs, one code missing → not offered |
| getEmergencyReceivingTransfer | Handover → Transfer receipt (receiving identity, encounter, time; created by the backend) | handoverAcceptor · ALL `emergency.handover.accept` | — | S4 K (receipt readable by the accepting doctor only), O; E L |
| listEmergencyReceivingHistory | History `/emergency-team/cases/[incomingId]/history` (minimized events, unknown types as returned, cursor pages) | incomingReader · ALL `emergency.incoming.read` | — | S4 O, Q; E L |
| listEmergencyReceivingMessages | Messages `/emergency-team/cases/[incomingId]/messages` (bounded snapshot) | communicator · ALL `emergency.communication` | — | S4 O; E L |
| sendEmergencyReceivingMessage | Messages → Send to the current crew (structured kind, nothing pre-selected; mission version) | communicator · ALL `emergency.communication` | buttons | S4 O, P (headers); E L |
| acknowledgeEmergencyReceivingMessage | Messages → Acknowledge (addressed to the receiving side, once) | communicator · ALL `emergency.communication` | button | S4 O; E L |
| configureEmergencyReceivingUnit | Configuration `/emergency-team/configuration` → Unit (department, room type or any, specialist required: explicit yes / no) | unitAdministrator · ALL `emergency.resources.configure` | form + CommandRunner | S4 O; UI4 nurse denied without a request |
| configureEmergencyReceivingTeam | Configuration → Team roster | unitAdministrator · ALL `emergency.resources.configure` | form + CommandRunner | S4 O |
| configureEmergencyReceivingTeamMember | Configuration → Roster member (add / remove, duty, required: explicit) | unitAdministrator · ALL `emergency.resources.configure` | form + CommandRunner (removal confirmed) | S4 O |
| configureEmergencyReceivingPreparation | Configuration → Preparation obligation (ROOM / EQUIPMENT, mandatory: explicit) | unitAdministrator · ALL `emergency.resources.configure` | form + CommandRunner | S4 O |

Total check: 29 + 37 + 25 + 39 = **130 rows**, each operationId exactly once. This is asserted by `em-team-units.test.ts` ("SCREEN_OPERATION_MAPPING lists every Emergency operation exactly once").
