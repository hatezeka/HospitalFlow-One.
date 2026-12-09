# P16.08 — Implementation guide (binding conventions for P16.08-A … G)

P16.08 implements the six additional hospital-service areas of the P15 contract: Internal Transport, Equipment and Maintenance, Laboratory, Radiology, Pharmacy and Nutrition (233 operations). It **extends** the P16.06/P16.07 architecture; it adds nothing parallel to it. `docs/p16-07/IMPLEMENTATION_GUIDE.md` stays binding where this guide does not say otherwise.

## 1. Authority

- **Contract.** Only the pinned P15 OpenAPI (`CONTRACT_SOURCE.md`), reached through the generated client: `OPERATIONS`, `Operations` and `useHospitalApi`.
- **Narrative.** The P15 narrative documents in the verified extraction, one per area. A portable, checksum-verified copy is in `contracts/narrative/P15-9e1367c/` (`npm run contracts:narrative`):
  - `internal-patient-transport.md` and `internal-patient-transport-api.md`;
  - `equipment-and-maintenance.md` and `equipment-maintenance-management-api.md`;
  - `laboratory-coordination.md` and `laboratory-management-api.md`;
  - `radiology-coordination.md` and `radiology-management-api.md`;
  - `pharmacy-coordination.md` and `pharmacy-management-api.md`;
  - `nutrition-services.md` and `nutrition-management-api.md`;
  - the shared `p14-hospital-services-handoff.md` and `FRONTEND_HANDOFF.md`.
- Each lifecycle document cites the section it relies on. Never invent an endpoint, field, enum value, transition or backend rule. Where the documents are silent:
  - the UI shows the state the backend returns;
  - it offers only published operations;
  - the gap is recorded as an **open question**.
- Every rule the synthetic backend enforces beyond schema plus narrative is labelled **MOCK assumption**.
- **Authorization.** `x-authorization` through `canOp` / `missingCodes` (`src/features/ops/ops-access.ts`) and `operation-access.ts`. Role names never grant anything. Perspectives are derived from codes plus server-returned context.
- **Hospital time.** Use `HospitalZoneGate`, `useHospitalZone` and `formatInstantInZone`. Show the UTC instant where the exact time matters: collection, result release, acknowledgement, dispensing, delivery, pickup and handover.

## 2. Layout

| Area | Registry feature | Workspace id | Feature code | Routes | Text prefix / resources | Synthetic prefix |
|---|---|---|---|---|---|---|
| Shared service presentation (exact decimals, reservations, versions, evidence) | — | — | `src/features/hospital-services/` | — | `hs.` in `hs.en.ts` / `hs.sq.ts` | — |
| A Internal Transport (29) | `internalTransport` | `transport` | `src/features/internal-transport/` | `src/app/(app)/transport/…` | `it.` | `5e710000-0000-4000-8000-` |
| B Equipment and Maintenance (39) | `equipmentMaintenance` | `equipment` | `src/features/equipment/` | `src/app/(app)/equipment/…` | `eq.` | `5e720000-0000-4000-8000-` |
| C Laboratory (37) | `laboratory` | `laboratory` | `src/features/laboratory/` | `src/app/(app)/laboratory/…` | `lab.` | `5e730000-0000-4000-8000-` |
| D Radiology (38) | `radiology` | `radiology` | `src/features/radiology/` | `src/app/(app)/radiology/…` | `rad.` | `5e740000-0000-4000-8000-` |
| E Pharmacy (45) | `pharmacy` | `pharmacy` | `src/features/pharmacy/` | `src/app/(app)/pharmacy/…` | `ph.` | `5e750000-0000-4000-8000-` |
| F Nutrition (45) | `nutrition` | `nutrition` | `src/features/nutrition/` | `src/app/(app)/nutrition/…` | `nu.` | `5e760000-0000-4000-8000-` |

- Each area follows the established file pattern: `*-api.ts`, `*-contracts.ts` (strict, fail-closed projections), `*-presentation.ts` (pure derivation), `*-access.ts` (perspectives from codes), `use-*-nav.ts` and `screens/*.tsx`.
- All P16.08 texts live in `src/localization/resources/hs.en.ts` and `hs.sq.ts`, wired like `em.*`. English and Albanian keep exact key parity with no empty values.
- Albanian is the primary language. Clinical and pharmaceutical terms are rendered faithfully and are never interpreted.

## 3. Shared infrastructure (reuse; never duplicate)

- **Commands:** `CommandRunner` / `useIdempotentCommand`.
  - Keep the same original payload and key while a submission is pending or unresolved. Keep the runner mounted while draft input changes, including invalid input, and bind remounts to a new authoritative resource version or context.
  - An unknown outcome is reconciled by reading.
  - A mutation is **never retried automatically**.
  - Consequential acts need a confirmation.
  - Expected versions are sent exactly as last read. A 409 re-reads and is never auto-resubmitted.
- **Lists:** `useCursorPagination`, `collectAllPages` / `useAllPages`.
  - Cursors are opaque.
  - A list never stops silently at 100 records: "load more" or a bounded collection with an explicit truncation notice.
- **States and design system:** `StateViews` and `StatusBadge` (text, never colour alone), the design system, and `OpsShared` / `EmergencyShared` patterns where they fit.
- **Exact decimals** (`src/features/hospital-services/decimal.ts`). Values typed `DECIMAL(38,18)` or published as decimal strings stay **strings** end to end:
  - validated by a strict decimal grammar;
  - displayed by string formatting (trimmed trailing zeros, locale separator), never through `Number`/`parseFloat`;
  - compared, where needed, by an exact string-based comparator;
  - input fields send the user's canonicalized string.
  - Lossy floating-point conversion of an authoritative value is a defect, enforced by tests.
- **Reservations.** "Reservation ≠ availability ≠ use" (`docs/p16-07` Team rule) is shared. A reservation is shown as the backend's reservation state over its interval, never as the resource being free or in use.

## 4. Synthetic backend (MOCK) and tests

- `src/test-utils/services-backend/` is one labelled **MOCK**, a contract-enforcing synthetic backend shared by the six areas:
  - `core.ts`: routing through `OPERATIONS` (method + path template); hospital membership (`X-Hospital-Id`); `x-authorization` ALL/ANY; Idempotency-Key replay and conflict; opaque cursors bound to operation, hospital, actor and filters (≤ 100 per page); expected versions; versioned error envelopes.
  - One module per area (`transport.ts`, `equipment.ts`, …) with shared state where the narrative makes one area canonical for another (equipment reservations are canonical for Transport, Laboratory and Radiology).
  - `createServicesBackend({ actor, zones })` composes them.
- Each area uses its own identifier prefix (table above). No real person, patient, product, lot, location or infrastructure is used.
- **Tests per area** (`src/features/<area>/`):
  - `*-scenarios.test.ts`: the mandatory scenarios through the **real typed client**;
  - `*-units.test.ts`: projections fail closed, presentation, perspectives, exact decimals;
  - `*-ui.test.tsx`: rendered flows through expo-router with the real root navigator.
  - A per-area coverage test asserts that every operation of the area was called successfully at least once through the real client against contract-valid synthetic state.
- Real PostgreSQL concurrency, production authorization, device validation and clinical approval are never claimed.

## 5. Navigation and catalog

- New workspaces follow the `ambulances` / `emergencyTeam` integration: `workspace-catalog.ts`, `feature-registry.ts` (`COVERED_FEATURES`), the home chooser and `isResumablePath` (fixed screens only, never query strings).
- An area leaves `DEFERRED_CONTRACT_AREAS` only when **all** of its operations are reachable from screens. The partition test enforces this; the replacement of its assertion is documented in the test.
- Denied screens and deep links start **zero** protected requests.
- `notifications` / Communication stays deferred (P16.09).

## 6. Domain boundaries (must hold in code and tests)

| Area | Boundary |
|---|---|
| Transport | Temporary vs permanent transfer. Care placement changes only through the Care-authorized operation. A destination bed is an **exclusive reservation**, not availability. Equipment comes from the canonical registry. Handover is not a Care placement change. Cancellation before vs after pickup. Open obligations block completion as the backend reports them. Bed availability or transfer completion is never inferred from frontend state |
| Equipment | Registered ≠ serviceable. Work completion ≠ verified repair ≠ authorized restoration. Reservation ≠ availability. Restricted equipment is never shown as usable; safety restrictions are never overridden manually. No duplicate asset registry |
| Laboratory | Exact decimal results. Acknowledgement policy `acknowledgementRequired` true / false / unspecified and `pendingRequiredAcknowledgements` shown as returned. An acknowledgement belongs to the **exact effective release**; a correction never inherits it. No autonomous interpretation, flags or reference judgements beyond what the backend returns |
| Radiology | Temporal equipment reservation. Patient return, equipment release and report are distinct. No RIS/PACS, no images, no invented findings |
| Pharmacy | Exact decimal quantities. Lot selection by **server FEFO**; never recreated in TypeScript. Independent verification. Issue ≠ receipt ≠ administration (administration is never inferred from receipt). Quarantine and recall. The ledger is immutable. No prescriptions, substitutions or doses |
| Nutrition | Allergy evidence provenance. `REVIEW_REQUIRED` ≠ `MISSING_INFORMATION`; absence of allergies is never inferred from missing information. Revisions; capacity; invalidation of stale evidence. Receipt ≠ consumption. No autonomous diets |

## 7. Checkpoints

After P16.08-0 and after each area:

- an archive of the changed and untracked files under `%USERPROFILE%\Documents\HospitalFlow-One-Backups\Frontend`;
- the base commit, the file inventory and the archive SHA-256;
- an actual extraction verification (every file's SHA-256 compared against the working tree).

Nothing is committed or pushed until separately authorized.
