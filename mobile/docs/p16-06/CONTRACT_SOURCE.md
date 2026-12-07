# P16.06: contract provenance and synchronization (INT-01)

The verified INT-01 package **supersedes and extends** the P11 package (`bae1b57`) that P16.05 pinned. Every P11 operation is kept unchanged except for one documented authorization correction.

## Source package (owner-supplied and explicitly authorized as the immutable frontend contract source)

| Item | Value |
|---|---|
| Archive | `HospitalFlow-One-INT01-Contracts-ea0aa30c.zip`, SHA-256 `84e52a91be31a0dabace246adbbcccd5eb9ff2dda908693d4dcbcd7fc5b3374a`. **Matches** the expected value. It was checked before extraction, then extracted into an empty scratch directory outside the repository and read only as data |
| Archive files | 26 |
| `SHA256SUMS.txt` | **25/25** OK (`sha256sum -c`, exit 0). No file in the package is unlisted (verified again by `import-contract-package.mjs`) |
| Manifest | `CONTRACT_MANIFEST.json`. **24/24** artifacts match their SHA-256, size and git blob |
| Source commit | `ea0aa30c6617146b0147b90ad844130cd399ea6e` (parent `c55a95b3afc0c4579aa1a655d743c0b6d9aba867`, branch `feature/hospitalflow-one-architecture`) |
| Inventory (manifest, confirmed against the OpenAPI) | OpenAPI 3.1.2; **313** HTTP operations (set-identical to the manifest's `operationInventory`); **273** paths; **340** permission codes (set-identical to `permissionInventory`); 46 frontend API error codes |
| Reported (manifest; not re-executable here) | 36 historical migrations; 1 318 passing backend tests; INT-CON-01…07 PASS |
| GitHub publication | **Not published.** The manifest records `PENDING_NETWORK`. `git ls-remote` (2026-12-07): `feature/hospitalflow-one-architecture` = `c55a95b3…` (the INT-01 parent). The commit `ea0aa30c` has **not** been independently verified through GitHub, and no such verification is claimed |

No backend file, migration or branch was modified, merged or copied, apart from the two contract inputs below, which are pinned verbatim.

## Import (the established P16.05 mechanism, unchanged)

```
node scripts/import-contract-package.mjs \
  --archive HospitalFlow-One-INT01-Contracts-ea0aa30c.zip \
  --archive-sha256 84e52a91be31a0dabace246adbbcccd5eb9ff2dda908693d4dcbcd7fc5b3374a \
  --commit ea0aa30c6617146b0147b90ad844130cd399ea6e \
  --dir <isolated extracted package>
node scripts/sync-contract-snapshots.mjs
node scripts/generate-api-client.mjs
```

| Command (2026-12-07) | Exit | Output |
|---|---|---|
| baseline `contracts:check` (P11) | 0 | source bae1b57; 340 codes; 46 errors |
| baseline `api:check` (P11) | 0 | 218 operations, `781db991…` |
| `import-contract-package.mjs` | 0 | "Imported 2 inputs from commit ea0aa30c… (package 84e52a91…)" |
| `sync-contract-snapshots.mjs` | 0 | written: permission and error snapshots |
| `generate-api-client.mjs` | 0 | "Generated 313 operations from OpenAPI 3.1.2 (SHA-256 6fdc76ba…)" |
| second regeneration and hash comparison | 0 | byte-identical (**deterministic**) |
| `contracts:check` | 0 | source ea0aa30c; 340 codes; 46 errors |
| `api:check` | 0 | 313 operations, `6fdc76ba…8805` |

## Pinned inputs and generated files

| File | SHA-256 |
|---|---|
| `contracts/source/SOURCE.json` | `9c67e500892387afb7e3e146f58743e41734dee521be63a259b92503dc5c6dd5` |
| `contracts/source/docs/architecture/openapi.json` | `6fdc76ba535817fff09002f4725da981d4d9f3febbf95fe5367a797de82e8805` |
| `contracts/source/backend/src/modules/authorization/permission-codes.generated.ts` | `1fa977d85fd368425b1dda30265f92d64f47a91a6fa408c9740b516cc3a0b290` (unchanged from P11) |
| `src/services/api/generated/openapi.generated.ts` | `cb63c95a4890b4ae5fc83c5264c5cb2a0e49354c28dc472e888d159fcb781072` |
| `src/access/permission-codes.generated.ts` | `087fe62d13df036e83adf857a8b8378de4947dc9e2f89c00b2e7ace200cb40cd` (only the provenance line changed; 340 codes identical) |
| `src/services/api/error-codes.generated.ts` | `332cb8cf3069a3a320a0203f7e78aa41c187895dc2aff694cf071df048422a01` (provenance and hash; 46 codes identical) |

## P11 → INT-01 compatibility

The comparison was made between `git show ae7304a:mobile/contracts/source/docs/architecture/openapi.json` and the INT-01 document.

- Removed operations: **0**. Changed `operationId`s: **0**.
- Added: **95** (Emergency Team 39, Internal Transport 29, Emergency Dispatch 25, Cleaning 1, Hospital metadata 1).
- `x-authorization` changed on existing operations: **1**. This is an intentional correction, not drift:

| Operation | P11 | INT-01 |
|---|---|---|
| `changeCleaningPriority`, `POST /api/v1/hospitals/cleaning/tasks/{taskId}/priority` | ALL(`cleaning.priority.manage`) | ALL(`cleaning.priority.manage`, `workflow.request.priority.manage`, `workflow.task.priority.manage`) |

The Patient, Nurse and Doctor workspaces use no changed operation, so they need no source change for this synchronization.

## Operations added for P16.06.01

| operationId | Method and path | Authorization | 200 response |
|---|---|---|---|
| `getHospitalContextMetadata` | GET `/hospitals/context/metadata` | boundary `hospital-context`; no extra permission; `X-Hospital-Id` required | `{ hospital: { hospitalId (uuid), name (1–200), timeZone (1–64) } }`, `additionalProperties: false` |
| `listOwnCleaningSupervisorDepartments` | GET `/api/v1/hospitals/cleaning/supervisors/me/departments` | ALL(`cleaning.schedule.manage`) | cursor collection (`limit`, `cursor`, `meta.pagination`) of `{ departmentId, code, name }`, max 100 per page |

Notes taken from the contract:

- The metadata response is wrapped in `hospital`; it is not a flat object.
- The schema does **not** constrain `timeZone` to IANA. The client validates it with `Intl.DateTimeFormat` and fails closed to an "unavailable" state. It never falls back to the device time zone.

## Test identity affected by the synchronization

`src/services/api/client/api-client.test.ts` › *exposes exactly the … published operations of the pinned OpenAPI document*. The test keeps the same identity and gets **stronger** assertions: 313 operations and the INT-01 hash, plus the shape of the two new operations and the three-permission priority requirement. P11's 218/`781db991…` pin cannot hold after an authorized contract upgrade.

## Generator correction (checkpoint B, `eb5a570e`)

INT-01 is the first snapshot whose schemas contain `oneOf` arrays of object literals. `scripts/generate-api-client.mjs › wrap()` emitted `readonly {…}|{…}[]`, which is TS1354, and did not parenthesize `&` and `|` combinations. The new helper `isSingleObjectLiteral`, together with the rule `/^Schema_\w+$/`, now parenthesizes every union before `[]` or an intersection is applied.

The client was regenerated: 313 operations, the same OpenAPI hash, byte-identical across two runs, and `api:check` exit 0. The inventory and the `x-authorization` metadata are unchanged; only the TypeScript type spelling changed. The generated-file SHA-256 in the table above is the checkpoint A value. After the fix, `src/services/api/generated/openapi.generated.ts` has SHA-256 `a7bb0eb657766e404ed58b402afd2a348f36048295c5401e5423b566ba58daa0`, which is the current pinned output, verified by `api:check`.
