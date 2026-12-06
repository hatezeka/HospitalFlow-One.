# P16.05 — Nurse and Doctor interfaces

**Status: PASS. All 20 criteria (MOB-CARE-01..20) are supported**, on the evidence described in these documents. The evidence is **synthetic, contract-shaped evidence**; there is no real backend integration.

The status depends on one recorded decision: the Doctor criteria rely on the **checksum-verified P11 contract package** that the owner authorized. That package is **not published on GitHub** (`PENDING_NETWORK`). See [ACCEPTANCE_CRITERIA.md › Decision record D-01](ACCEPTANCE_CRITERIA.md#decision-record-d-01-verified-unpublished-p11-package).

| Part | State |
|---|---|
| Partial nursing checkpoint | Published (authorized): `3fd62fc70149b80871d4bb483f857f41afe95366` on `feature/hospitalflow-one-frontend` |
| P11 contract synchronization | Done. Pinned at `mobile/contracts/source/` (backend commit `bae1b57…`, 218 operations) |
| Nurse workspace | Implemented in the partial checkpoint. Revalidated on P11; not reimplemented |
| Doctor workspace | Implemented: 7 routes, 15 P11 operations |
| Doctor work | **Uncommitted.** Publishing it needs separate authorization |
| P16.06 | Not started |

| Document | Content |
|---|---|
| [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md) | MOB-CARE-01..20 (identifiers unchanged) and decision record D-01 |
| [ENGINEERING_REPORT.md](ENGINEERING_REPORT.md) | Summary, MOB-CARE matrix, limitations |
| [CONTRACT_SOURCE.md](CONTRACT_SOURCE.md) | Archive verification, pinned source, hashes, P07→P11 compatibility, operations used |
| [SCREEN_OPERATION_MAPPING.md](SCREEN_OPERATION_MAPPING.md) | Nurse and Doctor screens and their operations |
| [F01_RESOLUTION.md](F01_RESOLUTION.md) | F-01 correction, F-02 entry rule, replaced and adapted tests |
| [AUTHORIZATION_BOUNDARIES.md](AUTHORIZATION_BOUNDARIES.md) | Authorization, privacy, hospital isolation |
| [WORKFLOW_COORDINATION.md](WORKFLOW_COORDINATION.md) | Patient → Nurse → Doctor → Patient, step by step (app or fixture) |
| [MUTATION_AND_VERSION_SAFETY.md](MUTATION_AND_VERSION_SAFETY.md) | Idempotency, versions, unknown outcomes |
| [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | Commands and exit codes, inventory, coverage, bundles, web runs |
| [P16_06_HANDOFF.md](P16_06_HANDOFF.md) | Preconditions and open items |
| [test-inventory.txt](test-inventory.txt) | All 729 test names |
| [web-verification-results.json](web-verification-results.json), [screenshots/](screenshots/) | Nurse run in Chromium (synthetic), 22 / 22 |
| [doctor-web-verification-results.json](doctor-web-verification-results.json), [screenshots/doctor/](screenshots/doctor/) | Doctor run in Chromium (synthetic), 32 / 32 |
| [regression/](regression/) | P16.03 and P16.04 web regression results (re-run on the final code) |
