# Laboratory — lifecycle (P16.08-C)

This document records how the mobile client presents the Laboratory coordination lifecycle of the pinned P15 contract (37 operations, prefix `/api/v1/hospitals/laboratory`).

**Sources.** Citations refer to the P15 narrative in the verified extraction; since the cloud handoff (2026-12-08) a checksum-verified copy is in `contracts/narrative/P15-9e1367c/` (`npm run contracts:narrative`) (`CONTRACT_SOURCE.md` § Narrative documents):

- **[LC]** `docs/architecture/laboratory-coordination.md`;
- **[API]** `docs/architecture/laboratory-management-api.md`.

The schema authority is the pinned OpenAPI, summarised in `CONTRACT_DIGEST.md` § C.

**The client never decides the lifecycle.** It:

- shows the order `status`, the item `taskStatus` and `processingStatus`, the specimen `stage`, the run `status`, the result version flags (`submitted`, `approved`, `releaseId`), the release `effective` flag, the acknowledgement policy (`acknowledgementRequired`, `acknowledgementPolicyNumber`), `acknowledgementSatisfied`, the caller's own `acknowledgedAt` and the order's `pendingRequiredAcknowledgements` exactly as returned;
- offers an action only when the operation's `x-authorization` codes allow it (`canOp`) and the returned state makes it plausible (`laboratory-presentation.ts`);
- leaves every precondition it cannot see (Care team, laboratory department, offered technician, result author, analyzer eligibility, dependencies, custody order, pending acknowledgements) to the server.

**No autonomous clinical interpretation.** Values are shown exactly as returned: the exact decimal text with its configured unit, the coded choice, the text. There is no reference range, flag, "abnormal" / "critical" label, trend or recommendation anywhere; a unit test scans the feature sources and both languages for such words (`laboratory-units.test.ts` "no text or code interprets a result").

**Decimals.** `NUMERIC` values are contract decimal strings: up to 20 integer and 18 fractional digits ([LC] § Rezultati). `src/features/hospital-services/decimal.ts` (new, shared by the hospital-services areas) handles them as text only — no `Number`, `parseFloat` or `toFixed`:

- `canonicalDecimalInput` accepts one `.` or `,` separator and returns the canonical request text (leading integer zeros and trailing fractional zeros removed, negative zero becomes zero), or `null` for grouping, exponents, `+`, blanks or out-of-range digits;
- `toContractDecimal` gives the 18-digit response form;
- `displayDecimal` trims trailing fractional zeros (nothing is rounded) and uses the locale separator (Albanian `,`, English `.`); a value outside the grammar is shown "unavailable", never guessed.

A JSON number where a decimal string is published fails the projection closed.

## 1. States

| Fact | Values (published) | Shown as |
|---|---|---|
| Order status | free string; known Workflow values `OPEN`, `COMPLETED`, `CANCELLED` | text + tone; any other value "Unrecognised status: …" with its raw text, and **no** command |
| Task status (item) | free string; known `PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `PENDING_VERIFICATION`, `VERIFIED`, `COMPLETED`, `CANCELLED` | text + tone; unknown as above, no item command |
| Specimen stage | `REGISTERED`, `COLLECTED`, `HANDED_OVER`, `IN_TRANSIT`, `RECEIVED`, `ACCEPTED`, `REJECTED` | text + tone |
| Custody event | the stages plus `PROCESSED` | text, with occurred and recorded instants and the actor reference |
| Processing run | `PREPARED`, `RUNNING`, `COMPLETED`, `INTERRUPTED`, `CANCELLED`, `INTERRUPTION_REQUIRED` | text + tone; `INTERRUPTION_REQUIRED` adds an explanation that Equipment withdrew the analyzer |
| Result version | from the returned flags: released (`releaseId`) > approved > rejected (`approved = false`) > submitted > draft | text + tone |
| Release | `effective` true / false | "Effective" / "Superseded" |
| Acknowledgement policy | `acknowledgementRequired` `true` / `false` / `null` or absent | "Required" / "Not required" / "**Not specified**" — never read as "not required" |
| Acknowledgement satisfied | `true` / `false` / absent | "Yes" / "No" / "Not returned" |
| Pending required acknowledgements (order) | integer or absent | the number / "Not returned" — never zero |
| Component kind | `NUMERIC`, `CODED`, `QUALITATIVE`, `TEXT` | exact text input with unit / configured choices / bounded text |

## 2. Transitions and who may request them

Every command carries the ORDER `version` as last read.

| Command | Operation | Code | Context the server decides ([LC] / [API]) |
|---|---|---|---|
| Create order | `createOrderLaboratory` | `laboratory.order.create` | Care professional of the encounter; patient, encounter, source and laboratory departments consistent; active tests of that laboratory ([LC] § Katalogu dhe porosia) |
| Add item | `addItemLaboratory` | `laboratory.order.create` | before the review only |
| Review | `reviewOrderLaboratory` | `laboratory.order.review` | laboratory staff; at least one active item |
| Dependency | `addDependencyLaboratory` | `laboratory.order.review` | `FINISH_TO_START` / `FINISH_TO_FINISH`, chosen explicitly |
| Cancel item | `cancelItemLaboratory` | `laboratory.order.cancel` | refused while a linked specimen is in custody, a reservation is held or successors depend on it ([LC] § Mostra) |
| Complete order | `completeOrderLaboratory` | `laboratory.order.complete` | every item resolved and no pending required acknowledgement |
| Register specimen | `registerSpecimenLaboratory` | `laboratory.specimen.register` | reviewed order; one specimen type; unique accession ([LC] § Identiteti dhe cikli i mostrës) |
| Collect / hand over / transfer | `collectSpecimenLaboratory`, `handoverSpecimenLaboratory`, `transferSpecimenLaboratory` | `laboratory.specimen.collect`, `…handover` (handover and transfer) | each stage once, in order; optional accession and `occurredAt` |
| Receive | `receiveSpecimenLaboratory` | `laboratory.specimen.receive` | the exact accession ([API] § Mostra) |
| Evaluate | `evaluateSpecimenLaboratory` | `laboratory.specimen.evaluate` | `ACCEPTED`, or `REJECTED` with a reason |
| Replace | `replaceSpecimenLaboratory` | `laboratory.specimen.replace` | one replacement of a rejected specimen, new accession; re-links the unresolved items |
| Assign | `assignProcessingLaboratory` | `laboratory.processing.assign` | a technician of the order's laboratory; replacing an active offer is explicit (`replaceActive`) ([LC] § Përpunimi) |
| Accept / decline | `respondAssignmentLaboratory` | `laboratory.processing.accept` | only the offered technician |
| Prepare | `prepareProcessingLaboratory` | `laboratory.processing.execute` (+ `laboratory.equipment.reserve` with an analyzer) | accepted task of the acting technician; accepted specimen; dependencies; for an equipment test an eligible analyzer of the matching category and capability, reserved canonically in Equipment ([LC] § Përpunimi dhe pajisjet) |
| Start / cancel preparation / finish | `startProcessingLaboratory`, `cancelPreparationLaboratory`, `finishProcessingLaboratory` | `laboratory.processing.execute` | one effective run per item; finish refused while `INTERRUPTION_REQUIRED` |
| Record interruption | `recordInterruptionLaboratory` | `laboratory.processing.execute` | after lost eligibility or a new safety generation ([LC] § Përpunimi) |
| Record result | `recordResultLaboratory` | `laboratory.result.record` | completed run; values of the test revision's components |
| Submit | `submitResultLaboratory` | `laboratory.result.record` | |
| Verify | `verifyResultLaboratory` | `laboratory.result.verify` | not the author; a rejection needs a reason |
| Release | `releaseResultLaboratory` | `laboratory.result.release` | approved version; `important` explicit; `acknowledgementRequired` sent only when declared |
| Correct | `correctResultLaboratory` | `laboratory.result.correct` | the EXACT effective release (`priorReleaseId`) and a reason; the new release never inherits an acknowledgement |
| Acknowledge | `acknowledgeResultLaboratory` | `laboratory.result.acknowledge` | Care; the effective release only |

Reads: `readLaboratoryOrders` (filters `departmentId`, `encounterId`), `readLaboratoryOrder`, `readLaboratoryItems`, `readLaboratorySpecimens`, `readLaboratoryProcessing`, `readLaboratoryVersions`, `readLaboratoryReleases` (`includeHistory`), `readLaboratoryHistory`, `readLaboratoryCustody`, `readLaboratoryCatalog`, `readLaboratoryComponents`. The codes per operation are in `SCREEN_OPERATION_MAPPING.md` § C.

## 3. Domain boundaries (`IMPLEMENTATION_GUIDE.md` § 6)

| Boundary | How the client keeps it | Evidence |
|---|---|---|
| No clinical interpretation | Exact values only; no range, flag, label, trend or recommendation; `lab.rule.noInterpretation` is shown on results and releases | U "no text or code interprets a result"; UI exact 20 + 18 digits |
| Exact decimals | `decimal.ts` text handling; a JSON number is refused; invalid input is refused locally (nothing sent) and by the server (400) | `decimal.test.ts`; S D; U values; R record with a comma |
| Unspecified ≠ not required | Policy `null` reads "Not specified"; the release body omits the key unless declared | S B; U presentation, bodies; UI "Not specified"; R release |
| Reading never acknowledges | The releases screen only reads; the acknowledgement is its own confirmed command | S B; UI "reading never acknowledges" |
| Acknowledgement = exact effective release | Offered only on an effective, not yet acknowledged release; a superseded release offers nothing; a correction starts unacknowledged | S C; UI superseded |
| Laboratory acknowledgement ≠ Communication acknowledgement | `lab.rule.communicationDistinct` on the releases screen; Communication is P16.09 | UI rules |
| Reservation ≠ availability ≠ use | A run shows its canonical reservation by identifier; usability is Equipment's decision; there is no analyzer listing | S G |
| One canonical analyzer registry | Analyzers are rows of the Equipment registry; an Equipment restriction makes the run `INTERRUPTION_REQUIRED` | S G; R interruption |
| Author ≠ verifier ≠ releaser | The server refuses verify / release by the author; the client offers by code only | S F |

## 4. Versions

Every command carries the ORDER `version` exactly as last read; nothing is incremented on the client. Each runner is keyed by that version, so a refreshed state starts a new logical action (new Idempotency-Key).

Consequential acts (`CONSEQUENTIAL_LABORATORY_ACTIONS`: cancel item, complete order, evaluate, replace specimen, cancel preparation, finish, interrupt, verify, release, correct, acknowledge) ask for confirmation and re-read the order immediately before sending. A changed version is refused locally (nothing is sent) and the runner shows the conflict with a refresh. A server 409 is shown the same way; a business-state refusal (for example completion while a required acknowledgement is pending) therefore also reads "Data has changed – refresh" (shared `EmActionRunner` presentation; open question 12). **Resolved in the local recovery (2026-12-08, INT-49):** the shared runner now names the three 409 codes apart; a business-state refusal reads "Not allowed in the current state" and may be dismissed, a version conflict "Changed by someone else" (refresh).

## 5. Access (perspectives)

Nineteen perspectives, each from the code of one operation (`laboratory-access.ts`): order reader, catalog reader, orderer, canceller, specimen handler, courier, receiver, evaluator, reviewer, coordinator, technician, recorder, verifier, releaser, corrector, result reader, acknowledger, closer, history reader. They decide visibility only; every operation publishes ONE `ALL` code (S § L).

- Screens (`laboratoryScreens`) need the reads they show: a result screen needs the order, items, versions and components; registration needs the order and items; creation needs the catalog.
- Every screen first checks its own reads; a denied or malformed deep link makes zero Laboratory requests (UI § denied).
- The narrative role matrix ([LC] § Rolet) is reproduced only by the MOCK actors (Care doctor, nurse, laboratory staff); the client never uses role names.

## 6. MOCK assumptions (synthetic backend `src/test-utils/services-backend/laboratory.ts`)

The rules below are enforced by the synthetic backend beyond the schema and the narrative. They are **not** claims about the real backend.

1. Every applied command raises the order version by one and records one history event; the event names are MOCK names.
2. Visibility: the Care team of the encounter or the order's laboratory department; otherwise 404.
3. Task statuses use the Workflow values: a decline returns the task to `PENDING`; a verification rejection to `IN_PROGRESS`; a release completes it (`COMPLETED`); a correction returns it to `IN_PROGRESS`.
4. An unknown encounter answers 404; a patient, source department, laboratory department or test that does not match answers 409.
5. At most 32 items per order; a duplicate test answers 409.
6. Dependencies only while the order is `OPEN` and before any run, never a reverse edge; `FINISH_TO_START` is checked at preparation, `FINISH_TO_FINISH` at finish; a cancelled predecessor counts as resolved.
7. A released item cannot be cancelled; an `ACCEPTED` specimen counts as held in custody for cancellation.
8. A given accession must match on every custody step.
9. `occurredAt` in the future or before the previous event answers 409; absent means the recording instant.
10. A replacement keeps the specimen type; the accession is unique per hospital.
11. Assignment needs a reviewed order and no effective run.
12. A missing analyzer for an equipment test, or an analyzer for a manual test, answers 409.
13. An analyzer without `laboratory.equipment.reserve` answers 403.
14. A cancelled preparation keeps the task `ACCEPTED`.
15. An interruption is accepted only from `INTERRUPTION_REQUIRED`.
16. One open result version per item at a time.
17. An unknown component key, a bad numeric input or a unit mismatch answers 400; negative zero is normalised.
18. Verification or release by the author answers 403.
19. The release `number` is the item's release count; `acknowledgementPolicyNumber` is the number of the release that declared the policy.
20. `acknowledgementSatisfied` = at least one acknowledgement exists; `acknowledgedAt` is the reading actor's own.
21. A second acknowledgement by the same staff member answers 409.
22. The releases read is Care-only; the versions read is laboratory-only.
23. Orders newest first; history newest first; custody chronological; catalog by code.
24. The laboratory reservation does not raise the asset version; its `requestId` is the order; it ends `RELEASED`.
25. Identifiers use the synthetic prefix `5e730000-`. Install-time seeding uses fixed values. The analyzers are seeded into the Equipment registry (`seedCommissioned`, `capabilities`, additive); the 123 Internal Transport and 138 Equipment tests pass unchanged.

## 7. Open questions / contract gaps

1. **Order and task status are free strings.** Only the Workflow values are labelled; anything else is shown raw and offers nothing.
2. **`acknowledgementSatisfied` when not required** is not defined by the narrative (MOCK assumption 20).
3. **Release `number` vs result version `number`** — the relation is not stated (MOCK assumption 19).
4. **No disposition after an interruption.** No published command follows `INTERRUPTED`; the screen says so.
5. **No eligible-analyzer listing** for the laboratory; the analyzer is entered as an identifier.
6. **No laboratory department discovery**; the department is entered as an identifier (catalog, creation, list filter).
7. **`acknowledgedAt` per actor** — that it is the reader's own is a MOCK assumption.
8. **Results after the order closes** — whether a correction is possible after completion is not stated; the client offers nothing on a closed order.
9. **No single-specimen read.** The client scans the order's specimen pages (at most 10 pages of 100). A complete scan without the specimen shows "not found". A scan stopped at the limit says so (`lab.specimen.scanLimit.*`) and is never shown as "not found" (coordinator fix, unit test "a specimen scan stopped at its page limit …").
10. **No escalation or priority** operation is published for laboratory orders.
11. **The Communication acknowledgement** (P16.09) is a different act; nothing links it to the laboratory acknowledgement.
12. **Business-state 409 presentation.** The shared runner presents every 409 as a version conflict with refresh; the server's business-state reason (`BUSINESS_STATE_CONFLICT`) is not shown separately. Completion is offered on a reviewed open order; the server refuses it while items are unresolved or required acknowledgements are pending. **Resolved (INT-49, local recovery 2026-12-08):** the refusal is presented as a business-state refusal, with the pending acknowledgement count next to it; the contract gives no finer reason.
