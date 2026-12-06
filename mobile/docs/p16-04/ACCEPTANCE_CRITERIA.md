# P16.04 — Acceptance criteria (persisted before implementation)

Package: P16.04 Complete Patient Interface.
Branch: `feature/hospitalflow-one-frontend`; starting checkpoint
`84535cb6cfc9970bbdf4e16d4a5cadc3b2dda2c3` (P16.03, published; parent
`5a083d1`). Backend contract actually used: P07 checkpoint
`974448236df38211f291b32618c1d18f4d2878e2`, `docs/architecture/openapi.json`
SHA-256 `ad2f634c5d5f983ad70a3d4f4990755c7f8b52d58fda821681a37c9a26b280e4`
(76 operations, 66 paths). The reported P11 checkpoint is **not** published
on any remote branch (verified read-only: `feature/hospitalflow-one-architecture`
is still at `9744482`; `independent-qa` carries the same OpenAPI hash;
`master` and `rbac-laptop` carry none).

All changes stay inside `mobile/`. These are proposed P16.04 engineering
acceptance identifiers. Each is PASS only with implementation and recorded
test evidence; unsupported mandatory functionality is not marked PASS.

| ID | Criterion |
|---|---|
| MOB-PAT-01 | Canonical Patient Interface and checkpoint preservation. |
| MOB-PAT-02 | Authorized patient workspace and navigation. |
| MOB-PAT-03 | Contract-grounded patient dashboard. |
| MOB-PAT-04 | Verified patient profile presentation. |
| MOB-PAT-05 | Authorized contact-information retrieval and updates. |
| MOB-PAT-06 | Current encounter presentation. |
| MOB-PAT-07 | Authorized patient location presentation. |
| MOB-PAT-08 | Authorized care-team presentation. |
| MOB-PAT-09 | Patient assistance-request creation. |
| MOB-PAT-10 | Safe submission and native idempotency presentation. |
| MOB-PAT-11 | Authoritative patient request-progress presentation. |
| MOB-PAT-12 | Authorized patient history and pagination. |
| MOB-PAT-13 | Empty, loading, error and unknown-outcome handling. |
| MOB-PAT-14 | Patient privacy and protected-state isolation. |
| MOB-PAT-15 | Hospital-context and effective-permission enforcement. |
| MOB-PAT-16 | One Click interaction and reusable component integration. |
| MOB-PAT-17 | Albanian and English localization and accessibility. |
| MOB-PAT-18 | Secure configuration and reserved-host validation. |
| MOB-PAT-19 | Complete regression, contract compatibility and release export validation. |
| MOB-PAT-20 | Repository isolation, documentation and P16.05 handoff. |

Baseline to preserve: 452 automated tests in 36 suites (including the 303
from P16.02), coverage 94.59 / 90.58 / 92.48 / 97.27, `npm audit` 0 / 0,
android / ios / web exports, 24 synthetic web checks, 20 MOB-NAV criteria.

For each criterion the final report records implementation, published
contract, test evidence, final status and remaining limitations.
