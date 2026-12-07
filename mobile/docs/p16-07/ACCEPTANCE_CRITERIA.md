# P16.07 — Acceptance criteria (proposed MOB-EM-01..20)

## Origin of this catalog

No earlier approved P16.07 engineering catalog exists in the repository: a search for `MOB-EM`, `MOB-AMB` and P16.07 acceptance text found nothing, and `feature-registry.ts` only plans `ambulance`, `emergencyDispatch` and `emergencyTeam` for P16.07. This catalog is therefore the **proposed** MOB-EM-01..20 matrix defined by the P16.07 package (§16). It replaces no original requirement, and its wording is reproduced exactly from the package.

## Status vocabulary (no status is inferred)

| Status | Meaning |
|---|---|
| **PASS** | Every piece of evidence the criterion requires was actually executed, with recorded exit codes: implementation, contract mapping, positive and negative tests, and the rendered or browser verification where the criterion is visual |
| **PARTIAL** | Implemented and partly evidenced; the missing evidence is named |
| **NOT SUPPORTED** | The contract does not provide it; nothing was invented |
| **PENDING** | Not yet evaluated |

## Catalog

| ID | Criterion (exact formulation) |
|---|---|
| MOB-EM-01 | Canonical implementation and workspace integration. |
| MOB-EM-02 | Verified contracts and operation traceability. |
| MOB-EM-03 | Ambulance fleet management. |
| MOB-EM-04 | Crew and mission readiness. |
| MOB-EM-05 | Mission assignment and execution. |
| MOB-EM-06 | Patient pickup and prehospital evidence. |
| MOB-EM-07 | GPS, trajectory and timestamp presentation. |
| MOB-EM-08 | ETA source and uncertainty. |
| MOB-EM-09 | Emergency case and dispatch management. |
| MOB-EM-10 | Destination coordination and diversion. |
| MOB-EM-11 | Emergency team readiness. |
| MOB-EM-12 | Room and equipment reservations. |
| MOB-EM-13 | Patient arrival and responsibility safeguards. |
| MOB-EM-14 | Versioned handover and clarification. |
| MOB-EM-15 | Authorized receiving acceptance. |
| MOB-EM-16 | Mission completion, case closure and vehicle recovery. |
| MOB-EM-17 | Authorization, privacy and cross-domain safeguards. |
| MOB-EM-18 | Localization, accessibility and One Click interaction. |
| MOB-EM-19 | Complete regression, dependency security and release validation. |
| MOB-EM-20 | Repository isolation, documentation and P16.08 handoff. |

## Matrix

Filled in at the end of P16.07-E from executed evidence only (`TEST_EVIDENCE.md`, `browser/BROWSER_VERIFICATION.md`).

### Abbreviations

| Abbreviation | Meaning |
|---|---|
| `S-x` | scenario `x` in the `em-*scenarios.test.ts` suites (real typed client against the contract-enforcing MOCK) |
| `U` | the `em-*units.test.ts` suites |
| `UI` | the `em-*-ui.test.tsx` suites (rendered through expo-router with the real root navigator) |
| `R` | the `em-*-render.test.tsx` suites (P16.07-E rendered flows) |
| `W..` | browser check in `browser/web-verification-results.json` (actual Chrome, synthetic backend) |

### Common limitation

Every row shares one limitation, which is not repeated in the rows: the evidence comes from the synthetic MOCK, jsdom and Chrome on the web export. There is no real backend, no physical device and no clinical use. Authorization evidence is **synthetic**: the MOCK enforces the published `x-authorization` codes, so the tests prove that the client derives its offers from those codes and handles refusals. They are **not** proof of the production backend's authorization, RLS or role mappings; that is a P17 integration item (`INTEGRATION_ISSUE_REGISTER.md`).

### Rows

| ID | Implementation | Positive evidence (executed) | Negative evidence (executed) | Status | Remaining limitation |
|---|---|---|---|---|---|
| MOB-EM-01 | Three professional workspaces: `ambulances` (66 operations, 19 routes), `dispatch` (25, 10 routes), `emergencyTeam` (39, 15 routes). They are wired through the catalog, the home chooser and `workspace/[area]`, and reuse the P16.06 infrastructure (`CommandRunner`, `useAllPages`, `HospitalZoneGate`, `canOp`) | `workspace-catalog.test.ts`; W43a; `em-team-ui` R (three workspaces side by side); W01–W42 unchanged | denied actors see no workspace (W43b, `UI` denied deep links with zero requests); only fixed screens are resumable (`U`) | **PASS** | — |
| MOB-EM-02 | Pinned INT-01 only. Generated digest; strict fail-closed projections per area; `SCREEN_OPERATION_MAPPING.md` (130 rows) | `contracts:check`, `api:check` and digest `--check`, all exit 0; `U` "130 rows, each operationId once"; independent script 130 / 130; W39 | malformed shapes rejected (`U` "projections fail closed" per area); unknown operations fail the inventory tests | **PASS** | INT-01 commit not published on GitHub (`PENDING_NETWORK`); narrative domain documents unavailable (`CONTRACT_SOURCE.md`) |
| MOB-EM-03 | Vehicles (list, register, detail, maintenance, restriction, inspection requirement), fleet types and requirements | `S-A`; `R` vehicle detail, registration, fleet types; W44a–d | another hospital's vehicles never listed (W44a); no command for an availability manager on an off-duty vehicle (`R`); error then retry with no automatic retry (W44d) | **PASS** | no operation lists the requirements of a fleet type (open question 5) |
| MOB-EM-04 | Crews, membership, personnel, shifts, inspections, readiness from the backend only | `S-B`; `R` crews, shift activation ("activation is not readiness"), own duties; W44e | ineligible crew never offered (`R`); readiness never inferred from crew or vehicle (`S-B`, §7 boundary tests) | **PASS** | lead-only and eligibility rules are MOCK assumptions (open questions 3–4) |
| MOB-EM-05 | Missions: create, accept or decline (lead), reassign, cancel, depart, scene, support, history | `S-C`, `S-B` creation gates; `UI` lead acceptance after confirmation; `R` mission list and creation; W45a–b | driver gets no lead-only command (W45c, `UI`); dispatch-origin missions not cancellable here; reason required (`R`) | **PASS** | cancellation window is a MOCK assumption (open question 10) |
| MOB-EM-06 | Prehospital encounter, pickup as crew custody, append-only assessments and interventions | `S-J`; `R` prehospital (encounter confirmed, pickup = custody, correction appended) | driver refused clinical acts (`S-J`); malformed patient id refused locally; unverified identity sent as `patientId: null` (`R`) | **PASS** | not exercised in Chrome (jsdom-rendered only); the unverified status is not distinguishable in the read (open question 13) |
| MOB-EM-07 | Position, trajectory and time as attributed text: source, measurement and receipt time, accuracy as uncertainty; hospital zone with UTC | `S-E`; `U` position, accuracy and trajectory window; W46a, W46c (device Asia/Tokyo → Berlin) | position never changes status or confirms arrival (`S-E`, `UI`); no map, canvas or iframe (W46a, W48d); missing or stale position shown as such (`UI`) | **PASS** | staleness thresholds are MOCK assumptions; the Team tracking read publishes no `receivedAt` (shown as "not published") |
| MOB-EM-08 | ETA with source, ± uncertainty and freshness, never a guarantee | `S-I`; `U` ETA; W46b, W48d | stale ETA never a guarantee (`UI`); arrival only through the explicit operation (W46b) | **PASS** | the tracking read lacks `estimatedAt` and an ETA status (open question 4, Team) |
| MOB-EM-09 | Cases: register, coordinate (operational priority), human classification by the designated doctor, locations, snapshot, missions, messages | `S-F` (10); `UI`; `R` snapshot, assignment, link, locations; W48a–d, W48f | dispatcher and other doctor 403, no designation 409 (`S-F`); nothing pre-selected, no suggestion (W48b, c, f); latitude 91.5 refused (`R`) | **PASS** | case transitions and classifier listing are open questions 1 and 4 (Dispatch) |
| MOB-EM-10 | Destination selection, sharing grant offer and revoke, diversion as destination change plus explicit revoke, transfer on acceptance | `S-G` (3); W48e | superseded grant no longer applies (`S-G`); scope shown (W48e) | **PASS** | grant supersession semantics are open question 9 (Dispatch) |
| MOB-EM-11 | Offer response, alerts (receipt ≠ acknowledgement), team assignment and individual acknowledgement, availability, specialists, readiness evaluated by the backend | `S-H`; `R` offers, alerts, team, specialists, readiness; W49a, W49c | incomplete readiness refused and shown as a conflict, with one POST (`R`); decline only after confirmation | **PASS** | after a member acknowledges, the "acknowledge my assignment" command is still offered: the case read has no own-staff context (recorded limitation; the server decides a repeat) |
| MOB-EM-12 | Room reservation and explicit replacement; preparation evidence of kind ROOM and EQUIPMENT; release | `S-H`; `R` room, preparations, release; W49b | occupied room never offered; no implicit substitution; reservation ≠ availability (`S-H`, `R`) | **PARTIAL** | Room reservation: implemented and evidenced. Equipment reservation: **NOT SUPPORTED** by the pinned contract. See the acceptance boundary below. Preparation ids are discoverable only through the `emergency.team.assign` resource read (open question 2) |
| MOB-EM-13 | Arrival observed by a human, separate from acceptance; custody stays with the crew | `S-I`; `UI` arrival observation; `R` arrival; W50b | position never confirms arrival; acceptance blocked "not reviewed" (`UI`, W50c) | **PASS** | — |
| MOB-EM-14 | Sender prepare, submit and clarify; receiving revisions, reviews, clarification and deferral on the exact version | `S-D`, `S-J`, `S-L`; W50a, W50c | stale submission refused with zero POSTs (`UI`); review ≠ acceptance (W50c) | **PASS** | clarification is not exercised in Chrome (Jest only) |
| MOB-EM-15 | Acceptance of the exact current version; both `emergency.handover.accept` and `emergency.responsibility.transfer` required; atomic transfer shown from the backend | `S-K`; `UI` both codes; W50d | stale acceptance refused on screen with zero POSTs; 409 → re-read, never resubmitted (`S-P`, `UI`) | **PASS** | exact backend acceptance preconditions are open question 10 (Team) |
| MOB-EM-16 | Transport completion, case closure and vehicle recovery as separate acts by separate authorities | `S-M`, `S-N`; `em-e2e` L, M; W51a–c | completion before acceptance refused; closure with obligations refused; dispatcher 403 for closure; vehicle stays `RECOVERY_REQUIRED` until confirmation | **PASS** | — |
| MOB-EM-17 | Perspectives from codes only; hospital and department isolation; denied deep links; minimal patient data; no persistence of clinical or location data; protected data cleared on sign-out or hospital switch | per-area `S-O` (every operation × actor: presentation ⇔ MOCK 403); `U` perspectives; W41, W43, W52 | outsider and malformed deep links make zero requests (`UI` denied deep-link tests in every area; W43b–c); hospital isolation (`S-O`) | **PASS** | a dispatcher holding `emergency.communication` is offered the Team workspace; reads are server-scoped (open question 7, Team) |
| MOB-EM-18 | 1201 `em.*` / `workspace.*` keys per language with exact sq/en parity (`em.en.ts` is typed `Record<keyof typeof emSq, string>`) and no empty values; text status badges; confirmations for consequential acts and one press for routine acts | `U` parity in each area; W31–W34; W47a–c (80 renders: sq/en × light/dark × 390/320, targets ≥ 44 px, `<html lang>`) | no raw key shown (W47); nothing pre-selected where a human attests (W48b, c, f; W50b, c) | **PASS** | VoiceOver and TalkBack on physical devices not performed, not claimed |
| MOB-EM-19 | Full regression and release gate | final gate: 16 commands, all exit 0; 1158 / 1158 tests; 840 baseline tests, 0 removed, 0 regressions; coverage 86.07 / 80.69 / 81.99 / 88.55 (above the baseline); Android, iOS and web exports; both audits 0 vulnerabilities; `expo install --check` 0 | bundle scan of 56 patterns: 0 mock, test or harness leaks, 0 key bodies | **PASS** | no physical-device run; no CI execution (GitHub Actions deliberately not activated) |
| MOB-EM-20 | All changes inside `mobile/`; documents in `docs/p16-07/`; persisted browser harness; `P16_08_HANDOFF.md`; no commit or push without authorization | `git status`: 0 entries outside `mobile/`; checkpoints cp0–cp5 in `.git/hf1-checkpoints/` | `AGENTS.md`, root configuration, `.github/`, `contracts/source`, `docs/p16-06/` and the backend workspace untouched | **PASS** | publication was separately authorized (P16.07-CHECKPOINT); the commit, push and bundle are recorded in the checkpoint report, because a commit cannot contain its own SHA |

### MOB-EM-12 acceptance boundary (reconciled in P16.07-CHECKPOINT)

The criterion is worded "Room and equipment reservations". The P16.07 package also requires: "Do not declare unsupported functionality PASS." The pinned contract was checked operation by operation for any reservation:

| Capability | Contract operation | Mobile state |
|---|---|---|
| Room reservation and explicit replacement | `reserveEmergencyReceivingRoom` (POST …/room-reservations) | implemented and evidenced: `S-H`, `R`, W49b |
| Room reservation history | `listEmergencyReceivingReservations` (room reservations only) | implemented |
| Equipment readiness for an incoming case | `recordEmergencyReceivingPreparation` with `preparationKind: EQUIPMENT`. This is **attributed preparation evidence** ("for the current preparation and reservation"), not an equipment reservation | implemented and evidenced: `R` preparations, W49c |
| Resource release | `releaseEmergencyReceivingResources` (ROOM / TEAM / BOTH; no EQUIPMENT target) | implemented |
| **Equipment reservation** | **none under `/emergency-team`**. The only equipment reservations in the contract are `reserveInternalTransportEquipment` / `listInternalTransportEquipment` (Internal Transport, P16.08 scope) | **NOT SUPPORTED**, nothing invented |

The original criterion names equipment reservations, and the package does not approve a narrower, preparation-based scope. The status therefore stays **PARTIAL**:

- The room part and preparation-based equipment coordination are PASS-level evidence.
- A separate equipment reservation needs a backend contract decision (`INTEGRATION_ISSUE_REGISTER.md` INT-07).

The criterion's identifier and formulation are unchanged.

### Summary

| Status | Count | Criteria |
|---|---|---|
| **PASS** | 19 | MOB-EM-01..11, 13..20, within the common limitation above |
| **PARTIAL** | 1 | MOB-EM-12: equipment reservation is not supported by the contract |
| **NOT SUPPORTED** (element) | — | separate equipment reservation in Emergency Team |
