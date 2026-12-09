# Integration issue register (P16.08 → P17)

This continues `docs/p16-07/INTEGRATION_ISSUE_REGISTER.md` (INT-01 … INT-20); that file stays as published at the checkpoint. The P16.07 rules still apply:

- An item closes only with **executed** evidence against the named authority.
- Synthetic MOCK tests never close a backend question.
- A narrative document can *answer* a question, but more documentation alone never closes an item.

## Reconciliation of INT-01 … INT-20 against the P15 narrative documents (P16.08-0)

**Method**

- Each open question of the P16.07 lifecycle documents was checked against the P15 narrative documents and the pinned OpenAPI.
- Each classification carries the document, the line and a verbatim (Albanian) quote. The quotes were re-read against the files before they were recorded.
- Abbreviations (all under `docs/architecture/` in the verified P15 extraction):
  - FCM: `ambulance-fleet-crew-mission-api.md`
  - ATH: `ambulance-transport-handover-api.md`
  - DSP: `emergency-dispatch-api.md`
  - ETR: `emergency-team-resource-readiness-api.md`
  - EHT: `emergency-handover-responsibility-transfer-api.md`
  - EQM: `equipment-and-maintenance.md`
  - EQA: `equipment-maintenance-management-api.md`
  - P17: `p17-integration-readiness.md`
  - FH: `FRONTEND_HANDOFF.md`
  - OA: the pinned OpenAPI

**Classifications**

| Classification | Meaning |
|---|---|
| RESOLVED-DOC | resolved by documentation |
| FRONTEND-DEFECT | the documents state a rule the client or its MOCK contradicted |
| CONTRACT-GAP | backend contract gap |
| P17 | requires P17 |
| INSTITUTIONAL | requires institutional or physical validation |

### A. Environment items: unchanged

| ID | Class | Evidence | Status |
|---|---|---|---|
| INT-01 real backend | P17 | P17:13 "Mocks shërbejnë si evidencë e rrjedhës së frontend-it. Pranimi i lidhjes kërkon prova nga klienti real drejt NestJS." | BLOCKED |
| INT-02 production authorization | P17 | P17:29 "Provo qasjen e mohuar ndërspitalore … revokimin e anëtarësisë gjatë stream-it." | BLOCKED |
| INT-03 devices, VoiceOver and TalkBack | INSTITUTIONAL | P17:21 "Pajisjet fizike dhe topologjia e tyre kërkojnë provën e vet." | BLOCKED |
| INT-04 real GPS | INSTITUTIONAL | ATH:87 "Pa verifikim të pajisjes ose pozicionit fizik." | BLOCKED |
| INT-05 concurrency | P17 | DSP:101 "Provë konkurrence në PostgreSQL 18 të izoluar." (the backend's own proof; the mobile client cannot repeat it) | BLOCKED |

### B. Contract and backend questions

| ID | Sub-question | Class | Evidence | Status after P16.08-0 |
|---|---|---|---|---|
| INT-06 | MOCK assumptions vs documents | FRONTEND-DEFECT | the contradictions are listed under INT-09, 12, 14 and 20 and under D-1 … D-7 below | fixes: see § D |
| INT-07 / MOB-EM-12 | an equipment reservation for the Emergency Team | CONTRACT-GAP | OA: the only reservation operations under `/emergency-team` are `reserveEmergencyReceivingRoom` and `listEmergencyReceivingReservations`; `releaseEmergencyReceivingResources` takes `resource` ROOM / TEAM / BOTH. ETR:44 "Inventari fizik, rezervimi i asetit dhe verifikimi i mirëmbajtjes mbeten në Equipment." EQM:357 (row "Emergency Team Connect — kontratë e ardhshme") | OPEN. **MOB-EM-12 stays PARTIAL** |
| INT-07 | is the new `/equipment` reservation usable for receiving preparation? | CONTRACT-GAP | `reserveEquipmentAsset` takes `purpose` OPERATIONS / INSPECTION with no case reference; `x-authorization` is `equipment.reservation.manage` / `equipment.inspection.record` (no emergency code). EQA:89 "Rezervimet e API-së Equipment kanë qëllim `OPERATIONS` ose `INSPECTION`." | not wired into the Emergency Team: it would be an unlinked asset hold, not case preparation |
| INT-08 | which version each command expects | RESOLVED-DOC (partly) | FCM:36 and FCM:44 "version mjeti"; ATH:30 and ATH:37 "version misioni"; ATH:40 "version i ofertës dhe i dorëzimit" | the client sends what the documents state. **Open:** whether the transport read and the mission share a counter (P17) |
| INT-09 | restriction (OQ 2) | FRONTEND-DEFECT | FCM:36 "administrator ose udhëheqës në turn, pa rikuperim" | D-3 |
| INT-09 | readiness and recovery confirmation (OQ 3) | FRONTEND-DEFECT | FCM:44 "udhëheqës, kontroll i të gjitha parakushteve dhe pa rikuperim"; ATH:44 "Udhëheqësi i turnit"; ATH:100 "E refuzon kthimin … nga shoferi" | D-2 |
| INT-09 | crew eligibility (OQ 4) | CONTRACT-GAP | FCM:125 refers to rules "të miratuara në P02.08", which are not in the package | OPEN; the server's `eligible` value stays authoritative |
| INT-09 | lead-only acts (OQ 9) | FRONTEND-DEFECT | ATH:28, 30, 33, 38–42 "Udhëheqësi …" | D-1 |
| INT-09 | cancellation window (OQ 10) | RESOLVED-DOC | FCM:50 "dispatcher krijues dhe mision autonom në fazë të lejueshme"; DSP:69 (native lifecycle protects "pacientin, mbështetjen e pazgjidhur dhe statusin e misionit") | answered; MOCK consistent except for support (D-4) |
| INT-10 | catalogues not listed (fleet-type requirements, support requests, receiving hospitals, classifiers, specialists, configuration reads) | CONTRACT-GAP | FCM:11 (reads inventory); ETR:45 "Katalogu profesional administrohet në Care."; ETR:68–77 (configuration POST only); DSP:96 (rule only, no list) | OPEN; the client keeps the identifier entry and write-only configuration |
| INT-11 | unverified identity in the encounter read | CONTRACT-GAP | OA encounter `{encounterId, patientId, recordedAt}`; ATH:91 "Verifikimi dhe pajtimi i identitetit janë procese të veçanta." | OPEN |
| INT-12 | 201 vs 200 (OQ 11) | RESOLVED-DOC | DSP:60 "`POST /cases` dhe `POST /cases/{caseId}/missions` kthejnë `201` … Komandat e tjera kthejnë `200`" | answered; the client is correct |
| INT-12 | grant supersession on diversion (OQ 10) | RESOLVED-DOC | DSP:70 "Devijimi shënon grantin e vjetër SUPERSEDED dhe revokimi shënon REVOKED." | answered; MOCK correct |
| INT-12 | link visibility (OQ 7) | RESOLVED-DOC (partly) | DSP:99 (owner of case and mission, with both assignment codes) | whether the mission must be open: OPEN |
| INT-12 | mission cancellation with open support (OQ 5) | FRONTEND-DEFECT (MOCK) | DSP:69 (above); DSP:107 "Mbështetja e pazgjidhur bllokon anulimin." | D-4 |
| INT-12 | case transitions (1), message version (2), reassignment window (5), identity derivation (8), grant TRANSFERRED on acceptance (10) | P17 | DSP is silent or says only "mbetet i kufizuar nga lifecycle-i native" (DSP:102) | OPEN |
| INT-12 | attestation author (3), capabilities list (6), crew reach to case (9) | CONTRACT-GAP | OA classification `{revision, attestation, recordedAt}`; no capabilities list; no `caseId` on mission reads | OPEN |
| INT-13 | tracking `receivedAt`, `estimatedAt`, ETA status | CONTRACT-GAP | OA tracking has `stale` but no `receivedAt`; ETA `{estimatedArrival, source, uncertaintySeconds}` | OPEN; shown as "not published" |
| INT-14 | standalone missions (OQ 8) | RESOLVED-DOC | ATH:109 "`offer_incoming` kërkon rastin e lidhur" | answered: no receiving path without a dispatch link. The MOCK-only standalone hook is removed or labelled (D-6) |
| INT-14 | who may accept (OQ 10) | FRONTEND-DEFECT | EHT:59 "… caktim të konfirmuar dhe të vlefshëm … rishikimin më të fundit `REVIEWED` nga i njëjti mjek"; EHT:92 refuses "mjekun me rishikim të bërë nga një autor tjetër" | D-5 |
| INT-14 | crew → receiving message (OQ 1) | CONTRACT-GAP | ETR:46 (the crew UI and channel "mbeten të ndara"); OA `context` DISPATCH / CREW | OPEN |
| INT-14 | decline effect (OQ 9), mission phase after transfer (OQ 5) | P17 | EHT:71 "Misioni mbetet i hapur pas transferimit derisa ekuipazhi ta përfundojë." (no phase value) | OPEN |
| INT-15 | preparation discovery only through `emergency.team.assign` | CONTRACT-GAP | ETR:61 "`GET /cases/{incomingId}/resources` \| `list_receiving_resources` \| `emergency.team.assign`" | OPEN (confirmed by documentation, still a gap) |
| INT-20 | MOCK staleness thresholds | FRONTEND-DEFECT (MOCK) | ATH:50 "shënon si të vjetër një matje mbi 60 sekonda"; trajectory "`[from, to)` me interval deri 24 orë"; ATH:52 (ETA freshness) | D-7. The UI uses the server's `stale` flag |

### C. Known client limitations

| ID | Class | Evidence | Status |
|---|---|---|---|
| INT-16 own-member context | CONTRACT-GAP | no own flag in OA case or member rows; the documents are silent | KNOWN LIMITATION |
| INT-17 dispatcher sees the Emergency Team workspace | RESOLVED-DOC (scoping is the server's) | ETR:92 "SQL kërkon rolin efektiv emergjent, caktimin aktiv në departament dhe burimin e saktë"; FH:22 "Prano rezultatin e autorizimit të serverit si autoritativ edhe kur prezantimi lokal e shfaq një veprim." | KNOWN LIMITATION: the presentation remains code-based; server 404 handling is correct; no perspective rule is published |
| INT-18 `expo-web-browser` alignment | INSTITUTIONAL (maintainer decision) | the P15 documents are silent | KNOWN LIMITATION |
| INT-19 no CI | INSTITUTIONAL (maintainer decision) | silent | KNOWN LIMITATION |

### D. Frontend defects found by the reconciliation

| ID | Defect | Evidence | Fix |
|---|---|---|---|
| D-1 | Lead-only crew acts (pickup, destination, pre-arrival, handover prepare, submit and clarify, complete, no-transport) were offered to any crew member | ATH:28–42 | **FIXED (client + MOCK)**: lead-only offers in `mission-presentation.ts` (`isCrewLead`, `leadOnlyWithheld`, `transportLeadOnlyWithheld`) with on-screen notices; MOCK 403 for non-leads. Tests: `em-mission-scenarios` "P16.08 — lead-only crew acts …", `em-mission-units`, `em-mission-ui`. Start transport, ETA, position and arrival stay crew acts (not lead-only in ATH) |
| D-2 | Readiness and recovery confirmation were offered by code alone; the MOCK had no lead check | FCM:44, FCM:57, ATH:44, ATH:100 | **FIXED**: `ShiftLeadContext` from the server-read crew; a non-lead gets no confirmation; if the role cannot be read the act is offered with a lead-only notice and the server decides; MOCK 403 (non-lead) / 404 (not on crew). Tests: `em-units`, `em-scenarios`, `em-ui` |
| D-3 | Restriction was offered during recovery | FCM:36 | **FIXED**: no restriction offered in RECOVERY_REQUIRED, notice shown; MOCK already refused (409). Tests: `em-units`, `em-scenarios` |
| D-4 | The MOCK cancelled a dispatch mission with unresolved support | DSP:69, DSP:107 | **FIXED**: MOCK 409 for dispatch and standalone ambulance cancellation while support is unresolved; the UI withholds cancel and lists the unresolved support as the blocking obligation. Tests: `em-dispatch-scenarios` N, `em-mission-scenarios` N (documented replacements), `em-dispatch-ui`, `em-mission-ui` |
| D-5 | Receiving acceptance: the MOCK did not require the same reviewing doctor and a confirmed assignment; the UI did not state the rule | EHT:59, EHT:92 | **FIXED**: MOCK 403 for a non-member, 409 for an unconfirmed member or another doctor's latest REVIEWED review; the UI states the rule (no own-member context, INT-16) and re-reads on refusal. Tests: `em-team-scenarios` "P16.08 — acceptance by the confirmed member …" (4), `em-team-ui` |
| D-6 | Receiving visibility (MOCK): mission context for all department staff; superseded or revoked grants still readable or releasable; evidence readable after transfer; standalone receiving hook | ETR:92, ETR:137, EHT:47, ATH:109 | **FIXED (MOCK)**: mission context and tracking only for the acknowledger or a confirmed member; SUPERSEDED or REVOKED grants answer 404 on every team path including replays, and release team, members and room; evidence 404 after transfer. The client's existing not-found states were verified by a new `em-team-ui` test |
| D-7 | MOCK location constants: staleness 120 s (doc: 60 s), ETA staleness, inclusive trajectory bounds | ATH:48–52 | **FIXED (MOCK)**: position stale after 60 s; ETA effective only at age ≤ 5 min with an arrival time not in the past; half-open `[from, to)` trajectory, newest first; measurement accepted from 24 h before to 2 min after receipt and after the window opened 2 min before assignment. The UI trajectory window was aligned to `[from, to)`; staleness still comes from the server flag |
| D-8 | After the accepted transfer the receiving handover screen showed "handover not submitted" instead of the transfer receipt: D-6 made the active evidence answer 404 after the transfer, and the receipt was rendered only inside the evidence success state. Found in the local recovery (2026-12-08) by browser check W50d; no Jest test covered the screen after acceptance | EHT:47; `EMERGENCY_TEAM_LIFECYCLE.md` (the transfer receipt shows what the backend created) | **FIXED (FRONTEND), local recovery 2026-12-08**: once the receipt read succeeds, `HandoverScreens.tsx` shows the receipt, a localized note that the active evidence closed with the transfer (`em.team.handover.evidenceClosed`, en/sq) and the accepting doctor's reviews and revisions; no review form or command. Test: `em-team-ui` "after the accepted transfer the receipt and the history are shown …" (fails on the previous screen, passes with the fix); browser W50d |
| D-9 | **Release build only:** the Nutrition and Pharmacy request-creation screens crashed on their first render (`TypeError: Cannot read properties of null (reading 'offerId')`). The resource loaders `() => api.eligibility(patient!, offer!.offerId)` and `() => api.conversions(product!.revisionId)`, and the Pharmacy add-line callback (`product!.productId`), read a property through a non-null assertion. The React Compiler of the exported bundle turned these reads into memo dependencies evaluated on every render, while `offer` / `product` were still null. Jest does not apply the compiler, so all Jest suites passed. Found in the final reconciliation (2026-12-08) by browser check W58b (and the page-error count of W61) | the screens must render before any choice (`ACCEPTANCE_CRITERIA.md` MOB-NU-16, MOB-PH-21) | **FIXED (FRONTEND), final reconciliation 2026-12-08**: the closures use values computed at render with explicit guards (`eligibilityOfferId`, `revisionId`, `pendingLine`); behaviour and bodies are unchanged. Regression guard: `p16-08-operations.test.ts` "P16.08 screens never read a property through a non-null assertion …" (no `useApiResource` loader of the six workspaces, and no line of the Pharmacy or Nutrition screens). Browser: W58b and the new W57d fail on the export before the fix and pass after it; W61 counts 0 page errors |
| D-10 | Editing Pharmacy or Nutrition form inputs replaced the command component and discarded pending or unknown request state | MOB-PH-16, MOB-NU-13, INT-49 | **FIXED (FRONTEND)**. Draft updates keep the command mounted. Explicit resend uses the original payload and Idempotency-Key, even when the current draft is invalid or different. A fresh authoritative version opens a new command scope. Both rendered creation tests reproduce the old behaviour and verify the correction. |

Evidence for D-1 … D-7: after the fixes, `npx jest --ci` on the four emergency areas gave 16 / 16 suites and 333 / 333 tests; the full suite gave 68 / 68 suites and 1249 / 1249 tests (including P16.08-A work in progress); `tsc` gave exit 0. The final numbers are in `TEST_EVIDENCE.md`. All of it is synthetic: the MOCK now enforces the documented rule; the real backend's enforcement is INT-01 / INT-02.

## New items (P16.08)

| ID | Issue | Status | Needs |
|---|---|---|---|
| INT-21 | **Repository label in the P15 manifest.** It reads `hatezeka/HospitalFlow-One`; the repository is `hatezeka/HospitalFlow-One.`. Provenance does not depend on it: archive hash, internal checksums, commit and tree are verified (`CONTRACT_SOURCE.md`) | OPEN | backend owner: correct the manifest generator in a future package; the mobile pin copies the label as published |
| INT-22 | **Reviews and evidence reads by non-members (MOCK).** EHT:45, 53 and 85 require an assigned, confirmed member for handover review and evidence reads. The MOCK still lets a non-member doctor review (existing tests J and K). Not changed in P16.08-0 because it is outside the acceptance rule of D-5 | **FIXED (MOCK), local recovery 2026-12-08** | The MOCK now requires an assigned member who CONFIRMED the current assignment for the queue (EHT:45), the active evidence and the stored revisions and reviews (ETC-HAND-02/03/05: 403 otherwise) and the review command (EHT:53, ETC-HAND-04: 403 for a non-member, 409 for an unconfirmed member, as for D-5). After the transfer the stored history is the accepting doctor's own archive only (EHT:49, ETC-HAND-16: 403 for every other professional). MOCK assumption: the published responses contain both 403 and 404 for these reads; which one the server uses is not stated. Fixture: an OPTIONAL second physician on TEAM-A (joins only with a declared availability). Tests J, K, G (dispatch) and the five UI / render tests that let a non-member or unconfirmed doctor review now make the doctors confirmed members first (the assertions are unchanged; the replaced steps are listed in `IMPLEMENTATION_LEDGER.md` § INT-22). New: `em-team-scenarios` "P16.08 INT-22 …" (3) and `em-team-ui` "P16.08 INT-22 …" (1). Emergency suites 16 / 16, 337 / 337. Synthetic only: this does not prove the production authorization |
| INT-23 | **Open specialist requests when a grant ends.** The documents are silent on whether they are cancelled; after the grant ends they are unreachable (404) | OPEN | backend owner |
| INT-24 | **Receiving messages and alerts visibility.** These were not restricted to the acknowledger or a confirmed member in the MOCK; ETR:92 speaks of the link and the mission context only | OPEN | backend owner / P17 |
| INT-25 | **Receiving-side ETA freshness.** The ATH:52 effective-ETA rule (age ≤ 5 min) was applied to the ambulance transport read; whether the Emergency Team tracking read applies the same rule is not stated | OPEN | backend owner |
| INT-26 | **Equipment: reporter without asset read.** `reportEquipmentDefect` needs the asset `version`, which only `equipment.asset.read` returns; a reporter-only member cannot obtain it. The home screen says so (`EQUIPMENT_LIFECYCLE.md` § 7.1) | OPEN | backend owner: publish the version to reporters or drop the version from the report |
| INT-27 | **Equipment: reservation rows carry no request or holder identity.** The plans screen relies on one open work item per asset; the inspection screen relies on `heldByCaller` (`EQUIPMENT_LIFECYCLE.md` § 7.2) | OPEN | backend owner |
| INT-28 | **Equipment: when a submission is `VOIDED`.** The value is published, but no act is described that produces it. The MOCK never produces it (`EQUIPMENT_LIFECYCLE.md` § 7.3) | OPEN | backend owner |
| INT-29 | **Equipment: planning during an immediate hold.** [EQ] allows planning an open request during a reservation and also says an immediate hold conflicts with every unresolved plan. The MOCK refuses planning while an immediate hold exists (MOCK assumption) (`EQUIPMENT_LIFECYCLE.md` § 7.4) | OPEN | backend owner |
| INT-30 | **Equipment: holder of `equipment.maintenance.schedule`.** Not in the P02.10.05 role matrix; the MOCK gives it to both administrator perspectives (`EQUIPMENT_LIFECYCLE.md` § 7.5) | OPEN | backend owner |
| INT-31 | **Equipment: no open-defect list.** A CORRECTIVE request takes its defect from the asset history (`kind=defect`), which needs `maintenance.history.read` (`EQUIPMENT_LIFECYCLE.md` § 7.6) | OPEN | backend owner |
| INT-32 | **Equipment: meaning of `checklistRevisionId`.** Current category revision or the revision of the last release; not stated (`EQUIPMENT_LIFECYCLE.md` § 7.7) | OPEN | backend owner |
| INT-33 | **Equipment: `operationalEnabled` vs lifecycle.** No command sets `operationalEnabled` alone; the MOCK sets it on activation (`EQUIPMENT_LIFECYCLE.md` § 7.8) | OPEN | backend owner |
| INT-34 | **Equipment: no staff, department or location directory.** Steward, department and location are entered as identifiers; the worker list gives staff codes only (`EQUIPMENT_LIFECYCLE.md` § 7.9) | OPEN | backend owner / later package |
| INT-35 | **Equipment: version of `createEquipmentMaintenanceRequest`.** The published `version` does not name its row; the asset version is assumed (`EQUIPMENT_LIFECYCLE.md` § 7.10) | OPEN | backend owner |
| INT-36 | **Equipment: no schedule list.** A preventive schedule is reached per asset only (`EQUIPMENT_LIFECYCLE.md` § 7.11) | OPEN | backend owner |
| INT-37 | **Equipment: reservation `ANY` vs purpose split.** The contract accepts any of the reservation codes; the narrative gives OPERATIONS to administrators and INSPECTION to technicians. The client narrows what it offers; the server decides (`EQUIPMENT_LIFECYCLE.md` § 7.12) | OPEN | backend owner |
| INT-38 | **Laboratory: order and task status are free strings.** Only the Workflow values are labelled; anything else is shown raw and offers nothing (`LABORATORY_LIFECYCLE.md` § 7.1) | OPEN | backend owner: publish the enumerations |
| INT-39 | **Laboratory: `acknowledgementSatisfied` when acknowledgement is not required.** Not defined by the narrative (MOCK assumption 20) (`LABORATORY_LIFECYCLE.md` § 7.2) | OPEN | backend owner |
| INT-40 | **Laboratory: release `number` vs result version `number`.** The relation is not stated (MOCK assumption 19) (`LABORATORY_LIFECYCLE.md` § 7.3) | OPEN | backend owner |
| INT-41 | **Laboratory: nothing follows an interruption.** No published command follows `INTERRUPTED`; the screen says so (`LABORATORY_LIFECYCLE.md` § 7.4) | OPEN | backend owner |
| INT-42 | **Laboratory: no eligible-analyzer list.** The analyzer is entered as an identifier (`LABORATORY_LIFECYCLE.md` § 7.5) | OPEN | backend owner |
| INT-43 | **Laboratory: no laboratory department discovery.** The department is entered as an identifier (catalog, creation, list filter) (`LABORATORY_LIFECYCLE.md` § 7.6) | OPEN | backend owner |
| INT-44 | **Laboratory: `acknowledgedAt` per actor.** That it is the reader's own is a MOCK assumption (`LABORATORY_LIFECYCLE.md` § 7.7) | OPEN | backend owner |
| INT-45 | **Laboratory: corrections after the order closes.** Not stated whether possible; the client offers nothing on a closed order (`LABORATORY_LIFECYCLE.md` § 7.8) | OPEN | backend owner |
| INT-46 | **Laboratory: no single-specimen read.** The client scans at most 10 pages of 100; a scan stopped at that limit is stated as such, never as "not found" (`LABORATORY_LIFECYCLE.md` § 7.9) | OPEN | backend owner: a single-specimen read would remove the bound |
| INT-47 | **Laboratory: no escalation or priority operation.** None is published for laboratory orders (`LABORATORY_LIFECYCLE.md` § 7.10) | OPEN | backend owner / later package |
| INT-48 | **Laboratory vs Communication acknowledgement.** The P16.09 notification acknowledgement is a different act; nothing links it to the laboratory acknowledgement (`P16_09_HANDOFF.md` § 3) (`LABORATORY_LIFECYCLE.md` § 7.11) | OPEN | P16.09 |
| INT-49 | **Shared runner: every 409 presented alike (FRONTEND).** `CommandRunner` shows `BUSINESS_STATE_CONFLICT`, `EXPECTED_VERSION_CONFLICT` and `IDEMPOTENCY_CONFLICT` with one text ("someone else updated it, or it is no longer in this state; nothing was overwritten; refresh"). The text is not misleading, but a business refusal such as a laboratory completion while required acknowledgements are pending does not state its reason. The runner is shared by P16.05–P16.08, so changing it is a cross-cutting change. MOB-LAB-23 and MOB-RAD-27 stay PARTIAL (Radiology: `RADIOLOGY_LIFECYCLE.md` § 7.9) (`LABORATORY_LIFECYCLE.md` § 7.12) | **FIXED (FRONTEND), local recovery 2026-12-08** | `CommandRunner` maps each code to a kind (`version`, `businessState`, `idempotency`) with its own localized title, body, badge label (also inside the confirmation dialog) and marker `<runner>-conflict-<kind>`; `failureFeedback` gives `BUSINESS_STATE_CONFLICT` its own message (`apiError.businessState`). A business-state refusal changed nothing and may be dismissed; version and idempotency conflicts stay locked until a refresh. No server text is shown and no finer reason is invented: the contract carries only the code ("Gjendja aktuale nuk e lejon operacionin."). Same keys, expected versions, unknown-outcome handling and no automatic retry. Tests: `command-runner-conflicts.test.tsx` (13), `laboratory-render` and `radiology-render` "P16.08 INT-49 …" (1 each). MOB-LAB-23 and MOB-RAD-27 → PASS (`ACCEPTANCE_CRITERIA.md`) |
| INT-50 | **Radiology: no read returns the operator assignment identifier.** `respondAssignmentRadiology` needs it in its path. The client shows the identifier returned to the assigner and keeps it across the refresh after the offer; the offered operator must enter it. Nothing is guessed. An operator on another device cannot discover their own offer (`RADIOLOGY_LIFECYCLE.md` § 7.1) | OPEN | backend owner: publish the assignment on an item or task read |
| INT-51 | **Radiology: no single-schedule read.** Bounded scan (10 × 100); a scan stopped at the limit is shown as such (`rad-schedule-scan-limit`), never as "not found" (`RADIOLOGY_LIFECYCLE.md` § 7.2) | OPEN | backend owner |
| INT-52 | **Radiology: no read of an inactive or unpublished type version.** A new type is assumed to be at version 0 (MOCK assumption 10) (`RADIOLOGY_LIFECYCLE.md` § 7.3) | OPEN | backend owner |
| INT-53 | **Radiology: no radiology department discovery.** The department is entered as an identifier (`RADIOLOGY_LIFECYCLE.md` § 7.4) | OPEN | backend owner |
| INT-54 | **Radiology: room ownership.** Not stated whether the scheduled room must belong to the order's radiology department; the MOCK does not filter (`RADIOLOGY_LIFECYCLE.md` § 7.5) | OPEN | backend owner |
| INT-55 | **Radiology: release `number` vs report version `number`.** Not stated (MOCK assumption 29) (`RADIOLOGY_LIFECYCLE.md` § 7.6) | OPEN | backend owner |
| INT-56 | **Radiology: acknowledgement after closure.** Accepted by the MOCK (assumption 30); not stated (`RADIOLOGY_LIFECYCLE.md` § 7.7) | OPEN | backend owner |
| INT-57 | **Radiology: nothing follows an interrupted execution.** No published command follows `INTERRUPTED`; the screen says so (`RADIOLOGY_LIFECYCLE.md` § 7.8) | OPEN | backend owner |
| INT-58 | **Radiology vs Communication acknowledgement.** The P16.09 notification acknowledgement is a different act (`RADIOLOGY_LIFECYCLE.md` § 7.10) | OPEN | P16.09 |
| INT-59 | **Pharmacy: no own-staff read.** No operation returns the caller's staff id, so excluding one's own preparations (verify), counts (approve) and restrictions (clear) is remembered per session only; another device of the same person is not excluded by the client. The server refuses the preparer / recorder with 403 ([PC] Ndarje detyrash) (`PHARMACY_LIFECYCLE.md` § 7.1) | OPEN | backend owner |
| INT-60 | **Pharmacy: `assignmentId` not returned on items.** The assignee answers the offer of this session by the id the assignment returned; a pharmacist on another device cannot discover their offer (same class as INT-50) (`PHARMACY_LIFECYCLE.md` § 7.2) | OPEN | backend owner |
| INT-61 | **Pharmacy: version of `confirmHandoverPharmacy`.** The body `version` is assumed to be the REQUEST version (MOCK assumption 29) (`PHARMACY_LIFECYCLE.md` § 7.3) | OPEN | backend owner |
| INT-62 | **Pharmacy: textual form of response quantities.** Not pinned; the client accepts any exact decimal text up to six places and compares canonically; the MOCK returns six fractional digits (MOCK assumption 1) (`PHARMACY_LIFECYCLE.md` § 7.4) | OPEN | backend owner |
| INT-63 | **Pharmacy: free-string value sets.** Allocation, custody, receipt, reservation and task statuses, the classification precedence and history event names are strings in the OpenAPI; the known lists are from the narrative where it names them, otherwise MOCK-assumed. Unknown values are shown as returned (`PHARMACY_LIFECYCLE.md` § 1, § 7.5) | OPEN | backend owner |
| INT-64 | **Pharmacy: no pharmacy department discovery.** The department of the stock screen is entered as an identifier (same class as INT-53) (`PHARMACY_LIFECYCLE.md` § 7.6) | OPEN | backend owner |
| INT-65 | **Pharmacy: `readPharmacyRevision` returns no product code.** `configureProductPharmacy` is keyed by code, so the administration form takes a typed code and version (`PHARMACY_LIFECYCLE.md` § 7.7) | OPEN | backend owner |
| INT-66 | **Pharmacy: a new product has no readable version before its first revision.** Version 0 is sent for a new code (MOCK assumption 10) (`PHARMACY_LIFECYCLE.md` § 7.8) | OPEN | backend owner |
| INT-67 | **Pharmacy: receive unit not tied to the lot's revision in the UI.** The receipt form offers the hospital's units; the server refuses a unit that is neither the base unit nor a conversion of the lot's revision (409, MOCK assumption 5) (`PHARMACY_LIFECYCLE.md` § 7.9) | OPEN (client limitation) | could be narrowed with the revision's conversions once the lot read names the revision in the UI flow |
| INT-68 | **Pharmacy: transfer destination is typed.** No read lists the destination locations of another department; the server validates both departments ([PC] Autorizimi) (`PHARMACY_LIFECYCLE.md` § 7.10) | OPEN | backend owner |
| INT-69 | **Pharmacy: bounded scans.** No single-lot or single-allocation read: `lotLookup` and `allAllocations` read at most 10 pages × 99. A stopped scan is stated (`ph-prepare-scan-limit`; uncategorized failure, never "not found"; nothing sent) (`PHARMACY_LIFECYCLE.md` § 3, § 7.11) | OPEN | backend owner |
| INT-70 | **Pharmacy: precedence of 404 / 403 / 409 on commands not pinned.** The narrative states visibility ([PC] Autorizimi), separation of duties and state rules but not their order. The first run of the Pharmacy scenarios (2026-12-08) found the MOCK answering 403 to a pharmacist of another department although its own assumption 4 makes the request invisible (404); the MOCK now applies visibility first. The UI presents each code without relying on the order (`PHARMACY_LIFECYCLE.md` § 6.4, § 7.12) | OPEN | backend owner; MOCK corrected; the correction was reviewed against the P15 narrative in the final reconciliation and found consistent (§ "Review of INT-70") |
| INT-71 | **Nutrition: version semantics of context commands.** `recordRestriction` / `revokeRestriction` publish `contextVersion`; `authorizeDiet` and `decideSensitivity` publish `version`. The client and the MOCK assume the patient context version for both (MOCK assumption 2) (`NUTRITION_LIFECYCLE.md` § 7.1) | OPEN | backend owner |
| INT-72 | **Nutrition: no read returns the assignment identifier.** The offered worker answers the offer of this session; another device cannot discover it (same class as INT-50, INT-60) (`NUTRITION_LIFECYCLE.md` § 7.2) | OPEN | backend owner |
| INT-73 | **Nutrition: no own-staff read.** Excluding one's own preparations (verify) and reported exceptions (resolve) is session-only; the server refuses with 403 (same class as INT-59) (`NUTRITION_LIFECYCLE.md` § 7.3) | OPEN | backend owner |
| INT-74 | **Nutrition: eligibility precedence.** [NS] lists six outcomes but no order when several apply; the client shows the returned code; the MOCK applies assumption 6 (`NUTRITION_LIFECYCLE.md` § 6.6) | OPEN | backend owner |
| INT-75 | **Nutrition: no department or room discovery.** Catalog department, period department and issue / delivery room are typed or taken from the request (same class as INT-53, INT-64) | OPEN | backend owner |
| INT-76 | **Nutrition: no list reads for allergens, ingredients, diets or meals.** Only a meal revision and the day catalog are readable; administration forms need typed identifiers | OPEN | backend owner |
| INT-77 | **Nutrition: meaning of `historicalCommitments`** (a string in `readNutritionCapacity`). Shown as returned text (MOCK assumption 11) | OPEN | backend owner |
| INT-78 | **Nutrition: terminal state after `CLOSE_UNFULFILLED`.** Not stated; the MOCK ends the request `CANCELLED` (assumption 17); the client shows the returned status | OPEN | backend owner |
| INT-79 | **Nutrition: free-string value sets.** `requestStatus`, `taskStatus`, `receiptSource` and history event names are plain strings; unknown values are shown as returned | OPEN | backend owner |
| INT-80 | **Nutrition vs Communication acknowledgement.** A context-changed or exception event may need its own operational acknowledgement ([NS] § Auditimi); that is a P16.09 act, not a Nutrition receipt | OPEN | P16.09 |
| INT-81 | **Nutrition: no read returns a patient reference.** Neither `readNutritionRequest` nor any other Nutrition read returns the request's patient or encounter, and no read returns the caller's own patient reference. The Context and Create screens therefore take both identifiers as typed input; the server decides whether the caller is the patient, Care or neither (`NuShared.tsx` `PatientRefFields`; same class as INT-64, INT-75). Found while writing the screens in the P16.08 final reconciliation | OPEN | backend owner; frontend asks for the identifiers |

## Review of INT-70 (P16.08 final reconciliation, local)

The P15 narrative was reread against the Cloud MOCK correction (visibility first):

- `pharmacy-coordination.md` § Autorizimi limits request and history reads to the episode's clinical team or a pharmacist of the receiving department.
- `api-response-pagination-contracts.md` line 37: an invisible or out-of-context resource is `404 RESOURCE_NOT_FOUND`.
- The same contract, line 50: a resource gate answers 404, and an explicit refusal is `403 HOSPITAL_ACCESS_DENIED`.

The Cloud correction (404 for an invisible request before any version, 403 or 409 check) is **consistent** with the narrative and is kept unchanged. INT-70 stays **OPEN** for one reason: the narrative still does not state the order between 403 (separation of duties) and 409 (`EXPECTED_VERSION_CONFLICT` or `BUSINESS_STATE_CONFLICT`) for an actor who can see the request. The UI presents each code on its own and does not depend on that order.

## Part G status of INT-22 and INT-49 (2026-12-08 cloud session)

> **Superseded by the local recovery (2026-12-08).** INT-22 is **FIXED (MOCK)** and INT-49 is **FIXED (FRONTEND)** (see their rows above). MOB-LAB-23, MOB-RAD-27 and MOB-PH-25 are PASS. The paragraphs below record what the cloud session found and are kept unchanged as history. The final reconciliation did not repeat this work.

- **INT-22 — reviewed, confirmed, NOT changed in this session.** EHT:45, EHT:53 and EHT:85 (`emergency-handover-responsibility-transfer-api.md`) require an assigned, confirmed member for the receiving handover queue, the evidence read and the review author. The emergency MOCK (`src/test-utils/emergency-backend.ts`):
  - `listEmergencyReceivingHandovers` filters by current membership but not by confirmation;
  - `getEmergencyReceivingHandoverEvidence` and `reviewEmergencyReceivingHandover` check neither.

  The correction is the existing `missionContextVisible`-style rule (current, unreleased, acknowledged member) on these three handlers. About 50 test call sites review or read evidence as actors that would then first need a confirmed assignment: 37 in `em-team-scenarios`, 6 in `em-e2e-scenarios`, 3 in `em-dispatch-scenarios`, plus `emergency-team-flow.ts` and **7 in `em-team-ui.test.tsx`**. The UI suite cannot run in this cloud session, and changing it unverified would risk an undetected regression inside the accepted gateD baseline. Status stays **OPEN (MOCK follow-up)**. Next step: a local session applies the MOCK rule, gives the reviewing doctors a confirmed assignment (`confirmAssignment`), and runs the four suites under Jest.
- **INT-49 — reviewed, NOT changed in this session.** The fix belongs in the shared `src/features/care/CommandRunner.tsx`. It would present `BUSINESS_STATE_CONFLICT`, `EXPECTED_VERSION_CONFLICT` and `IDEMPOTENCY_CONFLICT` with distinct texts while keeping one key per action, no automatic retry and re-read on 409. Every area's UI and render suites exercise this component (`.tsx`, React Native rendering), and none of them can run here. Status stays **OPEN**; MOB-LAB-23, MOB-RAD-27 and MOB-PH-25 stay PARTIAL.
- **INT-07 / MOB-EM-12** stays **PARTIAL**; the pinned contract still has no Emergency Team equipment reservation.

## Inventory transfer scope (INT-68)

The synthetic transfer applies the documented Pharmacy authorization to both source and destination departments. Two single-department actors each receive the declared denial and leave the movement ledger intact. Live integration must confirm assignments that cover multiple departments. [Pharmacy lifecycle](PHARMACY_LIFECYCLE.md).
