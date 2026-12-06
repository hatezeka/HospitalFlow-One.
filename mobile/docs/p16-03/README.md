# P16.03 — Navigation architecture, authentication integration and role-oriented layouts

Status: **implemented and validated locally; not committed, not pushed**
(separate authorization required). Starting checkpoint `5a083d1` (P16.02,
published). Backend contract: `docs/architecture/openapi.json`, SHA-256
`ad2f634c…` (P07 checkpoint `9744482`), unchanged.

| Document | Content |
|---|---|
| [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md) | MOB-NAV-01..20 as persisted before implementation |
| [NAVIGATION_ARCHITECTURE.md](NAVIGATION_ARCHITECTURE.md) | root providers, route groups, guards, deep links, layouts |
| [AUTH_SESSION_BOUNDARIES.md](AUTH_SESSION_BOUNDARIES.md) | auth configuration, session storage, lifecycle states, sign-out |
| [HOSPITAL_CONTEXT_LIFECYCLE.md](HOSPITAL_CONTEXT_LIFECYCLE.md) | identity → memberships → context → permissions, switching, stale-safety, time zone gap |
| [PERMISSION_PRESENTATION.md](PERMISSION_PRESENTATION.md) | operation-derived workspaces, unknown-code denial, deferred features |
| [API_CLIENT_GENERATION.md](API_CLIENT_GENERATION.md) | typed OpenAPI client, generation, drift check, error model |
| [RECONCILIATION_INVENTORY.md](RECONCILIATION_INVENTORY.md) | every reused / adapted / moved / removed file and why |
| [LEGACY_SUPABASE_DEPENDENCIES.md](LEGACY_SUPABASE_DEPENDENCIES.md) | remaining legacy table / RPC / role uses |
| [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | commands, exit codes, tests, coverage, exports, isolation, web run |
| [test-inventory.txt](test-inventory.txt) | all 452 test names |
| [web-verification-results.json](web-verification-results.json) | 24 browser checks |
| [screenshots/](screenshots/) | 13 real web screenshots (Chromium) |
| [ENGINEERING_REPORT.md](ENGINEERING_REPORT.md) | report in Albanian with the MOB-NAV matrix |
| [P16_04_HANDOFF.md](P16_04_HANDOFF.md) | what P16.04 can rely on and what stays open |

Evidence classes used in all documents: **implemented** (code exists),
**verified (unit/integration)** (Jest, labelled mocks), **verified (web,
synthetic backend)** (Chromium against an intercepted synthetic API). Nothing
was verified against a real backend, a real Supabase project or a physical
device.
