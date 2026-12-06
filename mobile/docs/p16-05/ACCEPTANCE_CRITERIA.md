# P16.05 — Acceptance criteria (MOB-CARE-01..20)

Persisted **before implementation** on 2026-12-06, after the P16.04 publication (`c053695fac2ac587d24958f68f63fa021d3685d5`).

The identifiers are **proposed engineering identifiers** for the mobile package. They are a separate namespace from the specification identifiers and the requirement register.

Every criterion records five things:
- the implementation;
- the contract it relies on;
- the evidence;
- the status: PASS, PARTIAL or BLOCKED;
- the limitations.

The final status of each criterion is in `TEST_EVIDENCE.md` and in the MOB-CARE matrix of `ENGINEERING_REPORT.md`. No criterion is weakened.

In the P16.05 continuation (P11 synchronization and Doctor interface) the **same identifiers and formulations** are kept. MOB-CARE-02, 09, 10, 11, 12, 13 and 15 were reopened under their original identifiers. The 13 criteria that passed in the partial checkpoint were revalidated on the final code, with particular attention to 03, 14, 16 and 17.

| ID | Criterion (exact formulation) |
|---|---|
| MOB-CARE-01 | Canonical professional workspaces and checkpoint preservation |
| MOB-CARE-02 | Verified backend contract synchronization and compatibility |
| MOB-CARE-03 | Correct professional-workspace presentation and F-01 resolution |
| MOB-CARE-04 | Authorized nursing profile and department context |
| MOB-CARE-05 | Authorized nursing assignments and patient collections |
| MOB-CARE-06 | Nursing task inbox and detail presentation |
| MOB-CARE-07 | Authorized nursing task execution |
| MOB-CARE-08 | Doctor-review escalation integration |
| MOB-CARE-09 | Authorized doctor profile and professional context |
| MOB-CARE-10 | Authorized doctor patient and encounter presentation |
| MOB-CARE-11 | Doctor review inbox and detail presentation |
| MOB-CARE-12 | Authorized doctor review execution |
| MOB-CARE-13 | Doctor response submission, clarification and amendment |
| MOB-CARE-14 | Effective-response acknowledgement and mandatory follow-up |
| MOB-CARE-15 | Patient–Nurse–Doctor coordination integrity |
| MOB-CARE-16 | Mutation safety, version conflicts and unknown outcomes |
| MOB-CARE-17 | Professional authorization, privacy and hospital isolation |
| MOB-CARE-18 | Localization, accessibility and One Click interaction |
| MOB-CARE-19 | Complete regression, dependency and release validation |
| MOB-CARE-20 | Repository isolation, documentation and P16.06 handoff |

## Rules fixed before implementation

- **Doctor capabilities (MOB-CARE-09..13).** These are mandatory. They may be marked PASS only against a verified, published Doctor Management contract.
  - If that contract is unavailable, the criterion is BLOCKED.
  - It may not be satisfied with fabricated endpoints, schemas, permissions or responses.
- **P16.05 as a whole.** It may not be declared PASS while any mandatory Doctor capability is BLOCKED.
- **Synthetic evidence.** Evidence produced with the synthetic contract-shaped mock backend is labelled "synthetic contract-shaped". It is never labelled "real backend integration".
- **Excluded claims.** No claim is made of clinical acceptance, production readiness, physical-device or assistive-technology validation, real Supabase validation or real backend integration.

## Decision record D-01: verified, unpublished P11 package

| Field | Value |
|---|---|
| Date | 2026-12-06 |
| Kind | Source disagreement (logged before choosing an interpretation, per AGENTS.md) |
| Rule (unchanged wording) | "They may be marked PASS only against a verified, published Doctor Management contract." |
| Disagreement | The P11 checkpoint `bae1b57412fbb35da5850972f1ff562ad0b38879`, which contains the P08 Doctor Management contract, was delivered as an archive. It is **not on GitHub**: the remote `feature/hospitalflow-one-architecture` is still `974448236df3…` (P07). |
| Location | Archive `HospitalFlow-One-P11-Contracts-bae1b574.zip`; `CONTRACT_MANIFEST.json`; `docs/architecture/openapi.json`; `backend/src/modules/authorization/permission-codes.generated.ts`; `docs/architecture/doctor-management-api.md` |
| Version | Archive SHA-256 `d061914be05e0007fd4dc87a4e59932554c3ebf320d68cb6940c3b0dc9b4e63a` (matches the expected value); manifest SHA-256 `c86701f0…`; 19 manifest checksums verified; OpenAPI `781db991…` |
| Escalation and authority | The owner explicitly authorized, in the P16.05 continuation message, synchronization from this verified package and completion of the Doctor interface, and asked that no further BLOCKED report be returned solely because the commit is unpublished. |
| Interpretation chosen | "Verified" is met by checksum verification of the owner-supplied package against the expected hash and the manifest. "Published" is met by the owner's authorized release of the package to this phase, **not** by GitHub publication. |
| Impact | MOB-CARE-02 and 09..13 are assessed against P11. The pin records `publication: PENDING_NETWORK`. |
| What is not claimed | That `bae1b57` is published on GitHub; independent GitHub verification of it; real backend integration |
| Reversal trigger | If the published P11 differs from the pinned bytes, `contract-source.mjs` fails `contracts:check` and `api:check`, and the Doctor criteria return to reassessment |
