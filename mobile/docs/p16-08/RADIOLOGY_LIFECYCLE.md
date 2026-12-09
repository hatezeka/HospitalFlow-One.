# Radiology — lifecycle (P16.08-D)

This document records how the mobile client presents the Radiology coordination lifecycle of the pinned P15 contract (38 operations, prefix `/api/v1/hospitals/radiology`).

**Sources.** Citations refer to the P15 narrative in the verified extraction; since the cloud handoff (2026-12-08) a checksum-verified copy is in `contracts/narrative/P15-9e1367c/` (`npm run contracts:narrative`) (`CONTRACT_SOURCE.md` § Narrative documents):

- **[RC]** `docs/architecture/radiology-coordination.md`;
- **[RAPI]** `docs/architecture/radiology-management-api.md`.

The schema authority is the pinned OpenAPI, summarised in `CONTRACT_DIGEST.md`.

**The client never decides the lifecycle.** It:

- shows the order `status`, the item `taskStatus`, `disposition`, `reservationPhase` and `executionStatus`, the schedule `reservationPhase`, `endReason` and `executionState`, the transport link phases and plan revisions, the report version flags (`submitted`, `approved`, `releaseId`) and the release `effective` flag exactly as returned;
- offers an action only when the operation's `x-authorization` codes allow it (`canOp`) and the returned state makes it plausible (`radiology-presentation.ts`);
- leaves every precondition it cannot see to the server. This includes: the Care team, the radiology department, the offered operator, the report author's specialization, the room and modality eligibility, the canonical interval, preparation validity, the transport journey, and author / verifier / releaser separation.

**No images, no interpretation.** There are no images, viewers, links, RIS / PACS or DICOM.

- A study is metadata only: source system, accession, an optional external identifier and an optional UID.
- A report narrative is human-authored text. It is shown exactly as returned (whitespace, line breaks and non-ASCII text included) and is sent exactly as typed; only blank input is refused.
- There is no finding, impression, "abnormal" / "critical" label, score or recommendation anywhere. A unit test scans the feature sources and both languages for such words (`radiology-units.test.ts` "no text or code interprets a report or shows an image").
- The one key that names those boundaries in negation (`rad.home.boundaries`) is exempt from that scan, and its exact en / sq text is asserted instead.

## 1. States

| Fact | Values (published) | Shown as |
|---|---|---|
| Order status | `OPEN`, `COMPLETED`, `CANCELLED` | text + tone; a projection outside the set fails closed |
| Priority | `LOW`, `NORMAL`, `HIGH`, `URGENT` | text (operative priority, never a clinical judgement) |
| Task status (item) | `PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `PENDING_VERIFICATION`, `VERIFIED`, `COMPLETED`, `CANCELLED` | text + tone |
| Disposition (item) | `REJECTED`, `CANCELLED` or `null` | text; a disposed item offers nothing |
| Reservation phase (schedule) | `PLANNED`, `CONFIRMED`, `ACTIVE`, `IMMEDIATE_HELD`, `MISSED_PENDING`, `MISSED`, `OVERRUN`, `COMPLETED`, `RELEASED`, `CANCELLED` | text + tone |
| Item reservation phase | the phases above plus **`REVIEW_REQUIRED`** (the server's projection of an Equipment restriction before the start) | text + a warning explaining that Equipment restricted the modality; the start is not offered |
| Execution state (schedule) | `RUNNING`, `COMPLETED`, `INTERRUPTED` | text |
| Item execution status | the states above plus **`INTERRUPTION_REQUIRED`** (Equipment restricted the modality during use) | text + warning; only the interruption is offered |
| Schedule end reason | `RESCHEDULED`, `CANCELLED`, `MISSED`, `COMPLETED` or `null` | text / "Not ended" |
| Transport link | leg `OUTBOUND` / `RETURN`; transport phase `REQUESTED` … `COMPLETED`, `CANCELLED`; `linkedRevision`, `effectiveRevision` | text; a changed plan revision (`linkedRevision ≠ effectiveRevision`) is stated as a warning and never repaired here |
| Report version | from the returned flags: released (`releaseId`) > approved > rejected (`approved = false`) > submitted > draft | text + tone |
| Release | `effective` true / false; the caller's own `acknowledgedAt` | "Effective" / "Superseded"; acknowledged or not, by the reader |

## 2. Transitions and who may request them

Every command carries the ORDER `version` as last read. Catalog commands are the exception: they carry the examination TYPE `version` ([RAPI] § Kontrata e implementimit).

| Command | Operation | Code(s) | Context the server decides ([RC] / [RAPI]) |
|---|---|---|---|
| Configure type | `configureExaminationRadiology` | `radiology.catalog.manage` | one type per (department, code); a new type at version 0; deactivation stops new orders, historic items keep their revision ([RC] § Katalogu) |
| Publish revision | `publishExaminationRadiology` | `radiology.catalog.manage` | immutable revision: modality, duration, canonical category–capability pair, specialization, study requirement, up to 32 preparation requirements |
| Create order | `createOrderRadiology` | `radiology.request.create` | Care team of the encounter in the source department; 1–32 distinct active types of ONE radiology department; operative priority ([RC] § Katalogu dhe kërkesa) |
| Review item | `reviewItemRadiology` | `radiology.request.review` | radiology staff; a rejection needs a reason |
| Cancel item | `cancelItemRadiology` | `radiology.request.cancel` | the ordering Care; unstarted; no open schedule |
| Close order | `closeOrderRadiology` | `radiology.request.complete` | every item released or disposed and every reservation resolved; a pending correction blocks; the acknowledgement is NOT a precondition ([RC] close_request) |
| Offer operator | `assignOperatorRadiology` | `radiology.examination.assign` | radiology staff of the department; replacing an active offer is explicit (`replaceActive`) |
| Respond | `respondAssignmentRadiology` | `radiology.examination.accept` | only the offered operator, the current offer |
| Assign report author | `assignReporterRadiology` | `radiology.report.assign` | a professional with the revision's specialization ([RC]) |
| Schedule | `scheduleExamRadiology` | `radiology.schedule.create` + `radiology.equipment.reserve` | an eligible canonical modality located in a RADIOLOGY room; the interval `[startsAt, startsAt + duration)` free on the asset (the ONE temporal gate of Equipment), in the room and for the operator ([RC] § Porta e përbashkët kohore) |
| Reschedule | `rescheduleExamRadiology` | `radiology.schedule.reschedule` + `radiology.equipment.reserve` | names the previous schedule; closing it, releasing its reservation and the new reservation happen together; a journey in progress blocks it |
| Cancel / missed | `cancelScheduleRadiology` | `radiology.schedule.reschedule` | an unstarted schedule (`missed` from `MISSED_PENDING`) |
| Preparation evidence | `recordPreparationRadiology` | `radiology.preparation.record` | human evidence for the exact requirement; the LATEST evidence counts; validity from the revision ([RC] § Përgatitja) |
| Clearance | `recordClearanceRadiology` | `radiology.examination.authorize` | a separate human decision by a professional with the revision's specialization |
| Arrival | `confirmArrivalRadiology` | `radiology.arrival.confirm` | the order's patient and encounter in the scheduled room; with an OUTBOUND link the transport must have arrived on the exact linked plan |
| Link transport | `linkTransportRadiology` | `radiology.transport.coordinate` | Care with access to the Transport plan; the same patient; the scheduled room; the declared leg; one link per leg ([RAPI] § Përgjegjësia) |
| Start | `startExamRadiology` | `radiology.examination.execute` | the accepted operator; arrival; required preparation ready; approved clearance; inside the confirmed interval; after the transport handover when linked |
| Complete / interrupt | `endExamRadiology` | `radiology.examination.complete` | completion releases the reservation; `interrupted` only from `INTERRUPTION_REQUIRED` and keeps it |
| Register study | `registerStudyRadiology` | `radiology.study.register` | metadata of the COMPLETED execution; LOCAL ⇔ no external identifier; LOCAL has no UID; identifiers unique |
| Record / submit | `recordReportRadiology`, `submitReportRadiology` | `radiology.report.record` | the assigned author; a completed (not interrupted) execution; the exact study when the revision requires one |
| Verify | `verifyReportRadiology` | `radiology.report.verify` | not the author; a rejection needs a reason |
| Release | `releaseReportRadiology` | `radiology.report.release` | the approved version; not the author; `important` explicit; ONE effective release |
| Correct | `correctReportRadiology` | `radiology.report.correct` | the EXACT effective release (`priorReleaseId`) and a reason; the prior release stays effective until the new one |
| Acknowledge | `acknowledgeReportRadiology` | `radiology.report.acknowledge` | Care; the exact effective release; reading never acknowledges ([RAPI] RD-12/13) |

Reads:

- `readRadiologyOrders` (filters `departmentId`, `encounterId`), `readRadiologyOrder`, `readRadiologyItems`;
- `readRadiologyCatalog`, `readRadiologyRevision`, `readRadiologyCandidates` (`roomId`, `startsAt`);
- `readRadiologySchedules`, `readRadiologyPreparation`, `readRadiologyTransportLinks`, `readRadiologyStudies`;
- `readRadiologyVersions` (ANY of `radiology.report.record`, `radiology.report.verify`), `readRadiologyReleases` (`includeHistory`), `readRadiologyHistory`.

The codes per operation are in `SCREEN_OPERATION_MAPPING.md` § D.

## 3. Domain boundaries (`IMPLEMENTATION_GUIDE.md` § 6)

| Boundary | How the client keeps it | Evidence |
|---|---|---|
| No images or interpretation | Studies are metadata (four fields; a URL, image or viewer field fails the projection); narratives exact; `rad.rule.noInterpretation` on the report and release screens | U "study: only the four published metadata fields", "no text or code interprets"; S F narrative exactness; UI narrative exact |
| One canonical equipment registry | Modalities are rows of the Equipment registry; candidates are a projection; the reservation is the decisive check | S D (maintenance window vs schedule, `[)` adjacency, holds, room / operator exclusivity) |
| Reservation ≠ availability ≠ use | `REVIEW_REQUIRED` and `INTERRUPTION_REQUIRED` are the server's projections, stated as text; the stored phase is unchanged | S E; UI REVIEW_REQUIRED, INTERRUPTION_REQUIRED |
| Hospital time | The start is typed as hospital wall time with the zone shown; a mismatched offset is refused by the server | S D (`+05:00` → 400; `+02:00` → 13:00Z); R scheduling (10:00 Berlin → 08:00Z) |
| Internal Transport authoritative | A link names the request and the leg; phases and revisions are shown as returned; a changed revision is stated, not repaired; the return leg is independent of the release and the acknowledgement | S T; R transport link |
| Reading never acknowledges | The releases screen only reads; the acknowledgement is its own confirmed command | S A; UI releases |
| Acknowledgement = exact effective release | Offered only on an effective release the reader has not acknowledged; a superseded release offers nothing; a correction starts unacknowledged | S F; UI superseded |
| Radiology acknowledgement ≠ Communication acknowledgement | `rad.rule.communicationDistinct` on the releases screen; Communication is P16.09 | UI rules |
| Author ≠ verifier ≠ releaser | The server refuses verify / release by the author; the client offers by code only | S F |

## 4. Versions

Every command carries the ORDER `version` exactly as last read; nothing is incremented on the client. Each runner is keyed by that version, so a refreshed state starts a new logical action with a new Idempotency-Key.

Consequential acts (`CONSEQUENTIAL_RADIOLOGY_ACTIONS`) ask for confirmation and re-read the order immediately before sending:

- cancel item, close order;
- reschedule, cancel / missed schedule;
- clearance, start, complete / interrupt;
- verify, release, correct, acknowledge.

Some other choices also ask first but are not re-read before sending. They are: the review rejection, the decline of an operator offer, the arrival, and the publication and deactivation of a catalog type. The server's expected-version check still applies to them.

For the re-read acts, a changed version is refused locally (nothing is sent), and the runner shows the conflict with a refresh. A server 409 is shown the same way (open question 9). **Resolved in the local recovery (2026-12-08, INT-49):** a business-state 409 now reads "Not allowed in the current state", a version conflict "Changed by someone else".

Catalog commands carry the type version. The type has no single read, so they are not revalidated; the server's expected-version check stays.

## 5. Access (perspectives)

Twenty-six perspectives, each from the code of one operation (`radiology-access.ts`):

- orders and catalog: order reader, catalog reader, catalog manager, orderer, canceller, reviewer;
- examination: operator coordinator, operator, scheduler, rescheduler, preparer, clearance, arrival confirmer, transport coordinator, executor, completer, study registrar;
- report: reporter coordinator, reporter, verifier, releaser, corrector, report reader, acknowledger;
- order: closer, history reader.

They decide visibility only. Every operation publishes ONE `ALL` code, except `scheduleExamRadiology` and `rescheduleExamRadiology` (two `ALL` codes each) and `readRadiologyVersions` (one `ANY` pair) (S § L, 40 cases).

- Screens (`radiologyScreens`) need the reads they show. For example, the schedule screen needs the order, items and schedules, and the report screen needs the order, items and versions.
- Every screen first checks its identifiers and its own reads. A denied or malformed deep link makes zero Radiology requests (UI § denied: 12 routes for an outsider, plus 10 perspective / malformed cases).
- The narrative role matrix ([RC] § Autorizimi) is reproduced only by the MOCK actors (Care doctor, nurse, radiology operator, radiologist, catalog administrator); the client never uses role names.

**Bounded scans.** Two reads are bounded:

- **The schedule.** The contract has no single-schedule read. `scheduleLookup` scans the item's schedule pages, at most 10 pages of 100.
  - A complete scan without the schedule shows "not in this item" (`rad-schedule-not-in-item`).
  - A scan stopped at the limit shows a warning that the limit was reached (`rad-schedule-scan-limit`). It is never shown as "not found".
- **The report versions.** `allVersions` collects at most 10 pages and returns `truncated`. A truncated history is stated (`rad-report-truncated`), and record / correct are withheld because the open-version rule cannot be checked.

Evidence: U "a schedule scan stopped at its page limit …"; UI scan limit (10 calls) vs not in item; UI truncated history.

## 6. MOCK assumptions (synthetic backend `src/test-utils/services-backend/radiology.ts`)

The rules below are enforced by the synthetic backend beyond the schema and the narrative. They are **not** claims about the real backend.

1. The RADIOLOGY_EQUIPMENT category of h1 and the synthetic modalities (located in the radiology rooms, stewarded by Equipment department A) are seeded lazily by `commissionModalities()`. Only the Radiology tests call it, so the Equipment scenarios still see the category absent.
2. The rooms of type RADIOLOGY are the rooms this module registers. The shared Org MOCK has no room type.
3. A seeded type was configured (version 0) and published once (version 1).
4. Visibility: the Care team of the encounter or the order's radiology department; otherwise 404.
5. Every applied command raises the order version by one and appends one history event; the event names are MOCK names.
6. A `startsAt` offset that does not match the hospital zone at that instant answers 400 `REQUEST_VALIDATION_FAILED`.
7. `acknowledgedAt` is the reading actor's own acknowledgement of that exact release.
8. An interval that starts in the past answers 409.
9. The catalog is ordered by code; a type without a published revision is not listed.
10. The administrator configures types of their own department only. `version` 0 names an absent type, and a new type starts at version 0. An existing type needs its version.
11. A repeated requirement code, an unknown specialization or an unconfigured category–capability pair answers 409. Each publication raises the type version by one.
12. Orders newest first; history newest first; schedules newest revision first. Only orders of the caller's Care or Radiology context are listed.
13. An unknown encounter answers 404. Each of the following answers 409: a foreign patient, another source department, an unknown radiology department, an empty, repeated or inactive type list, or more than 32 types.
14. A released or disposed item cannot be cancelled (409); an offered or accepted operator assignment is replaced on cancellation.
15. An order whose items are all disposed closes as `CANCELLED`, otherwise `COMPLETED`.
16. An operator offer needs a reviewed, undisposed item without execution and without an open schedule; the target is active radiology staff of the department; an active offer is replaced only with `replaceActive`.
17. A decline returns the task to `PENDING`.
18. The report author must be a radiology professional of the department; it is replaced only while no open report version exists.
19. Candidates: eligible assets of the revision's category and capability located in the room, free for `[startsAt, startsAt + duration)`, ordered by asset code. Whether the room must belong to the order's own radiology department is not enforced (open question 5).
20. Rescheduling needs the item's open, unstarted schedule as the previous one; its reservation ends `RELEASED`.
21. Preparation evidence needs an open schedule without execution; `expiresAt` = recording + `validityMinutes`.
22. The latest clearance decision counts.
23. One arrival per schedule. Without a transport link the arrival is the staff's confirmation, because the synthetic encounters have no Care placement.
24. Transport access means that the actor's department is the pickup or destination department of the effective plan. An OUTBOUND link needs an open, unstarted schedule. A RETURN link needs an open schedule or a completed execution. A cancelled transport answers 409.
25. Completion from `INTERRUPTION_REQUIRED` answers 409.
26. Every study rule violation answers 409.
27. Other radiology staff of the department see an empty version list; outside the department the read answers 404.
28. One open report version at a time; after a release only `correctReport` creates a version.
29. The release `number` counts the item's releases; `important` is the human marking recorded with it.
30. A second acknowledgement of the same release by the same actor under a new key answers 409. A closed order still accepts the acknowledgement.

Identifiers use the synthetic prefix `5e740000-`, and install-time seeding uses fixed values. The Equipment registry gained two additive, optional helpers (`seedCategory`, `hasCategory`) and an optional asset location. The 123 Internal Transport, 138 Equipment and 144 + 44 Laboratory tests pass unchanged.

## 7. Open questions / contract gaps

1. **No read returns the operator assignment identifier.** `respondAssignmentRadiology` needs it in its path. The client shows the identifier returned to the assigner. That message is held above the re-read boundary so that it survives the refresh after the offer (R "the offered operator accepts with the returned identifier"). The operator enters the identifier. Nothing is guessed.
2. **No single-schedule read.** The client uses a bounded scan (§ 5).
3. **No read of an inactive or unpublished type's version.** A newly configured type is assumed to be at version 0 for its first publication (MOCK assumption 10). An unpublished type is not listed, so its later versions cannot be read.
4. **No radiology department discovery.** The department is entered as an identifier (catalog, administration, creation, list filter).
5. **Room ownership.** The narrative does not say whether the scheduled room must belong to the order's radiology department; candidates in another radiology department's room are not filtered by the MOCK.
6. **Release `number` vs report version `number`** — the relation is not stated (MOCK assumption 29).
7. **Acknowledgement after closure** — that a closed order still accepts it is a MOCK assumption (30).
8. **No disposition after an interruption.** No published command follows `INTERRUPTED` for the execution; the screen says so (`rad.rule.interruptedBlocks`).
9. **Business-state 409 presentation.** The shared runner presents every 409 as a version conflict with refresh. The server's business-state reason (`BUSINESS_STATE_CONFLICT`) is not shown separately, as in Laboratory (`LABORATORY_LIFECYCLE.md` § 7 question 12). **Resolved (INT-49, local recovery 2026-12-08):** shown separately now; the contract gives no finer reason than the state.
10. **The Communication acknowledgement** (P16.09) is a different act; nothing links it to the radiology acknowledgement.
