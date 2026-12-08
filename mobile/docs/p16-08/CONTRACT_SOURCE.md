# P16.08 — Contract source

P16.08 replaces the INT-01 pin (`ea0aa30c`) with the verified **P15 contract package** (`9e1367c`). It is the only contract authority of P16.08. The import went through the established script `scripts/import-contract-package.mjs`; nothing was hand-copied or hand-edited.

## Pin

| Item | Value |
|---|---|
| Archive | `%USERPROFILE%\Documents\HospitalFlow-One-Backups\Contracts\HospitalFlow-One-P15-Contracts-9e1367c354ee.zip`, 960 892 bytes |
| Archive SHA-256 | `27acad6d662b4544f01ace50252d06c6555a622b288c42a36b40574c50778851`, verified before extraction |
| Internal checksums | 57 / 57 entries of `SHA256SUMS.txt` match (58 entries including the sums file) |
| Manifest | `manifestVersion` 2, SHA-256 `166c276e84199c172124536569ad9da013ca7c6f481412e1736418603d927aac` |
| Source commit | `9e1367c354eef3c311c0309e201d75d068f2e3c6` |
| Source tree | `23c005dd8119f2cd703a54462822cafd694f4e56`, required and checked (`--tree`) |
| Parent commit | `2141964e2aa7fe7ad7720709a3245526aa1a35c5` |
| Branch | `feature/hospitalflow-one-architecture` |
| Publication | `local-only` (the manifest's own value; remote publication of `9e1367c` is not a prerequisite and was not checked) |
| OpenAPI | `contracts/source/docs/architecture/openapi.json`, 3.1.2, SHA-256 `bfab6ca6c54f1a5c60c6171fc7968eda516f77eed522e4043e641fe5ee229fc4` |
| Inventory | 470 paths, **542 HTTP operations** (540 JSON, 1 `text/html`, 1 `text/event-stream`) |
| Permission catalog | 340 codes, SHA-256 `1fa977d85fd368425b1dda30265f92d64f47a91a6fa408c9740b516cc3a0b290`: **unchanged** from INT-01 |
| Error codes | 48 (INT-01: 46; added `REALTIME_CAPACITY_REACHED`, `REALTIME_UNAVAILABLE`) |

`scripts/contract-source.mjs` re-hashes the pinned files on every run of `contracts:check`, `api:check`, `contracts:compat` and the emergency digest. Any byte change fails all of them.

## Repository label discrepancy (documented, not "fixed")

| Where | Value |
|---|---|
| Manifest `source.repository` (and therefore `SOURCE.json`) | `hatezeka/HospitalFlow-One` |
| Actual backend repository (AGENTS.md §11, P16.07 `CONTRACT_SOURCE.md`) | `hatezeka/HospitalFlow-One.` (the name ends with a dot; clone URL `…/HospitalFlow-One..git`) |

- The label is copied from the manifest as published. Neither the archive nor the manifest was edited: an edit would break the archive SHA-256 and the manifest hash, which are the provenance.
- The importer never trusted the label. Provenance rests on the archive SHA-256, the 57 internal checksums, the source **commit** and the source **tree**, which are all verified.
- The most likely cause is that the backend's manifest generator drops the trailing dot of the repository name. That is an observation, not a verified fact. It is recorded for the backend owner in `INTEGRATION_ISSUE_REGISTER.md` (INT-21).

## Importer changes (manifestVersion 2)

`scripts/import-contract-package.mjs` was adapted minimally:

- `manifestVersion` defaults to 1. Values below 1 or non-integers are refused.
- Version 2 requires `source.tree` (40 hex) and the `--tree <expected>` argument, which must match. A version-1 package with `--tree` is refused.
- `--verify-only` performs every verification and writes nothing. The tests use it.
- `SOURCE.json` additionally records `package.manifestVersion`, `package.archiveSha256` and `source.tree`.

Both formats are tested in `src/services/api/contract-import.test.ts` (6 tests) with synthetic packages in a temporary directory. The tests cover acceptance; refusal of a missing or mismatched tree, commit, checksum, unlisted file and archive hash; and malformed versions.

Executed import (exit codes):

| Command | Exit |
|---|---|
| `import-contract-package.mjs … --commit 9e1367c… --tree 23c005dd…` | 0 |
| the same without `--tree` (twice) | 2 (refused: "manifestVersion 2 requires --tree") |
| `npm run contracts:sync` | 0 |
| `npm run api:generate` | 0 |

## Generator changes

`scripts/generate-api-client.mjs` now classifies the success media of every operation as `responseMedia`: `none`, `json`, `event-stream` or `text`. Mixed or unsupported media fail the generation.

- The single SSE operation `streamNotificationInvalidations` (GET `/api/v1/hospitals/communication/notifications/realtime`) is `event-stream`. Its `Last-Event-ID` header is allowed only for `event-stream` operations.
- `getServiceGreeting` is `text` (`text/html`).
- The JSON client refuses an `event-stream` operation locally, before any request (`REQUEST_CONTENT_UNSUPPORTED`, zero fetches; tested). Communication and streaming are P16.09 scope (`P16_09_HANDOFF.md`).
- Generation is deterministic: `api:check` regenerates byte-identically.

## TypeScript consequence of 542 operations

The generic `ApiClient.call` signature exceeded TypeScript's union limit (TS2590) at 542 operations. The fix keeps the **public signature equally strict**:

- The options type is a deferred conditional (`Id extends OperationId ? CallOptions<Id, T> : never`). TypeScript then resolves it only for the concrete operation, never for the union of 542.
- The hospital wrapper uses `HospitalCallOptions` (request parts, `idempotencyKey`, `validate`) instead of `Omit<CallOptions, …>`.
- The implementation body is checked against a non-generic `UntypedCall`. Callers never see that type; the only generic forwarder is `useHospitalApi`, which casts after its own signature has checked the options.
- A diagnostic proved that the strictness still holds: missing `pathParams`, a wrong `body` and an extra `hospitalId` on the hospital wrapper are still compile errors. The full typecheck runs over every existing call site.

## The 233 P16.08 operations

| Area (`feature-registry.ts`) | Path prefix | Operations | GET | Mutations | With `Idempotency-Key` | Distinct permission codes |
|---|---|---|---|---|---|---|
| `internalTransport` (A) | `/api/v1/hospitals/internal-transport` | 29 | 10 | 19 | 19 | 21 |
| `equipmentMaintenance` (B) | `/api/v1/hospitals/equipment` | 39 | 13 | 26 | 26 | 23 |
| `laboratory` (C) | `/api/v1/hospitals/laboratory` | 37 | 11 | 26 | 26 | 22 |
| `radiology` (D) | `/api/v1/hospitals/radiology` | 38 | 13 | 25 | 25 | 27 |
| `pharmacy` (E) | `/api/v1/hospitals/pharmacy` | 45 | 18 | 27 | 27 | 27 |
| `nutrition` (F) | `/api/v1/hospitals/nutrition` | 45 | 14 | 31 | 31 | 33 |
| **Total** | | **233** | **79** | **154** | **154** | |

Outside P16.08: `notifications` / Communication, `/api/v1/hospitals/communication`, 25 operations (14 GET, 11 mutations, 7 with `Idempotency-Key`, 14 codes, 1 SSE). They are deferred to **P16.09** in the feature registry.

## Narrative documents

Unlike INT-01, the P15 package carries the narrative domain documents (`docs/architecture/*.md`, `FRONTEND_HANDOFF.md`). They were read from the verified extraction. Since the cloud handoff (2026-12-08) a portable copy is in `contracts/narrative/P15-9e1367c/`: the package `SHA256SUMS.txt`, `CONTRACT_MANIFEST.json`, `ERROR_CODES.json`, `FRONTEND_HANDOFF.md` and the 49 `docs/architecture/*.md`. `npm run contracts:narrative` verifies every file against `SHA256SUMS.txt` and the manifest against `SOURCE.json`. Five package entries are not copied: two are the generator inputs already pinned in `contracts/source/` and verified there, and three are backend-only inventories. Each P16.08 lifecycle document cites the narrative document and the section it relies on. Statements the documents do not make are labelled **MOCK assumption** or **open question**.
