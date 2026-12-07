# Recovery and reimplementation decisions, and checkpoint publication evidence

## Recovery outcome

The original P16.06 workspace, which was reported with 846 tests, was **not present** in this cloud session. A search of the session, the repository branches and the remote found no unpublished P16.06 source, and none was reconstructed from memory or from the earlier report. As the package directs, the earlier report was used only as a **functional reference**, never as executable evidence. Its test count was not targeted.

## Reimplementation decisions

| Decision | Reason |
|---|---|
| Reimplement P16.06 and P16.06.01 as one package directly against **INT-01** | Building on P11 first and then migrating would only recreate SD-01/02/03 temporarily |
| Keep the established import → sync → generate mechanism; fix only the generator's `wrap()` | INT-01 introduced union shapes that the generator emitted incorrectly (TS1354). The fix is minimal and does not change existing P11 output semantics (`api:check` 0, deterministic) |
| One shared foundation (`features/ops`) for time, access, screens and the command runner text | The two domains share the hospital zone, the perspective gating and the mutation model |
| Reuse `CommandRunner` / `useIdempotentCommand` from P16.05 (adding the `ops` text namespace) | One proven mutation model; no new state machine |
| Complete bounded traversal for selectors (`collectAllPages`), incremental pages for lists | Removes silent 100-row truncation without raising the backend limit |
| Deferred areas for Ambulance, Emergency Dispatch, Emergency Team and Internal Transport | Keeps the 313-operation partition invariant; P16.07 owns those screens |
| `useMinuteClock` (`useSyncExternalStore`) instead of `Date.now()` in render | Required by the react-hooks v7 purity rule, and keeps time-dependent offers (no-show, "today") current |
| A pure-module harness and a stubbed type-check as interim evidence | npm registry unreachable. The substitutes are documented as such and never reported as the official gate |
| Checkpoint commits after each domain | The package requires that no implementation remain only in an ephemeral workspace |

## Checkpoint publication evidence

Branch: `feature/hospitalflow-one-frontend` only. Every push is a normal non-force push, and the remote SHA is verified with `git ls-remote origin refs/heads/feature/hospitalflow-one-frontend` after each push. Before each commit:

- the staged paths were listed explicitly (all under `mobile/`);
- secrets were scanned for;
- no `.env`, cache, `node_modules`, coverage or bundle was staged;
- `git diff --check` exited 0.

| Checkpoint | Message | Local SHA | Remote SHA after push | Content |
|---|---|---|---|---|
| start | (P16.05) | `ae7304a98071fe3287d0ff8d0ef05e0c21c662b5` | — | baseline |
| A | `chore(mobile): integrate verified INT-01 contract snapshot` | `d1583121b4b69c9cfef68392763c0af7351612bc` | identical | 7 files: contract inputs, generated files, `CONTRACT_SOURCE.md` |
| B | `feat(mobile): implement appointment management interfaces` | `eb5a570e91346e152037970797fe52c6a86dfed5` | identical | 46 files: generator fix, metadata session, ops foundation, pagination, Appointment |
| C | `feat(mobile): implement cleaning and hygiene interfaces` | `204f2ef066d14d7535a8e7efbf8974097ba85603` | identical | 33 files: Cleaning, patient and nurse entry points, scenarios |
| D | `fix(mobile): complete operations integration and acceptance validation` | recorded in the final report | verified after push | purity fix (`useMinuteClock`), test tidy-up, this documentation |

The validation status of every checkpoint is **source-level only** (section 3 of `TEST_EVIDENCE.md`). No checkpoint is labelled PASS or production-ready. No push failed, so no recovery bundle was needed.
