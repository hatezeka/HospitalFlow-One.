# Authorization and privacy — the four Emergency areas (P16.07)

This document covers the 130 Ambulance and Emergency operations of the pinned INT-01 OpenAPI, grouped by delivery:

- **P16.07-A:** ambulance fleet, crews and readiness (29);
- **P16.07-B:** ambulance missions and transport (37);
- **P16.07-C:** Emergency Dispatch (25);
- **P16.07-D:** Emergency Team, the receiving side (39).

Every statement below names its test evidence. The backend is the authority for every decision. The app only decides what to **present**, and it fails closed.

## Common rules (all four areas)

| Rule | Implementation | Evidence |
|---|---|---|
| Permission = published operation codes. Perspectives are derived from `x-authorization` (`canOp`, ALL / ANY), never from role names. | `ambulance-access.ts`, `dispatch-access.ts`, `team-access.ts` | `em-units`, `em-dispatch-units`, `em-team-units` (role-like codes grant nothing) |
| Presentation ⇔ server. A command is offered only when the caller's codes authorize it, and an operation the codes do not authorize is refused (403) by the MOCK. | `canPresentOperation` vs MOCK `x-authorization` | A: `em-scenarios` O (7 actors); B: `em-mission-scenarios` O (4 actors × 37); C: `em-dispatch-scenarios` O (6 actors × 25); D: `em-team-scenarios` O (7 actors × 39) |
| A denied screen or deep link sends zero protected requests. A malformed identifier is denied before any request. | `OpsScreen` / `EmScreen` `allowed`, `isBackendUuid` | `em-ui`, `em-mission-ui`, `em-dispatch-ui`, `em-team-ui` "denied … start zero protected requests" |
| Detail screens are never resumed from a launch deep link; only fixed list screens are resumable. | `route-targets.ts` | U suites "resumable paths"; `em-team-units` "lists are resumable; case screens are not" |
| Every call carries the verified `X-Hospital-Id` and every command carries an Idempotency-Key. Reads carry no key. | `useHospitalApi`, CommandRunner / `useIdempotentCommand` | P scenarios "headers" in B, C, D |
| Hospital isolation. Another hospital's identifiers are refused, or nothing is found. | MOCK hospital scoping | A O; B O; C O; D O "another department sees nothing; another hospital is refused or finds nothing" |
| Revocation and context changes discard late answers, and stale responses are never shown. | `useApiResource` keys, the session's hospital context | Q scenarios in B, D ("a late answer for another case is discarded") |
| Synthetic data only: identifiers `5e700000-…`, synthetic actors and hospitals, no real patient. | `src/test-utils/emergency-backend.ts` | all suites |
| No secrets. No service key is in the app, and none is in these documents or tests. | — | `security-invariants.test.ts` (unchanged) |

## P16.07-A — fleet, crews, readiness

- **Who acts.** The operation codes (`ambulance.fleet.*`, `ambulance.crew.*`, `ambulance.shift.manage`, `ambulance.equipment.inspect`, `ambulance.readiness.confirm`) decide what is offered. The server-returned own personnel record (`getOwnAmbulancePersonnel`) and crew membership rows decide who acts.
- **Privacy.** Personnel are identified by synthetic staff identifiers. No personal contact data is published or shown.
- **Evidence:**
  - `em-scenarios.test.ts` A, B, O, P;
  - `em-ui.test.tsx` (denied deep links × 6, detail not resumed).

## P16.07-B — missions, transport, sender handover

- **Who acts.** The crew role comes from server membership rows. The lead accepts and declines. The clinician records clinical evidence and the handover. The driver is refused both.
- **Location codes.** `ambulance.location.read` and `ambulance.location.publish` are separate codes.
- **Privacy:**
  - the prehospital encounter publishes identifiers and kinds only, with no clinical free text;
  - an unverified patient identity is shown as such;
  - position and trajectory are shown as reported, with accuracy, and never imply arrival.
- **Evidence:**
  - `em-mission-scenarios.test.ts` C, J (driver refused), O (4 actors × 37), P;
  - `em-mission-ui.test.tsx` (outsider × 4, driver × 3, malformed id).

## P16.07-C — Emergency Dispatch

- **Who acts:**
  - Several operations need codes from BOTH domains (`emergency.*` AND `ambulance.*`). One domain alone is refused.
  - The classifier attestation is restricted to the DESIGNATED person (server context), and no clinical value is suggested or pre-selected.
  - Closure is a separate authority (`emergency.case.close`).
- **Privacy:**
  - the report is registered with identity `UNKNOWN`;
  - the attestation author is not published (shown as "not published");
  - the sharing grant scope is `EMERGENCY_COORDINATION_V1` (emergency coordination only), shown as text.
- **Evidence:**
  - `em-dispatch-scenarios.test.ts` F (dispatcher and other doctor 403), O (6 actors × 25, cross-domain), N;
  - `em-dispatch-ui.test.tsx` (outsider × 7, emergency-only × 2, malformed × 2, doctor on registration).

## P16.07-D — Emergency Team (receiving side)

| Rule | Implementation | Evidence |
|---|---|---|
| 13 perspectives from codes. The Emergency Doctor, Emergency Nurse, coordinator and unit administrator are code sets. | `teamPerspectives` | `em-team-units` "perspectives and screens from codes only"; `em-team-scenarios` O "the crew holds no receiving perspective …" |
| All 39 operations: presentation ⇔ server for doctor, nurse, coordinator, administrator, specialist, crew and dispatcher. | `canOp` vs MOCK | `em-team-scenarios` O (39 × 7) |
| Department isolation. A professional of another department sees no case, and commands are refused. Another hospital finds nothing. | MOCK: the case department; staff of the hospital | `em-team-scenarios` O "another department sees nothing; another hospital is refused or finds nothing" |
| Acceptance needs BOTH `emergency.handover.accept` AND `emergency.responsibility.transfer`. With one of them it is neither offered nor accepted, and a nurse cannot accept. | `acceptanceBlockers` (`permission`), MOCK `x-authorization` | `em-team-units`; `em-team-scenarios` K; `em-team-ui` "BOTH acceptance codes are needed" |
| Server context decides the actor:<br>• own member row (acknowledgement);<br>• assigned member with the code of the stored kind (preparation evidence);<br>• personal specialist (response);<br>• accepting doctor (transfer receipt). | MOCK checks; the UI shows refusals as returned | `em-team-scenarios` H (individual acknowledgement, specialist lifecycle), O (preparation evidence), K (receipt is the accepting doctor's) |
| Room release and replacement need the published extra codes. | `canRelease`, `canReplaceRoom` | `em-team-units`; `em-team-scenarios` O "release of a room additionally needs emergency.room.reserve" |
| Revocation of the sender's grant. The case leaves the queue, publishes no mission context and accepts no command except release and specialist cancellation. | MOCK | `em-team-scenarios` O "revocation"; `em-e2e-scenarios` N |
| Denied and malformed deep links (`/emergency-team`, lists, case, tracking, room, handover; a nurse on configuration) start zero `/emergency-team` requests. | `TeamScreen` / `IncomingFrame` `allowed` + `isBackendUuid` | `em-team-ui` (outsider × 9, malformed × 2, nurse × 1) |
| No autonomous clinical decision:<br>• nothing is pre-selected (review action and reason, arrival observation, preparation result, availability, message kind, configuration yes/no);<br>• readiness is evaluated by the backend;<br>• no suggestion UI. | screens; `team-presentation.ts` | `em-team-ui` "nothing is pre-selected or suggested", arrival choice unchecked; `em-team-scenarios` H (readiness) |

### Privacy on the receiving side

- **The mission context is minimal:**
  - identifiers, phase, version and the scope `EMERGENCY_COORDINATION_V1`;
  - published only to an acknowledged receiver (null before acknowledgement, and after revocation).
  - Evidence: `em-e2e-scenarios` L; `em-team-scenarios` O revocation.
- **No clinical content.** The handover evidence carries care evidence KINDS and times only, and the UI shows exactly that. The transfer receipt shows identifiers and the instant.
- **The receiving patient identity and encounter** are created by the backend in the acceptance. The UI never registers anything in Care.
- **Messages** are structured kinds only (no free text) and are addressed to the current crew.
- **The history is minimized:** event types and resource references, shown as returned.

### Open points that touch authorization (`EMERGENCY_TEAM_LIFECYCLE.md` § Open questions)

1. **Workspace visibility is hospital-wide.** A dispatcher holding `emergency.communication` sees the `emergencyTeam` workspace (communicator perspective), because codes are hospital-wide. The server scopes receiving reads to receiving staff and answers 404. This is asserted in `em-team-scenarios` O: the dispatcher's perspective is `['communicator']`.
2. **One read publishes resource identifiers.** Preparation ids, rooms and specialist requests are published only by `listEmergencyReceivingResources` (`emergency.team.assign`). A nurse, a room-only coordinator or a specialist without that code cannot discover them in the UI. The screens say so and send nothing.
