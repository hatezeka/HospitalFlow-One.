# Pharmacy — lifecycle (P16.08-E)

This document records how the mobile client presents the Pharmacy coordination and inventory lifecycle of the pinned P15 contract (45 operations, prefix `/api/v1/hospitals/pharmacy`).

**Sources.** Citations refer to the P15 narrative in the checksum-verified copy `contracts/narrative/P15-9e1367c/` (`npm run contracts:narrative`):

- **[PC]** `docs/architecture/pharmacy-coordination.md`;
- **[PAPI]** `docs/architecture/pharmacy-management-api.md`.

The schema authority is the pinned OpenAPI, summarised in `CONTRACT_DIGEST.md` § E.

**The client never decides the lifecycle.** It:

- shows the request `status`, the item `reviewDecision`, `taskStatus`, `allocationStatus` and `custodyStatus`, the stock `classification`, the reservation `status` and `endReason`, the preparation `approved` flag and the handover `accepted` flag exactly as returned;
- offers an action only when the operation's `x-authorization` codes allow it (`canOp`) and the returned state makes it plausible (`pharmacy-presentation.ts`);
- leaves every precondition it cannot see to the server: the Care team, the pharmacy department, the specialization a revision names, the accepted assignment, lot eligibility at the moment of the act, the safety generation, the balance version, open counts, and every separation of duties.

**No prescribing, no dosing, no administration.** There is no dose, route, frequency, indication, therapeutic class, substitution or recommendation anywhere in the feature. Products are synthetic catalog entries (`SYN-PRODUCT-A`). A unit test scans the projections for field names that would carry clinical content (`pharmacy-units.test.ts` "projections fail closed"). `ph.boundary.administration` states, in both languages, that administration is not part of the contract.

## 1. States

All value sets below are shown as returned. A value outside the known list is rendered as returned text with a neutral badge, never mapped to a known value (`pharmacy-presentation.ts`; MOCK assumption 6 and 7 for the derived projections).

| Resource | Field | Known values | Source |
|---|---|---|---|
| Request | `status` | `OPEN`, `COMPLETED`, `CANCELLED` | [PC] § Gjendjet dhe kalimet (last row) |
| Item | `reviewDecision` | `null` (unreviewed), `APPROVED`, `CLARIFICATION`, `REJECTED` | [PC] § Gjendjet dhe kalimet, `review_item` |
| Item | `taskStatus` | `PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `PENDING_VERIFICATION`, `VERIFIED`, `COMPLETED`, `CANCELLED` | [PC] (`ASSIGNED` → `ACCEPTED`, `PENDING_VERIFICATION`); rest MOCK-assumed (INT-63) |
| Item | `allocationStatus` | `UNALLOCATED`, `PARTIAL`, `RESERVED`, `ATTENTION_REQUIRED`, `RELEASED`, `ISSUED` | [PC] "E pjesshme, e plotë, e liruar ose për vëmendje"; names MOCK-assumed (INT-63) |
| Item | `custodyStatus` | `null` before issue, `PENDING_RECEIPT`, `RECEIVED`, `DISCREPANCY` | [PC] "Kujdestari në pritje"; names MOCK-assumed |
| Stock row | `classification` | precedence `RECALLED`, `QUARANTINED`, `UNKNOWN_EXPIRY`, `EXPIRED`, `RESTRICTED`, `COUNT_PENDING`, `LOCATION_UNAVAILABLE`, `ELIGIBLE` | [PC] § Vendndodhja, loti dhe disponueshmëria |
| Reservation | `status` / `endReason` | `ACTIVE`, `ENDED` (`RELEASED` / `ISSUED`), `REVIEW_REQUIRED` | [PC] "segmente pozitive … deri në `RELEASED` ose `ISSUED`"; `REVIEW_REQUIRED` MOCK-assumed |
| Count | `disposition` | `null` (open), `CONFIRMED`, `ADJUSTED`, `SUPERSEDED` | [PC] § Kufizime aktive dhe rakordimi |
| Handover line | `receiptStatus` | `PENDING`, `ACCEPTED`, `DISCREPANCY` | MOCK-assumed (INT-63) |
| Location | `kind` | `ORDINARY`, `QUARANTINE` | [PC] § Vendndodhja |

Only `ELIGIBLE` stock is usable. Every other classification is shown with its own text and the row's `availableQuantity` exactly as returned (zero for a blocking case per [PC]); the UI never computes availability (`isUsable`, `availableText`).

## 2. Transitions and who may request them

| From | Act (operation) | Offered when (client) | Decided by the server |
|---|---|---|---|
| — | create request (`createRequestPharmacy`) | `orderer` perspective; catalog product, unit of the chosen revision, exact quantity text | Care team of the encounter, patient/encounter match, orderable product, duplicates ([PC]; [PAPI] PH-API-05) |
| item unreviewed | review (`reviewItemPharmacy`) | `reviewer`; `reviewDecision === null` | department pharmacist with the revision's specialization |
| `CLARIFICATION` | correct (`correctItemPharmacy`) | `orderer` + `canceller` (ALL pair) | replacement item, original ends `QUANTITY_CORRECTION` ([PC]: corrections create new rows) |
| before issue | cancel item (`cancelItemPharmacy`) | `canceller`; not issued | live reservations released ([PC] "Artikull pa përgatitje") |
| unreviewed | add dependency (`addDependencyPharmacy`) | `reviewer` | same request, unreviewed items only ([PC]) |
| `APPROVED` | assign (`assignItemPharmacy`) → respond (`respondAssignmentPharmacy`) | `coordinator`; `assignee` for the offer of this session | specialization of the candidate; `ASSIGNED` → `ACCEPTED` |
| `ACCEPTED` | reserve (`reserveStockPharmacy`) | `reserver`; the client names a LOCATION only and `allowPartial` explicitly | **server FEFO** `expires_on, batch.id`; `allowPartial=false` with a shortfall reserves nothing ([PC]; [PAPI] PH-API-07/08) |
| reservations live | release (`releaseStockPharmacy`) | `releaser`; before preparation | refused once a preparation awaits verification or after issue |
| fully reserved | prepare (`prepareItemPharmacy`) | `preparer`; the returned ACTIVE reservations, complete scan only (`reservationsToPrepare`) | exact reservations, full quantity, eligibility re-checked ([PC]; PH-API-10) |
| prepared | verify (`verifyPreparationPharmacy`) | `verifier`; never for a preparation recorded in this session | verifier ≠ preparer (403) ([PC] Ndarje detyrash; PH-API-11) |
| verified | issue (`issueItemPharmacy`) | `issuer`; only the approved preparation the item names | named receiver in the Care team; ledger ISSUE debit; reservations end `ISSUED`; handover `PENDING_RECEIPT` (PH-API-12) |
| pending receipt | confirm receipt (`confirmHandoverPharmacy`) | `handoverReceiver`; accepted or discrepancy, explicit | only the named receiver ([PC]; PH-API-13). **Receipt is custody evidence, not administration** |
| issued line | return (`recordReturnPharmacy`) | `returnRecorder`; quantity not yet returned (exact text comparison) | to a QUARANTINE location only ([PC] Kthim; PH-API-14) |
| items resolved | close (`closeRequestPharmacy`) | `closer`; every item cancelled or issued with a recorded receipt (`closeOffered`) | `COMPLETED` / `CANCELLED` (PH-API-17) |

**Stock.** Receipt (`receiveStockPharmacy`), transfer (`transferStockPharmacy`), disposal (`recordDisposalPharmacy`), count (`recordCountPharmacy`) and approval (`approveCountPharmacy`), restriction (`restrictBatchPharmacy`) and clearance (`clearRestrictionPharmacy`) are recorded by the server in the immutable ledger ([PC] § Regjistri dhe ruajtja e stokut). Approval and clearance are offered only for a count or restriction NOT recorded in this session; the server refuses the recorder with 403 ([PC] Ndarje detyrash). A restriction or clearance advances `safetyGeneration`; a clearance carries the current generation and a stale one is refused locally before sending.

## 3. Domain boundaries (`IMPLEMENTATION_GUIDE.md` § 6)

- **Exact decimals.** Quantities are decimal TEXT through `src/features/hospital-services/decimal.ts`; never `Number` / `parseFloat`. `Number.parseInt` appears only on date parts and integer `decimalPlaces` / product versions; a source-audit test with an exact allow-list enforces this (`pharmacy-units.test.ts`). Equality of quantities is canonical text equality (`'4'` = `'4.000000'`), never subtraction.
- **Server FEFO.** The client never orders lots or chooses one; it sends a location and `allowPartial`, then shows the returned allocations.
- **Issue ≠ receipt ≠ administration.** Three different texts and badges; no operation, path or field names administration (asserted in `pharmacy-scenarios.test.ts` § H).
- **Quarantine and recall** are never usable; returns land in quarantine only; nothing in the client moves stock back to ordinary stock.
- **Immutable ledger.** Entries are shown as returned; there is no edit or delete affordance; corrections are compensating entries created by the server.
- **Bounded scans never truncate silently.** `lotLookup` and `allAllocations` read at most `SCAN_PAGES` (10) pages × 99 rows. A lot beyond the scan is an uncategorized failure (status `null`), never "not found", and nothing is sent; a truncated allocation list withholds preparation and shows `ph-prepare-scan-limit`.

## 4. Versions

| Command family | Version sent | Re-read before sending |
|---|---|---|
| Request and item commands, return | REQUEST `version` as last read | yes, for consequential acts (`REVALIDATED_PHARMACY_ACTIONS`) |
| `confirmHandoverPharmacy` | REQUEST `version` (MOCK assumption 29; INT-61) | yes |
| Counts and their approval | lot `balanceVersion` at the location | yes |
| Restriction and clearance | lot `safetyGeneration` | yes; a stale generation is refused locally |
| Unit, product, location configuration | the row's `version` (0 for a new code, MOCK assumption 10) | — |

A 409 is re-read, never auto-resubmitted. One Idempotency-Key per logical action; an unknown outcome offers only "send the same again" or "refresh" (`CommandRunner`).

## 5. Access (perspectives)

Perspectives are names derived from one operation each (`pharmacy-access.ts`, `PERSPECTIVE_OPERATION`); no role label is read. Screens are governed by the reads they need first (`pharmacyScreens`); a denied deep link makes zero `/hospitals/pharmacy` requests. The audience that depends on returned context (the Care team, the department, the named receiver, the offered pharmacist, the preparer / counter / restriction recorder) is stated in the UI and decided by the server.

Session-only exclusions (no own-staff read exists, INT-59): the preparations, counts and restrictions recorded in this session are remembered per session and excluded from verify / approve / clear offers. Another device of the same person is not excluded by the client; the server still refuses with 403.

## 6. MOCK assumptions (synthetic backend `src/test-utils/services-backend/pharmacy.ts`)

Each is marked `MOCK assumption N` at the rule in the MOCK. They are what the test double does where the narrative is silent; none is a claim about the real backend.

1. Response quantities have six fractional digits; a debit is written with `-`.
2. The catalog and location administrator acts hospital-wide; locations of a department are read by its pharmacists or the administrator.
3. The specializations a revision may name are synthetic identifiers per hospital.
4. A request is visible in its Care or its Pharmacy context only; otherwise it is the published 404. Inventory reads are for the pharmacists of the location's department (otherwise 404). **Request commands apply the same visibility first** (404 before version, 403 and 409) — corrected in this session, see `IMPLEMENTATION_LEDGER.md` § P16.08-E.
5. More fractional digits than the unit allows, or a zero quantity, is a 400; a unit that is neither the base unit nor a published conversion, or a base amount not exact at six places, is a 409.
6. The allocation status projection of an item.
7. The custody projection (null before issue).
8. Every applied request command (the unversioned return included) raises the request version by one and appends one history event.
9. Units, catalog rows and locations are ordered by code; the ledger is chronological; requests are newest first and limited to the caller's Care or Pharmacy context.
10. A new product or location code needs version 0 and starts at version 1; an existing code needs its current version; the base unit of an existing product never changes.
11. A revision's specialization must be known; every conversion unit must exist and differ from the base unit; one conversion per unit; a factor of zero is a 400.
12. The kind of a location holding stock never changes; a named room must be a room of this hospital.
13. A lot code is unique per product of the hospital.
14. Availability is returned in FEFO order.
15. Only unreserved physical stock moves or is disposed; stock never leaves a quarantine location for an ordinary one; a lot without expiry moves only to quarantine.
16. One open count per lot and location; naming it as `replacesId` supersedes it.
17. An adjustment below the reserved quantity is a 409; approval raises the balance version.
18. A patient / encounter mismatch, an unknown department or a non-orderable product is a 409; requests start at version 0.
19. Only an unreviewed item is reviewed; `APPROVED` carries no reason, `CLARIFICATION` and `REJECTED` need one (400); `REJECTED` ends the item.
20. Correction is allowed before any reservation or preparation, on an unreviewed item or one under `CLARIFICATION`; the original ends with `QUANTITY_CORRECTION`.
21. Cancellation ends live reservations as `RELEASED`.
22. A predecessor is another item of the same request, once.
23. An approved item is assigned to an active pharmacist of the request's department; a live offer is replaced only with `replaceActive`.
24. Reservation needs an approved, accepted item at an active ordinary location of the request's department.
25. Release is refused while a preparation awaits verification or after issue.
26. A preparation names exactly the item's live reservations, all usable, summing to the base quantity, with no other preparation open.
27. A verification rejection needs a reason (400 otherwise) and leaves the reservations for a new preparation.
28. The receiver is a member of the encounter's current Care team (409 otherwise); the pharmacy task is `COMPLETED` at issue.
29. The body version of a receipt is the REQUEST version; acceptance states the issued quantity and no discrepancy, a refusal names one (400 otherwise); the received quantity never exceeds the issued one.
30. A return names the product and lot of the line and an active QUARANTINE location of the request's department.
31. Closure needs every item cancelled, or issued with its receipt recorded (accepted or with a discrepancy).

## 7. Open questions / contract gaps

Registered in `INTEGRATION_ISSUE_REGISTER.md` as INT-59 … INT-70.

| # | Gap | Client behaviour | Register |
|---|---|---|---|
| 1 | No own-staff read: excluding one's own preparations, counts and restrictions is session-only | session memory; the server still refuses with 403 | INT-59 |
| 2 | `assignmentId` is not returned on items | the UI uses the id offered in the session | INT-60 |
| 3 | Version semantics of `confirmHandover` | REQUEST version assumed (MOCK assumption 29) | INT-61 |
| 4 | Textual form of response quantities not pinned | grammar accepts any exact form; six digits assumed by the MOCK | INT-62 |
| 5 | Free-string value sets (allocation, custody, receipt, reservation, task statuses; classification precedence; history events) | unknown values shown as returned, never mapped | INT-63 |
| 6 | No department discovery | the department id is typed | INT-64 |
| 7 | `readPharmacyRevision` has no product code | `configureProduct` takes a typed code and version | INT-65 |
| 8 | A new product has no readable version before its first revision | version 0 for a new code | INT-66 |
| 9 | Receive unit not tied to the lot's revision in the UI | the server refuses a foreign unit (409) | INT-67 |
| 10 | Transfer destination is typed | the server validates | INT-68 |
| 11 | Bounded scans (`lotLookup`, `allAllocations`, 10 × 99) | limit stated; never "not found"; preparation withheld | INT-69 |
| 12 | Precedence of 404 / 403 / 409 for commands is not pinned | the UI presents each code; the MOCK applies visibility (404) first | INT-70 |

## Verifikimi lokal 2026-12-09

W57e provoi verifikuesin e pavarur, lëshimin e konfirmuar dhe pranimin nga marrësi i emërtuar. W57f provoi ngarkimin, gabimin e kthyeshëm dhe listën bosh. D-10 ruan ngarkesën dhe çelësin origjinal kur përgjigjja humbet. Kontrolli i transferimit në mock zbaton autorizimin e dy departamenteve sipas narrativës së P15. [Raporti inxhinierik](ENGINEERING_REPORT.md).
