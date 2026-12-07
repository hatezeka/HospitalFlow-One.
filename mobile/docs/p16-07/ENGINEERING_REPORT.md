# P16.07 — Engineering report: Ambulance and Emergency frontend

## Summary

P16.07 implements the HospitalFlow One mobile client for all **130** published Ambulance and Emergency operations of the pinned INT-01 contract:

| Area | Operations | Workspace |
|---|---|---|
| Ambulance | 66 | `ambulances` |
| Emergency Dispatch | 25 | `dispatch` |
| Emergency Team | 39 | `emergencyTeam` |

Each operation is mapped to exactly one screen. The package was preceded by the authorized preliminary stabilization (S-A, S-B, S-C). It ends with the consolidated integration and validation (E).

Everything was verified against the synthetic, contract-enforcing MOCK, in jsdom and in the installed Chrome. The final official gate exited 0 on all 16 commands:

- 1158 / 1158 tests, with 0 regressions against the 840-test baseline;
- coverage above the baseline;
- 52 / 52 browser checks and 42 / 42 sub-checks.

The maintainer authorized publication separately (P16.07-CHECKPOINT): one consolidated commit on `feature/hospitalflow-one-frontend`, a normal push, and a verified Git bundle. The commit SHA, push and bundle are recorded in the checkpoint report.

Detailed evidence:

- `TEST_EVIDENCE.md`;
- `browser/BROWSER_VERIFICATION.md`;
- `stabilization/`;
- `IMPLEMENTATION_LEDGER.md`.

## Baseline (verified before any change)

- HEAD `77f09c1` = `origin/feature/hospitalflow-one-frontend`; the working tree was clean.
- `npm ci` 0; `npm run validate` 0: 50 suites, 840 / 840; coverage 82.09 / 77.15 / 76.67 / 84.08.

## Preliminary stabilization

| Item | Result | Evidence |
|---|---|---|
| S-A: W21 Doctor workspace in real Chrome | The harness was persisted in `tools/web-verification/`. 42 / 42 earlier controls and 9 / 9 W21 sub-checks pass, and they still pass in the final run | `stabilization/W21_DOCTOR_BROWSER_REGRESSION.md` |
| S-B: `formatInstant` portability | Built from `wallClockIn` (`en-US` parts only) and the app's month tables. It gives 24-hour output in sq and en (en equals ICU `en-GB`), keeps the hospital-zone authority, is DST-correct, and returns `''` for an invalid instant or zone instead of crashing. 6 tests, 4 of which fail on the old code | `stabilization/STABILIZATION_EVIDENCE.md` |
| S-C: three Expo patches | `expo-status-bar` and `expo-symbols` 58.0.4 → **58.0.5**. `expo-web-browser` stays at **58.0.7**: 58.1.0 does not match the installed `expo` 58.0.23 bundled table, so compatibility is not established. `package.json` changes 2 lines and the lockfile 8. Side effects of `expo install` were reverted | same |
| S-D: GitHub Actions | not activated; `.github/` untouched | — |

## Architecture (P16.06 reused, nothing parallel)

**Layout.** Per area, following the P16.06 pattern:

- `*-contracts.ts`: strict, fail-closed projections and the operation inventory;
- `*-api.ts`: typed reads and an action union run through `CommandRunner`;
- `*-access.ts`: perspectives from codes and server context only;
- `*-presentation.ts`: pure command rules and labels;
- `use-*-nav.ts`;
- `screens/`.

**Shared emergency layer.** `src/features/emergency/` holds:

- exact hospital time with UTC;
- short references and cursor lists;
- position, trajectory and ETA semantics (`em-location.ts`, `EmergencyLocation.tsx`).

**Mutation safety.**

- Same idempotency key for the same unresolved action; unknown outcomes are reconciled by reading; **no automatic retry**.
- Expected versions are sent exactly as last read. A 409 re-reads and is never resubmitted.
- Consequential acts are re-read before sending (`REVALIDATED_*`) and need a confirmation.

**Navigation.**

- The three areas left `DEFERRED_CONTRACT_AREAS`; only `internalTransport` remains, and the partition test proves it.
- Only fixed list screens are resumable. Detail screens with identifiers never are.
- Denied or malformed deep links start zero protected requests.

**Localization.** 1201 keys per language in `em.sq.ts` / `em.en.ts`, with parity enforced by the type system and tests.

**Synthetic MOCK.** `src/test-utils/emergency-backend.ts` routes through the generated `OPERATIONS` and enforces:

- hospital membership, `x-authorization`, Idempotency-Key replay and conflict;
- opaque cursors and expected versions;
- the lifecycle preconditions.

Its identifier prefix is `5e700000-…`. Rules beyond the schemas are listed as MOCK assumptions.

## Functionality

### Ambulance (`/ambulance`, 19 routes)

- **Fleet:** vehicles, fleet types and requirements; maintenance, restriction and inspection requirement.
- **Crews:** membership and personnel.
- **Shifts and readiness:** shift activation and inspections; readiness and recovery evaluated by the backend.
- **Missions:** create, accept or decline (lead), reassign, cancel, depart.
- **On scene:** scene and support.
- **Location:** position publication and reading, trajectory.
- **Patient:** prehospital encounter, pickup as crew custody, append-only assessments and interventions with corrections.
- **Transport:** start, destination, ETA, pre-arrival and arrival.
- **Handover and closing:** sender handover (prepare, submit, clarify, revisions); completion; no transport; history.

### Emergency Dispatch (`/dispatch`, 10 routes)

- **Cases:** case queue and registration, with identity possibly unknown.
- **Priority:** operational priority as a dispatcher setting.
- **Classification:** human classification only by the designated emergency doctor. Nothing is pre-selected and there is no triage, severity or treatment suggestion.
- **Incident locations:** revisions with source.
- **Missions:** an available-ambulance snapshot shown as returned; mission assignment, link, reassignment and cancellation; read-only monitoring of position and ETA.
- **Sharing:** destination sharing grants (offer, revoke) and diversion.
- **Messages:** messages to the current crew.
- **Closure:** closure only without open obligations, by a separate authority.

### Emergency Team (`/emergency-team`, 15 routes)

- **Incoming work:** incoming queue and offer response; alerts, with system receipt separate from human acknowledgement.
- **Team:** team assignment and individual acknowledgement; availability; specialists.
- **Room:** explicit room reservation and replacement (a reservation is not availability).
- **Readiness:** preparation evidence (ROOM, EQUIPMENT); readiness evaluated by the backend.
- **Arrival:** tracking, and a human arrival observation separate from acceptance.
- **Handover review:** revisions, reviews, clarification and deferral.
- **Acceptance:** acceptance of the **exact current version** with both `emergency.handover.accept` and `emergency.responsibility.transfer`; the transfer receipt is shown from the backend.
- **Other:** messages, release, history and write-only configuration.

## Safeguards (domain boundaries)

| Boundary | Guarantee | Evidence |
|---|---|---|
| GPS and arrival | A position never confirms arrival or changes a status. Accuracy is uncertainty, not distance. No map, routing, geofencing or external location service | `S-E`, `UI`, W46a, W48d |
| ETA | Shown with source, ± uncertainty and freshness, "never a guarantee" | `S-I`, W46b |
| Pickup and responsibility | Pickup is crew custody. Responsibility moves only through the receiving acceptance | `S-J`, `R`, W50 |
| Arrival, review and acceptance | Three separate acts. Acceptance is blocked until the exact version is reviewed; a stale acceptance is refused with zero POSTs | `S-K`, `UI`, W50b–d |
| Completion, closure and recovery | Separate operations and authorities. The vehicle is available again only after recovery confirmation | `S-M`, `S-N`, `em-e2e`, W51 |
| Reservation and availability | No implicit room substitution. An occupied room is never offered | `S-H`, `R`, W49b |
| Priority and classification | Priority is a dispatcher setting. Classification is a human attestation. No autonomous clinical decision anywhere | `S-F`, W48c, W48f |
| Authorization and privacy | Codes only; isolation; zero-request denial; minimal patient data; no persistence of clinical or location data | `S-O`, `AUTHORIZATION_AND_PRIVACY.md`, W43, W41, W52 |

## Validation (final tree)

| Gate | Result |
|---|---|
| `npm ci` | 0 |
| `npm ls --all` | 0 |
| contracts, api and digest checks | 0 / 0 / 0 |
| typecheck | 0 |
| `lint:full` | 0 |
| `expo lint` | 0 |
| Jest | 66 suites, 1158 / 1158; inventory: 840 baseline tests kept, 0 removed, 0 regressions, 318 added |
| Coverage | 86.07 / 80.69 / 81.99 / 88.55 (baseline 82.09 / 77.15 / 76.67 / 84.08) |
| `expo install --check` (offline) | 0 |
| Audits (all / prod) | 0 / 0, 0 vulnerabilities |
| Exports | Android, iOS and web: 0 / 0 / 0 |
| Bundle scan (56 patterns) | 0 leaks |
| Chrome | W01–W52 52 / 52; sub-checks 42 / 42; 80 layout renders clean; device-zone leak 0 |

The acceptance criteria MOB-EM-01..20 stand at **19 PASS and 1 PARTIAL**, within the common limitation stated in `ACCEPTANCE_CRITERIA.md`. MOB-EM-12 is PARTIAL because the contract publishes room reservations but **no equipment reservation** for the Emergency Team; equipment readiness exists only as preparation evidence. The precise boundary is in `ACCEPTANCE_CRITERIA.md` §MOB-EM-12 acceptance boundary.

## Files

- **Modified tracked files (12):**
  - `package.json`, `package-lock.json` (S-C);
  - `date-time-values.ts`, `forms.test.tsx` (S-B);
  - `workspace-catalog.ts` and its test, `route-targets.ts`;
  - `(app)/index.tsx`, `workspace/[area].tsx`;
  - `OpsShared.tsx` (`workspace` typed as `WorkspaceId`);
  - `sq.ts`, `en.ts` (spread of the `em` resources).
- **New: 177 files, all under `mobile/`.**

| Location | Files |
|---|---|
| `src/features/ambulance` | 19 |
| `src/features/emergency` | 20, including the test suites |
| `src/features/emergency-dispatch` | 9 |
| `src/features/emergency-team` | 10 |
| route files under `src/app/(app)/ambulance`, `dispatch`, `emergency-team` | 44 |
| `src/test-utils`: MOCK and three flow drivers | 4 |
| `em.sq.ts`, `em.en.ts` | 2 |
| `scripts/emergency-contract-digest.mjs` | 1 |
| `tools/web-verification/` | 10 |
| `docs/p16-07/` (16 documents, `stabilization/` 20, `browser/` 22) | 58 |

## Limitations

- **Backend.** Synthetic MOCK only; no run against a real backend or Supabase. The INT-01 commit is not published on GitHub, and the narrative domain documents were unavailable. The open questions are recorded per area.
- **Platforms.** jsdom and Chrome on the web export only. No physical device, VoiceOver or TalkBack, real GPS, or real dispatch infrastructure. No production or clinical readiness.
- **Known UI limitation.** After a member's own acknowledgement, the Team "Acknowledge my assignment" command is still offered (`EMERGENCY_TEAM_LIFECYCLE.md` open question 11).
- **Not published by the contract**, and therefore not shown:
  - lists of support requests, receiving hospitals, eligible classifiers, specialists, configuration, and fleet-type requirements;
  - the tracking `receivedAt` and `estimatedAt`.
- **Dispatcher and Team workspace.** A dispatcher holding `emergency.communication` is offered the Team workspace; the server scopes its reads.
- **Dependencies.** `expo-web-browser` 58.1.0 and the other SDK 58.1 alignments wait for an authorized `expo` 58.1.x upgrade.

## Readiness for P16.08

The technical baseline is ready: the gate is green, the evidence is recorded and the documents are complete. P16.08 has **not** been started. See `P16_08_HANDOFF.md`: the pinned contract publishes only Internal Transport (29 operations) among the P16.08 features.

Before P16.08:

1. P16.07 is published by the P16.07-CHECKPOINT commit (done under the maintainer's authorization).
2. The maintainer separately authorizes P16.08.
