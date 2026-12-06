# P16.05 → P16.06 handoff

P16.06 has **not** been started. It requires explicit authorization.

## Preconditions

1. **Authorization to commit and push the completed P16.05** (P11 synchronization and the Doctor workspace). It is uncommitted on `feature/hospitalflow-one-frontend`, on top of `3fd62fc`.
   - Stage explicit paths only (see TEST_EVIDENCE.md › Isolation), including the deletion of `src/features/doctor/doctor-boundary.ts`.
   - Never `git add .` or `-A`; never env files, exports, coverage, `node_modules` or caches.
2. **Publication of the P11 source commit `bae1b57…`** on GitHub (backend owners). Then re-run `npm run contracts:check` and `npm run api:check`: the pin must still verify, and `SOURCE.json` `publication` can be updated from `PENDING_NETWORK` with a fresh `import-contract-package.mjs` run. Until then decision record D-01 stays in force.

## Open items carried forward

| Item | Where |
|---|---|
| Hospital IANA time zone | When published, `useInstantText` applies it (the code path exists and is unit-tested) |
| Staff, department and patient names | Replace the short references once published |
| Audience metadata on operations | Would lift the fail-closed limitation of F-01 / F-02 |
| Workflow and Care records workspaces; deferred P11 areas (appointments, cleaning, ambulance, …) | `DEFERRED_CONTRACT_AREAS` in `workspace-catalog.ts` |
| Device, screen-reader and native-speaker validation; real backend and real Supabase | None performed |
| `use-doctor-nav.ts` coverage (66.7 % statements) | Router callbacks counted only partly |

## Reusable building blocks

| Block | Location |
|---|---|
| Idempotent command model | `src/services/operations/use-idempotent-command.ts` |
| Command runner with confirmation, unknown outcome, re-send, conflict and state check | `src/features/care/CommandRunner.tsx` (used by `ActionRunner` and `DoctorActionRunner`) |
| Contract guards | `src/features/care/contract-guards.ts` |
| Typed call helpers | `src/features/care/api-helpers.ts`: `mapResource`, `pageOf`, `pageQuery`, `ApiPageError` |
| Pinned contract source and its verification | `contracts/source/`, `scripts/contract-source.mjs`, `scripts/import-contract-package.mjs` |
| Contract-derived workspace entry (F-01, F-02) | `canEnterWorkspace` in `workspace-catalog.ts` |
| Deterministic time | `useInstantText`, `formatInstantInZone`, `wallClockIn` |
| Labelled mock backend (P07 nurse and P08 doctor) | `src/test-utils/nursing-backend.ts` (test-only; absent from the release bundles) |
