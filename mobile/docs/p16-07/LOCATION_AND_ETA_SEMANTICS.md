# Location and ETA semantics (P16.07-B; dispatch view P16.07-C)

Derived only from the pinned INT-01 OpenAPI. The app shows what the server returns and never computes location facts itself. No maps, routing, geofencing, distance, reverse geocoding or external location service is used; the app never reads the device location and never simulates GPS. Tests use synthetic coordinates only.

Code: `src/features/emergency/em-location.ts` (pure helpers), `src/features/emergency/EmergencyLocation.tsx` (`PositionStateCard`, `ObservationRow`, `EtaSummary`), `src/features/ambulance/screens/MissionLocationScreens.tsx`, `MissionTransportScreens.tsx`.

## Positions

| Fact | Source | Presentation |
|---|---|---|
| Coordinates | `latitude`, `longitude` of the observation | decimal degrees, five decimals, attributed text ("Reported coordinates") |
| Measurement time | `measuredAt` | exact hospital-zone time with UTC |
| Receipt time | `receivedAt` | exact hospital-zone time with UTC; the delay is receipt minus measurement, or "not determinable" when the server received it "before" it was measured (clock skew is shown, never corrected) |
| Accuracy | `accuracyMeters` (> 0, ≤ 10 000) | "± n m", explained as measurement uncertainty, never as a distance |
| Source | `source` = `CREW_DEVICE` | "Crew device (explicit publication)" |
| Missing / current / stale | `position: null` / `stale` flag of the effective position | three distinct states (`PositionStateCard` testIDs `-missing`, `-current`, `-stale`, `-stale-hint`); the app never decides staleness |

- The effective position is the server's (latest measurement, not latest receipt — asserted in S2 E against the MOCK).
- Publishing (`publishAmbulanceMissionPosition`) is only an explicit crew action with values the crew enters; the measurement time is taken when the values are edited. Publishing changes no status, arrival or custody and does not touch the mission version.

## Trajectory

- Query exactly as published: `from`, `to` (measurement-time instants) and the opaque cursor / `limit`; nothing else is sent (asserted on every request in S2 E and UI2).
- Window: a bounded span (15 / 60 / 240 minutes) ending at the latest effective measurement, or at the current minute when there is none (`trajectoryWindow`); it is shown as UTC instants.
- Rows are shown in the server's order; the app never sorts, interpolates, smooths or joins them.

## Arrival

- A position, a trajectory, a pre-arrival or a nearby declaration never confirms arrival.
- Arrival at the scene and at the destination are only the explicit operations `arriveAtAmbulanceMissionScene` and `arriveAtAmbulanceTransportDestination`, each behind a confirmation dialog; the destination arrival uses the CURRENT destination selection.

## ETA

| Fact | Source | Presentation |
|---|---|---|
| Status | `destination.etaStatus` `CURRENT` / `STALE` / `UNAVAILABLE` | `EtaSummary` testIDs `-current`, `-stale` (+ `-stale-hint`), `-unavailable` |
| Estimate | `arrivalEstimate` | exact hospital-zone time with UTC |
| Source | `estimateSource` = `CREW_ESTIMATE` | "Crew estimate" |
| Made at | `estimatedAt` | exact time |
| Uncertainty | `uncertaintySeconds` (null = not reported) | "± n min" rounded up, or "Not reported" (never zero) |

- The estimate is always followed by "An estimate, never a guarantee of arrival time." (`-not-guarantee`).
- `unavailable` whenever the server says so or an estimate field is missing.
- Crew input: whole minutes from now (1..1440) and an optional uncertainty in minutes (0..1440 → seconds); no route or traffic computation. A new destination selection drops the earlier estimate (server state; asserted in S2 D).

## Open questions

1. Staleness thresholds for positions and estimates are server-side; the MOCK uses 120 s (position, measurement age) and 600 s (estimate age) as assumptions.
2. The maximum trajectory window and whether the bounds are inclusive are not published; the MOCK accepts up to 24 h, both bounds inclusive, ascending measurement time.
3. Whether a measurement in the future of the server clock is refused is not published; the MOCK refuses more than 60 s ahead.

## Dispatch (P16.07-C)

- The dispatch reads `getEmergencyDispatchPosition` and `listEmergencyDispatchTrajectory` publish exactly the P16.07-B shapes. The dispatch mission screen reuses `PositionStateCard`, `ObservationRow`, `trajectoryWindow` and `EtaSummary` unchanged, with testIDs `dispatch-position-card-*`, `dispatch-trajectory-*` and `dispatch-eta-*`.
- They show the SAME observations the crew published. Dispatch never publishes positions.
- **MOCK rule.** The position and trajectory of a closed mission are not found ("authorized active mission").
- The ETA of the dispatch mission read (`destination.etaStatus`, `arrivalEstimate`, `estimateSource`, `estimatedAt`, `uncertaintySeconds`) is presented exactly as in P16.07-B. It always carries "An estimate, never a guarantee of arrival time." (UI3) and the arrival rule. Dispatch never sets an estimate.
- Incident location revisions are a separate fact from mission positions:
  - source `UNKNOWN`, `REPORT` or `DISPATCH_VERIFICATION`;
  - integer accuracy from 1 to 100 000 m, which is measurement uncertainty, never a distance;
  - an optional description.
- **MOCK rule.** A dispatch-created mission starts its scene as `DISPATCH_REPORT` from the current incident location. An accuracy above the mission scene bound of 10 000 m is not carried over (`null`).
- A dispatch view never confirms an arrival. Arrival stays the crew's explicit act.
