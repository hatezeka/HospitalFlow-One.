# Nutrition — lifecycle (P16.08-F)

This document records how the mobile client presents the Nutrition lifecycle of the pinned P15 contract (45 operations: 14 reads, 31 commands; prefix `/api/v1/hospitals/nutrition`).

**Status (2026-12-08 cloud session).** The contract, API, access, presentation and MOCK layers and their unit and scenario tests exist and were executed with the scratch runner (not Jest). **Screens, routes, localization, the workspace entry and the UI / render tests do not exist yet** (`IMPLEMENTATION_LEDGER.md` § P16.08-F "Remaining"). `nutrition` therefore stays in `DEFERRED_CONTRACT_AREAS`, so no navigation points to a missing screen.

**Status (final reconciliation, local, 2026-12-08), which supersedes the paragraph above.** The screens, the 10 routes under `/nutrition`, the sq / en localization and the workspace entry now exist, and `nutrition` is covered, not deferred. Every operation is mapped in `SCREEN_OPERATION_MAPPING.md` § F. The unit, scenario, UI and render suites ran under Jest, and the browser checks W58 a–e pass (`TEST_EVIDENCE.md`). The screens keep every rule of this document:

- eligibility, capacity and allergy status are what the server returns, and missing evidence is never "no known allergies";
- the exact meal revision is used;
- evidence is invalidated after a context change;
- receipt is not consumption;
- the preparer is never offered their own verification.

New open question: INT-81 (no read returns a patient reference, so the Context and Create screens take both identifiers as input).

**Sources.** Checksum-verified copy `contracts/narrative/P15-9e1367c/` (`npm run contracts:narrative`):

- **[NS]** `docs/architecture/nutrition-services.md`;
- **[NAPI]** `docs/architecture/nutrition-management-api.md`.

**The client never decides the lifecycle.** It shows the request `requestStatus`, `taskStatus`, `eligibility`, `portionStatus`, `verificationCurrent` and the custody facts exactly as returned. It offers an action only when the operation's codes allow it and the returned state makes it plausible (`nutrition-presentation.ts`). Every precondition it cannot see is left to the server: the linked patient, the Care team, the clinical specialization, the department, the offered worker, capacity, eligibility, the patient context version and the destination room.

**No autonomous diets.** Nothing suggests, substitutes or recommends a diet or a meal. A unit test scans the feature sources for such wording and for consumption (`nutrition-units.test.ts` "no code names consumption, recommends, …").

## 1. States

| Resource | Field | Known values | Source |
|---|---|---|---|
| Request | `requestStatus` | `OPEN`, `COMPLETED`, `CANCELLED` | [NS] § Gjendjet ("COMPLETED"); `OPEN` / `CANCELLED` MOCK-assumed (INT-79) |
| Request | `taskStatus` | `PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `PENDING_VERIFICATION`, `VERIFIED`, `COMPLETED`, `CANCELLED` | [NS] (`PENDING_VERIFICATION`, `COMPLETED`); rest MOCK-assumed (INT-79) |
| Request | `eligibility` | `NO_KNOWN_CONFLICT`, `CONFLICT`, `MISSING_INFORMATION`, `AUTHORIZATION_EXPIRED`, `REVIEW_REQUIRED`, `UNAVAILABLE` | [NS] § Vlerësimi (`eligibility_status`) |
| Reservation | `portionStatus` | `HELD`, `RELEASED`, `ISSUED`, `RETAINED` | [NS] `portion_state` |
| Sensitivity | `evidenceStatus` / `currentStatus` | `REPORTED`, `VERIFIED`, `DISPUTED`, `RESOLVED` | [NS] `sensitivity_status` |
| Sensitivity | `kind`, `source` | `ALLERGY`, `INTOLERANCE`; `PATIENT`, `CARE` | [NS] `sensitivity_kind`, `actor_source` |
| Restriction | `kind` | `ORAL_HOLD`, `INGREDIENT`, `ALLERGEN`, `CATEGORY`, `TEXTURE` | [NS] `restriction_kind` |
| Declaration | `declaration` | `PRESENT`, `ABSENT`, `POSSIBLE`, `CROSS_CONTACT`, `UNKNOWN` | [NS] `declaration_status` |

An unknown value is shown as returned with a neutral tone (`eligibilityShown`, `portionShown`), never mapped to a known value.

## 2. Transitions

| From | Act (operation) | Offered when (client) | Decided by the server |
|---|---|---|---|
| — | request (`createRequestNutrition`, ANY `create.self` / `create.assisted`) | `requester`; an offer of the day's catalog; eligibility read first | linked patient (source PATIENT) or Care team (CARE); one slot per patient, date and period; available portions ([NS] § Periudhat) |
| unreviewed | review (`reviewRequestNutrition`) | approval only on the returned `NO_KNOWN_CONFLICT`; refusal with a reason | the department's nutrition staff ([NS] § Gjendjet) |
| before preparation | modify (`modifyRequestNutrition`) | `modifier` | a new selection revision; the old hold released; new review ([NS] § Periudhat) |
| approved | assign → respond (`assignTaskNutrition`, `respondAssignmentNutrition`) | `coordinator`; `assignee` for the offer of this session | the offer targets ANOTHER active worker ([NS] "Caktimi synon një punonjës tjetër") |
| accepted | reserve / release (`reservePortionsNutrition`, `releasePortionsNutrition`) | `reserver` / `releaser` | `HELD` for all portions; capacity from the server ([NAPI] NT-API-08) |
| held | prepare (`prepareMealNutrition`) | `preparer`; no current pending or approved preparation, unless its verification is no longer current | exact meal and portions; current context recorded ([NAPI] NT-API-09) |
| prepared | verify (`verifyPreparationNutrition`) | `verifier`; never for a preparation recorded in this session | verifier ≠ preparer (403); current context ([NAPI] NT-API-10) |
| verified and current | issue (`issueMealNutrition`) | `issuer`; `preparationApproved && verificationCurrent` | current room of the Care placement; eligibility re-checked ([NAPI] NT-API-13) |
| issued | delivery (`recordDeliveryNutrition`) | `deliverer`; `verificationCurrent` | same effective room; diet still valid ([NAPI] NT-API-14) |
| delivered | receipt (`confirmDeliveryNutrition`) | `receiver` (linked patient or Care) | exact portions accepted, or a discrepancy that opens an exception ([NAPI] NT-API-15). **Receipt is custody, not consumption** |
| received | complete (`completeRequestNutrition`) | `completer`; receipt accepted, no open exception | "Nuk regjistrohet konsum" ([NS]) |
| before preparation | cancel (`cancelRequestNutrition`) | `canceller` | releases slot and hold; afterwards an exception is the path |
| open | exception → resolution (`reportExceptionNutrition`, `resolveExceptionNutrition`) | resolution by ANOTHER actor than the reporter of this session | `CONTINUE` only before delivery; `CLOSE_UNFULFILLED` keeps prepared (`RETAINED`) or issued portions |

**Patient dietary context.** `authorizeDietNutrition`, `recordRestrictionNutrition`, `revokeRestrictionNutrition` and `decideSensitivityNutrition` belong to the clinical authority: a Care-team doctor with the specialization the hospital's policy (`configurePolicyNutrition`) names ([NS] § Autoriteti dietik). `reportSensitivityNutrition` is open to the linked patient and Care. `recordPreferenceNutrition` belongs to the patient only and changes nothing clinical. Each diet, restriction or sensitivity change advances the patient **context version**.

## 3. Domain boundaries

- **Allergy provenance.** Evidence rows are shown with source, evidence status, current status, revision, prior evidence and instant (`provenanceOf`). A repeated report never weakens an active decision ([NS]).
- **`REVIEW_REQUIRED` ≠ `MISSING_INFORMATION`.** These are distinct codes with distinct text keys (`nu.eligibility.REVIEW_REQUIRED`, `nu.eligibility.MISSING_INFORMATION`), and neither is ever shown as no conflict.
- **No inferred absence.** An empty allergy list is `nothingRecorded`, never "no known allergies". No contract field states that absence ([NAPI] "Mungesa e një rreshti alergjie nuk shndërrohet në deklaratë të mungesës").
- **Revisions.** Diet authorizations and restrictions are revisions with `priorId`, `supersededAt` / `revokedAt`. Commands carry the context version, and a stale one is refused by the server (409) and locally before sending.
- **Capacity.** `declaredCapacity`, `availablePortions`, `committed` and `consistent` are server integers. The client never subtracts.
- **Stale evidence.** Preparation evidence records the context version. When the context moves on, the server reports `verificationCurrent: false`. The client then withholds issue and delivery (after a re-read) and offers a new preparation. The old evidence stays readable.
- **Receipt ≠ consumption.** No operation, path, field or text names consumption.
- **Portions are whole integers.** There are no decimals in Nutrition, so `decimal.ts` is not involved.

## 4. Versions

| Command family | Version sent | Re-read before sending |
|---|---|---|
| Request commands | REQUEST `version` as last read | yes, for consequential acts (`REVALIDATED_NUTRITION_ACTIONS`); issue and delivery also require `verificationCurrent` |
| Diet authorization, sensitivity decision | `version` = patient context version (MOCK assumption 2, INT-71) | yes (`readNutritionContext`) |
| Restriction record / revocation | `contextVersion` | yes |
| Ingredient and meal revisions, meal, period, offer | the row's `version` (0 for a new one, MOCK assumptions 9, 10) | — |

## 5. Access (perspectives)

There are 32 perspectives, each derived from one operation (`nutrition-access.ts`); no role label is read. Screens are governed by the reads they need first (`nutritionScreens`). The linked patient sees `requests`, `request`, `create`, `context` and `work` (receipt). Nutrition staff see `requests`, `request`, `work` and `menu`. Administrators see `catalog`, `meal`, `catalogAdmin` and `menu`.

## 6. MOCK assumptions (`src/test-utils/services-backend/nutrition.ts`)

1. A patient actor is linked to exactly one patient record by its synthetic name.
2. The `version` of `authorizeDietNutrition` and `decideSensitivityNutrition` is the patient context version.
3. Catalog, allergen, diet, ingredient, meal and policy definitions are configured by hospital administrators; a duplicate code is a 409.
4. A request is visible to its linked patient, its Care team and its department's nutrition staff; the patient context to the linked patient and the Care team; eligibility additionally to the offer department's staff. Otherwise 404. Request commands apply this visibility before the version check.
5. A context change marks each open request of the patient with `nutrition.context.changed` and raises its version.
6. Eligibility precedence: `UNAVAILABLE`, `AUTHORIZATION_EXPIRED`, `CONFLICT` (undisputed), `REVIEW_REQUIRED`, `MISSING_INFORMATION`, `NO_KNOWN_CONFLICT`. Within these: a diet not allowed by the meal is a conflict; an active oral hold, an ingredient, allergen, category or (allowed-)texture restriction conflicts; an exposure (`PRESENT`, `POSSIBLE`, `CROSS_CONTACT`) for a non-resolved sensitivity conflicts unless disputed (then review); an unidentified allergen needs review; incomplete composition or declarations, or an `UNKNOWN` declaration for a relevant allergen, is missing information.
7. Every applied request command raises the request version by one and appends one history event.
8. The `source` of a request command (or `asPatient`) must match the actor: PATIENT for the linked patient, CARE for the Care team.
9. Ingredient and meal revisions carry the ingredient / meal version (0 before the first revision for an ingredient; 0 for a new meal code).
10. A new (department, date, code) period needs version 0; its interval must be non-empty.
11. `historicalCommitments` is the decimal text of every portion ever committed to the offer.
12. Creation is refused (409) when the offer is `UNAVAILABLE`, when no authorization covers it, or when its available portions are short; other outcomes are created and decided at review.
13. Review approval needs a current `NO_KNOWN_CONFLICT`; a refusal names a reason (400 otherwise).
14. Modification is refused after preparation.
15. Acceptance of a receipt must report the issued portions (400 otherwise).
16. One open exception at a time.
17. `CLOSE_UNFULFILLED` ends the request `CANCELLED`.
18. A rejected preparation, or one recorded under an older patient context, is superseded by a new preparation; a pending or approved preparation of the current context is not.
19. Requests are listed newest first.

## 7. Open questions

Registered as INT-71 … INT-80 in `INTEGRATION_ISSUE_REGISTER.md`.

| # | Gap | Client behaviour | Register |
|---|---|---|---|
| 1 | Version semantics of `authorizeDiet` / `decideSensitivity` (`version`) vs `recordRestriction` (`contextVersion`) | context version assumed for both | INT-71 |
| 2 | No read returns the assignment identifier | the offered worker answers the offer of this session | INT-72 |
| 3 | No read returns the caller's staff identity | own preparations / reported exceptions excluded per session only; server 403 | INT-73 |
| 4 | Eligibility precedence when several outcomes apply | shown as returned; MOCK assumption 6 | INT-74 |
| 5 | No department or room discovery | department and room typed or taken from the request | INT-75 |
| 6 | No allergen, ingredient, diet or meal list read (catalog definitions) | identifiers come from meal revisions or are typed | INT-76 |
| 7 | `historicalCommitments` meaning | shown as returned text | INT-77 |
| 8 | Whether an exception closed unfulfilled ends `CANCELLED` or another status | shown as returned | INT-78 |
| 9 | Free-string value sets (`requestStatus`, `taskStatus`, `receiptSource`, history events) | unknown values shown as returned | INT-79 |
| 10 | Nutrition vs Communication acknowledgement (context-changed events) | P16.09 | INT-80 |

## Verifikimi lokal 2026-12-09

W58f–h provuan veçmas lëshimin, dorëzimin dhe pranimin, ruajtjen e kujdestarisë pas ndryshimit të alergjisë dhe heqjen e qasjes pas ndërrimit të spitalit. D-10 mbajti të bllokuar krijimin kur përgjigjja humbi dhe formulari ndryshoi. Katalogu pranon datën sipas skemës së vet, ndërsa provat e skenarit refuzojnë vlera date te identifikuesit Nutrition dhe Pharmacy. [Raporti inxhinierik](ENGINEERING_REPORT.md).
