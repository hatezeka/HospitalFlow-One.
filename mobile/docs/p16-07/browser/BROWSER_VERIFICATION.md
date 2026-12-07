# P16.07 — Browser verification (actual Chrome, synthetic data)

Recorded on 2026-12-07 on the Windows workstation, on `feature/hospitalflow-one-frontend` (HEAD `77f09c1` plus the uncommitted P16.07 working tree). Results file: [`web-verification-results.json`](web-verification-results.json) (generated 2026-12-07T20:43:46.100Z).

## Environment

| Item | Value |
|---|---|
| Browser | Google Chrome 159.0.8154.59 (installed) via playwright-core, headless, `deviceScaleFactor` 2, height 844 px |
| Widths | 390 px and 320 px |
| Languages / themes | `sq` and `en` / light and dark (preference store and `prefers-color-scheme`) |
| Device time zone | Europe/Tirane by default; Asia/Tokyo for the hospital-zone leak checks (W22, W46c) |
| Hospital time zone | Europe/Berlin (returned by the synthetic hospital metadata) |
| Application | `CI=1 npx expo export --platform web` with the synthetic `EXPO_PUBLIC_*` values of `tools/web-verification/README.md`, served from loopback |
| Backends | in-process labelled MOCKS only: `ops-backend`, `nursing-backend`, and for P16.07 `emergency-backend` (130 operations); synthetic Supabase Auth |
| Data | synthetic only: `5e000000-` (P16.06/P16.05) and `5e700000-` (P16.07) identifiers, synthetic staff codes, vehicles `AMB-01`/`AMB-02`, coordinates `10.50000, 20.25000` |

This is a rendered-web verification. It is **not** a physical-device test, not a real backend, and proves nothing about PostgreSQL concurrency, real GPS hardware or real emergency services.

## Summary

| Scope | Pass | Fail | Not tested | Total |
|---|---|---|---|---|
| Top-level checks W01–W52 | 52 | 0 | 0 | 52 |
| Sub-checks (W21a–W21i, W43a–W51c) | 42 | 0 | 0 | 42 |

Exit code of the complete run: **0**. API calls answered: 1448. Layout issues recorded by the P16.06 matrix: none.

- The earlier controls are preserved: W01–W42 (P16.06.02) and W21 with W21a–W21i (P16.07 S-A) all pass unchanged in the same run.
- The P16.07 checks are W43–W52, with 33 lettered sub-checks.

## How the emergency flows are driven

- `harness-backend.ts` holds **one** `createEmergencyBackend` instance, so a fact created by one perspective is what the next perspective reads (crew → dispatch → receiving team).
- Emergency actors (`EM_ACTORS`) sign in to the emergency backend's own synthetic hospitals:
  - `EM.h1` for ambulance and dispatch;
  - `EM.receiving` for the Emergency Team.
- Their identity, permissions and hospital metadata are answered from their membership. Every other request goes to `emergency-backend.route` with that actor's codes and `staffId`.
- P16.06 actors and routing are unchanged.
- The upstream facts are created before the browser steps by the existing test-only flow drivers (`src/test-utils/emergency-*-flow.ts`), through the real typed client, each step as the actor the operation needs:
  - CREW-WEB1 on AMB-01 (DRV-01, CLN-01 lead): readiness evaluated; `MSN-WEB-1` driven to TRANSPORTING; linked to `CASE-WEB-1`; offered to the receiving hospital and acknowledged there; a crew ETA (+15 min, ± 300 s) and one crew-device position (± 12 m); receiving availability, team assignment and acknowledgements.
  - CREW-WEB2 on AMB-02 (DRV-02, CLN-02 lead): `CASE-WEB-2` (priority HIGH, classifier designated) with the dispatch mission `EMS-WEB-2` at ASSIGNED.
- Two later steps are also fixtures, because they belong to other actors between the browser steps:
  - the two mandatory receiving preparations, before W49c;
  - the crew's arrival at the destination and handover preparation, before W50a.
- **Every act the criteria are about is performed in the browser:**
  - acceptance, case registration and priority;
  - the classification attestation;
  - room reservation and the readiness request;
  - handover submission and the arrival observation;
  - review and acceptance;
  - mission completion and recovery;
  - case closure.

## Check results (top level)

| Id | Check | Result |
|---|---|---|
| W01 | Patient signs in; home offers Patient, Appointments and Cleaning entries | PASS |
| W02 | Booking screen states the authoritative hospital zone (Europe/Berlin) and shows the hospital | PASS |
| W03 | Patient books a CONSULT slot (availability marked non-guaranteed until the server answers; one POST /bookings/self) | PASS |
| W04 | Patient books an ECHO slot that requires confirmation (REQUESTED) | PASS |
| W05 | Patient sees both bookings in "My appointments" | PASS |
| W06 | Patient reschedules atomically: exactly one POST …/reschedule, no cancel and no new booking POST | PASS |
| W07 | Reception confirms the REQUESTED booking from the department queue | PASS |
| W08 | Reception checks in the confirmed CONSULT booking; no-show is not offered before the end | PASS |
| W09 | Doctor starts and completes the checked-in visit; history lists the events | PASS |
| W10 | Doctor calendar opens with the hospital zone and calendar revision | PASS |
| W11 | Patient creates an own cleaning request for the current encounter (no room choice) | PASS |
| W12 | Supervisor (department auto-selected, no worker record read) assigns worker CLN-01; priority offered with all three codes | PASS |
| W13 | Worker accepts, starts, records both mandatory items (PASS) and submits; approve is never offered to the worker | PASS |
| W14 | Supervisor inspects independently (approve) and closes the request | PASS |
| W15 | Patient sees the completed request; request history (needs cleaning.audit.read) is not shown or requested | PASS |
| W16 | Supervisor with two of three priority codes: priority hidden and the missing code is named | PASS |
| W17 | Patient in-app navigation to supervisor/worker/reception screens: access denied and zero protected requests | PASS |
| W18 | A launch deep link with a query string is not resumed after sign-in and starts no protected request | PASS |
| W19 | Existing Patient workspace still opens from the home screen | PASS |
| W20 | Existing Nursing workspace still opens for a nurse (home shell) | PASS |
| W21 | Existing Doctor workspace (P16.05) still reachable for an assigned doctor | PASS |
| W22 | Device time zone never replaces the hospital zone (device Asia/Tokyo, hospital Europe/Berlin) | PASS |
| W23 | Matrix sq-light-390: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W24 | Matrix sq-dark-390: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W25 | Matrix en-light-390: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W26 | Matrix en-dark-390: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W27 | Matrix sq-light-320: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W28 | Matrix sq-dark-320: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W29 | Matrix en-light-320: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W30 | Matrix en-dark-320: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow | PASS |
| W31 | Albanian and English render different, non-empty text (no missing translation keys shown) | PASS |
| W32 | Dark theme renders a dark background; light theme a light one | PASS |
| W33 | Web document language (<html lang>) follows the UI language (screen-reader pronunciation on web) | PASS |
| W34 | Touch targets at least 44×44 px on the matrix screens | PASS |
| W35 | Every API call carries a Bearer token (705 calls) | PASS |
| W36 | Every hospital-context call carries X-Hospital-Id (510 calls) | PASS |
| W37 | Every API call carries an X-Request-Id | PASS |
| W38 | Every idempotent mutation carries Idempotency-Key (18 writes); reads carry none | PASS |
| W39 | Every API path matches a published INT-01 operation | PASS |
| W40 | No non-synthetic host was contacted | PASS |
| W41 | Browser storage holds only preferences and the session keys (keys only recorded) | PASS |
| W42 | No uncaught page errors | PASS |
| W43 | P16.07 workspace entry by perspective; denied actors and deep links start zero emergency requests | PASS |
| W44 | Ambulance fleet, crew and shift screens show the server-evaluated state (list, empty, error + retry) | PASS |
| W45 | Mission assignment and execution: the crew lead accepts only after confirmation; the driver is not offered it | PASS |
| W46 | GPS, trajectory and ETA are attributed text with source, accuracy and uncertainty; times follow the hospital zone | PASS |
| W47 | Ambulance, Dispatch and Team screens at sq/en × light/dark × 390/320 px: no overflow, targets ≥ 44 px, language and theme follow the settings, no raw keys | PASS |
| W48 | Emergency Dispatch: case queue, registration, operational priority, human classification, monitoring and sharing | PASS |
| W49 | Emergency Team readiness: team, explicit room reservation (not occupancy), system-evaluated readiness | PASS |
| W50 | Arrival is not handover; the versioned handover is reviewed and accepted on the exact current version; responsibility moves only by the system | PASS |
| W51 | Mission completion, vehicle recovery and case closure are separate acts by separate authorities | PASS |
| W52 | P16.07 browser contexts reach only the synthetic backends: no blocked external host, no emergency-actor request outside the emergency and identity operations, no uncaught page or console error (resource errors are listed with the API answers that caused them) | PASS |

## P16.07 sub-checks (W43–W51) with recorded evidence

| Id | Check | Result | Recorded evidence |
|---|---|---|---|
| W43a | fleet manager, crew lead, dispatcher and receiving doctor each see and open their workspace (en, light, 390) | PASS | emFleet:[workspace-ambulances] emLead:[workspace-ambulances] emDispatcher:[workspace-ambulances,workspace-dispatch,workspace-emergencyTeam] rDoctor:[workspace-emergencyTeam] |
| W43b | a member without emergency codes sees no emergency workspace; /ambulance, /dispatch and /emergency-team deep links are denied with zero emergency requests | PASS | offered=none; denied 6/6; emergency requests=0 |
| W43c | a nurse is denied the Team configuration and a crew lead a malformed mission id, with zero new emergency requests | PASS | nurse configuration requests=0; malformed mission requests=0 |
| W44a | fleet manager: vehicles of the hospital only, availability as text | PASS | AMB-01=" AMB-01 · Synthetic unit one Registry: Active · Type ALS  On mission "; AMB-02=" AMB-02 · Synthetic unit two Registry: Active · Type ALS  Reserved "; other hospital listed=false |
| W44b | vehicle detail opens with its card and history | PASS |  AMB-02 · Synthetic unit two Ref. 00007202  Reserved Operational availability Reserved Administrative state Active Fleet type ALS Registered 2 Jan 2027, 09:00 |
| W44c | a filter without vehicles shows the empty state | PASS | ambulance-vehicles-empty |
| W44d | a server error shows the error state; "Try again" re-reads and recovers (no automatic retry) | PASS | injected=1; list reads until the error settled=1 (no automatic retry); after "Try again"=1 |
| W44e | shift manager: current shifts and crews with their members (driver, clinician lead) | PASS | shift2 listed=true; members=ambulance-member-DRV-01,ambulance-member-CLN-01 |
| W45a | crew lead of CREW-WEB2 sees EMS-WEB-2 (Assigned) and its separate responsibilities | PASS | row=" Mission EMS-WEB-2 Created 27 Mar 2027, 23:00 · vehicle AMB-02  Assigned "; other crew's mission listed=false; boundaries="A position never confirms arrival. Arrival is not the handover. Pickup is custody, not clinical transfer. Only the recei" |
| W45b | acceptance: no request before the confirmation; then exactly one POST with the read version and an Idempotency-Key | PASS | before confirm=0; posts=1; body={"version":1}; key=present; status=ACCEPTED |
| W45c | the driver of CREW-WEB1 sees MSN-WEB-1 without the lead-only commands | PASS | lead-only commands shown=none; posts=0 |
| W46a | location: the crew-device position with measurement time, accuracy and source; no map; a position never confirms arrival | PASS | card=" Last reported position  Current Reported coordinates 10.50000, 20.25000 Source Crew device (explicit publication) Measured 27 Mar 2027, 23:00 (27 Mar 2027, 22:00 UTC) Received 27 Mar 2027, 23:00 (2"; trajectory section=true; map elements={"canvas":0,"iframe":0,"mapImages":0,"mapLinks":0} |
| W46b | transport: the estimate shows its source, ± uncertainty and "never a guarantee"; arrival only by the explicit operation | PASS | eta=" Estimated arrival  Current Estimate 27 Mar 2027, 23:15 (27 Mar 2027, 22:15 UTC) Source Crew estimate Estimated at 27 Mar 2027, 23:00 (27 Mar 2027, 22:00 UTC)"; not-guarantee="An estimate, never a guarantee of arrival time."; arrival rule=true |
| W46c | with the device in Asia/Tokyo, mission, case and incoming times render in the hospital zone (Europe/Berlin) | PASS | emLead: Berlin 23:00 shown=true, Tokyo 07:00 shown=false; emDispatcher: Berlin 23:00 shown=true, Tokyo 07:00 shown=false; rDoctor: Berlin 23:00 shown=true, Tokyo 07:00 shown=false |
| W47a | ambulance: home, mission, transport in 8 combinations | PASS | 24 screen renders clean |
| W47b | dispatch: home, case, monitoring in 8 combinations | PASS | 24 screen renders clean |
| W47c | team: home, cases, case, tracking in 8 combinations | PASS | 32 screen renders clean |
| W48a | the queue lists the open cases with status and operational priority as text | PASS | CASE-WEB-2=" Case CASE-WEB-2 Operational priority: High · registered 27 Mar 2027, 23:00  Coordinating "; CASE-WEB-1 listed=true |
| W48b | registration: identity unknown, no priority pre-selected; one POST with the contract body; lands on the case | PASS | pre-selected=none; body={"reference":"CASE-WEB-3","patientIdentity":"UNKNOWN"}; card=" Case CASE-WEB-3  Reported Operational priority Operational priority: Normal Registered 27 Mar 202" |
| W48c | operational priority is a dispatcher setting chosen explicitly; no clinical value is suggested | PASS | pre-selected priority=none (current value shown); server priority=URGENT; no-suggestion statement=true |
| W48d | mission monitoring: crew ETA with source, ± uncertainty, "never a guarantee"; the position as reported; reads only | PASS | eta=" Estimated arrival  Current Estimate 27 Mar 2027, 23:15 (27 Mar 2027, 22:15 UTC) Source Crew estim"; position=" Last reported position  Current Reported coordinates 10.50000, 20.25000 Sourc"; custody=" Custody and responsibility  In ambulance custody Vehicle "; writes=0; map={"canvas":0,"iframe":0,"mapImages":0,"mapLinks":0} |
| W48e | destination sharing: the grant scope and state are shown; diversion is an explicit revoke of the exact grant | PASS | grant=" Grant 00000098  Acknowledged by receiver Scope EMERGENCY_COORDINATION_V1 (emergency coordination only) Created 27 Mar 2027, 23:00 (27 Mar"; diversion="Diversion: the crew changes the destination; the earlier grant no longer applies to it. Revoke the e" |
| W48f | classification: the designated emergency doctor chooses explicitly (nothing pre-selected), confirms; the attestation is shown | PASS | pre-selected=none; submit before choice=false; before confirm=0; posts=1; card=" Human assessment recorded Revision 1 Recorded 27 Mar 2027, 23:01 (27 Mar 2027, 22:01 UTC) Currentl" |
| W49a | the coordinator opens the incoming case from the queue; the assigned team is shown | PASS | readiness shown "Not ready"=true; current assignment row=" Assignment 00000131 · team 00008501 27 Mar 2027, 23:00 (27 Mar 2027, 22:00 UTC) · by 00008121 · re" |
| W49b | room reservation: a free room is chosen explicitly, confirmed, sent once with an Idempotency-Key; occupancy is not inferred | PASS | before confirm=0; posts=1 (reserveEmergencyReceivingRoom); key=present; active reservations=1 |
| W49c | after the preparations are recorded, the coordinator asks the system to confirm readiness; the result is what the system returns | PASS | server ready=true; header=" Incoming case 00000102  Acknowledged Department 00008001 Offered 27 Mar 2027, 23:00 (27 Mar 2027, 22:00 UTC) Acknowledged 27 Mar 2027, 23" |
| W50a | the crew lead submits the prepared handover after confirmation; submission does not transfer responsibility | PASS | before confirm=0; posts=1; card=" Sender handover  Submitted, awaiting acceptance Record Ref. 00000558 Selection 00000063 Prepared "; custody=IN_AMBULANCE_CUSTODY |
| W50b | the nurse observes the arrival explicitly (nothing pre-selected), confirms; custody stays with the crew and nothing is accepted | PASS | pre-selected=none; command before choice=false; before confirm=0; posts=1; latest="Arrival observed · 27 Mar 2027, 23:01 (27 Mar 2027, 22:01 UTC) · by 00008111"; acceptance posts=0; custody=IN_AMBULANCE_CUSTODY |
| W50c | the doctor reviews explicitly (no decision pre-selected); acceptance is blocked until the version is reviewed; a review is not acceptance | PASS | not-reviewed blocker=true; accept offered before review=false; pre-selected=none; review body={"version":11,"handoverVersion":1,"action":"REVIEWED"}; acceptance posts=0 |
| W50d | acceptance names the exact version, needs confirmation, is sent once; the transfer is then shown from the system | PASS | exact=" Version 1 will be accepted. The evidence is read again and verified before sen"; before confirm=0; posts=1; body={"version":12,"handoverVersion":1}; custody=TRANSFERRED; transfer=" Responsibility transfer  Transferred Transferred at 27 Mar 2027, 23:01 (27 Mar 2027, 22:01 UTC) T" |
| W51a | the crew lead completes the transferred mission after confirmation | PASS | before confirm=0; status=COMPLETED; vehicle after completion=RECOVERY_REQUIRED (not yet available) |
| W51b | recovery: inspection evidence, then the explicit confirmation; only then the server makes the vehicle available | PASS | after inspection=RECOVERY_REQUIRED; after confirmation=AVAILABLE; fleet row=" AMB-01 · Synthetic unit one Registry: Active · Type ALS  Available " |
| W51c | the separate closing authority sees what the system returns: closure offered only without obligations, an outcome chosen explicitly | PASS | pre-selected=none; status=CLOSED; card=" Case CASE-WEB-1  Closed Operational priority Operational priority: Normal Registered 27 Mar 2027," |

## Layout matrix (W47)

- **Combinations:** 3 areas × 2 languages × 2 themes × 2 widths, giving 80 screen renders.
- **Ambulance** (crew lead): home, mission detail, transport with ETA.
- **Dispatch** (dispatcher): home, case detail, mission monitoring.
- **Team** (receiving doctor): home, incoming queue, incoming case, tracking with position and ETA.
- **Each render is checked for:**
  - horizontal overflow = 0 px;
  - no element past the viewport;
  - every button ≥ 44 × 44 px;
  - `<html lang>` equals the chosen language;
  - background luminance matches the theme;
  - no raw `em.*` / `ops.*` key in the text.
- **Result:** W47a PASS (24 screen renders clean); W47b PASS (24 screen renders clean); W47c PASS (32 screen renders clean)

## Network isolation and request discipline (W52, and W40 for the whole run)

Recorded result: 49 emergency contexts; 364 emergency API requests (14 writes); without Bearer=0; X-Hospital-Id not the actor's hospital=0; without X-Request-Id=0; Idempotency-Key present where the operation does not require it or missing where it does=0; blocked external requests=0; unrouted=0; non-2xx answers={"listAmbulanceVehicles 500":1,"getEmergencyReceivingTransfer 404":2}; console resource errors=3; other page/console errors=0

Notes on the non-2xx answers:

- `listAmbulanceVehicles 500` is the one fault injected deliberately in W44d.
- `getEmergencyReceivingTransfer 404` is the documented answer before a transfer exists. The handover screen reads it before acceptance.
- These three answers are the three browser console "Failed to load resource" lines. No uncaught page error and no other console error occurred.

## Harness changes (all inside `mobile/tools/web-verification/`)

| File | Change |
|---|---|
| `harness-backend.ts` | `EM_ACTORS` (12 synthetic emergency actors, including one without emergency codes); routing of emergency actors to one shared `emergency-backend`; `seedEmergency`, `emPreparations`, `emArriveAndPrepare` fixtures through the flow drivers; `emFaultOnce`, because `em.fault` applies only to the backend's own fetch path; `emUnrouted` records any emergency-actor request outside the emergency operations |
| `build-backend.mjs` | Replaces exactly one module in the Node bundle, `@/session/SessionProvider`, with a stub that throws if called. The flow drivers import the feature API factories, whose modules also export React hooks the harness never calls |
| `checks/emergency.mjs` | New: W43–W52 |
| `run.mjs` | Runs the emergency module (`HF1_WEB_ONLY=emergency` selects it alone) and names the emergency mock in the results environment |
| `README.md` | Documents the module, the actors, the selection value and the stub |

No product code was changed by this verification. No dependency was added: `playwright-core` 1.65.2 and `esbuild` 0.28.2 live in an external tools folder.

## Iterations (recorded honestly)

| Run | Exit | Outcome |
|---|---|---|
| Emergency only, first | 1 | Three failures, all in the harness or the expectations, none in the product: W44d (the fault was set through `em.fault`, which the harness path bypasses, so nothing was injected); W49a (expected the roster code `TEAM-A`, which the contract does not publish; the screen shows the published assignment reference); W49c (a page reload is a launch deep link, which by design is never resumed) |
| Emergency only, second | 1 | W44d only, for the same reason. Confirmed with a scratch driver: with the harness-level fault the screen shows `ambulance-vehicles-error`, one read, and one more read only after "Try again" |
| Complete run | 0 | 52 / 52 and 42 / 42 |
| Complete run after adding the W35–W38 header rules to W52 | 0 | 52 / 52 and 42 / 42 (this file's results) |

## Observations for the documentation (not failures)

- The dispatcher's codes include `emergency.communication`, so the home chooser also offers the Emergency Team workspace (W43a). This is the open question already recorded in `AUTHORIZATION_AND_PRIVACY.md`.
- The receiving tracking read publishes no receipt time. The Team tracking card states "not published by this read" instead of inventing one (see the sq/dark/320 screenshot). This is the open question already recorded in `EMERGENCY_TEAM_LIFECYCLE.md` (open question 4).

## Screenshots kept in the repository (20, about 3.0 MB)

- [em-w43b-outsider-denied-en-light-390.png](screenshots/em-w43b-outsider-denied-en-light-390.png)
- [em-w44a-vehicles-en-light-390.png](screenshots/em-w44a-vehicles-en-light-390.png)
- [em-w44d-vehicles-error-en-light-390.png](screenshots/em-w44d-vehicles-error-en-light-390.png)
- [em-w46a-location-en-light-390.png](screenshots/em-w46a-location-en-light-390.png)
- [em-w46b-transport-eta-en-light-390.png](screenshots/em-w46b-transport-eta-en-light-390.png)
- [em-w46c-tokyo-device-emDispatcher-en-light-390.png](screenshots/em-w46c-tokyo-device-emDispatcher-en-light-390.png)
- [em-w47-ambulance-sq-dark-320-transport.png](screenshots/em-w47-ambulance-sq-dark-320-transport.png)
- [em-w47-dispatch-sq-light-320-monitoring.png](screenshots/em-w47-dispatch-sq-light-320-monitoring.png)
- [em-w47-team-sq-dark-320-tracking.png](screenshots/em-w47-team-sq-dark-320-tracking.png)
- [em-w48b-registered-case-en-light-390.png](screenshots/em-w48b-registered-case-en-light-390.png)
- [em-w48d-monitoring-en-light-390.png](screenshots/em-w48d-monitoring-en-light-390.png)
- [em-w48f-classification-en-light-390.png](screenshots/em-w48f-classification-en-light-390.png)
- [em-w49b-room-reserved-en-light-390.png](screenshots/em-w49b-room-reserved-en-light-390.png)
- [em-w49c-ready-en-light-390.png](screenshots/em-w49c-ready-en-light-390.png)
- [em-w50a-handover-submitted-en-light-390.png](screenshots/em-w50a-handover-submitted-en-light-390.png)
- [em-w50b-arrival-observed-en-light-390.png](screenshots/em-w50b-arrival-observed-en-light-390.png)
- [em-w50d-accept-confirmation-en-light-390.png](screenshots/em-w50d-accept-confirmation-en-light-390.png)
- [em-w50d-transferred-en-light-390.png](screenshots/em-w50d-transferred-en-light-390.png)
- [em-w51b-fleet-after-recovery-en-light-390.png](screenshots/em-w51b-fleet-after-recovery-en-light-390.png)
- [em-w51c-case-closed-en-light-390.png](screenshots/em-w51c-case-closed-en-light-390.png)

All other screenshots (223 in the complete run) stay in the run's output directory outside the repository.

## Reproduce

From `mobile/`, in Git Bash, after the one-time tools setup and export described in `tools/web-verification/README.md`:

```bash
HF1_WEB_TOOLS=<tools> HF1_WEB_EXPORT=<export-dir> HF1_WEB_OUT=<output-dir> node tools/web-verification/run.mjs            # everything
HF1_WEB_TOOLS=<tools> HF1_WEB_EXPORT=<export-dir> HF1_WEB_OUT=<output-dir> HF1_WEB_ONLY=emergency node tools/web-verification/run.mjs
```
