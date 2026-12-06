# P16.05 → P16.06 handoff

P16.06 has **not** been started. It requires explicit authorization.

## Preconditions

1. **Authorization to commit and push P16.05.** It is currently uncommitted on `feature/hospitalflow-one-frontend`, on top of `c053695`. The commit must stage the explicit paths listed in TEST_EVIDENCE.md › Isolation. Do not use `git add .` or `-A`, and never include env files, exports, coverage or caches.
2. **Doctor Management contract.** Publish P11 (`bae1b57…`, containing P08), then verify its OpenAPI SHA-256 and run `npm run api:generate` followed by `contracts:check` and `api:check`.
   - `publishedDoctorOperations()` will then return the `/doctor*` operations, and `doctorBoundaryStatus()` becomes `contractAvailable`.
   - Implement MOB-CARE-09..13 against them, then complete MOB-CARE-15 by replacing the SIMULATED steps with real Doctor workspace steps.
   - Until then P16.05 stays PARTIAL / BLOCKED.

## Open items carried forward

| Item | Where |
|---|---|
| Hospital IANA time zone | When published, `useInstantText` applies it (the code path exists and is unit-tested) |
| Names of staff, departments and patients | Replace the short references once published; keep the "not published" caption until then |
| Audience metadata on operations | Would allow lifting the F-01 fail-closed limitation for professionals whose codes are all patient-shared |
| Workflow and Care records workspaces | Still P16.03 shells |
| Device, screen-reader and native-speaker validation; real backend and real Supabase | None performed |
| Branch coverage | 90.28 %; nursing projection defensive branches |

## Reusable building blocks

| Block | Location |
|---|---|
| Idempotent command model | `src/services/operations/use-idempotent-command.ts` |
| Action runner with confirmation, unknown outcome, re-send and conflict | `ActionRunner` in `NursingShared.tsx` |
| Typed call helpers | `src/features/care/api-helpers.ts`: `mapResource`, `pageOf`, `pageQuery`, `ApiPageError` |
| Deterministic time | `useInstantText`, `formatInstantInZone`, `wallClockIn` |
| Contract-derived workspace entry | `canEnterWorkspace` in `workspace-catalog.ts` |
| Labelled mock backend | `src/test-utils/nursing-backend.ts` (test-only; absent from the release bundles) |
