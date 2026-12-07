# P16.07 — Implementation guide (binding conventions for every subpackage)

This guide fixes the conventions that P16.07-A…E follow. It reuses the established P16.06 architecture; it adds nothing parallel to it.

## 1. Authority

- **Contract:** the pinned INT-01 OpenAPI only, through the generated client (`src/services/api/generated/openapi.generated.ts`, `OPERATIONS`) and the generated digest `docs/p16-07/CONTRACT_DIGEST.md` (`node scripts/emergency-contract-digest.mjs`).
- Never invent an endpoint, a field, an enum value, a status transition or backend behaviour.
- When a summary leaves semantics open, the UI shows the backend state as returned, offers only operations the contract exposes, and records the open question in the subpackage document.
- **Authorization:** `x-authorization` through `src/features/ops/ops-access.ts` (`canOp`, `missingCodes`) and `src/navigation/operation-access.ts`. Role names never grant anything. Perspectives (driver, clinician, crew lead, dispatcher, emergency doctor, emergency nurse, fleet manager) are derived from codes plus server-returned context (for example `getOwnAmbulancePersonnel`, crew `duty` and `lead`, assignments), never from labels.
- **Hospital time:** `useHospitalZone`, `HospitalZoneGate`, `src/features/ops/hospital-time.ts` and `formatInstantInZone`/`formatInstant` with the hospital zone. Never use the device zone for emergency events. Show the UTC instant where an exact time matters (measurement and receipt times, handover versions).

## 2. Layout

| Area | Feature code | Routes |
|---|---|---|
| Shared emergency presentation (location, ETA, version and responsibility helpers, shared components) | `src/features/emergency/` | — |
| Ambulance (P16.07-A fleet, crew, shift, readiness, recovery; P16.07-B missions, transport, location, prehospital, sender handover) | `src/features/ambulance/` | `src/app/(app)/ambulance/…` |
| Emergency Dispatch (P16.07-C) | `src/features/emergency-dispatch/` | `src/app/(app)/dispatch/…` |
| Emergency Team (P16.07-D) | `src/features/emergency-team/` | `src/app/(app)/emergency-team/…` |

Each area follows the P16.06 file pattern:

- `*-api.ts`: typed calls through `useHospitalApi` and the client;
- `*-contracts.ts`: strict projections and validators of the response shapes;
- `*-presentation.ts`: pure status and command derivation;
- `*-access.ts`: perspectives from codes;
- `use-*-nav.ts`;
- `screens/*.tsx`.

## 3. Shared infrastructure to reuse (do not duplicate)

- `CommandRunner` / `useIdempotentCommand` (`src/features/care/CommandRunner.tsx`):
  - the same key for the same unresolved action;
  - the unknown outcome is reconciled by reading;
  - **no automatic retry of a mutation**;
  - confirmations for consequential actions.
- `useCursorPagination`, `collectAllPages` / `useAllPages` (`src/services/pagination/`): opaque cursors, bounded, with loop protection.
- `OpsShared.tsx` patterns (zone gate, headers, perspective selection) and the design system (`src/design-system/…`): `StateViews` for loading, empty, error, unavailable and stale states; `StatusBadge` with **text**, never colour alone.
- Expected versions are sent exactly as last read. A 409 conflict re-reads and never auto-resubmits.

## 4. Localization

- New keys go in `src/localization/resources/em.en.ts` and `em.sq.ts` (prefix `em.`), wired exactly like `ops.*`.
- English and Albanian need exact key parity and no empty values (enforced by the existing resource tests).

## 5. Synthetic backend and tests

- `src/test-utils/emergency-backend.ts` is a single labelled **MOCK**: a contract-enforcing synthetic backend for all 130 operations, extended by each subpackage. It routes through `OPERATIONS` (method plus path template) and enforces:
  - hospital membership (`X-Hospital-Id`);
  - `x-authorization` ALL/ANY per hospital;
  - Idempotency-Key replay and conflict;
  - opaque cursors bound to operation, hospital, actor and filters (at most 100 per page);
  - expected versions;
  - the lifecycle preconditions implied by the summaries and schemas.
- Synthetic identifier prefix: `5e700000-0000-4000-8000-` (distinct from the P16.06 `5e000000-` prefix, so bundle scans can find it).
- No real person, location, vehicle registration or infrastructure. Coordinates are clearly synthetic.
- Tests live under `src/features/emergency/` (or per area):
  - `em-scenarios.test.ts`: mandatory scenarios A–R through the **real typed client**;
  - `em-units.test.ts`: pure presentation, perspectives and projections;
  - `em-ui.test.tsx`: rendered flows through expo-router with the real root navigator (pattern: `src/features/ops/ops-ui.test.tsx`; screens that need query parameters are opened by in-app navigation after the session is ready).
- Real PostgreSQL concurrency is never claimed.

## 6. Navigation and catalog

- New workspaces follow the `appointments`/`cleaning` integration (`src/navigation/workspace-catalog.ts`, `src/features/feature-registry.ts`, the home chooser).
- An area is removed from `DEFERRED_CONTRACT_AREAS` only when **all** of its operations are covered; the partition test enforces this. `internalTransport` stays deferred.
- `isResumablePath` (`src/navigation/route-targets.ts`) may only gain fixed screens without query strings, as in P16.06.
- Denied screens and deep links start **zero** protected requests.

## 7. Domain boundaries (must hold in code and tests)

| Boundary | Rule |
|---|---|
| Administrative vehicle state vs readiness | Readiness comes only from readiness, recovery and availability operations; never from vehicle existence or crew assignment |
| Vehicle cleaning vs readiness | Cleaning attestations are evidence; they do not by themselves make a vehicle available |
| GPS vs arrival | Proximity never confirms arrival. Arrival only through the explicit arrive operations; transport completion is never inferred from position |
| Pickup vs clinical responsibility | Pickup is the crew's custody. Clinical responsibility transfers only through the receiving acceptance operation |
| Arrival vs handover | Arrival is not handover; handover acceptance is a separate receiving act on the exact current version |
| Handover acceptance vs Care registration | Shown as backend states. The UI never registers Care itself |
| Transport completion vs case closure | Separate operations by separate authorities |
| Mission completion vs vehicle recovery | Renewed availability only after recovery confirmation |
| Reservation vs availability | Room and equipment reservations are not operational availability |
| Operational priority vs clinical classification | Priority is a dispatcher setting; classification is a human attestation by the designated emergency doctor. **No autonomous triage, severity or treatment suggestion** |
| ETA | Shown with its source and uncertainty, never as a guarantee. GPS accuracy is not distance. No maps, routing, geofencing or external location service; location is presented as attributed text |

## 8. Privacy

- Minimal patient data (identifiers as published, no free clinical text beyond what the contract returns to that perspective).
- No persistence of clinical or location data (in-memory screen state only). Protected data is cleared on sign-out, hospital switch and revocation (existing keyed `(app)` stack).

## 9. Per-subpackage gate (run before reporting)

1. `npm run typecheck`
2. `npm run lint:full`
3. `npm run contracts:check`
4. `npm run api:check`
5. `node scripts/emergency-contract-digest.mjs --check`
6. `npx jest --ci`, the complete suite: every pre-existing test must still pass; an identity is changed only with a documented stronger replacement.

Then record the subpackage in `IMPLEMENTATION_LEDGER.md` and update its documents. No dependency changes. No commit or push. Nothing outside `mobile/`. Do not touch `mobile/tools/web-verification/` (browser harness, maintained separately) or `docs/p16-06/`.
