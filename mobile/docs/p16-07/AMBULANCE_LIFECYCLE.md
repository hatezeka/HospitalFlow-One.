# Ambulance lifecycle (P16.07-A fleet and readiness; P16.07-B missions)

Derived only from the pinned INT-01 OpenAPI (operation summaries, schemas, enums, `x-authorization`). The backend narrative documents are not available here (see `IMPLEMENTATION_LEDGER.md`). The mobile app **displays** every state the server returns and **offers** commands; the server decides every transition. Nothing below is a clinical decision.

## Records

| Record | Administrative state | Operational state |
|---|---|---|
| Fleet type | `retiredAt` (list filter `ACTIVE` / `RETIRED` / `ALL`) | — |
| Equipment requirement | created under a fleet type, `mandatory` true / false | — |
| Vehicle | `retiredAt` | `availability`: `OFF_DUTY`, `INSPECTION_REQUIRED`, `AVAILABLE`, `RESERVED`, `ON_MISSION`, `RECOVERY_REQUIRED`, `UNAVAILABLE`, `MAINTENANCE`; `version`; `currentShiftId`; `currentMissionId` |
| Crew | `retiredAt`, server-computed `eligible` | — |
| Crew membership | `endedAt` (filter `CURRENT` / `HISTORY`) | `duty` `DRIVER` / `CLINICIAN`, `lead`, server-computed `eligible` |
| Personnel (own / eligible) | — | `eligibleDriver`, `eligibleClinician`, `operationalRoles` (displayed only), `currentCrewId`, `currentShiftId` |
| Shift | `closedAt` (filter `CURRENT` / `CLOSED` / `ALL`) | `timeZone`, `vehicleVersion` |
| Inspection | — | `cleaned`, `restocked`, `vehicleVersion`, items `PASS` / `FAILED` / `MISSING` per requirement |
| Recovery | — | `recoveryRequired`, `readyForConfirmation`, `previousRecovery` (`COMPLETED` / `NO_TRANSPORT`), latest recovery `inspection`, `version` |

Administrative state and availability are separate facts and are shown separately (a retired vehicle keeps its last availability).

## Fleet

1. Fleet manager creates a fleet type (`createAmbulanceFleetType`) and its equipment requirements (`createAmbulanceEquipmentRequirement`).
2. Registers a vehicle of that type (`registerAmbulanceVehicle`). Registration is not readiness.
3. Maintenance: offered only while `OFF_DUTY` (enter) or `MAINTENANCE` (leave) — summary "while off duty" (`setAmbulanceMaintenanceState`, confirmation dialog).
4. Retirement: offered only while `OFF_DUTY` and not retired; history is retained (`retireAmbulanceVehicle`, confirmation dialog).
5. Availability manager: operational restriction to `UNAVAILABLE` or `INSPECTION_REQUIRED` ("require a fresh inspection") for an active vehicle not off duty / in maintenance (`setAmbulanceOperationalRestriction`, confirmation dialog). The server decides the remaining preconditions.
6. History (`listAmbulanceVehicleHistory`) lists the published event types, newest first as returned.

## Crews

1. Crew manager registers a crew (`registerAmbulanceCrew`).
2. Memberships follow the published `anyOf` of `changeAmbulanceCrewMembership`: `ASSIGN` a `DRIVER` (lead fixed `false`), `ASSIGN` a `CLINICIAN` (lead true / false), `REMOVE` a membership. Eligible staff come from `listEligibleAmbulancePersonnel` (filter by duty).
3. Crew `eligible` and member `eligible` are displayed as the server returns them; the app never computes eligibility.
4. Retire crew (`retireAmbulanceCrew`, confirmation dialog).

## Shift, inspection and readiness

1. Shift manager activates a shift for a crew and a vehicle (`activateAmbulanceShift`, vehicle version). Crews the server marks ineligible are listed as not selectable.
2. The vehicle then shows whatever the server returns (in the MOCK: `INSPECTION_REQUIRED`).
3. A crew member with `ambulance.equipment.inspect` records an inspection (`listAmbulanceReadinessChecklist` → `recordAmbulanceInspection`): one result per listed requirement plus the `cleaned` / `restocked` attestations. A complete form is evidence, not readiness.
4. A member with `ambulance.readiness.confirm` asks the server to evaluate readiness (`confirmAmbulanceReadiness`, confirmation dialog). The response is only `{ id }`; the screen re-reads the vehicle and states the server's availability as the result.
5. Inspections and their items are listed (`listAmbulanceInspections`, `listAmbulanceInspectionItems`).
6. Shift completion (`completeAmbulanceShift`, confirmation dialog). The server refuses while a mission or recovery obligation is open.

## Recovery after a mission

`getAmbulanceRecovery` returns `recoveryRequired` and `readyForConfirmation`. The app offers:

- `recordAmbulanceRecoveryInspection` while `recoveryRequired`;
- `confirmAmbulanceRecovery` (confirmation dialog) only when the server says `readyForConfirmation`.

Mission completion is never treated as renewed availability.

## Commands

Every mutation runs through the CommandRunner (`EmActionRunner`): one Idempotency-Key per logical action, the expected version in the body, an unknown outcome is reconciled by resending the same key and payload only on the user's request (no automatic retry), and a stale version is shown as a conflict with a refresh.

## P16.07-B — missions (implemented)

### Mission states (server `status`, shown as returned)

`ASSIGNED` → `ACCEPTED` → `EN_ROUTE_TO_SCENE` → `AT_SCENE` → `PATIENT_ENCOUNTER` → `PICKED_UP` → `TRANSPORTING` → `AT_HOSPITAL` → `HANDOVER_PENDING` → `COMPLETED`; closed alternatives `DECLINED`, `CANCELLED`, `NO_TRANSPORT` (each with `closedAt` and, where published, `reason`). The app offers a command only for the state the server returned; the server decides every transition.

| Step | Operation | Who is offered it (codes + server context) | Offered while |
|---|---|---|---|
| Create standalone mission | `createAmbulanceMission` | `ambulance.mission.assign` | a CURRENT shift whose vehicle the server says `AVAILABLE` |
| Accept / decline | `acceptAmbulanceMission` / `declineAmbulanceMission` | `ambulance.mission.respond` + clinician LEAD of the assigned crew (own personnel + CURRENT membership rows) | `ASSIGNED` |
| Reassign | `reassignAmbulanceMission` | `ambulance.mission.assign` | `ASSIGNED` ("before acceptance") |
| Cancel | `cancelAmbulanceMission` | `ambulance.mission.assign` | `ASSIGNED` / `ACCEPTED` (MOCK assumption: before departure) |
| Depart | `departOnAmbulanceMission` | `ambulance.mission.execute` + current crew member | `ACCEPTED` |
| Scene evidence | `recordAmbulanceMissionScene` | `ambulance.mission.execute` + crew | `EN_ROUTE_TO_SCENE` / `AT_SCENE` |
| Arrive at scene | `arriveAtAmbulanceMissionScene` | `ambulance.mission.execute` + crew | `EN_ROUTE_TO_SCENE` |
| No transport | `endAmbulanceMissionWithoutTransport` | `ambulance.mission.complete` + crew | `AT_SCENE`, custody `NONE` |
| Encounter | `registerAmbulancePrehospitalEncounter` | `ambulance.patient.register` + clinician | `AT_SCENE`, no encounter |
| Pickup (custody) | `pickUpAmbulancePatient` | `ambulance.patient.register` + clinician | `PATIENT_ENCOUNTER` |
| Destination | `selectAmbulanceTransportDestination` | `ambulance.destination.manage` + crew | `PATIENT_ENCOUNTER` / `PICKED_UP` / `TRANSPORTING`, not arrived |
| Start transport | `startAmbulanceTransport` | `ambulance.mission.execute` + crew | `PICKED_UP` |
| ETA / pre-arrival / nearby | `setAmbulanceTransportEstimate`, `submitAmbulanceTransportPrearrival` | `ambulance.eta.update` / `ambulance.prearrival.submit` + crew | `TRANSPORTING`, destination not arrived |
| Arrive at destination | `arriveAtAmbulanceTransportDestination` | `ambulance.mission.execute` + crew | `TRANSPORTING` with a selected, not arrived destination |
| Handover | prepare / submit / clarify | `ambulance.handover.submit` + clinician | see `HANDOVER_AND_RESPONSIBILITY.md` |
| Complete | `completeAmbulanceTransport` | `ambulance.mission.complete` + crew | `HANDOVER_PENDING`, custody `TRANSFERRED` with `transferredAt`, no open support request |

Confirmation dialogs: accept, decline, reassign, cancel, depart, arrive at scene, no transport, register encounter, pickup, start transport, arrive at destination, submit handover, clarify, complete, create.

### Boundaries (code and tests)

- A position never changes status, arrival or custody; arrival is only the explicit arrive operations (`LOCATION_AND_ETA_SEMANTICS.md`).
- Arrival ≠ handover ≠ responsibility transfer ≠ completion ≠ vehicle recovery: separate server facts on the responsibilities card.
- Pickup is the crew's custody, never clinical transfer.
- Completion is offered only after the server-confirmed transfer; it leaves the vehicle `RECOVERY_REQUIRED` (P16.07-A recovery).
- Cancellation and no-transport list the still-open items (open support requests, custody, held vehicle, not transferred) and never hide them.

### Vehicle hooks

The P16.07-A MOCK hooks (`fleet.reserveForMission/startMission/releaseMission`) were replaced by the real mission handlers on the same state (`vehicleFlow` inside the MOCK): creation / reassignment reserve, decline / cancel free the reservation, departure sets `ON_MISSION`, completion and no-transport release into `RECOVERY_REQUIRED` with `previousRecovery`. The P16.07-A recovery scenarios now drive real mission operations.

## Open questions

1. **Which version?** (P16.07-A) All P16.07-A command bodies carry `version` described as an expected version. The app sends the vehicle version (`vehicle.version`, `shift.vehicleVersion`, `recovery.version`). If a body expects another record's version (crew, shift, membership), the server answers with a conflict, which the app shows. **Resolved for P16.07-B and re-checked for A:** every mission, transport, location, prehospital and handover body `version` is the mission record version, the only `version` the mission reads publish (`AmbulanceMission.version`, `AmbulanceTransport.version` of the same mission); the clarification uses the published receiving revision pair (`handoverVersion`, `incomingVersion`); the support withdrawal sends the mission version (the support request has no published version — MOCK assumption). A's choice was re-checked against the contract and kept: the A records whose commands carry `version` publish no version other than the vehicle version (`vehicle.version`, `shift.vehicleVersion`) and `recovery.version`, which A already sends; nothing in the contract points to another record, so no A code change (and no new A test) was needed. Whether the mission and transport reads share one counter is not stated by the contract: the app always sends the version of the record it last read for that screen and treats a 409 as a refresh.
2. **Operational restriction preconditions.** The summary says "active vehicle". Whether a current shift is required, and from which availabilities, is left to the server; the MOCK requires a current shift and `AVAILABLE` / `INSPECTION_REQUIRED` / `UNAVAILABLE`.
3. **Who may confirm readiness / recovery.** Only the permission code is published. Whether the server additionally requires the crew lead or any current member is unknown; the MOCK requires a current crew member.
4. **Crew eligibility rule.** Published only as a server-computed boolean. The MOCK assumes one driver plus one clinician lead.
5. **Requirements per fleet type.** No operation lists the requirements of a fleet type; they are visible only through a shift checklist. The fleet-type screen therefore creates requirements but cannot list them.
6. **Command results.** Commands return `{ id }` only; every result is read back.
7. **Inspection freshness.** The MOCK accepts readiness only with the latest readiness inspection at the current vehicle version, cleaned and restocked, all mandatory items `PASS`. This is a MOCK assumption.
8. **(B) Mission visibility.** `ambulance.mission.read.assigned` is "assigned"; the MOCK shows a crew member the missions of the CURRENT crew and history readers / dispatch owners all missions of the hospital.
9. **(B) Lead-only acceptance, crew-only execution, clinician-only clinical acts.** Only codes are published; the MOCK adds the crew / lead / clinician context checks (403). The app offers the commands per server context.
10. **(B) Cancellation window and dispatch-origin missions.** "Cancel an eligible standalone mission": the MOCK allows `ASSIGNED` / `ACCEPTED` only. Missions created by Emergency Dispatch (P16.07-C) are not cancellable or reassignable here (MOCK `origin`).
11. **(B) Support requests are not listed.** Only `openSupportRequests` is published; a request can be withdrawn only with the identifier returned when it was made in the same screen session. Open requests from elsewhere are shown as a count.
12. **(B) Receiving hospitals are not listed.** The destination is this hospital or an identifier entered by the crew; the server decides whether it is an active receiving hospital.
13. **(B) Unverified identity.** `patientId: null` registers "an explicitly unverified patient"; the encounter read returns an identifier and does not say whether it is verified. The app shows the identifier only.
14. **(B) Mission reference uniqueness** and **evidence retraction rule** (a retraction needs `supersedesId`; only effective rows of the same kind) are MOCK assumptions.
