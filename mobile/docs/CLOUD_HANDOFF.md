# HospitalFlow One — Cloud development handoff (P16.08)

> **Verifikimi përfundimtar 2026-12-09.** GateFinal kaloi 19 kontrolle me 2182 teste Jest në 94 suita. Chrome kaloi 61 kontrolle dhe 67 nënkontrolle mbi eksportin final. U ruajtën të dy burimet e rikuperimit dhe snapshot-i paralel FINAL-RECON. Raporti aktual përfshin D-10, provat shtesë W57/W58 dhe inventarin e backup-eve. [Raporti inxhinierik](p16-08/ENGINEERING_REPORT.md).

**Written for:** the Claude Code Cloud session that continues the HospitalFlow One frontend, and the maintainer who reviews it.
**Snapshot:** 2026-12-08.
**Branch:** `feature/hospitalflow-one-frontend-cloud`. Its first commit is the checkpoint described here, and its base commit is `f07507e`, the published P16.07 state.

This document is self-contained. It does not depend on the local conversation, on Windows paths, or on the local scratchpad. Every other document it cites is in this repository.

> **Local recovery, 2026-12-08 (no commit).** The Cloud return archives were not found on the maintainer's computer (exact names in `docs/p16-08/IMPLEMENTATION_LEDGER.md` § Local recovery and validation). Pharmacy (E) and Nutrition (F) were therefore NOT reimplemented locally; the Pharmacy WIP described in § 6 is still the local state. Done locally on top of `a957fb7`: INT-22 (MOCK), INT-49 (FRONTEND), D-8 (post-transfer receipt), browser checks W53–W61. A Cloud result that is merged later must be reconciled with these local changes; it must not overwrite them.
>
> **Final Cloud and local reconciliation, 2026-12-08 (no commit).** The Cloud archives were later placed in `Cloud-Return`. They were verified by checksum and safe-path checks and compared with the read-only recovery branch `origin/feature/hospitalflow-one-frontend-cloud-recovery` (`1bfe06f`: 20 files, byte-identical to CLOUD-FINAL). They were then reconciled three ways against `a957fb7` and the local work, with no Git merge: 17 Cloud-only files were applied and 3 documents were merged. Pharmacy (E) and Nutrition (F, now with screens, routes, sq / en localization and UI / render tests) and the P16.08-G consolidation were completed and validated locally. Sections 5–8 and 14 below describe the earlier Cloud starting point and are kept as history. The current state is in `docs/p16-08/IMPLEMENTATION_LEDGER.md` § "P16.08 final reconciliation" and `docs/p16-08/TEST_EVIDENCE.md`.

---

## 0. Read this first

1. **Stay inside your authority.**
   - Work only inside `mobile/` on `feature/hospitalflow-one-frontend-cloud`.
   - Never modify `master`, `feature/hospitalflow-one-frontend`, `feature/hospitalflow-one-architecture` (backend), `feature/hospitalflow-one-rbac-laptop` or `feature/hospitalflow-one-independent-qa`.
   - Never modify the backend repository, migrations, `AGENTS.md`, root configuration, GitHub Actions or repository settings.
2. **Do not commit or push until the maintainer authorizes it.** The maintainer authorized exactly one checkpoint commit for this transfer. Any later commit needs a new authorization.
   - Authorized identity, applied per command: `git -c user.name=hatezeka -c user.email=hata.zeka@umib.net commit …`. Never change git config.
   - Never force-push, rebase or rewrite history.
3. **Your first task is P16.08-E Pharmacy, which is unfinished.** Finish it and do not reimplement it (§ 6). Then do P16.08-F Nutrition (§ 7), then P16.08-G (§ 8). Do not start P16.09 or later without separate authorization.
4. **Run `npm run contracts:narrative` and `npm run contracts:check` first.** They need no dependencies and prove that the contracts you read are the pinned ones (§ 3).

---

## 1. Binding rules

These rules come from the maintainer's packages and still apply. They are quoted in substance.

**Scope and safety**
- All repository changes stay inside `mobile/`.
- Never contact remote Supabase.
- Use synthetic data only: no real patient, person, product, lot, device or place.
- No secrets or `.env` files in commits.
- Do not install unrelated dependencies.
- Do not upgrade the Expo SDK (58) without separate authorization.
- HospitalFlow One stays separate from HospitalFlow Enterprise.
- Do not use stash or reset operations that risk existing work.

**Architecture**
- Do not invent backend capabilities, endpoints, fields, enum values, transitions or rules.
- Where the contract and the narrative are silent:
  - the UI shows the server state;
  - the MOCK labels the rule **MOCK assumption**;
  - the gap becomes an **open question** in the integration register.
- Do not create parallel navigation, authorization, networking, date-time or mutation systems.
- Reuse the shared infrastructure (§ 2.3).
- Do not silently truncate collections at 100 records. A bounded scan must say when it stopped at its limit. See `specimenLookup` in `src/features/laboratory/laboratory-api.ts` and its unit test.

**Clinical boundaries**
- No autonomous clinical decisions, interpretation, prescriptions, substitutions, doses or treatment recommendations.
- Do not infer medication administration from receipt.
- Do not infer the absence of allergies from missing information.
- No unsafe floating-point conversion of authoritative values. Use `src/features/hospital-services/decimal.ts`.
- Do not recreate stock allocation (FEFO) in TypeScript; the server allocates.
- No invented imaging results; no RIS/PACS connection.
- No duplicate asset registry; no manual override of safety restrictions.
- Do not infer bed availability or transfer completion from frontend state.

**Evidence and claims**
- Do not weaken or delete assertions to pass tests, and do not exclude source files from coverage. A replaced assertion is documented in the test file and in `docs/p16-08/IMPLEMENTATION_LEDGER.md` with "why it is not weaker".
- Do not claim real PostgreSQL concurrency, production authorization, native-device, VoiceOver or TalkBack validation, production readiness or clinical approval unless actually executed.
- Keep `MOB-EM-12` PARTIAL until the contract supports it. Do not close unresolved issues merely because more documentation is available.
- Do not implement Communication (P16.09), P16.10 or P17 automatically.
- Report in Albanian using the AGENTS.md § 12 format: **Detyra / Analiza / Implementimi / Skedarët / Testimi / Problemet / Hapi tjetër**. Distinguish Passed, Failed and Not Tested.

---

## 2. Project architecture

### 2.1 Stack

| Item | Value |
|---|---|
| Runtime | Node.js **24.22.1**, npm **11.19.1** (validated versions) |
| App | Expo SDK **58** (`expo` ~58.0.23), React Native 0.88.1, expo-router |
| Language | TypeScript ~6.0.3, strict |
| Tests | Jest 30 with the `jest-expo` preset; `@testing-library/react-native` |
| Lint | ESLint 9 with `eslint-config-expo` (`eslint . --max-warnings 0` also covers `scripts/` and `tools/`) |
| Backend for tests | In-process, contract-enforcing **synthetic MOCK** backends in `src/test-utils/`. No real backend is used |

### 2.2 Layout of `mobile/`

| Path | Content |
|---|---|
| `src/app/` | expo-router routes; `(app)/` is the authenticated area; one folder per workspace (`transport/`, `equipment/`, `laboratory/`, `radiology/`, `pharmacy/`, …) |
| `src/features/<area>/` | `*-contracts.ts` (strict fail-closed projections), `*-access.ts` (perspectives derived from permission codes), `*-api.ts` (typed calls; the version is re-read before consequential acts), `*-presentation.ts` (pure derivation), `use-*-nav.ts`, `screens/*.tsx`, plus four test files |
| `src/features/hospital-services/` | Shared P16.08 code: `decimal.ts`, exact decimal strings |
| `src/navigation/` | `workspace-catalog.ts` (workspaces, `COVERED_FEATURES`, `DEFERRED_CONTRACT_AREAS`, partition test), `route-targets.ts` (`isResumablePath`) |
| `src/services/api/` | Generated client (`generated/`, from the pinned OpenAPI), `client/api-client.ts`, error presentation (`errors.ts`) |
| `src/session/` | `SessionProvider` / `useHospitalApi`: hospital context, abort, session generation guard |
| `src/localization/resources/` | `sq.ts` (primary) / `en.ts`; P16.07 texts in `em.*.ts`; P16.08 texts in `hs.sq.ts` / `hs.en.ts`, with key families `it.`, `eq.`, `lab.`, `rad.`, `ph.` and `workspace.<area>.` |
| `src/test-utils/` | Synthetic backends (`ops-backend`, `nursing-backend`, `emergency-backend`, `services-backend/`) and flow drivers (`*-flow.ts`) |
| `contracts/source/` | **Pinned generator inputs** (OpenAPI, permission catalog, `SOURCE.json`) |
| `contracts/narrative/P15-9e1367c/` | **Portable copy of the P15 narrative documents** (§ 3) |
| `contracts/history/` | Operation snapshot of the previous contract (INT-01) for compatibility checks |
| `scripts/` | Dependency-free Node scripts: import, generation, contract checks, digests, narrative verification |
| `tools/validation/` | Portable gate (`gate.sh`), test-inventory comparison, checkpoint tool |
| `tools/web-verification/` | Browser harness (Chrome + playwright-core from an external tools folder): checks W01–W52 |
| `docs/p16-07/`, `docs/p16-08/` | Package documentation (§ 11) |

### 2.3 Shared infrastructure (reuse; never duplicate)

- **Commands.**
  - `CommandRunner` (`src/features/care/CommandRunner.tsx`), used through `OpsActionRunner` / `EmActionRunner`, with `useIdempotentCommand`.
  - One Idempotency-Key per logical action. No automatic retry.
  - An unknown outcome offers only "send the same again" or "refresh".
  - On 409, re-read; never auto-resubmit.
- **Lists.** `useCursorPagination`, `collectAllPages` / `useAllPages`. Cursors are opaque, and the end of a list or its truncation is always stated.
- **Authorization.** `canOp` / `missingCodes` (`src/features/ops/ops-access.ts`), driven by `x-authorization`. Role names never grant anything.
- **Hospital time.** `HospitalZoneGate`, `useHospitalZone`, `formatInstantInZone`. The UTC instant is shown where exactness matters.
- **States.** `StateViews`, `ResourceStates`, and `StatusBadge`, which always shows text, never colour alone.
- **Decimals.** `src/features/hospital-services/decimal.ts`: strict grammar, string display, exact comparison, never `Number` or `parseFloat` on authoritative values.
- **Equipment.** One canonical registry and reservation model in the MOCK (`services-backend/core.ts` + `equipment.ts`). Transport, Laboratory and Radiology use the same rows.

### 2.4 Synthetic services backend (MOCK)

`src/test-utils/services-backend/` holds:

- `core.ts`: routing through the generated `OPERATIONS`, hospital membership (`X-Hospital-Id`), `x-authorization` ALL/ANY, Idempotency-Key replay and conflict, opaque bound cursors (≤ 100 per page), expected versions, versioned error envelopes, and a **self-check of every reply against the OpenAPI response schema**. Its `violations` list must stay empty.
- One module per area: `transport.ts`, `equipment.ts`, `laboratory.ts`, `radiology.ts`, `pharmacy.ts`. All are installed by `index.ts` (`createServicesBackend({ actor, zones })`).
- Synthetic id prefixes:

  | Area | Prefix |
  |---|---|
  | Transport | `5e710000-0000-4000-8000-` |
  | Equipment | `5e720000-…` |
  | Laboratory | `5e730000-…` |
  | Radiology | `5e740000-…` |
  | Pharmacy | `5e750000-…` |
  | Nutrition | `5e760000-…` |

It is a test double: it proves client behaviour against the contract, not backend, authorization or clinical behaviour.

---

## 3. Authoritative contract (P15) and its provenance

| Item | Value |
|---|---|
| Backend source | `feature/hospitalflow-one-architecture`, commit `9e1367c354eef3c311c0309e201d75d068f2e3c6`, tree `23c005dd8119f2cd703a54462822cafd694f4e56` |
| Original package | `HospitalFlow-One-P15-Contracts-9e1367c354ee.zip`, SHA-256 `27acad6d662b4544f01ace50252d06c6555a622b288c42a36b40574c50778851`. Kept unmodified by the maintainer outside the repository; this repository never needs it |
| Manifest | `CONTRACT_MANIFEST.json`, SHA-256 `166c276e…6927aac` (in `contracts/source/SOURCE.json` and in the narrative copy) |
| OpenAPI | 3.1.2, SHA-256 `bfab6ca6c54f1a5c60c6171fc7968eda516f77eed522e4043e641fe5ee229fc4`, 470 paths, **542 operations**, 48 error codes |
| Permission catalog | SHA-256 `1fa977d8…b0290`, 340 codes |
| Pinned inputs | `contracts/source/docs/architecture/openapi.json`, `contracts/source/backend/src/modules/authorization/permission-codes.generated.ts`, `contracts/source/SOURCE.json`; byte-exact through `.gitattributes` |
| Narrative copy | `contracts/narrative/P15-9e1367c/`: `FRONTEND_HANDOFF.md`, `CONTRACT_MANIFEST.json`, `ERROR_CODES.json`, the package `SHA256SUMS.txt` and 49 `docs/architecture/*.md` |
| Verification | `npm run contracts:narrative`. It verifies 52 files against `SHA256SUMS.txt` and the 2 pinned inputs in `contracts/source/`, and lists 3 backend-only entries as intentionally not copied. It fails on any changed, missing or unlisted file |
| Publication note | The P15 manifest says `"publication": "local-only"`. These frontend contract documents were transferred to this branch by the maintainer's explicit cloud-handoff authorization |

**Generation is deterministic.** `npm run api:check` regenerates the typed client in memory and compares it byte for byte. `npm run contracts:check` checks the snapshots. `npm run contracts:compat` checks that all 313 INT-01 operations are unchanged inside the 542. Details: `docs/p16-08/CONTRACT_SOURCE.md` and `CONTRACT_COMPATIBILITY.md`.

**Narrative per area** (`contracts/narrative/P15-9e1367c/docs/architecture/`):

| Area | Documents |
|---|---|
| Transport | `internal-patient-transport.md`, `internal-patient-transport-api.md` |
| Equipment | `equipment-and-maintenance.md`, `equipment-maintenance-management-api.md` |
| Laboratory | `laboratory-coordination.md`, `laboratory-management-api.md` |
| Radiology | `radiology-coordination.md`, `radiology-management-api.md` |
| Pharmacy | `pharmacy-coordination.md`, `pharmacy-management-api.md` |
| Nutrition | `nutrition-services.md`, `nutrition-management-api.md` |
| Shared | `p14-hospital-services-handoff.md`, `../../FRONTEND_HANDOFF.md` |
| Communication (P16.09) | `communication-*.md`, `realtime-integration-contracts.md`, `notification-worker-runtime.md` |
| P17 | `p17-integration-readiness.md` |

---

## 4. Original P16.08 requirements and acceptance

The package title is "Complete Additional Hospital Services Frontend and P15 Contract Synchronization". It covers 233 operations in six areas:

| Part | Scope | Operations | Boundaries that must hold in code and tests |
|---|---|---|---|
| P16.08-0 | P15 import, regression, compatibility, full gate; reconcile P16.07 issues with the P15 narrative | — | — |
| A | Internal Transport | 29 | Temporary vs permanent transfer. A Care placement changes only through the Care-authorized operation. A destination bed is an exclusive reservation, not availability. Equipment comes from the canonical registry. Handover ≠ placement change. Cancellation before vs after pickup |
| B | Equipment and Maintenance | 39 | Registered ≠ serviceable. Completion ≠ verified repair ≠ authorized restoration. Reservation ≠ availability. Restricted ≠ usable |
| C | Laboratory | 37 | DECIMAL(38,18) values as strings. `acknowledgementRequired` true / false / unspecified and `pendingRequiredAcknowledgements`. An acknowledgement belongs to the exact effective release; a correction does not inherit it. No interpretation |
| D | Radiology | 38 | Temporal equipment reservation. Patient return, equipment release and report are distinct. No RIS/PACS, no images |
| E | Pharmacy | 45 | Exact decimals. Server FEFO. Lots. Independent verification. Issue ≠ receipt ≠ administration. Quarantine and recall. Immutable ledger. No prescriptions or doses |
| F | Nutrition | 45 | Allergy provenance. `REVIEW_REQUIRED` ≠ `MISSING_INFORMATION`. Revisions. Capacity. Invalidation of stale evidence. Receipt ≠ consumption. No autonomous diets |
| G | Consolidation | — | Operation-to-screen inventory of all 233 operations, each exercised through the real typed client. Cross-domain scenarios. Acceptance matrix. Full gate and coverage comparison. Browser harness W53+ at 320 / 390 px, sq/en, light/dark. Bundle correspondence. Final documents. Final report in Albanian |

**Per-area definition of done** (as in A–D):

- All operations are reachable from screens, offered only through `canOp`, and every mutation goes through the runner.
- A MOCK module and four test files: units, scenarios through the **real typed client**, UI and render.
  - § L: a 403 for every missing code.
  - § Z: every operation answered 2xx at least once.
- Pagination beyond 100 records.
- Denied deep links start zero protected requests.
- A lifecycle document with citations, numbered MOCK assumptions and open questions.
- `SCREEN_OPERATION_MAPPING.md` section, checked by a unit test; `ACCEPTANCE_CRITERIA.md` section (honest PASS / PARTIAL / NOT TESTED); ledger section.
- Catalog moved from deferred to covered, with documented test replacements.
- Full gate, a checkpoint, and the open questions added to `docs/p16-08/INTEGRATION_ISSUE_REGISTER.md`.

Binding conventions: `docs/p16-08/IMPLEMENTATION_GUIDE.md`. Where it is silent, `docs/p16-07/IMPLEMENTATION_GUIDE.md` applies.

---

## 5. Exact status (verified 2026-12-08)

### 5.1 Operations

| Part | Status | Operations | Evidence |
|---|---|---|---|
| P16.08-0 contract sync | **DONE**, gate passed | 542 imported; 313 INT-01 unchanged; 229 added; SSE refused locally | ledger § P16.08-0 |
| P16.07 reconciliation | **DONE**: defects D-1…D-7 fixed with tests; INT-07 / MOB-EM-12 stays **PARTIAL** | — | register § D |
| A Internal Transport | **DONE**, gate passed | 29 / 29 | 123 tests; ledger § A; MOB-IT 21 PASS / 2 PARTIAL / 2 NOT TESTED |
| B Equipment and Maintenance | **DONE**, gate passed | 39 / 39 | 138 tests; MOB-EQ 27 / 2 / 2 |
| C Laboratory | **DONE**, gate passed after a coordinator fix (silent truncation of the specimen lookup) | 37 / 37 | 144 tests + 44 decimal; MOB-LAB 24 / 3 / 2 |
| D Radiology | **DONE**, gate passed | 38 / 38 | 164 tests; MOB-RAD 27 / 3 / 2 |
| E Pharmacy | **WORK IN PROGRESS**: not accepted, tests not passing (§ 6) | 45 implemented in code, **0 verified** | — |
| F Nutrition | **NOT STARTED** | 0 / 45 | — |
| G Consolidation | **NOT STARTED** | — | — |

**Validated operations: 143 / 233** (A + B + C + D). Pharmacy's 45 are implemented in code but not verified.

### 5.2 Test results

| Run | Gate commands | Suites | Tests | Coverage (stmts / branches / funcs / lines) |
|---|---|---|---|---|
| Last validated baseline, after D (gateD) | 18 / 18 exit 0 | 84 / 84 | **1805 / 1805 passed** | 88.72 / 84.36 / 84.66 / 91.13 |
| Current WIP, with Pharmacy partial | 16 / 18 exit 0: **typecheck 2, test-ci 1** | 84 passed, **2 failed** (86) | **1827 passed, 2 failed** (1829) | 83.42 / 79.78 / 79.08 / 85.59 (untested Pharmacy screens now count) |

- The WIP run has **0 regressions** against gateD: every test that passed still passes. The new tests are 23 Pharmacy unit tests and 1 catalog test.
- `npm ci`, `npm ls`, all contract checks, `lint:full`, `expo lint`, `expo install --check` (offline), `npm audit` (0 vulnerabilities, also `--omit=dev`), `expo export` for android, ios and web, and `git diff --check` exit 0.

**Failures in the current WIP state**:

1. `tsc`: 10 errors, all in Pharmacy test files.
   - `src/features/pharmacy/pharmacy-scenarios.test.ts(705,120)` TS1308: `await` inside a non-async arrow, in test H "closure is refused while an issued item awaits its receipt". Fix: read the item id before `attempt(...)`.
   - `src/features/pharmacy/pharmacy-units.test.ts` lines 317–323 and 349–351, TS2345: fixtures pass plain strings where the branded `Instant` type is required (`preparedAt`, `recordedAt`). Build them through `toPreparation(...)` / `toRestriction(...)` or the project's Instant helper.
2. Jest: the suite `pharmacy-scenarios.test.ts` **fails to parse** (the same `await`), so none of its cases has ever run.
3. Jest, `pharmacy-units.test.ts`, two failures:
   - "pages: the limit sent never exceeds the published 99 … a page above 99 rows is refused" (`expect(...).toBe(true)` received false);
   - "SCREEN_OPERATION_MAPPING § E lists every Pharmacy operation exactly once (45 rows)": section § E does not exist yet.

### 5.3 Test inventory per area (all through the real typed client against the MOCK)

| Area | units | scenarios | ui | render | other |
|---|---|---|---|---|---|
| Transport | 28 | 60 | 20 | 15 | — |
| Equipment | 16 | 75 | 32 | 15 | — |
| Laboratory | 21 | 74 | 27 | 22 | decimal 44 |
| Radiology | 23 | 84 | 36 | 21 | — |
| Pharmacy (WIP) | 23, of which 2 fail | written, never run | missing | missing | — |
| Catalog (`workspace-catalog.test.ts`) | +1 per area | | | | |

Earlier areas (P16.05–P16.07: patients, nursing, doctor, appointments, cleaning, ambulance, dispatch, emergency team) keep their suites. Together they make up the rest of the 1805.

---

## 6. P16.08-E Pharmacy: continue, do not reimplement

### 6.1 What exists (keep it)

| Kind | Files |
|---|---|
| Feature | `src/features/pharmacy/pharmacy-{contracts,api,access,presentation}.ts`, `use-pharmacy-nav.ts`, `screens/Ph{Shared,HomeScreens,StockScreens,RequestScreens}.tsx` |
| Routes (13) | `src/app/(app)/pharmacy/`: `index`, `catalog`, `catalog-admin`, `create`, `stock`, `revisions/[revisionId]`, `locations/[locationId]/index`, `locations/[locationId]/lots/[batchId]`, `requests/[requestId]/{index,history}`, `requests/[requestId]/items/[itemId]/{index,preparation}`, `requests/[requestId]/handovers/[handoverId]` |
| MOCK | `src/test-utils/services-backend/pharmacy.ts`: all 45 operations; exact BigInt × 10⁶ quantities; server FEFO; immutable ledger; the verifier / count approver / restriction clearer must differ from the preparer / recorder (403); only the named receiver confirms; returns go to quarantine only. Numbered **MOCK assumptions 1–31** are in its header |
| Flow driver | `src/test-utils/pharmacy-flow.ts` |
| Tests | `pharmacy-units.test.ts` (written; 2 failures, see § 5.2), `pharmacy-scenarios.test.ts` (written with sections A, C, S, Q, X, V, H, R, I, L, M, Z; **never run**; its expected values were derived by reading the MOCK and may need correcting) |
| Wiring done | `services-backend/index.ts` (exports `PH`, `PH_ACTORS`, `PH_CODES`, `PH_PREFIX`); `decimal.ts` quantity helpers; `workspace-catalog.ts` (pharmacy workspace; deferred is now nutrition 45 + notifications 25); `route-targets.ts`; `app/(app)/index.tsx`; `app/(app)/workspace/[area].tsx`; `hs.sq.ts` / `hs.en.ts` (536 `ph.*` / `workspace.pharmacy.*` keys each, parity checked); `workspace-catalog.test.ts` (replacements commented in the test); `transport-units.test.ts` (`HS_PREFIXES` + `ph.`, `workspace.pharmacy.`) |

**Design facts to keep:**

- The page limit sent is ≤ **99**, the published maximum for Pharmacy.
- `lotLookup` and `allAllocations` are bounded scans of 10 pages × 99:
  - when `allAllocations` truncates, preparation is withheld and banner `ph-prepare-scan-limit` is shown;
  - a lot beyond the `lotLookup` scan gives an uncategorized failure (status null), never "not found", and nothing is sent.
- `ph.boundary.administration` states that administration is not part of the contract.
- `Number.parseInt` is used only for date parts in `isLocalDate`, `decimalPlaces` and product versions in `PhHomeScreens`; never on a quantity. A source audit test with an exact allow-list enforces this.

### 6.2 What remains (in this order)

1. Fix the 10 `tsc` errors (§ 5.2). Run `npx tsc --noEmit` until it exits 0.
2. Run `npx jest --ci src/features/pharmacy`. Debug `pharmacy-scenarios.test.ts` against the MOCK.
   - Correct an expected value only when the MOCK follows the contract or narrative. When the MOCK is wrong, fix the MOCK.
   - Never delete a case to get green.
   - Fix the 99-row page test.
3. Write `docs/p16-08/PHARMACY_LIFECYCLE.md`:
   - states, transitions, perspectives;
   - citations to `pharmacy-coordination.md` / `pharmacy-management-api.md`;
   - § 6 MOCK assumptions 1–31 (from the `pharmacy.ts` header);
   - § 7 open questions (§ 6.3 below).
4. Add `SCREEN_OPERATION_MAPPING.md` section `## E Pharmacy (45)`, one row per operation. The units test checks it.
5. Write `pharmacy-ui.test.tsx` and `pharmacy-render.test.tsx` (expo-router with the real root navigator, as in Radiology).
   - Denied deep links, including malformed ids, make zero `/hospitals/pharmacy` calls.
   - The home chooser; loading, error and retry.
   - Quarantine and recall are shown as not usable.
   - Scan limit vs not found.
   - Own preparation not offered for verification.
   - A stale local conflict.
   - The exact body is sent once; consequential acts confirm first; nothing is pre-selected.
6. Add `ACCEPTANCE_CRITERIA.md` § E (MOB-PH-01…), with honest statuses.
7. Add the ledger section "## P16.08-E — Pharmacy", **before** "## Checkpoints". It lists the files, the test replacements (in `workspace-catalog.test.ts` and `transport-units.test.ts`, already commented in the tests), the evidence and the inventory against gateD.
8. Add the open questions of § 6.3 to `INTEGRATION_ISSUE_REGISTER.md` as INT-59 onwards.
9. Run the full gate (§ 9), compare the inventory with the gateD baseline, record the evidence, and create checkpoint CPE (§ 10).

### 6.3 Pharmacy open questions (candidates for the register)

1. There is no own-staff read: excluding one's own preparations, counts and restrictions is session-only. The server still refuses with 403.
2. `assignmentId` is not returned on items; the UI uses the id offered in the session.
3. The version semantics of `confirmHandover`: the request version is assumed (MOCK assumption 29).
4. The textual form of response quantities is not pinned (six fractional digits assumed).
5. Free-string value sets are MOCK-assumed: allocation, custody, receipt, reservation and task statuses, classification precedence, history event names.
6. There is no department discovery: the department id is typed.
7. `readPharmacyRevision` has no product code, so `configureProduct` takes a typed code and version.
8. A new product has no readable version before its first revision.
9. The receive unit is not tied to the lot's revision in the UI.
10. The transfer destination is typed.
11. Bounded scans (`lotLookup`, `allAllocations`, 10 × 99), presented as described in § 6.1.

---

## 7. P16.08-F Nutrition (45 operations): requirements

Follow the A–E pattern exactly. Layout: workspace `nutrition`, `src/features/nutrition/`, routes `src/app/(app)/nutrition/…`, text prefix `nu.` and `workspace.nutrition.`, synthetic prefix `5e760000-0000-4000-8000-`, MOCK `services-backend/nutrition.ts`. Narrative: `nutrition-services.md`, `nutrition-management-api.md`.

Boundaries:

- **Allergy and intolerance evidence carries its provenance** (who recorded it, when, from which source, as returned). It is shown as returned.
- **`REVIEW_REQUIRED` ≠ `MISSING_INFORMATION`.** They are distinct states with distinct texts. **Never infer the absence of allergies from missing information.** "No known allergies" may be shown only when the server states it.
- Dietary authorizations and restrictions are **versioned (revisions)**. A stale revision is refused (re-read, never auto-resubmit).
- **Capacity** (menus and portions) comes from the server; it is never computed as available in TypeScript.
- **Invalidation of stale evidence**: when evidence or an authorization changes, dependent preparations and verifications are invalidated as the server reports. The UI never keeps showing them as valid.
- **Receipt ≠ consumption.** Delivery receipt does not mean the patient ate. Consumption, if published, is a separate act.
- **No autonomous diets**: no diet suggestion, substitution or nutritional recommendation.
- Exact decimals (portions or quantities) through `decimal.ts`.
- Remove `nutrition` from `DEFERRED_CONTRACT_AREAS`.
  - Afterwards only Communication (25) stays deferred, as P16.09.
  - Move the planned-only catalog check to the notifications area, with documented replacements.
  - Extend `HS_PREFIXES` with `nu.` and `workspace.nutrition.`.

---

## 8. P16.08-G Consolidation: requirements

1. **233-operation inventory.**
   - A test proving each of the 233 operations is reachable from a screen and answered 2xx at least once through the real typed client.
   - The six § Z tests can be aggregated.
   - `SCREEN_OPERATION_MAPPING.md` must list exactly 233 rows, each operation once.
2. **Cross-domain scenarios.** At least these:
   - transport ↔ equipment reservation on the same canonical asset;
   - laboratory and radiology processing on canonical equipment under a restriction or a maintenance window;
   - a pharmacy issue to a ward vs receipt vs (absent) administration;
   - nutrition evidence invalidation after an allergy change;
   - hospital isolation across all six areas.
3. **Acceptance matrix.** Every MOB-IT / EQ / LAB / RAD / PH / NU criterion with its status, consolidated.
4. **Full gate and coverage comparison** against P16.07 (86.07 / 80.69 / 81.99 / 88.55) and each checkpoint.
5. **Browser harness W53+.**
   - Extend `tools/web-verification/` with a check module for the six areas: entry, denial, one main flow per area, the layout matrix at 320 and 390 px, sq/en, light/dark, and network isolation.
   - `harness-backend.ts` must route `createServicesBackend`.
   - Requires Chrome and an external tools folder with `playwright-core@1.65.2` and `esbuild@0.28.2` (`tools/web-verification/README.md`). If the cloud environment has no Chrome or no registry access, record the blocker (§ 9.3) and leave this to the local validation handoff.
6. **Bundle correspondence.** Scan the web, android and ios exports: they must not contain the synthetic prefixes `5e71`–`5e76` or MOCK module names (test code must not be bundled). Record the export hashes.
7. **Documents in `docs/p16-08/`.**
   - New: `ENGINEERING_REPORT.md`, `TEST_EVIDENCE.md`, `PHARMACY_LIFECYCLE.md` (step E), `NUTRITION_LIFECYCLE.md` (step F), browser evidence.
   - To complete: `ACCEPTANCE_CRITERIA.md`, `SCREEN_OPERATION_MAPPING.md`, `IMPLEMENTATION_LEDGER.md`, `INTEGRATION_ISSUE_REGISTER.md`.
   - `P16_09_HANDOFF.md` already exists.
8. **Final report in Albanian** (AGENTS.md § 12). No claim of production readiness or clinical approval.

---

## 9. Validation procedure (Linux cloud or local)

### 9.1 Order

All commands run from `mobile/`.

```bash
node -v          # expect v24.x (validated: 24.22.1)
npm -v           # validated: 11.19.1
# 1. contract integrity: no dependencies needed
npm run contracts:narrative
npm run contracts:check
npm run api:check
npm run contracts:compat
npm run contracts:services-digest
node scripts/emergency-contract-digest.mjs --check
# 2. dependencies (needs registry access, see 9.3)
npm ci
# 3. static checks and tests
npm run typecheck
npm run lint:full
npm run lint
npm run test:ci                     # jest --ci --coverage
# 4. full gate (19 steps; results in ${TMPDIR:-/tmp}/hf1-gate/<name>)
GATE=gateE bash tools/validation/gate.sh
node tools/validation/compare-jest-inventory.mjs <before>/jest.json <after>/jest.json
```

- The gate runs:
  - `npm ci`, `npm ls --all`;
  - five contract checks plus the narrative check;
  - `typecheck`, `lint:full`, `expo lint`;
  - `test:ci` with a JSON report;
  - `expo install --check` (offline);
  - `npm audit` and `npm audit --omit=dev`;
  - `expo export` for android, ios and web, with synthetic `EXPO_PUBLIC_*` values only;
  - `git diff --check`.
- A step passes only when `exits.txt` shows `<step> 0`. `HF1_GATE_SKIP` can skip named steps; a skipped step is recorded as `SKIPPED`, never as a pass.
- **Baseline for comparison.** The gateD Jest report is not in the repository. Use the numbers in § 5.2: 1805 tests, all passing. Run the gate once on this commit before changing anything (expect the WIP failures in § 5.2), and keep its `jest.json` as your inventory baseline.

### 9.2 Environment variables

- **Tests** need no environment variables; they are offline and synthetic.
- **Exports** use only the synthetic values set inside `gate.sh`:
  - `EXPO_PUBLIC_SUPABASE_URL=https://synthetic-project.supabase.co`
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_synthetic0000000000000000`
  - `EXPO_PUBLIC_HF1_API_BASE_URL=https://api.hf1.synthetic`
- Never put real keys anywhere, and never create a `.env` file in a commit.

### 9.3 Known cloud blockers. Do not bypass them

Earlier Claude Cloud sessions saw **npm DNS failures and proxy HTTP 403** on `registry.npmjs.org`.

- Diagnose without changing security settings:

  ```bash
  npm config get registry
  npm ping
  curl -sSI https://registry.npmjs.org/expo
  ```

- **Not allowed:** switching to unofficial mirrors, disabling TLS verification (`strict-ssl=false`, `NODE_TLS_REJECT_UNAUTHORIZED=0`), committing `node_modules`, or using proxy credentials you were not given.
- **If `npm ci` is blocked:**
  - the six contract checks of § 9.1 step 1 still run (they are dependency-free);
  - code can still be written and reviewed;
  - `typecheck`, `lint`, `jest`, `audit` and `expo export` are then **NOT TESTED**: report them so, with the exact error text.
  - Hand them to the maintainer's local validation: Windows with Git Bash, Node 24.22.1, `GATE=<name> bash tools/validation/gate.sh`.
- The **browser harness** also needs Google Chrome and the external tools folder (`tools/web-verification/README.md`). It is likely unavailable in the cloud; record it as a local validation step.

---

## 10. Backups and checkpoints

Local backups live on the maintainer's computer, under `Documents/HospitalFlow-One-Backups/Frontend/`.

- Each archive was verified by an actual extraction with per-file SHA-256 (`docs/p16-08/IMPLEMENTATION_LEDGER.md` § Checkpoints).
- **Checkpoints:** CP0, CPA, CPB, CPC, CPD, and **CLOUD-PRE**, the full working tree before this commit, including the Pharmacy WIP.
- **Repository recovery:** the published branch `feature/hospitalflow-one-frontend` at `f07507e`, a P16.07 git bundle, and a git bundle of this cloud branch created and verified before the push.
- **New checkpoints in the cloud:** commit only with authorization; otherwise `node tools/validation/checkpoint.mjs <LABEL>` with `HF1_BACKUP_DIR` set to a persistent folder.

---

## 11. Documentation index

| Document | Content |
|---|---|
| `docs/p16-08/IMPLEMENTATION_GUIDE.md` | Binding P16.08 conventions and domain boundaries |
| `docs/p16-08/CONTRACT_SOURCE.md`, `CONTRACT_COMPATIBILITY.md`, `CONTRACT_DIGEST.md` | Pin, import, compatibility, per-area operation digest (233) |
| `docs/p16-08/{INTERNAL_TRANSPORT,EQUIPMENT,LABORATORY,RADIOLOGY}_LIFECYCLE.md` | States, transitions, citations, MOCK assumptions, open questions |
| `docs/p16-08/SCREEN_OPERATION_MAPPING.md` | § A–D (143 rows); § E–F to add |
| `docs/p16-08/ACCEPTANCE_CRITERIA.md` | MOB-IT / EQ / LAB / RAD; PH and NU to add |
| `docs/p16-08/IMPLEMENTATION_LEDGER.md` | Every step, test replacement, gate result and checkpoint |
| `docs/p16-08/INTEGRATION_ISSUE_REGISTER.md` | Complete register: the reconciliation of INT-01…20, defects D-1…D-7, INT-21…58 |
| `docs/p16-08/P16_09_HANDOFF.md` | Communication (25 operations including SSE): rules for P16.09 |
| `docs/p16-07/*` | Ambulance and Emergency (P16.07): lifecycle, mapping, acceptance (MOB-EM-12 PARTIAL), evidence |
| `tools/web-verification/README.md` | Browser harness |

---

## 12. Known defects, limitations and open issues

The complete list is `docs/p16-08/INTEGRATION_ISSUE_REGISTER.md`. The most important:

| ID | Issue | Status |
|---|---|---|
| **INT-07 / MOB-EM-12** | The Emergency Team equipment reservation is not supported by the pinned contract; the room reservation works | **PARTIAL**, must not become PASS without contract support |
| **INT-22** | The emergency MOCK still lets a non-member doctor review receiving handovers (EHT:45/53/85 require a confirmed member) | OPEN, MOCK follow-up |
| INT-21 | Repository label in the P15 manifest (`HospitalFlow-One` vs `HospitalFlow-One.`) | OPEN, backend owner |
| INT-23…25 | Specialist requests when a grant ends; visibility of receiving messages; freshness of the receiving ETA | OPEN |
| INT-26…37 | Equipment contract gaps: version for reporters, reservation holder identity, `VOIDED`, planning vs immediate hold, schedule role, defect list, `checklistRevisionId`, `operationalEnabled`, directories, request version, schedule list, `ANY` vs purpose | OPEN |
| INT-38…48 | Laboratory gaps: free-string statuses, acknowledgement semantics, release number, interruption, analyzer and department discovery, specimen read (bounded scan), escalation, Communication acknowledgement | OPEN |
| **INT-49** | **Shared `CommandRunner` presents every 409 alike.** A business-state refusal (e.g. a laboratory completion while acknowledgements are pending) does not state its reason. MOB-LAB-23 and MOB-RAD-27 are PARTIAL. Fixing it is a cross-cutting change with regression tests across every area | OPEN, frontend follow-up |
| **INT-50** | **Radiology: no read returns the operator assignment identifier.** The offered operator must enter it; an operator on another device cannot discover their offer | OPEN, backend owner |
| INT-51…58 | Radiology gaps: schedule read (bounded scan), type versions, departments, room ownership, release number, acknowledgement after closure, interruption, Communication acknowledgement | OPEN |
| (Pharmacy) | § 6.3, to be registered as INT-59 onwards | candidates |

**Cross-cutting limitations, true for every area:**

- No device testing, no VoiceOver or TalkBack. The "accessible labels" criteria are PARTIAL, and the device criteria are NOT TESTED.
- No real backend and no real PostgreSQL concurrency; every behaviour is proven against the synthetic MOCK only.
- The rendered UTC text of exact instants is not asserted in several areas (the MOB-*-hospital-time criteria are PARTIAL).
- There is no clinical, pharmaceutical, biomedical or operational validation.

---

## 13. Roadmap through P18

| Step | Content | Source | Status |
|---|---|---|---|
| P16.08-E | Pharmacy, finish (§ 6) | P16.08 package | done locally in the final reconciliation (not committed) |
| P16.08-F | Nutrition (§ 7) | P16.08 package | done locally in the final reconciliation (not committed) |
| P16.08-G | Consolidation, browser harness, final report (§ 8) | P16.08 package | done locally in the final reconciliation (not committed) |
| P16.09 | Communication: 25 operations, including the SSE stream with a dedicated streaming adapter; inbox and unread badge in authenticated navigation; preferences and endpoints in the membership settings | `docs/p16-08/P16_09_HANDOFF.md`, `FRONTEND_HANDOFF.md`, `realtime-integration-contracts.md` | needs separate authorization |
| P16.10 (maintainer's name) | Binding the HTTP and SSE adapters to a real backend (replacing the synthetic adapter), plus configuration for an isolated environment | `p17-integration-readiness.md` lists "HTTP/SSE integration adapters" as a prerequisite of a frontend acceptable for P17 | needs separate authorization; no package number in P15 |
| P17 | System integration in an isolated environment: real NestJS + PostgreSQL 18 on loopback; synthetic identities; flows between actors (Workflow → inbox, hospitals and revocation, SSE resume, clinical acknowledgement Laboratory / Radiology, handover and responsibility, endpoint and worker) | `p17-integration-readiness.md` | needs a frontend checkpoint with P16.07 + 233 operations + notifications + adapters, and separate authorization |
| P18 | Not defined in any document available to this repository | maintainer | define with the maintainer; do not plan beyond what is authorized |

---

## 14. How to start in the cloud (checklist)

1. `git fetch origin && git switch feature/hospitalflow-one-frontend-cloud`. Confirm that `git log -1` is the checkpoint commit and that `git status` is clean.
2. `cd mobile && npm run contracts:narrative && npm run contracts:check && npm run api:check && npm run contracts:compat`.
3. `npm ci`. If blocked, follow § 9.3.
4. `npx tsc --noEmit`: expect exactly the 10 Pharmacy test errors of § 5.2. Then `npx jest --ci`: expect 1827 passed, 2 failed, 2 failed suites. If the result differs, stop and report.
5. Continue with § 6.2, step 1.
