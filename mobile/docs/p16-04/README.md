# P16.04 — Complete Patient Interface

Patient self-service workspace of the HospitalFlow One mobile app, built only
on the eleven published `/patients/me*` operations of the P07 OpenAPI
contract, on top of the P16.03 navigation, session and typed-client
foundation (checkpoint `84535cb`).

| Document | Content |
|---|---|
| [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md) | MOB-PAT-01..20, persisted before implementation |
| [ARCHITECTURE.md](ARCHITECTURE.md) | modules, routes, data flow, state lifetime |
| [ENDPOINT_INVENTORY.md](ENDPOINT_INVENTORY.md) | the eleven operations, fields used, validation |
| [SCREEN_OPERATION_MAPPING.md](SCREEN_OPERATION_MAPPING.md) | screen → operation → states |
| [PERMISSION_CONTEXT_MAPPING.md](PERMISSION_CONTEXT_MAPPING.md) | permission codes, hospital context, finding F-01 |
| [CONTRACT_SOURCE.md](CONTRACT_SOURCE.md) | contract checkpoint, hashes, P11 status |
| [PRIVACY_AND_SUBMISSION.md](PRIVACY_AND_SUBMISSION.md) | data handling, idempotency, contact versioning |
| [RESERVED_HOST_CORRECTION.md](RESERVED_HOST_CORRECTION.md) | the configuration-validation fix |
| [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | commands, exit codes, tests, coverage, web run |
| [ENGINEERING_REPORT.md](ENGINEERING_REPORT.md) | final report (Albanian) |
| [P16_05_HANDOFF.md](P16_05_HANDOFF.md) | what P16.05 can rely on and what is open |

Status: implemented and verified with synthetic, contract-shaped responses
through the real typed client. **Not** verified against a real backend, a
real Supabase project, a device or simulator, or assistive technology. Not
committed (P16.04 publication needs separate authorization).
