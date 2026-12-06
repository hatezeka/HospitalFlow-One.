# P16.03 — Acceptance criteria (persisted before implementation)

Package: P16.03 Navigation architecture, authentication integration and
role-oriented application layouts.
Branch: `feature/hospitalflow-one-frontend`; starting checkpoint
`5a083d1c1ce8ea8938cfd701f23c2359bdf4fa1f` (P16.02, published; parent
`ef04b8c`). Backend contract: P07 checkpoint
`974448236df38211f291b32618c1d18f4d2878e2`, `docs/architecture/openapi.json`
(OpenAPI 3.1.2, 76 operations, SHA-256 `ad2f634c…`). No newer contract
snapshot exists on any remote branch (verified: `architecture`,
`independent-qa` carry the same hash; `master`, `rbac-laptop` carry none).

All changes stay inside `mobile/`. These are proposed P16.03 engineering
acceptance criteria. Each is PASS only with implementation and recorded test
evidence; unsupported mandatory functionality is not marked PASS.

| ID | Criterion |
|---|---|
| MOB-NAV-01 | Canonical mobile architecture and checkpoint preservation |
| MOB-NAV-02 | Controlled reuse of existing frontend functionality |
| MOB-NAV-03 | Unified application root and shared provider integration |
| MOB-NAV-04 | Secure authentication configuration preservation |
| MOB-NAV-05 | Authentication and session lifecycle presentation |
| MOB-NAV-06 | Reproducible typed OpenAPI client foundation |
| MOB-NAV-07 | Verified backend identity and application-profile integration |
| MOB-NAV-08 | Authorized hospital-context selection |
| MOB-NAV-09 | Safe hospital switching and stale-state isolation |
| MOB-NAV-10 | Effective-permission presentation integration |
| MOB-NAV-11 | Unknown-permission denial and clinical-authority separation |
| MOB-NAV-12 | Protected routes and deep-link authorization presentation |
| MOB-NAV-13 | Context-aware reusable application layouts |
| MOB-NAV-14 | Global ToastProvider and error-feedback integration |
| MOB-NAV-15 | Albanian and English navigation localization |
| MOB-NAV-16 | Accessible and responsive navigation |
| MOB-NAV-17 | Session, permission and hospital-context revocation handling |
| MOB-NAV-18 | Privacy, development-fixture and release isolation |
| MOB-NAV-19 | Complete regression, dependency and release export validation |
| MOB-NAV-20 | Repository isolation, documentation and P16.04 handoff |

Baseline to preserve: 303 automated tests (including the 201 from before
P16.02), coverage 94.46 / 89.68 / 91.34 / 96.10, `npm audit` 0 / 0,
successful android / ios / web exports, P16.01.01 fail-closed authentication
configuration.

For each criterion the final report records implementation, test evidence,
final status and remaining limitations.
