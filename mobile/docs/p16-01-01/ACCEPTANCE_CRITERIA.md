# P16.01.01 — Acceptance criteria (persisted before implementation)

Package: P16.01.01 Frontend security and baseline stabilization (corrective
subphase of P16.01; adds no principal roadmap phase).
Branch: `feature/hospitalflow-one-frontend`, starting checkpoint
`bc9dccc6265051dfee421c1d9f93ae1e0c3ca22f`. All changes inside `mobile/`.

| ID | Criterion | Required evidence |
|---|---|---|
| MOB-STAB-01 | Verified frontend checkpoint preservation | HEAD/remote SHA = `bc9dccc`; 172 prior tests still present and passing; P16.01 files unchanged except where justified |
| MOB-STAB-02 | Complete dependency-security inventory | Per-advisory table: id, package@version, path, direct/transitive, exposure, patched range, Expo compatibility, prerequisites, remediation |
| MOB-STAB-03 | Critical dependency finding remediation | `npm audit` shows 0 critical, or blocker documented |
| MOB-STAB-04 | High-severity dependency finding remediation | `npm audit` shows 0 high, or blocker documented |
| MOB-STAB-05 | Compatible moderate/low remediation | Every moderate/low resolved or blocker documented; no `audit fix --force`, no SDK downgrade |
| MOB-STAB-06 | Secure environment configuration handling | Config validation separated from module evaluation; fail-closed; no fallback credentials; tests for missing/invalid config |
| MOB-STAB-07 | Successful web release export | `expo export --platform web` exit 0 with no `.env` and no real credentials |
| MOB-STAB-08 | Complete application lint validation | `npm run lint` (full app) exit 0 with no global rule disabling or file exclusion |
| MOB-STAB-09 | Design-system and localization preservation | Token/theme/i18n/component tests pass unchanged |
| MOB-STAB-10 | Permission and authentication presentation security | Deny-by-default, hospital binding, admin≠clinical, synthetic≠production, no unauthorized session without config — tested |
| MOB-STAB-11 | Android and iOS export preservation | Both exports exit 0 |
| MOB-STAB-12 | Complete regression and dependency compatibility | `npm ci`, `expo install --check`, `expo config`, typecheck, tests, `npm ls` all exit 0 |
| MOB-STAB-13 | Release bundle isolation | Showcase, fixtures, jest strings absent in android/ios/web bundles |
| MOB-STAB-14 | Repository and branch isolation | Changes only under `mobile/`; other branches unchanged; VERITRACE clean; no commit/push |
| MOB-STAB-15 | Documentation and P16.02 handoff | Engineering report (sq), security inventory, updated reconciliation plan |

A criterion is PASS only with recorded command output or test evidence.
