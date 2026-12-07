# P16.07 handoff — Ambulance and Emergency

P16.07 **has not been started**. This handoff identifies the Ambulance and Emergency operations that the verified INT-01 snapshot makes available to the mobile client (`ea0aa30c`, OpenAPI SHA-256 `6fdc76ba…8805`). The tables below are **generated from the pinned OpenAPI** by `/home/claude/tools/docs/ops_tables.py`, with method, path, `x-authorization` and Idempotency-Key, and are not transcribed by hand.

| Area | Path prefix | Operations | Catalog state today |
|---|---|---|---|
| Ambulance | `/api/v1/hospitals/ambulances` | **66** | `DEFERRED_CONTRACT_AREAS.ambulance` — planned, not available |
| Emergency Dispatch | `/api/v1/hospitals/emergency-dispatch` | **25** | `DEFERRED_CONTRACT_AREAS.emergencyDispatch` |
| Emergency Team | `/api/v1/hospitals/emergency-team` | **39** | `DEFERRED_CONTRACT_AREAS.emergencyTeam` |
| **Total** | | **130** | |

Internal Transport (29 operations, `/internal-transport`) is also deferred. It is **not** part of the 130 and belongs to a later package.

## What P16.07 can reuse unchanged

- The hospital metadata and zone (`useHospitalZone`, `HospitalZoneGate`, `hospital-time.ts`). Emergency timestamps must be presented in the hospital zone and never in the device zone.
- `ops-access.ts › canOp` / `missingCodes`, which read the generated `x-authorization`. Perspective tables must come from the backend contract documents, as was done for Appointment and Cleaning.
- `useCursorPagination`, `collectAllPages` / `useAllPages`, with no truncation at 100 rows and loop protection.
- `CommandRunner` / `useIdempotentCommand`: the same key for the same unresolved action, the unknown-outcome state, and no automatic retries.
- The synthetic contract backend pattern (`src/test-utils/ops-backend.ts`) and the A–N scenario style.

## Boundaries to keep

- **Vehicle cleaning is not ambulance readiness.** Cleaning work never sets readiness; readiness comes only from the Ambulance operations.
- **Room hygiene is not an Emergency reservation.**
- No autonomous clinical decisions, no real telemetry, no real clinical infrastructure, and only synthetic data.
- When P16.07 starts, removing an area from `DEFERRED_CONTRACT_AREAS` must be matched by covering its operations, because the partition test enforces this.

## Open items carried over from P16.06

The PENDING validation gate in `TEST_EVIDENCE.md` §4 should run, in an environment with registry access, **before** P16.07 builds on this checkpoint. It covers `npm ci`, Jest including the render tests, `tsc`, lint, coverage, audits, exports, web verification and screenshots.

## Operation inventory (130)

### Ambulance (66)

| # | operationId | Method | Path | x-authorization | Idempotency-Key |
|---|---|---|---|---|---|
| 1 | `listAmbulanceCrews` | GET | `/api/v1/hospitals/ambulances/crews` | ANY(ambulance.crew.manage, ambulance.crew.operate) | — |
| 2 | `registerAmbulanceCrew` | POST | `/api/v1/hospitals/ambulances/crews` | ALL(ambulance.crew.manage) | required |
| 3 | `listAmbulanceCrewMembers` | GET | `/api/v1/hospitals/ambulances/crews/{crewId}/members` | ANY(ambulance.crew.manage, ambulance.crew.operate) | — |
| 4 | `changeAmbulanceCrewMembership` | POST | `/api/v1/hospitals/ambulances/crews/{crewId}/members` | ALL(ambulance.crew.manage) | required |
| 5 | `retireAmbulanceCrew` | POST | `/api/v1/hospitals/ambulances/crews/{crewId}/retire` | ALL(ambulance.crew.manage) | required |
| 6 | `listAmbulanceFleetTypes` | GET | `/api/v1/hospitals/ambulances/fleet-types` | ALL(ambulance.fleet.read) | — |
| 7 | `createAmbulanceFleetType` | POST | `/api/v1/hospitals/ambulances/fleet-types` | ALL(ambulance.fleet.manage) | required |
| 8 | `createAmbulanceEquipmentRequirement` | POST | `/api/v1/hospitals/ambulances/fleet-types/{typeId}/requirements` | ALL(ambulance.fleet.manage) | required |
| 9 | `listAmbulanceMissions` | GET | `/api/v1/hospitals/ambulances/missions` | ANY(ambulance.mission.read.assigned, ambulance.history.read) | — |
| 10 | `createAmbulanceMission` | POST | `/api/v1/hospitals/ambulances/missions` | ALL(ambulance.mission.assign) | required |
| 11 | `getAmbulanceMission` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}` | ANY(ambulance.mission.read.assigned, ambulance.history.read) | — |
| 12 | `acceptAmbulanceMission` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/accept` | ALL(ambulance.mission.respond) | required |
| 13 | `cancelAmbulanceMission` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/cancel` | ALL(ambulance.mission.assign) | required |
| 14 | `completeAmbulanceTransport` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/complete` | ALL(ambulance.mission.complete) | required |
| 15 | `declineAmbulanceMission` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/decline` | ALL(ambulance.mission.respond) | required |
| 16 | `departOnAmbulanceMission` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/depart` | ALL(ambulance.mission.execute) | required |
| 17 | `selectAmbulanceTransportDestination` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/destination` | ALL(ambulance.destination.manage) | required |
| 18 | `arriveAtAmbulanceTransportDestination` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/destination/arrive` | ALL(ambulance.mission.execute) | required |
| 19 | `setAmbulanceTransportEstimate` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/eta` | ALL(ambulance.eta.update) | required |
| 20 | `getAmbulanceTransportHandover` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/handover` | ALL(ambulance.clinical.read) | — |
| 21 | `clarifyAmbulanceTransportHandover` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/handover/clarifications` | ALL(ambulance.handover.submit) | required |
| 22 | `prepareAmbulanceTransportHandover` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/handover/prepare` | ALL(ambulance.handover.submit) | required |
| 23 | `listAmbulanceTransportHandoverRevisions` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/handover/revisions` | ALL(ambulance.clinical.read) | — |
| 24 | `submitAmbulanceTransportHandover` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/handover/submit` | ALL(ambulance.handover.submit) | required |
| 25 | `listAmbulanceMissionHistory` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/history` | ALL(ambulance.history.read) | — |
| 26 | `getAmbulanceMissionPosition` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/location` | ALL(ambulance.location.read) | — |
| 27 | `publishAmbulanceMissionPosition` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/location` | ALL(ambulance.location.publish) | required |
| 28 | `endAmbulanceMissionWithoutTransport` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/no-transport` | ALL(ambulance.mission.complete) | required |
| 29 | `getAmbulancePrehospitalEncounter` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/patient-encounter` | ALL(ambulance.clinical.read) | — |
| 30 | `registerAmbulancePrehospitalEncounter` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/patient-encounter` | ALL(ambulance.patient.register) | required |
| 31 | `pickUpAmbulancePatient` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/pickup` | ALL(ambulance.patient.register) | required |
| 32 | `submitAmbulanceTransportPrearrival` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/prearrival` | ALL(ambulance.prearrival.submit) | required |
| 33 | `listAmbulancePrehospitalEvidence` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/prehospital-evidence` | ALL(ambulance.clinical.read) | — |
| 34 | `recordAmbulancePrehospitalAssessment` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/prehospital-evidence/assessments` | ALL(ambulance.assessment.record) | required |
| 35 | `recordAmbulancePrehospitalIntervention` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/prehospital-evidence/interventions` | ALL(ambulance.intervention.record) | required |
| 36 | `reassignAmbulanceMission` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/reassign` | ALL(ambulance.mission.assign) | required |
| 37 | `getAmbulanceMissionScene` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/scene` | ALL(ambulance.location.read) | — |
| 38 | `recordAmbulanceMissionScene` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/scene` | ALL(ambulance.mission.execute) | required |
| 39 | `arriveAtAmbulanceMissionScene` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/scene/arrive` | ALL(ambulance.mission.execute) | required |
| 40 | `requestAmbulanceMissionSupport` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/support` | ALL(ambulance.support.request) | required |
| 41 | `listAmbulanceMissionTrajectory` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/trajectory` | ALL(ambulance.location.read) | — |
| 42 | `getAmbulanceTransport` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/transport` | ANY(ambulance.mission.read.assigned, ambulance.history.read) | — |
| 43 | `listAmbulanceTransportEvents` | GET | `/api/v1/hospitals/ambulances/missions/{missionId}/transport-history` | ALL(ambulance.history.read) | — |
| 44 | `startAmbulanceTransport` | POST | `/api/v1/hospitals/ambulances/missions/{missionId}/transport/start` | ALL(ambulance.mission.execute) | required |
| 45 | `listEligibleAmbulancePersonnel` | GET | `/api/v1/hospitals/ambulances/personnel` | ALL(ambulance.crew.manage) | — |
| 46 | `getOwnAmbulancePersonnel` | GET | `/api/v1/hospitals/ambulances/personnel/me` | ALL(ambulance.crew.operate) | — |
| 47 | `listAmbulanceShifts` | GET | `/api/v1/hospitals/ambulances/shifts` | ALL(ambulance.fleet.read) | — |
| 48 | `activateAmbulanceShift` | POST | `/api/v1/hospitals/ambulances/shifts` | ALL(ambulance.shift.manage) | required |
| 49 | `getAmbulanceShift` | GET | `/api/v1/hospitals/ambulances/shifts/{shiftId}` | ALL(ambulance.fleet.read) | — |
| 50 | `listAmbulanceReadinessChecklist` | GET | `/api/v1/hospitals/ambulances/shifts/{shiftId}/checklist` | ALL(ambulance.equipment.inspect) | — |
| 51 | `completeAmbulanceShift` | POST | `/api/v1/hospitals/ambulances/shifts/{shiftId}/complete` | ALL(ambulance.shift.manage) | required |
| 52 | `listAmbulanceInspections` | GET | `/api/v1/hospitals/ambulances/shifts/{shiftId}/inspections` | ALL(ambulance.equipment.inspect) | — |
| 53 | `recordAmbulanceInspection` | POST | `/api/v1/hospitals/ambulances/shifts/{shiftId}/inspections` | ALL(ambulance.equipment.inspect) | required |
| 54 | `listAmbulanceInspectionItems` | GET | `/api/v1/hospitals/ambulances/shifts/{shiftId}/inspections/{inspectionId}/items` | ALL(ambulance.equipment.inspect) | — |
| 55 | `confirmAmbulanceReadiness` | POST | `/api/v1/hospitals/ambulances/shifts/{shiftId}/readiness` | ALL(ambulance.readiness.confirm) | required |
| 56 | `getAmbulanceRecovery` | GET | `/api/v1/hospitals/ambulances/shifts/{shiftId}/recovery` | ALL(ambulance.equipment.inspect) | — |
| 57 | `confirmAmbulanceRecovery` | POST | `/api/v1/hospitals/ambulances/shifts/{shiftId}/recovery/confirm` | ALL(ambulance.readiness.confirm) | required |
| 58 | `recordAmbulanceRecoveryInspection` | POST | `/api/v1/hospitals/ambulances/shifts/{shiftId}/recovery/inspections` | ALL(ambulance.equipment.inspect) | required |
| 59 | `withdrawAmbulanceMissionSupport` | POST | `/api/v1/hospitals/ambulances/support-requests/{supportRequestId}/withdraw` | ALL(ambulance.support.request) | required |
| 60 | `listAmbulanceVehicles` | GET | `/api/v1/hospitals/ambulances/vehicles` | ALL(ambulance.fleet.read) | — |
| 61 | `registerAmbulanceVehicle` | POST | `/api/v1/hospitals/ambulances/vehicles` | ALL(ambulance.fleet.manage) | required |
| 62 | `getAmbulanceVehicle` | GET | `/api/v1/hospitals/ambulances/vehicles/{vehicleId}` | ALL(ambulance.fleet.read) | — |
| 63 | `listAmbulanceVehicleHistory` | GET | `/api/v1/hospitals/ambulances/vehicles/{vehicleId}/history` | ALL(ambulance.fleet.read) | — |
| 64 | `setAmbulanceMaintenanceState` | POST | `/api/v1/hospitals/ambulances/vehicles/{vehicleId}/maintenance` | ALL(ambulance.fleet.manage) | required |
| 65 | `setAmbulanceOperationalRestriction` | POST | `/api/v1/hospitals/ambulances/vehicles/{vehicleId}/operational-restriction` | ALL(ambulance.availability.manage) | required |
| 66 | `retireAmbulanceVehicle` | POST | `/api/v1/hospitals/ambulances/vehicles/{vehicleId}/retire` | ALL(ambulance.fleet.manage) | required |

### Emergency Dispatch (25)

| # | operationId | Method | Path | x-authorization | Idempotency-Key |
|---|---|---|---|---|---|
| 1 | `listEmergencyDispatchAmbulances` | GET | `/api/v1/hospitals/emergency-dispatch/available-ambulances` | ALL(emergency.resource.read) | — |
| 2 | `listEmergencyDispatchCases` | GET | `/api/v1/hospitals/emergency-dispatch/cases` | ALL(emergency.case.read) | — |
| 3 | `registerEmergencyDispatchCase` | POST | `/api/v1/hospitals/emergency-dispatch/cases` | ALL(emergency.case.create) | required |
| 4 | `getEmergencyDispatchCase` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}` | ALL(emergency.case.read) | — |
| 5 | `recordEmergencyDispatchClassification` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/classifications` | ALL(emergency.classification.record) | required |
| 6 | `closeEmergencyDispatchCase` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/close` | ALL(emergency.case.close) | required |
| 7 | `coordinateEmergencyDispatchCase` | PATCH | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/coordination` | ALL(emergency.case.manage) | required |
| 8 | `listEmergencyDispatchHistory` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/history` | ALL(emergency.audit.read) | — |
| 9 | `listEmergencyDispatchLocations` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/locations` | ALL(emergency.case.read) | — |
| 10 | `recordEmergencyDispatchLocation` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/locations` | ALL(emergency.location.verify) | required |
| 11 | `listEmergencyDispatchMissions` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions` | ALL(emergency.case.read, ambulance.mission.read.assigned) | — |
| 12 | `assignEmergencyDispatchMission` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions` | ALL(emergency.mission.assign, ambulance.mission.assign) | required |
| 13 | `linkEmergencyDispatchMission` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/link` | ALL(emergency.mission.assign, ambulance.mission.assign) | required |
| 14 | `getEmergencyDispatchMission` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}` | ALL(emergency.case.read, ambulance.mission.read.assigned) | — |
| 15 | `cancelEmergencyDispatchMission` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/cancel` | ALL(emergency.mission.assign, ambulance.mission.assign) | required |
| 16 | `getEmergencyDispatchPosition` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/location` | ALL(emergency.case.read, ambulance.mission.read.assigned, ambulance.location.read) | — |
| 17 | `listEmergencyDispatchMessages` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/messages` | ALL(emergency.communication, ambulance.mission.read.assigned) | — |
| 18 | `sendEmergencyDispatchMessage` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/messages` | ALL(emergency.communication, ambulance.mission.read.assigned) | required |
| 19 | `acknowledgeEmergencyDispatchMessage` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/messages/{messageId}/acknowledge` | ALL(emergency.communication, ambulance.mission.read.assigned) | required |
| 20 | `reassignEmergencyDispatchMission` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/reassign` | ALL(emergency.mission.assign, ambulance.mission.assign) | required |
| 21 | `getEmergencyDispatchGrant` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/sharing` | ALL(emergency.case.read, emergency.sharing.manage) | — |
| 22 | `offerEmergencyDispatchSharing` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/sharing` | ALL(emergency.sharing.manage, ambulance.mission.assign) | required |
| 23 | `revokeEmergencyDispatchSharing` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/sharing/{grantId}/revoke` | ALL(emergency.sharing.manage) | required |
| 24 | `coordinateEmergencyDispatchSupport` | POST | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/support` | ALL(emergency.support.coordinate, ambulance.mission.assign) | required |
| 25 | `listEmergencyDispatchTrajectory` | GET | `/api/v1/hospitals/emergency-dispatch/cases/{caseId}/missions/{missionId}/trajectory` | ALL(emergency.case.read, ambulance.mission.read.assigned, ambulance.location.read) | — |

### Emergency Team (39)

| # | operationId | Method | Path | x-authorization | Idempotency-Key |
|---|---|---|---|---|---|
| 1 | `declareEmergencyReceivingAvailability` | POST | `/api/v1/hospitals/emergency-team/availability` | ALL(emergency.team.acknowledge) | required |
| 2 | `listEmergencyReceivingCases` | GET | `/api/v1/hospitals/emergency-team/cases` | ALL(emergency.incoming.read) | — |
| 3 | `getEmergencyReceivingCase` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}` | ALL(emergency.incoming.read) | — |
| 4 | `listEmergencyReceivingAlerts` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/alerts` | ALL(emergency.incoming.acknowledge) | — |
| 5 | `processEmergencyReceivingAlert` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/alerts/{reportId}/receipt` | ALL(emergency.incoming.acknowledge) | required |
| 6 | `observeEmergencyReceivingArrival` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/arrivals` | ALL(emergency.arrival.confirm) | required |
| 7 | `acceptEmergencyReceivingHandover` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/handover/acceptance` | ALL(emergency.handover.accept, emergency.responsibility.transfer) | required |
| 8 | `getEmergencyReceivingHandoverEvidence` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/handover/evidence` | ALL(emergency.handover.review) | — |
| 9 | `listEmergencyReceivingHandoverReviews` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/handover/reviews` | ALL(emergency.handover.review) | — |
| 10 | `reviewEmergencyReceivingHandover` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/handover/reviews` | ALL(emergency.handover.review) | required |
| 11 | `listEmergencyReceivingHandoverRevisions` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/handover/revisions` | ALL(emergency.handover.review) | — |
| 12 | `getEmergencyReceivingTransfer` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/handover/transfer` | ALL(emergency.handover.accept) | — |
| 13 | `listEmergencyReceivingHistory` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/history` | ALL(emergency.incoming.read) | — |
| 14 | `listEmergencyReceivingMessages` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/messages` | ALL(emergency.communication) | — |
| 15 | `sendEmergencyReceivingMessage` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/messages` | ALL(emergency.communication) | required |
| 16 | `acknowledgeEmergencyReceivingMessage` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/messages/{messageId}/acknowledge` | ALL(emergency.communication) | required |
| 17 | `respondToEmergencyReceivingOffer` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/offer-response` | ALL(emergency.incoming.acknowledge) | required |
| 18 | `assignEmergencyReceivingPreparation` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/preparations` | ALL(emergency.team.assign) | required |
| 19 | `recordEmergencyReceivingPreparation` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/preparations/{preparationId}/evidence` | ALL(emergency.team.acknowledge) | required |
| 20 | `confirmEmergencyReceivingReadiness` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/readiness` | ALL(emergency.readiness.confirm) | required |
| 21 | `releaseEmergencyReceivingResources` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/resource-releases` | ALL(emergency.team.assign) | required |
| 22 | `listEmergencyReceivingResources` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/resources` | ALL(emergency.team.assign) | — |
| 23 | `listEmergencyReceivingReservations` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/room-reservations` | ALL(emergency.incoming.read) | — |
| 24 | `reserveEmergencyReceivingRoom` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/room-reservations` | ALL(emergency.room.reserve) | required |
| 25 | `requestEmergencyReceivingSpecialist` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/specialist-requests` | ALL(emergency.specialist.manage) | required |
| 26 | `assignEmergencyReceivingSpecialist` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/specialist-requests/{requestId}/assignment` | ALL(emergency.specialist.manage) | required |
| 27 | `cancelEmergencyReceivingSpecialist` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/specialist-requests/{requestId}/cancellation` | ALL(emergency.specialist.manage) | required |
| 28 | `respondToEmergencyReceivingSpecialist` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/specialist-requests/{requestId}/response` | ALL(emergency.specialist.respond) | required |
| 29 | `acknowledgeEmergencyReceivingAssignment` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/team-acknowledgements` | ALL(emergency.team.acknowledge) | required |
| 30 | `listEmergencyReceivingAssignments` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/team-assignments` | ALL(emergency.incoming.read) | — |
| 31 | `assignEmergencyReceivingTeam` | POST | `/api/v1/hospitals/emergency-team/cases/{incomingId}/team-assignments` | ALL(emergency.team.assign) | required |
| 32 | `listEmergencyReceivingMembers` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/team-assignments/{assignmentId}/members` | ALL(emergency.incoming.read) | — |
| 33 | `getEmergencyReceivingTracking` | GET | `/api/v1/hospitals/emergency-team/cases/{incomingId}/tracking` | ALL(emergency.incoming.acknowledge) | — |
| 34 | `listEmergencyReceivingHandovers` | GET | `/api/v1/hospitals/emergency-team/handovers` | ALL(emergency.handover.review) | — |
| 35 | `listEmergencyReceivingPersonnel` | GET | `/api/v1/hospitals/emergency-team/personnel` | ALL(emergency.team.assign) | — |
| 36 | `configureEmergencyReceivingPreparation` | POST | `/api/v1/hospitals/emergency-team/preparation-definitions` | ALL(emergency.resources.configure) | required |
| 37 | `configureEmergencyReceivingTeam` | POST | `/api/v1/hospitals/emergency-team/teams` | ALL(emergency.resources.configure) | required |
| 38 | `configureEmergencyReceivingTeamMember` | POST | `/api/v1/hospitals/emergency-team/teams/{teamId}/members` | ALL(emergency.resources.configure) | required |
| 39 | `configureEmergencyReceivingUnit` | POST | `/api/v1/hospitals/emergency-team/unit` | ALL(emergency.resources.configure) | required |
