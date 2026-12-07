# Integration issue register (P16.07 → P17)

A persistent register of what the mobile client could **not** prove against the synthetic evidence of P16.07, and of the questions that need the backend owner or a real environment. It was created in P16.07-CHECKPOINT (2026-12-07) and is maintained by later packages.

## Rules for maintaining it

- An item is closed only with **executed** evidence against the named authority: a real backend run, a physical device, or a published contract document. Record the evidence and the date when closing it.
- Synthetic MOCK tests are never closing evidence for a backend question.

## Status vocabulary

| Status | Meaning |
|---|---|
| OPEN | unresolved; the mobile client shows the backend state as returned and invents nothing |
| KNOWN LIMITATION | the behaviour is understood and accepted for now; a change needs a decision |
| BLOCKED | needs an environment or authorization that does not exist yet |
| CLOSED | resolved with recorded evidence |

## A. Validation scope (environment)

| ID | Issue | Status | Needs | Closing evidence |
|---|---|---|---|---|
| INT-01 | **Real backend integration.** All 130 operations were exercised only against `src/test-utils/emergency-backend.ts` (labelled MOCK). Real HTTP behaviour, error bodies, timing and the lifecycle preconditions are unverified | BLOCKED | an authorized integration environment (P16.10 / P17) | run of the emergency scenarios A–R against the real API, with exit codes |
| INT-02 | **Production authorization.** The authorization tests are synthetic: the MOCK enforces the published `x-authorization` codes. They prove that the client derives its offers from those codes and handles 403 and 404. They do **not** prove the backend's real authorization, RLS, role mappings, department scoping or revocation timing | BLOCKED | real backend with synthetic identities per perspective | per-perspective matrix against the real API (presentation ⇔ server answer), including revocation during a session |
| INT-03 | **Physical devices.** Evidence comes from jsdom and Chrome on the web export only. Android and iOS were exported but not run on hardware; no VoiceOver or TalkBack session | BLOCKED | devices, Expo dev or release builds | device run of the main flows; assistive-technology session |
| INT-04 | **Real GPS.** Positions are crew-entered or synthetic. No device location API is used: by design, and because no external location service is authorized. Real accuracy, staleness and clock skew are unverified | BLOCKED | authorization for device location; field test | device test with recorded accuracy and receipt times |
| INT-05 | **Concurrency.** The MOCK serializes requests. Real PostgreSQL concurrency (simultaneous acceptance, double reservation) is not claimed | BLOCKED | real backend | concurrent-request test with the expected 409 answers |

## B. Contract and backend questions (from the P16.07 lifecycle documents)

| ID | Issue | Source | Status |
|---|---|---|---|
| INT-06 | **Narrative documents missing at implementation time.** The P15 archive now contains the ambulance, dispatch, team and handover API documents. Re-check the MOCK assumptions against them during the P16.08 contract import | `CONTRACT_SOURCE.md`, `P16_08_HANDOFF.md` §2.3 | OPEN |
| INT-07 | **No equipment reservation for the Emergency Team.** Only room reservations and EQUIPMENT *preparation evidence* are published; `releaseEmergencyReceivingResources` has no equipment target. This keeps MOB-EM-12 **PARTIAL**. A backend decision is needed: add an operation, or approve preparation-based coordination as the scope | `ACCEPTANCE_CRITERIA.md` §MOB-EM-12 | OPEN |
| INT-08 | Which record version each command body expects (vehicle, mission or transport counter); whether mission and transport share a counter | `AMBULANCE_LIFECYCLE.md` OQ 1 | OPEN |
| INT-09 | Restriction preconditions, who may confirm readiness or recovery, crew eligibility, lead-only and crew-only acts, cancellation window (MOCK assumptions) | `AMBULANCE_LIFECYCLE.md` OQ 2–4, 9–10 | OPEN |
| INT-10 | Not listed by the contract: fleet-type requirements, support requests, receiving hospitals, eligible classifiers, eligible specialists, configuration (write-only) | Ambulance OQ 5, 11, 12; Dispatch OQ 4; Team OQ 3, 6 | OPEN |
| INT-11 | Unverified patient identity is not distinguishable in the encounter read | `AMBULANCE_LIFECYCLE.md` OQ 13 | OPEN |
| INT-12 | Dispatch case transitions, message version, unpublished attestation author, native cancel and reassign windows, link visibility, grant supersession and transfer, 201 vs 200 | `EMERGENCY_DISPATCH_LIFECYCLE.md` OQ 1–11 | OPEN |
| INT-13 | Team tracking read lacks `receivedAt`, `estimatedAt` and an ETA status (shown as "not published") | `EMERGENCY_TEAM_LIFECYCLE.md` OQ 4 | OPEN |
| INT-14 | No published path for a crew message addressed to the receiving side; standalone missions have no receiving path; decline effect on the grant; exact acceptance preconditions; mission phase after transfer | Team OQ 1, 5, 8, 9, 10 | OPEN |
| INT-15 | Preparation ids, rooms and specialist requests are discoverable only through the `emergency.team.assign` resource read. A nurse with a prepare code alone cannot find the preparation on screen | Team OQ 2 | OPEN |

## C. Known client limitations

| ID | Issue | Status | Decision needed |
|---|---|---|---|
| INT-16 | **Own assignment acknowledgement stays offered.** After a member acknowledges, "Acknowledge my assignment" remains visible, because the case read carries no own-staff context. The server decides on a repeat | KNOWN LIMITATION (`EMERGENCY_TEAM_LIFECYCLE.md` OQ 11) | backend exposes own-member context, or the client accepts and hides on a server refusal |
| INT-17 | **Dispatcher sees the Emergency Team workspace.** A dispatcher holding `emergency.communication` (hospital-wide code) is offered the workspace. Reads are server-scoped (404). Observed in Chrome W43a | KNOWN LIMITATION (Team OQ 7; `AUTHORIZATION_AND_PRIVACY.md`) | backend role scoping, or a perspective rule confirmed by the contract |
| INT-18 | **Expo `expo-web-browser`.** It stays at 58.0.7: 58.1.0 (and the other SDK 58.1 alignments reported online) do not match the installed `expo` 58.0.23 | KNOWN LIMITATION (`stabilization/STABILIZATION_EVIDENCE.md`) | authorized `expo` 58.1.x upgrade with a full gate |
| INT-19 | **No CI.** The official gate runs locally; GitHub Actions is deliberately not activated | KNOWN LIMITATION | maintainer authorization of `docs/p16-06/PROPOSED_CI_WORKFLOW.md` |
| INT-20 | **MOCK staleness thresholds.** Position and ETA freshness thresholds are MOCK assumptions; the real server's rule is not published | OPEN (`LOCATION_AND_ETA_SEMANTICS.md`) | backend document or contract field |
