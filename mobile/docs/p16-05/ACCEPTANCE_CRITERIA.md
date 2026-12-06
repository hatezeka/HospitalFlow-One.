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
