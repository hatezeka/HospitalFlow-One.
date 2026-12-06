# P16.05 — Nurse and Doctor interfaces

**Status:** NOT PASS. It is PARTIAL / BLOCKED.
- The Nurse workspace is implemented and verified with synthetic data.
- The Doctor capabilities (MOB-CARE-09..13) are blocked: no Doctor Management contract has been published.
- The work is uncommitted.

| Document | Content |
|---|---|
| [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md) | MOB-CARE-01..20, fixed before implementation |
| [ENGINEERING_REPORT.md](ENGINEERING_REPORT.md) | Summary, MOB-CARE matrix, limitations |
| [CONTRACT_SOURCE.md](CONTRACT_SOURCE.md) | Contract provenance, hashes, sync check, operations used, Doctor boundary |
| [SCREEN_OPERATION_MAPPING.md](SCREEN_OPERATION_MAPPING.md) | Screen inventory and screen-to-operation mapping |
| [F01_RESOLUTION.md](F01_RESOLUTION.md) | F-01 correction and the replaced tests |
| [AUTHORIZATION_BOUNDARIES.md](AUTHORIZATION_BOUNDARIES.md) | Authorization, privacy, hospital isolation |
| [WORKFLOW_COORDINATION.md](WORKFLOW_COORDINATION.md) | Patient → Nurse → Doctor → Patient stages (app vs SIMULATED) |
| [MUTATION_AND_VERSION_SAFETY.md](MUTATION_AND_VERSION_SAFETY.md) | Idempotency, versions, unknown outcomes |
| [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | Commands and exit codes, inventory, coverage, bundles, web runs |
| [P16_06_HANDOFF.md](P16_06_HANDOFF.md) | Preconditions and open items |
| [test-inventory.txt](test-inventory.txt) | All 638 test names |
| [web-verification-results.json](web-verification-results.json), [screenshots/](screenshots/) | Chromium run (synthetic) |
| [regression/](regression/) | P16.03 and P16.04 web regression results |
