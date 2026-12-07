# P16.08 handoff

P16.08 **has not been started**. This document only records:

- what P16.07 leaves behind;
- the contract sources available for P16.08;
- the conditions for the next contract import.

Starting P16.08, including the contract import, requires the maintainer's separate authorization.

## 1. State left by P16.07

- **Publication.** P16.07 is published by the consolidated P16.07-CHECKPOINT commit on `feature/hospitalflow-one-frontend`. Its parent is `77f09c1`. The commit SHA, the push verification and the verified recovery bundle are recorded in the checkpoint report.
  - The local pre-commit archives `cp0` … `cp5` stay in `.git/hf1-checkpoints/`.
- **Workspaces.** Three professional workspaces cover all 130 operations, each exactly once:
  - `ambulances`: 66 operations;
  - `dispatch`: 25;
  - `emergencyTeam`: 39.
- **Deferred areas.** `DEFERRED_CONTRACT_AREAS` holds only `internalTransport` (29).
- **Acceptance.** 19 PASS and 1 PARTIAL. MOB-EM-12 is PARTIAL because the contract has no Emergency Team equipment reservation. See `ACCEPTANCE_CRITERIA.md`.
- **Open items.** They are carried into `INTEGRATION_ISSUE_REGISTER.md` for P17.

## 2. Contract sources

### 2.1 Currently pinned in the mobile app (unchanged by P16.07)

INT-01: `ea0aa30c`, OpenAPI SHA-256 `6fdc76ba…8805`, 313 operations. Among the P16.08 features, it publishes only Internal Transport (29). The other six features have **0** operations in INT-01.

### 2.2 Next authoritative source: P15 contract archive (verified, not imported)

The archive was verified read-only during P16.07-CHECKPOINT (2026-12-07). Entries were streamed with `unzip -p`; nothing was extracted, imported or regenerated.

| Item | Verified value |
|---|---|
| File | `%USERPROFILE%\Documents\HospitalFlow-One-Backups\Contracts\HospitalFlow-One-P15-Contracts-9e1367c354ee.zip` (read-only attribute), 960 892 bytes |
| SHA-256 | `27acad6d662b4544f01ace50252d06c6555a622b288c42a36b40574c50778851`, equal to the expected value |
| Entries | 58 (57 listed in `SHA256SUMS.txt` + the sums file itself); **57 / 57 internal checksums match** |
| Manifest source | `hatezeka/HospitalFlow-One`, commit `9e1367c354eef3c311c0309e201d75d068f2e3c6`, parent `2141964e…`, tree `23c005dd…`, branch `feature/hospitalflow-one-architecture`; publication `local-only` |
| OpenAPI | 3.1.2; 470 paths and **542 operations** (counted from `openapi.json`, equal to the manifest); SHA-256 per manifest `bfab6ca6…9fc4` |
| Permission codes | 340 (counted); catalog SHA-256 `1fa977d8…0b290`, the **same catalog** as INT-01 |
| Manifest figures, not independently recounted | 43 migrations; 1377 passing backend tests; 233 P14 operations; 25 P15 Communication operations (24 JSON + 1 SSE); 48 error codes |

**Precedence.** The P15 archive supersedes the INT-01 and P14 contract exports. A future import verifies the archive and its internal checksums locally. Remote publication of the backend commit `9e1367c` is **not** a prerequisite (the manifest says `local-only`).

**Effect on P16.07** (compared read-only):

- All **130** Ambulance and Emergency operation objects are identical in P15: same path, method and serialized operation object.
- No INT-01 operation is missing in P15.
- The shared `components` section differs. After import, `api:check`, the digest and the full gate must confirm that the referenced components did not change P16.07 behaviour.

**Operations per P16.08 area in P15:**

| Area (`feature-registry.ts`) | INT-01 | P15 |
|---|---|---|
| `internalTransport` | 29 | 29 |
| `equipmentMaintenance` (`/equipment`) | 0 | 39 |
| `laboratory` | 0 | 37 |
| `radiology` | 0 | 38 |
| `pharmacy` | 0 | 45 |
| `nutrition` | 0 | 45 |
| **P14 hospital services total** | 29 | **233** |
| `notifications` / Communication (`/communication`, P15) | 0 | 25 (planned after P16.08, by the archive's `FRONTEND_HANDOFF.md`) |

The archive also carries the narrative domain documents that INT-01 lacked. These include the ambulance, emergency dispatch, emergency team and handover API documents, and `p17-integration-readiness.md`. They can resolve several of the open questions in `INTEGRATION_ISSUE_REGISTER.md`.

### 2.3 Required first step of P16.08 (after authorization)

1. Import the P15 archive through the established scripts (`scripts/import-contract-package.mjs`, `contracts:sync`, `api:generate`). Verify the archive and manifest hashes and all 57 internal checksums.
2. Run `contracts:check`, `api:check`, the emergency digest `--check` and the full gate. Confirm that the 130 P16.07 operations and the 840 + 318 tests are unaffected.
3. Re-evaluate the P16.07 open questions against the P15 narrative documents. Record the resolutions in `INTEGRATION_ISSUE_REGISTER.md`.
4. Only then implement the P16.08 areas. No endpoint is ever invented.

## 3. Reusable from P16.07 (do not duplicate)

| Item | Where | Use in P16.08 |
|---|---|---|
| Location, trajectory and ETA presentation with source, accuracy and staleness | `src/features/emergency/em-location.ts`, `EmergencyLocation.tsx` | only where a contract publishes positions; never infer arrival from position |
| Exact hospital time with UTC, short references, cursor lists, command wrapper | `src/features/emergency/em-shared.ts`, `EmergencyShared.tsx` | directly |
| Custody versus responsibility presentation | `src/features/ambulance/mission-presentation.ts`, `HANDOVER_AND_RESPONSIBILITY.md` | patient handover between units in Internal Transport |
| Synthetic contract-enforcing MOCK pattern | `src/test-utils/emergency-backend.ts` | a separate backend per area with its own identifier prefix, so bundle scans can find it |
| Contract digest | `scripts/emergency-contract-digest.mjs` | a sibling script or an area entry; keep `--check` |
| Browser harness | `tools/web-verification/` (`checks/emergency.mjs` pattern) | new modules with new W-ids |
| Reservation boundary | the Team rule "reservation ≠ availability" | the Internal Transport equipment and destination reservations |

The established P16.06 infrastructure stays canonical: `CommandRunner`, `useAllPages`, `HospitalZoneGate`, `canOp`, the catalog partition test and `isResumablePath`.

## 4. Carried-over items

The open questions and limitations are maintained in **`INTEGRATION_ISSUE_REGISTER.md`**, the persistent register for P17. The per-area detail stays in:

- `AMBULANCE_LIFECYCLE.md`;
- `EMERGENCY_DISPATCH_LIFECYCLE.md`;
- `EMERGENCY_TEAM_LIFECYCLE.md`;
- `LOCATION_AND_ETA_SEMANTICS.md`;
- `HANDOVER_AND_RESPONSIBILITY.md`.

## 5. Outside P16.07, needing separate decisions

- **Real integration.** No real backend integration run (P16.10 and P17). No physical-device validation, production readiness, real telemetry or dispatch infrastructure, or clinical use.
- **CI.** GitHub Actions is not activated. The proposal remains in `docs/p16-06/PROPOSED_CI_WORKFLOW.md`.
- **Expo alignment.** `expo-web-browser` 58.1.0 and the other SDK 58.1 alignment updates wait for an authorized `expo` 58.1.x upgrade.
